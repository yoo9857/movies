// The ChatGPT fill lane's judgements: what to ask for, and what a found value
// must prove before it is written. Pure — `scripts/codex-fill.ts` does the I/O.
//
// The model finds candidates with live web search. It does not get to decide
// what is true: every value is checked against the page it says it came from,
// fetched by us, and anything unproven is dropped. A wrong poster on a film is
// worse than the house card, so the bar is "the source page names this film
// and this year", not "the model sounded sure".
import { z } from "zod";

export type FillField = "poster" | "trailer" | "runtime" | "language";

const sourced = z.object({ pageUrl: z.string().url() });
export const fillAnswerSchema = z.object({
  poster: sourced
    .extend({ imageUrl: z.string().url(), rightsHolder: z.string().max(120).nullish() })
    .nullish(),
  trailer: z.object({ youtubeUrl: z.string().url(), channel: z.string().max(120).nullish() }).nullish(),
  runtime: sourced.extend({ minutes: z.number().int() }).nullish(),
  language: sourced.extend({ value: z.string().max(40) }).nullish(),
});
export type FillAnswer = z.infer<typeof fillAnswerSchema>;

/**
 * Hosts whose pictures are not the film's own: marketplaces, pin boards,
 * wallpaper and fan-art sites, and the social platforms the rest of the site
 * already refuses by name (login-walled, unlicensed).
 */
const DENIED_HOSTS = [
  "pinterest.", "pinimg.com", "ebay.", "amazon.", "media-amazon.com", "etsy.", "aliexpress.",
  "redbubble.", "teepublic.", "wallpaper", "deviantart.", "artstation.", "reddit.", "redd.it",
  "instagram.", "facebook.", "fbcdn.", "x.com", "twitter.", "twimg.com", "tiktok.",
  "fandom.com", "fanart", "posterspy.", "alamy.", "shutterstock.", "gettyimages.",
];

export function deniedHost(url: string): boolean {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return true;
  }
  return DENIED_HOSTS.some((d) => host.includes(d));
}

export function fold(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .normalize("NFC")
    .replace(/&amp;/g, "&")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

const STOP = new Set(["the", "a", "an", "of", "and", "in", "on", "to", "la", "le", "el", "de", "les", "der", "die", "das"]);

/** The words a page must contain to be about this title. */
export function titleTokens(title: string): string[] {
  return fold(title)
    .split(" ")
    .filter((w) => w.length >= 2 && !STOP.has(w));
}

/**
 * Does this page text name the film? The whole folded title as a phrase, or
 * every significant word of it, plus the release year (a year either side
 * tolerated: festival premiere and theatrical release straddle New Year).
 */
export function pageNamesFilm(pageText: string, title: string, year: number | null): boolean {
  const text = ` ${fold(pageText)} `;
  const phrase = fold(title);
  const tokens = titleTokens(title);
  const titled =
    (phrase.length > 0 && text.includes(` ${phrase} `)) ||
    (tokens.length > 0 && tokens.every((t) => text.includes(` ${t} `)));
  if (!titled) return false;
  if (year == null) return true;
  return [year - 1, year, year + 1].some((y) => text.includes(` ${y} `));
}

/**
 * Whether an article's lead image is something other than the film's poster, by its
 * file name. A film still ahead of us often has a logo there, the cover of the book
 * it comes from, or a photograph of its director at a festival: Commons holds only
 * free files, so one from there has to name the film.
 */
export function notAPoster(src: string, title: string): boolean {
  const file = decodeURIComponent(new URL(src).pathname.split("/").pop() ?? "");
  const words = (t: string): string[] => t.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().match(/[\p{L}\p{N}]{2,}/gu) ?? [];
  const name = words(file.replace(/\.\w+$/, "").replace(/([a-z])([A-Z0-9])/g, "$1 $2"));
  if (name.includes("poster")) return false;
  if (name.includes("logo") && !words(title).includes("logo")) return true;
  if (/(novel|book|comic|manga|album)[ _-]*cover/i.test(file)) return true;
  if (!src.includes("/wikipedia/commons/")) return false;
  const wanted = words(title).filter((w) => w.length > 3);
  return !(wanted.length > 0 ? wanted : words(title)).some((w) => name.includes(w));
}

/**
 * A theatrical one-sheet is about 2:3; allow the common 27×40 and 24×36 and a
 * little slack, and enough pixels to show.
 */
export function posterShaped(width: number, height: number): boolean {
  const r = height / width;
  return width >= 250 && r >= 1.25 && r <= 1.75;
}

/**
 * The same question of a picture from the film's own article, where the answer may
 * be looser: many new posters are drawn 4:5 or 9:16 for a phone, Wikipedia keeps
 * them near 250 pixels wide, and rounding makes 283×352 of 4:5.
 */
export function posterRatio(width: number, height: number): boolean {
  const r = height / width;
  return r >= 1.2 && r <= 1.8;
}

/** The runtime has to be printed on the page it was taken from. */
export function pageStatesRuntime(pageText: string, minutes: number): boolean {
  if (!Number.isInteger(minutes) || minutes < 40 || minutes > 400) return false;
  const t = pageText.toLowerCase().replace(/\s+/g, " ");
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const forms = [
    new RegExp(`\\b${minutes}\\s?(min|mins|minutes|minute|분)\\b`),
    new RegExp(`\\b${minutes}\\s?분`),
    new RegExp(`\\b${h}\\s?(h|hr|hrs|hour|hours)\\.?\\s?${m}\\s?(m|min|mins|minutes)\\b`),
  ];
  return forms.some((re) => re.test(t));
}

/** Words that mark a video as somebody else's take on the trailer. */
const NOT_OFFICIAL = /\b(reaction|reacts?|fan ?made|concept|parody|review|explained|breakdown|recap|ai trailer|honest trailer|edit|amv|mashup|teaser reaction)\b/i;

/**
 * An official trailer's title names the film and says trailer or teaser, and
 * is none of the things fans make out of one.
 */
export function trailerTitleOk(videoTitle: string, filmTitle: string): boolean {
  if (NOT_OFFICIAL.test(videoTitle)) return false;
  if (!/\b(trailer|teaser)\b/i.test(videoTitle)) return false;
  const text = ` ${fold(videoTitle)} `;
  const tokens = titleTokens(filmTitle);
  if (tokens.length === 0) return false;
  const hit = tokens.filter((t) => text.includes(` ${t} `)).length;
  return hit / tokens.length >= 0.6;
}

const LANGUAGE = /^[A-Z][a-z]+(?:[ -][A-Z][a-z]+)?$/;
export function languageOk(value: string, pageText: string): boolean {
  return LANGUAGE.test(value) && fold(pageText).includes(fold(value));
}

export function fillPrompt(film: {
  title: string;
  year: number | null;
  director: string | null;
  imdbId: string | null;
  wikidataId: string | null;
  missing: FillField[];
}): string {
  const want: Record<FillField, string> = {
    poster:
      '"poster": the film\'s official theatrical or release poster. imageUrl = a direct https link to the image file; pageUrl = the page that shows it and names this film; rightsHolder = the studio or distributor if the page says. Prefer Wikipedia (any language edition), the official film site, the distributor\'s site, or a festival page.',
    trailer:
      '"trailer": the official trailer on YouTube, from the studio, distributor or film\'s own channel. youtubeUrl = the watch URL; channel = the channel name. Never a fan edit, reaction, review, concept or re-upload.',
    runtime:
      '"runtime": running time in minutes, with pageUrl = a page that states it (Wikipedia, the distributor, a national film board or rating body).',
    language: '"language": the original spoken language in English ("Korean", "French"), with pageUrl = a page that states it.',
  };
  return [
    "You are filling gaps in a film database. Use web search.",
    `Film: "${film.title}"${film.year ? ` (${film.year})` : ""}${film.director ? `, directed by ${film.director}` : ""}.`,
    film.imdbId ? `IMDb id: ${film.imdbId}` : "",
    film.wikidataId ? `Wikidata id: ${film.wikidataId}` : "",
    "",
    "Find ONLY these, and only for this exact film (same title, same year — not a remake, sequel, or another film with the same name):",
    ...film.missing.map((f) => `- ${want[f]}`),
    "",
    "Rules:",
    "- Every pageUrl must be a real page you opened that names this film and its year.",
    "- Never use Pinterest, eBay, Amazon, Etsy, wallpaper or fan-art sites, Reddit, Instagram, Facebook, X/Twitter, TikTok or Fandom wikis.",
    "- If you are not sure, use null. A wrong answer is much worse than null.",
    "",
    `Answer with ONLY a JSON object with exactly these keys (null for anything not found): ${film.missing
      .map((f) => `"${f}"`)
      .join(", ")}. Shapes: poster {imageUrl, pageUrl, rightsHolder}, trailer {youtubeUrl, channel}, runtime {minutes, pageUrl}, language {value, pageUrl}.`,
  ]
    .filter((l) => l !== "")
    .join("\n");
}
