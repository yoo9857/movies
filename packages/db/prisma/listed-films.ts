// The films only a list knows about.
//
// Wikipedia keeps a release list per country and language ("List of Japanese
// films of 2027"). About half the titles on them have no article and no Wikidata
// item, so nothing keyed on a Q-id can see them: on 2026-12-28 that was some 350
// films, 24 Jump Street, City Hunter 2 and Tumbbad 2 among them. They come in
// with what the list states: title, director, day, country, and the cast members
// who have articles of their own. When an item appears, the importer claims the
// row (`sameFilm`) instead of adding a second one.
import { articleItems, listTitles, pageHtml } from "./upcoming";

export interface Name {
  name: string;
  /** The person's own article, when the list links one. */
  article: string | null;
}

export interface ListedFilm {
  title: string;
  originalTitle: string | null;
  /** The film's article; often absent, which is the point of this file. */
  article: string | null;
  /** YYYY-MM-DD, or null while no day is given. */
  day: string | null;
  directors: Name[];
  cast: Name[];
  countries: string[];
  genres: string[];
  language: string | null;
}

/** What the name of a list says about every film on it: [country, language, genre]. */
const LISTS: Record<string, { country?: string; language?: string; genre?: string }> = {
  American: { country: "United States" },
  British: { country: "United Kingdom" },
  Canadian: { country: "Canada" },
  Australian: { country: "Australia" },
  Japanese: { country: "Japan" },
  "South Korean": { country: "South Korea" },
  Chinese: { country: "People's Republic of China" },
  "Hong Kong": { country: "Hong Kong" },
  Taiwanese: { country: "Taiwan" },
  Philippine: { country: "Philippines" },
  Indonesian: { country: "Indonesia" },
  Spanish: { country: "Spain" },
  French: { country: "France" },
  German: { country: "Germany" },
  Italian: { country: "Italy" },
  Turkish: { country: "Turkey" },
  Argentine: { country: "Argentina" },
  Mexican: { country: "Mexico" },
  Indian: { country: "India" },
  Hindi: { country: "India", language: "Hindi" },
  Telugu: { country: "India", language: "Telugu" },
  Tamil: { country: "India", language: "Tamil" },
  Malayalam: { country: "India", language: "Malayalam" },
  Kannada: { country: "India", language: "Kannada" },
  Marathi: { country: "India", language: "Marathi" },
  Gujarati: { country: "India", language: "Gujarati" },
  Punjabi: { country: "India", language: "Punjabi" },
  "Indian Bengali": { country: "India", language: "Bangla" },
  Bangladeshi: { country: "Bangladesh" },
  Pakistani: { country: "Pakistan" },
  horror: { genre: "Horror" },
  "animated feature": { genre: "Animation" },
};
/** Country names as the lists write them → as Wikidata, and so this library, does. */
const COUNTRIES: Record<string, string> = { China: "People's Republic of China", "United States of America": "United States", USA: "United States", UK: "United Kingdom" };
const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

const decode = (s: string) =>
  s
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
const text = (html: string) =>
  decode(
    html
      .replace(/<(style|sup|script)\b[\s\S]*?<\/\1>/g, "")
      .replace(/<br\s*\/?>|<\/li>|<div\b[^>]*>|<\/div>/g, "\n")
      .replace(/<[^>]+>/g, ""),
  )
    // A name without an English article points at another edition: "La reina [es]".
    .replace(/\s*\[[a-z]{2,3}\]/g, "")
    .replace(/[^\S\n]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim();

/** A link to an article of its own: not a red link, and not a section of another page. */
function articleOf(html: string): string | null {
  const href = html.match(/<a\b[^>]*\bhref="\/wiki\/([^"]+)"/)?.[1];
  return href && !href.includes("#") && !href.includes(":") ? decodeURIComponent(href).replace(/_/g, " ") : null;
}

/**
 * "<a>Toya Sato</a>, Mei Nagano" → names, each with its article if it has one.
 *
 * The links are set aside first and everything else is reduced to text before
 * it is cut at the commas: the markup has commas and semicolons of its own.
 */
function names(html: string): Name[] {
  const articles: (string | null)[] = [];
  const marked = html.replace(/<a\b[^>]*>[\s\S]*?<\/a>/g, (a) => {
    const said = text(a);
    // The "es" of "[es]" stays a bare word, for `text` to drop with its brackets.
    return /^[a-z]{2,3}$/.test(said) ? said : `\u0001${articles.push(articleOf(a)) - 1}\u0002${said}`;
  });
  return text(marked)
    .split(/[,;\n]| \/ | & | and (?=\u0001|\p{Lu})/u)
    .map((part) => ({
      name: part.replace(/\u0001\d+\u0002/g, "").replace(/\s*\([^)]*\)?\s*$/, "").trim(),
      article: articles[Number(part.match(/\u0001(\d+)\u0002/)?.[1])] ?? null,
    }))
    .filter((n) => n.name.length > 1 && n.name.length < 80 && !/^(TBA|TBD|N\/A)$/i.test(n.name));
}

type Cell = { html: string; text: string };

/** A table as a grid: a cell spanning three rows is repeated in each of them. */
function grid(table: string): Cell[][] {
  const open: { rows: number; cell: Cell }[] = [];
  return [...table.matchAll(/<tr\b[\s\S]*?<\/tr>/g)].map(([tr]) => {
    const row: Cell[] = [];
    const carried = () => {
      while (open[row.length]?.rows > 0) {
        const above = open[row.length];
        above.rows -= 1;
        row.push(above.cell);
      }
    };
    for (const [, , attrs, html] of tr.matchAll(/<(t[dh])\b([^>]*)>([\s\S]*?)<\/\1>/g)) {
      const span = (name: string) => Number(attrs.match(new RegExp(`${name}="?(\\d+)`))?.[1] ?? 1);
      for (let i = 0; i < span("colspan"); i++) {
        carried();
        const cell = { html, text: text(html) };
        open[row.length] = { rows: span("rowspan") - 1, cell };
        row.push(cell);
      }
    }
    carried();
    return row;
  });
}

/** The day in "10" under a "DECEMBER" cell, in "9 April", or in "May 13, 2027 (Russia)". */
function dayOf(cells: string[], year: number): string | null {
  const iso = (month: string, day: string) => {
    const m = MONTHS.indexOf(month.slice(0, 3).toUpperCase());
    const d = Number(day);
    return m >= 0 && d >= 1 && d <= 31 ? `${year}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}` : null;
  };
  const written = cells.flatMap((c) =>
    [...c.matchAll(/([A-Z][a-z]{2,8})\.? (\d{1,2}), (20\d\d)/g)].filter((m) => Number(m[3]) === year).map((m) => iso(m[1], m[2])),
  );
  if (written.some(Boolean)) return written.filter((d) => d !== null).sort()[0];
  // Months are set vertically, a letter to a line.
  const month = cells.map((c) => c.replace(/\s/g, "")).find((c) => MONTHS.includes(c.replace(/\d/g, "").slice(0, 3).toUpperCase()));
  const day = cells.map((c) => c.match(/^\D*\b(\d{1,2})\b\D*$/)?.[1]).find(Boolean);
  return month && day ? iso(month.replace(/\d/g, ""), day) : null;
}

/** Every film on one list. `list` is the word in its name: "Japanese", "horror". */
export function listRows(list: string, html: string, year: number): ListedFilm[] {
  const about = LISTS[list] ?? {};
  const films: ListedFilm[] = [];
  for (const [table] of html.matchAll(/<table\b[^>]*wikitable[\s\S]*?<\/table>/g)) {
    const [head, ...rows] = grid(table);
    const column = (re: RegExp) => (head ?? []).findIndex((c) => re.test(c.text.replace(/\n/g, " ")));
    const title = column(/^(english )?title|^name$/i);
    if (title < 0 || column(/gross|^rank/i) >= 0) continue;
    const [director, cast, both, native, country, date] = [
      column(/^director/i), column(/^cast$/i), column(/^cast (and|&) crew/i), column(/^native title/i), column(/^country/i), column(/^release date/i),
    ];

    for (const row of rows) {
      const cell = row[title];
      const name = cell?.text.split("\n")[0]?.replace(/["“”]/g, "").trim();
      if (!name || !/\p{L}|\d/u.test(name) || /^(untitled|TBA|TBD)\b/i.test(name)) continue;
      // Spanish lists write "Big Game Hunt" and, under it, "(Caza mayor)".
      const under = cell.text.slice(name.length).match(/^\s*\(([^)]+)\)/)?.[1] ?? row[native]?.text.split("\n")[0] ?? null;
      const crew = row[both]?.html ?? "";
      const spanish = crew.split(/Cast:/);
      const credited = crew.split(/;(?![^<]*>)/);
      const directors =
        both >= 0
          ? /Directors?:/.test(crew)
            ? names(spanish[0].replace(/^[\s\S]*?Directors?:/, ""))
            : credited.filter((c) => /\([^)]*director/i.test(c)).flatMap((c) => names(c.replace(/\([^)]*\)/g, "")))
          : names(row[director]?.html ?? "");
      const actors =
        both >= 0
          ? names(/Directors?:/.test(crew) ? (spanish[1] ?? "") : credited.filter((c) => !/\((?:[^)]*)(director|screenplay|writer|story|producer)/i.test(c)).join(";"))
          : names(row[cast]?.html ?? "");
      const places = (row[country]?.text ?? "").split(/\n|\/|,/).map((c) => c.trim()).filter(Boolean).map((c) => COUNTRIES[c] ?? c);
      films.push({
        title: name.slice(0, 300),
        originalTitle: under && under !== name ? under.slice(0, 300) : null,
        article: articleOf(cell.html),
        day: dayOf(date >= 0 ? [row[date]?.text ?? ""] : row.slice(0, title).map((c) => c.text), year),
        directors: directors.slice(0, 6),
        cast: actors.slice(0, 15),
        countries: places.length > 0 ? places.slice(0, 6) : about.country ? [about.country] : [],
        genres: about.genre ? [about.genre] : [],
        language: about.language ?? null,
      });
    }
  }
  return films;
}

/** Letters and digits only, accents folded: "Aikatsu Stars! ~Progress~" and its variants. */
export const titleKey = (v: string | null | undefined) =>
  (v ?? "").toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, "");

type Named = { title: string; originalTitle?: string | null; director: string | null; day?: string | null };

/**
 * One film under two spellings. The title, in either language, has to agree;
 * where both name a director, so does one word of a name, which is as much as
 * survives two transliterations ("Ko Kanai", "Kō Kanai"). A director named on
 * both sides also vouches for "Shirobako: The Movie" being Shirobako, and for two
 * translations of one title opening on one day ("All of the World" came in beside
 * "Zenbu of World" on 2026-12-28).
 */
export function sameFilm(a: Named, b: Named): boolean {
  const vouched = !!a.director && !!b.director;
  if (vouched && a.day && a.day === b.day && !a.day.endsWith("-01-01") && titleKey(a.director) === titleKey(b.director)) return true;
  const bare = (t: string) => (vouched ? t.replace(/(the)?movie$/, "") || t : t);
  const titles = (f: Named) => [titleKey(f.title), titleKey(f.originalTitle)].filter(Boolean).map(bare);
  if (!titles(a).some((t) => titles(b).includes(t))) return false;
  if (!a.director || !b.director) return true;
  const words = (v: string) => v.split(/[\s,.-]+/).map(titleKey).filter((w) => w.length > 2);
  const theirs = new Set(words(b.director));
  return words(a.director).some((w) => theirs.has(w));
}

/** The same film from two lists, kept once with whatever either of them knew. */
export function mergeListed(films: ListedFilm[]): ListedFilm[] {
  const byTitle = new Map<string, ListedFilm[]>();
  const director = (f: ListedFilm) => f.directors.map((d) => d.name).join(", ") || null;
  for (const f of films) {
    const group = byTitle.get(titleKey(f.title)) ?? [];
    byTitle.set(titleKey(f.title), group);
    const twin = group.find((g) => sameFilm({ title: g.title, director: director(g) }, { title: f.title, director: director(f) }));
    if (!twin) {
      group.push({ ...f });
      continue;
    }
    twin.originalTitle ??= f.originalTitle;
    twin.article ??= f.article;
    twin.day = [twin.day, f.day].filter((d) => d !== null).sort()[0] ?? null;
    twin.language ??= f.language;
    if (twin.directors.length === 0) twin.directors = f.directors;
    if (twin.cast.length < f.cast.length) twin.cast = f.cast;
    twin.countries = [...new Set([...twin.countries, ...f.countries])].slice(0, 6);
    twin.genres = [...new Set([...twin.genres, ...f.genres])];
  }
  return [...byTitle.values()].flat();
}

/** Every listed film of a year, and the Wikidata id behind each linked article. */
export async function listedFilms(year: number): Promise<{ films: ListedFilm[]; items: Map<string, string> }> {
  const found: ListedFilm[] = [];
  for (const title of await listTitles(year)) {
    const list = title.match(/^List of (.+) films of \d{4}$/)?.[1];
    if (!list) continue;
    if (!LISTS[list]) console.warn(`!  "${title}" has no entry in LISTS: its films arrive without a country`);
    found.push(...listRows(list, await pageHtml(title), year));
  }
  const films = mergeListed(found);
  const linked = films.flatMap((f) => [f.article, ...f.directors.map((d) => d.article), ...f.cast.map((c) => c.article)]);
  return { films, items: await articleItems([...new Set(linked.filter((a) => a !== null))]) };
}
