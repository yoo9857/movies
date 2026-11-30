// Vera Lindqvist's review lane: one film per run, reviewed from CinePixo's own
// credits arithmetic, checked by a second pass, published if it passes.
//
//   npm run vera-lane                    # next film in line, live if it passes
//   npm run vera-lane -- --film=heat-1995
//   npm run vera-lane -- --no-publish    # write it, hold at DRAFT
//   npm run vera-lane -- --dry           # print the fact sheet and the review, write nothing
//   npm run vera-lane -- --facts-only --film=heat-1995   # the fact sheet alone, no model call
//
// Cron: `ops/vera-lane/lane-vera.sh` (flock + nvm PATH, like the news lane).
// Models: CINEPIXO_MODELS, see `model-cli.ts`.
//
// **Why three a day, six hours apart.** AdSense refused the site for low-value
// content after the news lane had published ~200 rewritten news items in six
// weeks and then stopped. A burst is what reads as scaled content; a steady
// desk does not. Cron runs this once per slot (10:00, 16:00, 22:00 KST), and
// each piece carries an angle no other review has (`film-data-pack`).
//
// **What runs instead of a person reading it.** The lane cannot know whether a
// scene it describes is in the film. It can make that failure expensive:
//   · the facts box is written by us, never by the model;
//   · every number in the prose that the fact sheet does not state is put in
//     front of the checker by name;
//   · a second, independent model call fact-checks the draft against the sheet
//     and fails it for unconfirmable scenes, spoilers, invented memories, or
//     the pipeline showing; a failure buys one rewrite, a second failure holds
//     the review at DRAFT for a person;
//   · only films at least a year old and widely documented (Wikipedia in 40+
//     languages) are eligible, because those are the films a model has
//     actually read about — a 2026 release is unknowable and is never queued.
// Every generated draft is saved to ~/fill-logs/vera-lane/ before anything is
// written, so prose is never lost to a later failure.
import "../../../packages/db/prisma/env";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { prisma } from "@cinepixo/db";
import { allowedNumbers, atAGlance, buildDataPack, renderDataPack } from "@/lib/film-data-pack";
import { submitUrls } from "@/lib/indexnow";
import {
  checkerPrompt,
  checkSchema,
  extractJson,
  insertGlance,
  mechanicalIssues,
  reviewSlug,
  unmatchedNumbers,
  type VeraDraft,
  veraDraftSchema,
  writerPrompt,
} from "@/lib/vera-review";
import { askModel } from "./model-cli";

const arg = (name: string) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=").slice(1).join("=") ?? null;
const FILM = arg("film");
const DRY = process.argv.includes("--dry");
const FACTS_ONLY = process.argv.includes("--facts-only");
const NO_PUBLISH = process.argv.includes("--no-publish");
const MIN_SITELINKS = Number(arg("min-sitelinks") ?? 40);

const LOG_DIR = path.join(process.env.HOME ?? ".", "fill-logs");
const DRAFT_DIR = path.join(LOG_DIR, "vera-lane");
function log(line: string) {
  console.log(line);
  if (DRY || FACTS_ONLY) return;
  try {
    mkdirSync(LOG_DIR, { recursive: true });
    appendFileSync(path.join(LOG_DIR, "vera-lane.log"), `${new Date().toISOString()}  ${line}\n`);
  } catch {
    /* the console line is enough */
  }
}

async function nextFilm(): Promise<string | null> {
  if (FILM) return FILM;
  const yearAgo = new Date(Date.now() - 365 * 86_400_000);
  const film = await prisma.movie.findFirst({
    where: {
      overview: { not: null },
      runtime: { not: null },
      releaseDate: { lte: yearAgo },
      wikidataSitelinks: { gte: MIN_SITELINKS },
      reviews: { none: {} },
      crew: { some: { job: "Director", personId: { not: null } } },
    },
    orderBy: [{ wikidataSitelinks: "desc" }, { releaseDate: "desc" }],
    select: { slug: true },
  });
  return film?.slug ?? null;
}

function write(prompt: string): VeraDraft {
  return veraDraftSchema.parse(extractJson(askModel(prompt)));
}

async function main() {
  const slug = await nextFilm();
  if (!slug) {
    log("vera · no eligible film left — nothing to do");
    return;
  }
  const pack = await buildDataPack(slug);
  if (!pack) throw new Error(`no film with slug ${slug}`);
  const factSheet = renderDataPack(pack);
  const film = await prisma.movie.findUniqueOrThrow({
    where: { slug },
    select: { overview: true, _count: { select: { reviews: true } } },
  });
  if (FACTS_ONLY) {
    console.log(factSheet);
    console.log(`\n${atAGlance(pack)}`);
    return;
  }
  if (film._count.reviews > 0 && FILM) {
    throw new Error(`${slug} already has a review; the lane writes one voice per film`);
  }

  const vera = await prisma.user.findUniqueOrThrow({ where: { username: "vera_lindqvist" }, select: { id: true } });
  const recentTitles = (
    await prisma.review.findMany({ orderBy: { createdAt: "desc" }, take: 40, select: { title: true } })
  ).map((r) => r.title);
  const allowed = allowedNumbers(pack);
  const base = {
    title: pack.film.title,
    year: pack.film.year,
    synopsis: film.overview,
    factSheet,
    recentTitles,
  };

  log(`vera · start · ${slug}`);
  let draft: VeraDraft | null = null;
  let problems: string[] = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    draft = write(writerPrompt({ ...base, rewrite: attempt > 0 ? problems : undefined }));
    problems = mechanicalIssues(draft, recentTitles);
    if (problems.length === 0) {
      const check = checkSchema.parse(
        extractJson(
          askModel(
            checkerPrompt({
              title: pack.film.title,
              year: pack.film.year,
              factSheet,
              draft,
              unmatchedNumbers: unmatchedNumbers(draft.content, allowed),
            }),
          ),
        ),
      );
      problems = check.pass ? [] : check.problems.length ? check.problems : ["checker failed it without a reason"];
    }
    log(`vera · attempt ${attempt + 1} · ${problems.length === 0 ? "passed" : `${problems.length} problem(s): ${problems.join(" | ").slice(0, 400)}`}`);
    if (problems.length === 0) break;
  }
  if (!draft) return;

  const content = insertGlance(draft.content, atAGlance(pack));
  const passed = problems.length === 0;

  if (!DRY) {
    mkdirSync(DRAFT_DIR, { recursive: true });
    writeFileSync(
      path.join(DRAFT_DIR, `${new Date().toISOString().slice(0, 10)}-${slug}.json`),
      JSON.stringify({ film: slug, factSheet, problems, ...draft, content }, null, 2),
    );
  }
  if (DRY) {
    console.log(`\n${factSheet}\n\n# ${draft.title}  ★${draft.rating}\n${draft.verdict}\n\n${content}\n`);
    console.log(passed ? "DRY · would publish" : `DRY · would hold: ${problems.join(" | ")}`);
    return;
  }

  let reviewSlugValue = reviewSlug(draft.title) || `review-${slug}`;
  if (await prisma.review.findUnique({ where: { slug: reviewSlugValue }, select: { id: true } })) {
    reviewSlugValue = `${reviewSlugValue}-${slug.slice(-4)}`;
  }
  const live = passed && !NO_PUBLISH;
  await prisma.review.create({
    data: {
      slug: reviewSlugValue,
      title: draft.title,
      verdict: draft.verdict,
      excerpt: draft.excerpt,
      content,
      rating: draft.rating,
      status: live ? "PUBLISHED" : "DRAFT",
      publishedAt: live ? new Date() : null,
      spoilers: "NONE",
      authorId: vera.id,
      movieId: pack.film.id,
    },
  });

  if (!live) {
    log(`vera · HELD · /reviews/${reviewSlugValue} · ${passed ? "--no-publish" : problems.join(" | ").slice(0, 400)}`);
    return;
  }
  log(`vera · LIVE · /reviews/${reviewSlugValue} · ${pack.film.title} · ★${draft.rating}`);
  const site = process.env.NEXT_PUBLIC_SITE_URL;
  if (site) {
    const { detail } = await submitUrls(
      [`/reviews/${reviewSlugValue}`, `/movies/${slug}`, "/reviews"].map((p) => new URL(p, site).href),
      site,
    );
    log(`vera · IndexNow · ${detail}`);
  }
}

main()
  .catch((e) => {
    log(`vera · FAILED · ${(e as Error).message.slice(0, 600)}`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
