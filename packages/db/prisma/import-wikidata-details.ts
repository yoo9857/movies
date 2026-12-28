// The rest of a film page: synopsis, language, companies, rating, trailer, series.
//
//   npm run db:import-wikidata-details -- --limit=2000              # synopsis + facts
//   npm run db:import-wikidata-details -- --since=2026-01-01        # new releases only
//   npm run db:import-wikidata-details -- --facts-only --limit=50000  # facts only, fast
//
// The bulk import filled identity and the credit pass filled the cast. What was
// still missing is everything that makes a film page read like a page rather than
// a table — above all the synopsis, which the seeded films have from TMDB and the
// 115,000 imported ones had not at all.
//
// Two sources, one pass:
//
//  · **Wikidata**, for facts, batched by QID. Coverage, measured over the 188,486
//    films this library covers: original language 107,609, production company
//    35,096, official website 12,750, YouTube trailer 8,237, MPAA rating 5,694,
//    film series 2,518. Each fills a column that already existed and was empty.
//
//  · **Wikipedia's REST summary**, for the synopsis, one request per film. Every
//    film here has an article — three language editions was the bar they were
//    imported on — so this is the one field with effectively full coverage.
//
// The synopsis is CC BY-SA, so it does not arrive anonymously: the article URL and
// the licence are stored with it and rendered under it. A CHECK constraint refuses
// the licence without the source. `Movie.overview` on a TMDB row keeps saying
// TMDB; nothing here overwrites a synopsis that is already present.
import "./env";
import { prisma } from "../src/index";
import { SITE_AGENT } from "../../shared/src/index";

const SPARQL = "https://query.wikidata.org/sparql";
const WIKIPEDIA = "https://en.wikipedia.org/api/rest_v1/page/summary";
/** What Wikipedia's own footer says its text is under. */
const WIKI_LICENSE = "CC BY-SA 4.0";

function arg(name: string, fallback: number): number {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  const value = hit ? Number(hit.split("=")[1]) : NaN;
  return Number.isFinite(value) ? value : fallback;
}

const LIMIT = arg("limit", 1000);
/**
 * Only films released on or after this day. The queue is ordered by how many
 * Wikipedias wrote about a film, so a new release with three articles waits
 * behind tens of thousands of older ones and is never reached by a small run.
 */
const SINCE = process.argv.find((a) => a.startsWith("--since="))?.slice("--since=".length) ?? null;
if (SINCE && !/^\d{4}-\d{2}-\d{2}$/.test(SINCE)) throw new Error("--since wants YYYY-MM-DD");
const BATCH = Math.min(arg("batch", 60), 150);
/** Milliseconds between Wikipedia summaries. Their API is generous; be polite. */
const PACE = arg("pace", 250);
const DRY = process.argv.includes("--dry");
/**
 * Facts only, and pick the films by what facts they are missing.
 *
 * The default pass selects films with no synopsis, which was right for the field
 * it exists for and wrong for everything else: the 5,883 films that had already
 * received a synopsis were then excluded from ever getting a language, a rating or
 * a production company. This mode asks the other question — "who has no facts?" —
 * and skips Wikipedia entirely, so it moves at the speed of one query per sixty
 * films rather than one request per film.
 */
const FACTS_ONLY = process.argv.includes("--facts-only");

type Binding = Record<string, { value: string } | undefined>;

/**
 * Facts, one query per batch.
 *
 * Labels are joined explicitly, with a language FILTER, and **not** taken from
 * `SERVICE wikibase:label`. The service does not bind `?xLabel` for a variable
 * that only appears inside an aggregate, so the first version of this query —
 * `SAMPLE(?languageLabel)` with the service at the bottom — returned an empty
 * column for every film and filled nothing: 0 languages where 107,609 exist. It
 * looked like a coverage problem and was a SPARQL one. Verified both ways against
 * three films before rewriting.
 *
 * `wdt:P1651` is a YouTube video id — usually the trailer, which is what the
 * player on the page expects. `P1657` is the MPAA rating as an item, so its label
 * ("R", "PG-13") is what gets stored, matching what the TMDB rows carry.
 *
 * Languages are concatenated rather than sampled: P364 often has several, and
 * SAMPLE picked "Italian" for The Godfather. Listing what the film is actually in
 * beats asserting one of them at random.
 */
function factsQuery(qids: string[]): string {
  const values = qids.map((q) => `wd:${q}`).join(" ");
  return `
SELECT ?film
       (GROUP_CONCAT(DISTINCT ?languageName; separator="; ") AS ?languages)
       (SAMPLE(?ratingName) AS ?rating)
       (SAMPLE(?seriesName) AS ?series)
       (SAMPLE(?site) AS ?website)
       (SAMPLE(?youtube) AS ?trailer)
       (GROUP_CONCAT(DISTINCT ?companyName; separator="; ") AS ?companies)
WHERE {
  VALUES ?film { ${values} }
  OPTIONAL { ?film wdt:P364 ?language . ?language rdfs:label ?languageName . FILTER(LANG(?languageName) = "en") }
  OPTIONAL { ?film wdt:P1657 ?ratingItem . ?ratingItem rdfs:label ?ratingName . FILTER(LANG(?ratingName) = "en") }
  OPTIONAL { ?film wdt:P179 ?seriesItem . ?seriesItem rdfs:label ?seriesName . FILTER(LANG(?seriesName) = "en") }
  OPTIONAL { ?film wdt:P856 ?site }
  OPTIONAL { ?film wdt:P1651 ?youtube }
  OPTIONAL { ?film wdt:P272 ?company . ?company rdfs:label ?companyName . FILTER(LANG(?companyName) = "en") }
}
GROUP BY ?film
`;
}

async function ask(query: string, attempt = 1): Promise<Binding[]> {
  const res = await fetch(SPARQL, {
    method: "POST",
    headers: {
      Accept: "application/sparql-results+json",
      "Content-Type": "application/x-www-form-urlencoded",
      "User-Agent": SITE_AGENT,
    },
    body: new URLSearchParams({ query }),
    signal: AbortSignal.timeout(180_000),
  });
  if (!res.ok) {
    if ((res.status === 429 || res.status >= 500) && attempt <= 3) {
      await new Promise((r) => setTimeout(r, attempt * 15_000));
      return ask(query, attempt + 1);
    }
    throw new Error(`Wikidata HTTP ${res.status}`);
  }
  const json = (await res.json()) as { results: { bindings: Binding[] } };
  return json.results.bindings;
}

interface Summary {
  extract: string | null;
  pageUrl: string | null;
}

/** The article's opening, and the article's URL to credit it with. */
async function summary(articleUrl: string): Promise<Summary | null> {
  let title: string;
  try {
    const path = new URL(articleUrl).pathname;
    if (!path.startsWith("/wiki/")) return null;
    title = path.slice("/wiki/".length);
  } catch {
    return null;
  }

  // One slow response must not end the pass. This ran to batch 448 — 26,880
  // films, six hours — and then a single `AbortSignal.timeout` rejection
  // unwound through `main()` and killed it, losing the queue position along
  // with the poster lane that drinks from what this one discovers. A film
  // whose article did not answer is a film without a synopsis, nothing more.
  let res: Response;
  try {
    res = await fetch(`${WIKIPEDIA}/${title}`, {
      headers: { "User-Agent": SITE_AGENT, Accept: "application/json" },
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    return null;
  }
  if (!res.ok) return null;

  let json: { extract?: string; content_urls?: { desktop?: { page?: string } } };
  try {
    json = await res.json();
  } catch {
    return null;
  }
  const extract = json.extract?.trim();
  return {
    // Long enough to be a synopsis, short enough to stay an extract rather than
    // a republication of the article.
    extract: extract ? extract.slice(0, 1200) : null,
    pageUrl: json.content_urls?.desktop?.page ?? articleUrl,
  };
}

/** An unlabelled item's label is its Q-id; that is not a value. */
const labelled = (v: string | undefined) => (v && !/^Q[1-9][0-9]*$/.test(v) ? v : null);

/** YouTube ids are 11 characters of a known alphabet; anything else is not one. */
const youtubeKey = (v: string | undefined) =>
  v && /^[A-Za-z0-9_-]{11}$/.test(v) ? v : null;

async function main() {
  console.log(`Wikidata + Wikipedia → film details: up to ${LIMIT}${DRY ? " (dry run)" : ""}`);

  // Most-documented first, and only rows still missing the synopsis — the field
  // this pass exists for. Nothing already filled is touched.
  const films = FACTS_ONLY
    ? await prisma.$queryRaw<
        { id: string; wikidataId: string; title: string; wikipediaUrl: string | null }[]
      >`
        SELECT id, "wikidataId", title, "wikipediaUrl"
        FROM "Movie"
        WHERE "wikidataId" IS NOT NULL
          AND "originalLanguage" IS NULL
          AND (${SINCE}::date IS NULL OR "releaseDate" >= ${SINCE}::date)
        ORDER BY "wikidataSitelinks" DESC NULLS LAST, "releaseDate" DESC NULLS LAST
        LIMIT ${LIMIT}
      `
    : await prisma.$queryRaw<
        { id: string; wikidataId: string; title: string; wikipediaUrl: string | null }[]
      >`
        SELECT id, "wikidataId", title, "wikipediaUrl"
        FROM "Movie"
        WHERE "wikidataId" IS NOT NULL
          AND overview IS NULL
          AND (${SINCE}::date IS NULL OR "releaseDate" >= ${SINCE}::date)
        ORDER BY "wikidataSitelinks" DESC NULLS LAST, "releaseDate" DESC NULLS LAST
        LIMIT ${LIMIT}
      `;

  if (films.length === 0) {
    console.log("Every film with a QID already has a synopsis. Nothing to do.");
    return;
  }
  console.log(`${films.length} films to fill. First: ${films[0].title}\n`);

  let synopses = 0;
  let facts = 0;
  let noArticle = 0;
  const skipped: string[] = [];

  for (let i = 0; i < films.length; i += BATCH) {
    const batch = films.slice(i, i + BATCH);
    const byQid = new Map(batch.map((f) => [f.wikidataId, f]));

    // ── Facts, one query for the batch ──
    const factsFor = new Map<string, Binding>();
    try {
      for (const b of await ask(factsQuery(batch.map((f) => f.wikidataId)))) {
        const qid = b.film?.value.split("/").pop();
        if (qid) factsFor.set(qid, b);
      }
    } catch (e) {
      console.warn(`!  batch ${i / BATCH + 1} facts: ${(e as Error).message}`);
    }

    // ── The article's address, one query for the batch ──
    // It used to be one per film, a thousand a week for the new releases alone,
    // nearly all of them to hear again that there is no English article yet.
    const articleFor = new Map<string, string>();
    const unlinked = FACTS_ONLY ? [] : batch.filter((f) => !f.wikipediaUrl);
    if (unlinked.length > 0) {
      try {
        const rows = await ask(`
SELECT ?film ?article WHERE {
  VALUES ?film { ${unlinked.map((f) => `wd:${f.wikidataId}`).join(" ")} }
  ?article schema:about ?film ; schema:isPartOf <https://en.wikipedia.org/> .
}`);
        for (const b of rows) articleFor.set(b.film!.value.split("/").pop()!, b.article!.value);
      } catch (e) {
        console.warn(`!  batch ${i / BATCH + 1} articles: ${(e as Error).message}`);
      }
    }

    // ── The article itself, per film ──
    for (const film of batch) {
      const articleUrl = film.wikipediaUrl ?? articleFor.get(film.wikidataId) ?? null;

      const b = factsFor.get(film.wikidataId);
      const companies = (b?.companies?.value ?? "")
        .split(";")
        .map((c) => c.trim())
        .filter((c) => c && !/^Q[1-9][0-9]*$/.test(c))
        .slice(0, 8)
        .map((name) => ({ name, logoPath: null }));

      const data: Record<string, unknown> = {};
      // Every language the film is in, up to three: "English, Italian".
      const language =
        (b?.languages?.value ?? "")
          .split(";")
          .map((l) => l.trim())
          .filter((l) => l && !/^Q[1-9][0-9]*$/.test(l))
          .slice(0, 3)
          .join(", ") || null;
      const rating = labelled(b?.rating?.value);
      const series = labelled(b?.series?.value);
      const website = b?.website?.value;
      const trailer = youtubeKey(b?.trailer?.value);
      if (language) data.originalLanguage = language;
      if (rating) data.certification = rating;
      if (series) data.collectionName = series;
      if (website?.startsWith("http")) data.homepage = website.slice(0, 500);
      if (trailer) data.trailerKey = trailer;
      if (companies.length > 0) data.companies = companies;
      if (articleUrl) data.wikipediaUrl = articleUrl;

      if (articleUrl && !FACTS_ONLY) {
        const s = await summary(articleUrl);
        if (s?.extract) {
          data.overview = s.extract;
          // The licence's terms, stored with the text they apply to.
          data.overviewSourceUrl = s.pageUrl;
          data.overviewLicense = WIKI_LICENSE;
        }
        await new Promise((r) => setTimeout(r, PACE));
      } else if (!articleUrl) {
        noArticle += 1;
      }

      if (Object.keys(data).length === 0) continue;
      if (DRY) {
        if (data.overview) synopses += 1;
        facts += 1;
        continue;
      }

      try {
        await prisma.movie.update({ where: { id: film.id }, data });
        if (data.overview) synopses += 1;
        facts += 1;
      } catch (e) {
        skipped.push(`${film.title}: ${(e as Error).message.split("\n").pop()}`);
      }
    }

    console.log(
      `batch ${String(i / BATCH + 1).padStart(3)}: ${synopses} synopses · ${facts} rows filled so far`,
    );
  }

  console.log(
    `\nSynopses ${synopses.toLocaleString("en-US")} · rows touched ${facts.toLocaleString("en-US")} · no article for ${noArticle}`,
  );
  if (skipped.length > 0) {
    console.warn(`${skipped.length} refused:`);
    for (const line of skipped.slice(0, 15)) console.warn(`  ${line}`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
