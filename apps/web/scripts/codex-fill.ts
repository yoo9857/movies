// The ChatGPT fill lane: posters, official trailers, runtimes and languages for
// films the Wikidata passes left empty — found with live web search, written
// only when the source page proves them.
//
//   npm run codex-fill                       # 15 films, newest and best-known first
//   npm run codex-fill -- --limit=40
//   npm run codex-fill -- --film=coyote-vs-acme-2026
//   npm run codex-fill -- --dry              # search and verify, write nothing
//
// Cron: `ops/codex-fill/lane-codex-fill.sh`. Model: CINEPIXO_MODELS (codex, with --search).
//
// What it may write, and the proof each needs (`lib/codex-fill.ts`):
//   · poster   — the page it came from must name the film and its year, the host
//                must not be a marketplace/fan/social site, and the file must be
//                poster-shaped. Re-encoded onto our storage, credited to the rights
//                holders, `imageSourceUrl` = that page. Same terms as the Wikipedia
//                poster pass: shown for identification.
//   · trailer  — a YouTube id whose oEmbed title names the film and says
//                trailer/teaser, and is not a reaction, review, fan edit or concept.
//                The page embeds it (click-to-load); nothing is copied.
//   · runtime  — the minutes must be printed on the cited page.
//   · language — the language must be named on the cited page.
// Only empty columns are filled; a film that already has a value keeps it.
// Synopses are deliberately not on the list: prose cannot be checked against a
// page the way a number can, and the site's synopses are Wikipedia's, licensed.
//
// Every attempted film is remembered for 30 days (~/fill-logs/codex-fill/attempts.json)
// so a film nothing can be found for does not eat every run.
import "../../../packages/db/prisma/env";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { prisma } from "@cinepixo/db";
import {
  deniedHost,
  type FillAnswer,
  fillAnswerSchema,
  type FillField,
  fillPrompt,
  languageOk,
  pageNamesFilm,
  pageStatesRuntime,
  posterShaped,
  trailerTitleOk,
} from "@/lib/codex-fill";
import { fetchRemoteImage, processImage } from "@/lib/media/image";
import { buildKey, putPublicObject } from "@/lib/media/storage";
import { youtubeVideoId } from "@/lib/post-image-sources";
import { extractJson } from "@/lib/vera-review";
import { askModel } from "./model-cli";

const arg = (name: string) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=").slice(1).join("=") ?? null;
const LIMIT = Number(arg("limit") ?? 15);
const FILM = arg("film");
const DRY = process.argv.includes("--dry");
const RETRY_DAYS = 30;

const LOG_DIR = path.join(process.env.HOME ?? ".", "fill-logs");
const STATE = path.join(LOG_DIR, "codex-fill", "attempts.json");
const UA = "CinePixo/0.1 (https://cinepixo.com) film-data-check";

function log(line: string) {
  console.log(line);
  if (DRY) return;
  try {
    mkdirSync(LOG_DIR, { recursive: true });
    appendFileSync(path.join(LOG_DIR, "codex-fill.log"), `${new Date().toISOString()}  ${line}\n`);
  } catch {
    /* console is enough */
  }
}

function readState(): Record<string, string> {
  try {
    return existsSync(STATE) ? (JSON.parse(readFileSync(STATE, "utf8")) as Record<string, string>) : {};
  } catch {
    return {};
  }
}
function writeState(s: Record<string, string>) {
  mkdirSync(path.dirname(STATE), { recursive: true });
  writeFileSync(STATE, JSON.stringify(s));
}

/** A page's visible text, as we fetch it — the model's word is not the proof. */
async function pageText(url: string): Promise<string | null> {
  try {
    if (new URL(url).protocol !== "https:" || deniedHost(url)) return null;
    const res = await fetch(url, {
      headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml" },
      redirect: "follow",
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) return null;
    const html = (await res.text()).slice(0, 3_000_000);
    return html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ")
      .replace(/&#x27;|&#39;/g, "'")
      .replace(/&quot;/g, '"');
  } catch {
    return null;
  }
}

async function youtubeTitle(id: string): Promise<string | null> {
  try {
    const res = await fetch(
      `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`,
      { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(15_000) },
    );
    if (!res.ok) return null;
    return ((await res.json()) as { title?: string }).title ?? null;
  } catch {
    return null;
  }
}

type Film = {
  id: string;
  slug: string;
  title: string;
  releaseDate: Date | null;
  director: string | null;
  imdbId: string | null;
  wikidataId: string | null;
  image: string | null;
  trailerKey: string | null;
  trailerFile: string | null;
  runtime: number | null;
  originalLanguage: string | null;
};

const missingOf = (f: Film): FillField[] => [
  ...(!f.image ? (["poster"] as const) : []),
  ...(!f.trailerKey && !f.trailerFile ? (["trailer"] as const) : []),
  ...(!f.runtime ? (["runtime"] as const) : []),
  ...(!f.originalLanguage ? (["language"] as const) : []),
];

const select = {
  id: true, slug: true, title: true, releaseDate: true, director: true, imdbId: true, wikidataId: true,
  image: true, trailerKey: true, trailerFile: true, runtime: true, originalLanguage: true,
} as const;

async function queue(state: Record<string, string>): Promise<Film[]> {
  if (FILM) {
    const f = await prisma.movie.findUnique({ where: { slug: FILM }, select });
    return f ? [f] : [];
  }
  const cutoff = Date.now() - RETRY_DAYS * 86_400_000;
  const recent = new Date(Date.now() - 2 * 365 * 86_400_000);
  // To the end of next year: a film's poster and trailer are looked for before it opens.
  const soon = new Date(Date.UTC(new Date().getUTCFullYear() + 1, 11, 31));
  const gaps = {
    OR: [{ image: null }, { trailerKey: null, trailerFile: null }, { runtime: null }, { originalLanguage: null }],
  };
  // Newest released (or about to be) first — that is what the listing shows
  // at the top — then the best-documented of everything else.
  const [fresh, known] = await Promise.all([
    prisma.movie.findMany({
      where: { ...gaps, releaseDate: { gte: recent, lte: soon }, wikidataSitelinks: { gte: 5 } },
      orderBy: [{ wikidataSitelinks: "desc" }],
      take: LIMIT * 6,
      select,
    }),
    prisma.movie.findMany({
      where: { ...gaps, wikidataSitelinks: { gte: 25 } },
      orderBy: [{ wikidataSitelinks: "desc" }],
      take: LIMIT * 6,
      select,
    }),
  ]);
  const seen = new Set<string>();
  return [...fresh, ...known]
    .filter((f) => {
      if (seen.has(f.id)) return false;
      seen.add(f.id);
      const at = state[f.slug];
      return !at || Date.parse(at) < cutoff;
    })
    .slice(0, LIMIT);
}

async function fillOne(film: Film): Promise<string[]> {
  const missing = missingOf(film);
  if (missing.length === 0) return ["nothing missing"];
  const year = film.releaseDate ? new Date(film.releaseDate).getUTCFullYear() : null;
  let answer: FillAnswer;
  try {
    answer = fillAnswerSchema.parse(
      extractJson(
        askModel(
          fillPrompt({ title: film.title, year, director: film.director, imdbId: film.imdbId, wikidataId: film.wikidataId, missing }),
          420_000,
          { search: true },
        ),
      ),
    );
  } catch (e) {
    return [`model: ${(e as Error).message.slice(0, 200)}`];
  }

  const notes: string[] = [];
  const data: Record<string, unknown> = {};
  const pages = new Map<string, string | null>();
  const page = async (u: string) => {
    if (!pages.has(u)) pages.set(u, await pageText(u));
    return pages.get(u) ?? null;
  };

  if (missing.includes("poster") && answer.poster) {
    const p = answer.poster;
    const text = await page(p.pageUrl);
    if (deniedHost(p.imageUrl) || deniedHost(p.pageUrl)) notes.push("poster: denied host");
    else if (!text) notes.push("poster: source page unreadable");
    else if (!pageNamesFilm(text, film.title, year)) notes.push("poster: page does not name the film+year");
    else {
      try {
        const processed = await processImage(await fetchRemoteImage(p.imageUrl), { fullWidth: 780 });
        if (!posterShaped(processed.width, processed.height)) {
          notes.push(`poster: not poster-shaped ${processed.width}x${processed.height}`);
        } else if (!DRY) {
          data.image = await putPublicObject(buildKey("films", processed.ext), processed.full.data, processed.contentType);
          data.imageCredit = `© ${p.rightsHolder?.trim() || "the film's rights holders"}`;
          data.imageLicense = "Poster shown for identification";
          data.imageLicenseUrl = null;
          data.imageSourceUrl = p.pageUrl;
          notes.push("poster ✓");
        } else notes.push("poster ✓ (dry)");
      } catch (e) {
        notes.push(`poster: ${(e as Error).message.slice(0, 80)}`);
      }
    }
  }

  if (missing.includes("trailer") && answer.trailer) {
    const id = youtubeVideoId(answer.trailer.youtubeUrl);
    const title = id ? await youtubeTitle(id) : null;
    if (!id) notes.push("trailer: not a YouTube URL");
    else if (!title) notes.push("trailer: video unavailable");
    else if (!trailerTitleOk(title, film.title)) notes.push(`trailer: title "${title.slice(0, 60)}" not an official trailer`);
    else {
      data.trailerKey = id;
      notes.push("trailer ✓");
    }
  }

  if (missing.includes("runtime") && answer.runtime) {
    const text = await page(answer.runtime.pageUrl);
    if (text && pageNamesFilm(text, film.title, year) && pageStatesRuntime(text, answer.runtime.minutes)) {
      data.runtime = answer.runtime.minutes;
      notes.push(`runtime ${answer.runtime.minutes} ✓`);
    } else notes.push("runtime: not stated on a page naming the film");
  }

  if (missing.includes("language") && answer.language) {
    const text = await page(answer.language.pageUrl);
    if (text && pageNamesFilm(text, film.title, year) && languageOk(answer.language.value, text)) {
      data.originalLanguage = answer.language.value;
      notes.push(`language ${answer.language.value} ✓`);
    } else notes.push("language: not stated on a page naming the film");
  }

  if (!DRY && Object.keys(data).length > 0) {
    // Fill-only, re-checked at write time: another pass may have filled a
    // column while the model was searching.
    const now = await prisma.movie.findUniqueOrThrow({ where: { id: film.id }, select });
    if (now.image) for (const k of ["image", "imageCredit", "imageLicense", "imageLicenseUrl", "imageSourceUrl"]) delete data[k];
    if (now.trailerKey || now.trailerFile) delete data.trailerKey;
    if (now.runtime) delete data.runtime;
    if (now.originalLanguage) delete data.originalLanguage;
    if (Object.keys(data).length > 0) await prisma.movie.update({ where: { id: film.id }, data });
  }
  return notes.length ? notes : ["nothing found"];
}

async function main() {
  const state = readState();
  const films = await queue(state);
  log(`codex-fill · ${films.length} film(s)${DRY ? " (dry)" : ""}`);
  for (const film of films) {
    const notes = await fillOne(film);
    log(`  ${film.slug} · ${notes.join(" · ")}`);
    // A run where the model never answered says nothing about the film, so it
    // must not cost the film its next 30 days — the first cron run failed to
    // spawn codex and would otherwise have parked fifteen films for a month.
    const modelFailed = notes.length === 1 && notes[0].startsWith("model:");
    if (!DRY && !modelFailed) {
      state[film.slug] = new Date().toISOString();
      writeState(state);
    }
  }
}

main()
  .catch((e) => {
    log(`codex-fill · FAILED · ${(e as Error).message.slice(0, 400)}`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
