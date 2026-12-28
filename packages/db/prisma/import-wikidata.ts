// Fill the library from Wikidata. No API key, and every fact traceable to a QID.
//
//   npm run db:import-wikidata                    # 1900–this year, ≥3 sitelinks
//   npm run db:import-wikidata -- --min-sitelinks=10 --from=1970 --to=1979
//   npm run db:import-wikidata -- --new-releases  # this year and next, nothing left out
//   npm run db:import-wikidata -- --dry           # fetch and report, write nothing
//
// Why Wikidata and not TMDB: TMDB needs a credential this project does not have,
// and its terms make its images the thing you may not keep. Wikidata answers
// without a key, carries an IMDb id and a director for ~306,000 films, and gives
// every row a citable identity. What it does not carry is a poster — film
// posters are non-free, so those rows arrive without artwork, and a later pass
// with a TMDB key can fill them in for whichever slice earns the attention.
//
// The work is chunked by release year because the query service has a hard 60s
// limit and "every film ever" is far past it. Each year is independent, so an
// interrupted run resumes by simply running again: rows are keyed on the QID and
// existing ones are left untouched.
import "./env";
import { movieSlug, SITE_AGENT } from "../../shared/src/index";
import { prisma } from "../src/index";
import { linkCreditsToPeople } from "../src/people-link";
import { genresOf, isPornographic } from "./film-genres";
import { filmTitle, latinTitle, readable } from "./film-title";
import { type Name, listedFilms, sameFilm } from "./listed-films";
import { type Binding, askQleverJson } from "./qlever";
import romanised from "./romanised-titles.json";
import { type Filing, articleDates, filedUnder, isFiled, isoDate, isPlaceholder, julianAsTyped, releaseDay } from "./upcoming";

const ENDPOINT = "https://query.wikidata.org/sparql";
// Wikidata asks for a descriptive agent with a way to make contact. The site is
// that way; nobody's own address belongs in a request header.

function arg(name: string, fallback: number): number {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  const value = hit ? Number(hit.split("=")[1]) : NaN;
  return Number.isFinite(value) ? value : fallback;
}

/**
 * This year and next, with the bar lowered to "it exists".
 *
 * A new film is recorded piecemeal: one Wikipedia, then a director, then an
 * IMDb id, and its type stays "film project" until somebody remembers to change
 * it. The rules that keep a century of back catalogue clean therefore drop
 * exactly the films people are searching for this week. Here one edition is
 * enough, neither an IMDb id nor a director is required, and a project counts
 * once it has a real release day or a Wikipedia files it under the year (see
 * `schedule`). What arrives half empty is completed by later runs
 * (`completeKnown`), and a date that moves is followed (`refreshDates`).
 */
const NEW_RELEASES = process.argv.includes("--new-releases");
const THIS_YEAR = new Date().getUTCFullYear();
const MIN_SITELINKS = arg("min-sitelinks", 3);
const FROM = arg("from", NEW_RELEASES ? THIS_YEAR : 1900);
const TO = arg("to", NEW_RELEASES ? THIS_YEAR + 1 : THIS_YEAR);
if (NEW_RELEASES && FROM < THIS_YEAR - 1) throw new Error("--new-releases is for last year onwards");
const DRY = process.argv.includes("--dry");
/**
 * Fill in `wikidataSitelinks` for films already imported, and nothing else.
 *
 * The column arrived after the first bulk run had started, so tens of thousands
 * of rows have none — and it is the ordering key every backfill uses, so those
 * rows would sort last forever. This mode asks each year for nothing but ids and
 * sitelink counts, which is a fraction of the work of a full year fetch.
 */
const SITELINKS_ONLY = process.argv.includes("--sitelinks-only");

/**
 * One year of films.
 *
 * `wikibase:sitelinks` is the notability bar: the number of Wikipedia editions
 * that wrote an article. It is a far better filter than popularity for this
 * site's purposes — it favours films people in several languages bothered to
 * document over films that trended once.
 *
 * Labels are joined explicitly rather than through wikibase:label, which cannot
 * be combined with GROUP_CONCAT. Aggregating here rather than per film keeps the
 * whole year to one request.
 */
/**
 * What counts as a film here.
 *
 * `wdt:P31 wd:Q11424` alone — which this asked for until Toy Story 5 turned out
 * to be missing along with Shrek, Up, Finding Nemo and every other Pixar
 * picture — takes only items typed *exactly* "film". Wikidata types animation
 * as "animated film" or "anime film" instead, so 13,483 films sat outside a
 * library of 115,834 and the omission was invisible because nothing errored.
 *
 * The fix is a list and not `P31/P279*`. Traversing subclasses does find the
 * animation, but it also drags in 3,611 television films, 244 unmade "film
 * projects", 215 miniseries and 97 television episodes, none of which is a film
 * this site should hold. Widening by name keeps the decision legible: each id
 * here is a thing a critic would call a film.
 */
const FILM_TYPES = [
  "wd:Q11424", // film
  "wd:Q202866", // animated film
  "wd:Q29168811", // animated feature film
  "wd:Q20650540", // anime film
  "wd:Q226730", // silent film
].join(" ");

/**
 * A year as a date range, not `YEAR(?d) = n`.
 *
 * `YEAR()` has to be computed for every release date of every film before it
 * can be compared, so the query service cannot use its date index; by
 * 2026-11-30 that pushed the 2025 and 2026 chunks past the 60-second limit on
 * every retry (504/502 four times running). A range over the typed literal is
 * the same set of films and is answerable from the index.
 */
function yearRange(v: string, year: number): string {
  return `FILTER(${v} >= "${year}-01-01T00:00:00Z"^^xsd:dateTime && ${v} < "${year + 1}-01-01T00:00:00Z"^^xsd:dateTime)`;
}

/** Wikidata's "film project" and "animated film project": announced, and possibly never made. */
const FILM_PROJECTS = ["Q18011172", "Q138796945"];
/** What a new film may be typed as. "Musical film" is where a new one can sit for months. */
const NEW_TYPES = [...FILM_TYPES.split(" "), ...FILM_PROJECTS.map((q) => `wd:${q}`), "wd:Q842256"];

/**
 * Names are read in English, then in "mul".
 *
 * Wikidata has been moving labels that are the same in every language out of
 * "en" and into "mul" ("default for all languages"). A filter on "en" alone
 * then sees no title at all and the film silently drops out: Toy Story 5, The
 * Odyssey, Hamnet, Shrek 5 and Clayface were all in that state on 2026-12-25.
 */
function query(year: number): string {
  return `
SELECT ?film ?sitelinks
       (SAMPLE(?titleEn) AS ?title)
       (SAMPLE(?titleMul) AS ?titleAny)
       (SAMPLE(?imdbId) AS ?imdb)
       (MIN(?date) AS ?first)
       (SAMPLE(?runtimeValue) AS ?runtime)
       (GROUP_CONCAT(DISTINCT STR(?filmType); separator="; ") AS ?types)
       (GROUP_CONCAT(DISTINCT COALESCE(?directorEn, ?directorMul); separator="; ") AS ?directors)
       (GROUP_CONCAT(DISTINCT ?countryName;  separator="; ") AS ?countries)
       (GROUP_CONCAT(DISTINCT ?genreName;    separator="; ") AS ?genres)
       (SAMPLE(?originalTitle) AS ?original)
WHERE {
  VALUES ?filmType { ${FILM_TYPES} }
  ?film wdt:P31 ?filmType ;
        wikibase:sitelinks ?sitelinks .
  FILTER(?sitelinks >= ${MIN_SITELINKS})
  # The year selects which films this chunk covers; the date column stays
  # unfiltered so MIN() below is the film's own earliest release. Filtering the
  # aggregated variable itself gave "A Few Good Men" a 1994 release date,
  # because that was the earliest date the 1994 chunk was allowed to see.
  ?film wdt:P577 ?date .
  FILTER EXISTS { ?film wdt:P577 ?chunkDate . ${yearRange("?chunkDate", year)} }
  ?film wdt:P345 ?imdbId .
  ?film wdt:P57 ?director .
  OPTIONAL { ?director rdfs:label ?directorEn . FILTER(LANG(?directorEn) = "en") }
  OPTIONAL { ?director rdfs:label ?directorMul . FILTER(LANG(?directorMul) = "mul") }
  OPTIONAL { ?film rdfs:label ?titleEn . FILTER(LANG(?titleEn) = "en") }
  OPTIONAL { ?film rdfs:label ?titleMul . FILTER(LANG(?titleMul) = "mul") }
  OPTIONAL { ?film wdt:P2047 ?runtimeValue }
  OPTIONAL { ?film wdt:P1476 ?originalTitle }
  OPTIONAL { ?film wdt:P495 ?country . ?country rdfs:label ?countryName . FILTER(LANG(?countryName) = "en") }
  OPTIONAL { ?film wdt:P136 ?genre . ?genre rdfs:label ?genreName . FILTER(LANG(?genreName) = "en") }
}
GROUP BY ?film ?sitelinks
`;
}

/** The films dated to a year, or the ones named: how a new release is selected. */
const datedTo = (year: number) =>
  `{ SELECT DISTINCT ?film WHERE {
    ?film wdt:P577 ?day . ${yearRange("?day", year)}
    ?film wdt:P31 ?type . VALUES ?type { ${NEW_TYPES.join(" ")} }
  } }`;
const named = (qids: string[]) => `VALUES ?film { ${qids.map((q) => `wd:${q}`).join(" ")} }`;

/**
 * Everything the importer reads about some films, a fact to a row.
 *
 * The first version asked for one row per film, which made the engine multiply
 * eighty labels by the genres, the countries and the dates before it could group
 * them again. Here nothing is multiplied: the same films cost a fraction of the
 * query time QLever allows us in an hour. The answer has the shape `rowsFrom`
 * already reads.
 */
async function filmFacts(films: string): Promise<{ results: { bindings: Binding[] } }> {
  const fact = (key: string, pattern: string) => `{ ${films} ${pattern} BIND("${key}" AS ?k) }`;
  // One language to a filter: QLever keeps an index per language and uses it for
  // `=`, while `IN` reads every label on Wikidata.
  const labelOf = (property: string, lang: string) =>
    `?film wdt:${property} ?item . ?item rdfs:label ?v . FILTER(LANG(?v) = "${lang}")`;
  const { results } = await askQleverJson(`
SELECT ?film ?k ?v (LANG(?v) AS ?lang) ?item WHERE {
  ${[
    fact("sitelinks", "?film wikibase:sitelinks ?v ."),
    fact("types", "?film wdt:P31 ?v ."),
    fact("dates", "?film wdt:P577 ?v ."),
    fact("imdb", "?film wdt:P345 ?v ."),
    fact("runtime", "?film wdt:P2047 ?v ."),
    fact("original", "?film wdt:P1476 ?v ."),
    fact("labels", "?film rdfs:label ?v ."),
    fact("directors", labelOf("P57", "en")),
    fact("directors", labelOf("P57", "mul")),
    fact("countries", labelOf("P495", "en")),
    fact("genres", labelOf("P136", "en")),
  ].join("\n  UNION ")}
}`);
  const byFilm = new Map<string, Map<string, string[]>>();
  // A director with a name in both languages is one director.
  const directors = new Set<string>();
  const rows = results.bindings.sort((a, b) => (a.lang?.value ?? "").localeCompare(b.lang?.value ?? ""));
  for (const b of rows) {
    const [film, key, value] = [b.film!.value, b.k!.value, b.v?.value];
    if (!value) continue;
    const person = `${film} ${b.item?.value}`;
    if (key === "directors" && directors.has(person)) continue;
    if (key === "directors") directors.add(person);
    const facts = byFilm.get(film) ?? new Map<string, string[]>();
    byFilm.set(film, facts);
    const list = facts.get(key) ?? [];
    facts.set(key, list);
    const said = key === "labels" ? `${b.lang?.value}=${value}` : value;
    if (!list.includes(said)) list.push(said);
  }
  const bindings = [...byFilm].map(([film, facts]) => {
    const one = (key: string) => ({ value: facts.get(key)?.[0] ?? "" });
    const all = (key: string, by: string) => ({ value: (facts.get(key) ?? []).join(by) });
    const label = (lang: string) => facts.get("labels")?.find((l) => l.startsWith(`${lang}=`))?.slice(lang.length + 1);
    const optional = (value: string | undefined) => (value ? { value } : undefined);
    return {
      film: { value: film },
      sitelinks: one("sitelinks"),
      title: optional(label("en")),
      titleAny: optional(label("mul")),
      imdb: optional(facts.get("imdb")?.[0]),
      runtime: optional(facts.get("runtime")?.[0]),
      original: optional(facts.get("original")?.[0]),
      types: all("types", "; "),
      dates: all("dates", " "),
      labels: all("labels", "@@"),
      directors: all("directors", "; "),
      countries: all("countries", "; "),
      genres: all("genres", "; "),
    } satisfies Binding;
  });
  return { results: { bindings } };
}

/** Romanised by hand where Wikidata has no Latin title in any language: [title, original]. */
const ROMANISED = romanised as unknown as Record<string, [string, string]>;

interface Row {
  qid: string;
  title: string;
  originalTitle: string | null;
  imdbId: string | null;
  releaseDate: Date;
  /** Every release day Wikidata has, the calendar slip undone; new releases only. */
  days: string[];
  types: string[];
  runtime: number | null;
  directors: string[];
  countries: string[];
  genres: string[];
  sitelinks: number;
}

async function fetchYear(year: number, attempt = 1): Promise<Row[]> {
  if (NEW_RELEASES) return fetchNewReleases(year);

  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      Accept: "application/sparql-results+json",
      "Content-Type": "application/x-www-form-urlencoded",
      "User-Agent": SITE_AGENT,
    },
    body: new URLSearchParams({ query: query(year) }),
    signal: AbortSignal.timeout(180_000),
  });

  if (!res.ok) {
    // 429 and 503 are the service asking for patience, not a failure. Three
    // tries with a widening pause, then give up on this year and keep going —
    // one missing year is better than an aborted run.
    if ((res.status === 429 || res.status >= 500) && attempt <= 3) {
      const wait = attempt * 20_000;
      console.warn(`   ${year}: HTTP ${res.status}, retrying in ${wait / 1000}s`);
      await new Promise((r) => setTimeout(r, wait));
      return fetchYear(year, attempt + 1);
    }
    if (res.status >= 500) {
      console.warn(`   ${year}: WDQS gave up (HTTP ${res.status}) — asking QLever`);
      return rowsFrom(await askQleverJson(query(year)));
    }
    throw new Error(`Wikidata HTTP ${res.status} for ${year}`);
  }

  return rowsFrom((await res.json()) as { results: { bindings: Binding[] } });
}

/** qid → the release days that reached us 13 days late (see `julianAsTyped`). */
const slipped = new Map<string, Set<string>>();
let filings = new Map<number, Map<string, Filing>>();
/** qid → the dates in the English article, for films that are ahead or have no day here. */
const written = new Map<string, string[]>();

/** Read the articles of films whose day is not known yet, each once. */
async function readArticles(articles: Iterable<[string, string | null | undefined]>) {
  const unread = new Map([...articles].filter((a): a is [string, string] => !!a[1] && !written.has(a[0])));
  for (const qid of unread.keys()) written.set(qid, []);
  for (const [qid, days] of await articleDates(unread)) written.set(qid, days);
}
/** The article a Wikipedia category led to, whichever year it was filed under. */
const filedArticle = (qid: string) => [...filings.values()].map((f) => f.get(qid)?.article).find(Boolean);

/** What has to be known before any year is read: Wikipedia's filing, and the bad calendar. */
async function readSchedule() {
  const years = Array.from({ length: TO - FROM + 1 }, (_, i) => FROM + i);
  const [wiki, calendar] = await Promise.all([
    filedUnder(years),
    askQleverJson(
      `SELECT ?film ?day WHERE {
  ?value wikibase:timeCalendarModel wd:Q1985786 ; wikibase:timeValue ?day .
  FILTER(?day >= "${THIS_YEAR - 1}-01-01T00:00:00Z"^^xsd:dateTime)
  ?film p:P577/psv:P577 ?value .
}`,
    ),
  ]);
  filings = wiki.filings;
  const ahead = [...filings].filter(([year]) => year > THIS_YEAR).flatMap(([, films]) => [...films].map(([qid, f]) => [qid, f.article] as const));
  await readArticles(new Map<string, string | null>([...ahead, ...wiki.upcoming]));
  for (const b of calendar.results.bindings) {
    const qid = b.film!.value.split("/").pop()!;
    slipped.set(qid, (slipped.get(qid) ?? new Set()).add(b.day!.value.slice(0, 10)));
  }
}

/** "2027-02-04T00:00:00Z 2027-03-05T…" → days, with the calendar slip undone. */
const daysFrom = (qid: string, raw: string | undefined) =>
  [...(raw ?? "").matchAll(/(?:^| )(\d{4}-\d{2}-\d{2})/g)]
    .map(([, day]) => (slipped.get(qid)?.has(day) ? julianAsTyped(day) : day))
    .sort();

/**
 * The date a new film is stored under, or null when it should not come in.
 *
 * A project with nothing but a year has carried that year for as long as nobody
 * looked at it, so the year counts only when a Wikipedia files the film there.
 * A film with no article at all counts while it is ahead of us, when it has a
 * day and somebody's name on it: the article is usually written after.
 */
function schedule(r: Row, year: number): Date | null {
  const filing = filings.get(year)?.get(r.qid);
  const filed = !!filing && isFiled(filing);
  // English files it here, so an older date is what the project once promised.
  const days = filing?.editions.includes("en") ? r.days.filter((d) => d.startsWith(`${year}`)) : r.days;
  const article = written.get(r.qid) ?? [];
  const day = releaseDay(article, days);

  if (r.sitelinks === 0 && !(day && day >= isoDate(new Date()) && (r.imdbId || r.directors.length > 0))) return null;
  const project = r.types.length > 0 && r.types.every((t) => FILM_PROJECTS.some((q) => t.endsWith(`/${q}`)));
  if (!day && project && !filed) return null;

  const known = day ?? (article[0] ? `${article[0].slice(0, 4)}-01-01` : (days[0] ?? (filed ? `${year}-01-01` : null)));
  return known && Number(known.slice(0, 4)) <= TO ? new Date(`${known}T00:00:00Z`) : null;
}

/** Wikidata's films dated to the year, and the ones only a Wikipedia dates to it. */
async function fetchNewReleases(year: number): Promise<Row[]> {
  // QLever at once: WDQS has not answered a recent year inside its minute since November.
  const dated = rowsFrom(await filmFacts(datedTo(year)));
  const seen = new Set(dated.map((r) => r.qid));
  const undated = [...(filings.get(year) ?? [])].filter(([qid, f]) => isFiled(f) && !seen.has(qid)).map(([qid]) => qid);
  const rows = undated.length > 0 ? rowsFrom(await filmFacts(named(undated))) : [];
  // Asked by id, so the type is checked here. No type at all is a page too new to have one.
  const isFilm = (r: Row) => r.types.length === 0 || r.types.some((t) => NEW_TYPES.includes(`wd:${t.split("/").pop()}`));
  const all = [...dated, ...rows.filter(isFilm)];
  await readArticles(all.filter((r) => r.days.every(isPlaceholder)).map((r) => [r.qid, filedArticle(r.qid)]));
  return all.flatMap((r) => {
    const releaseDate = schedule(r, year);
    return releaseDate ? [{ ...r, releaseDate }] : [];
  });
}

/** Films with no name an English page can print, reported so they are not lost quietly. */
const untitled: string[] = [];

function rowsFrom(json: { results: { bindings: Binding[] } }): Row[] {
  // Keyed by QID: a film with two IMDb ids on Wikidata (it happens) comes back
  // as two otherwise identical rows, and grouping cannot collapse what it groups
  // by. First one wins.
  const byQid = new Map<string, Row>();

  for (const b of json.results.bindings) {
    const qid = b.film?.value.split("/").pop();
    // The earliest of the film's publication dates. Wikidata holds one per
    // country, which is why this is MIN() in the query and not a plain column:
    // grouping on the raw date returned Pulp Fiction three times.
    const iso = b.first?.value;
    if (!qid || !/^Q[1-9][0-9]*$/.test(qid) || (!iso && !NEW_RELEASES)) continue;
    if (isPornographic((b.genres?.value ?? "").split(";"))) continue;
    const title = b.title?.value ?? readable(b.titleAny?.value) ?? latinTitle(b.original?.value, b.labels?.value) ?? ROMANISED[qid]?.[0];
    if (!title) {
      untitled.push(qid);
      continue;
    }

    // A new release gets its date in `schedule`, from more than this one column.
    const date = new Date(iso ?? 0);
    if (Number.isNaN(date.getTime()) && !NEW_RELEASES) continue;

    const list = (raw: string | undefined) =>
      (raw ?? "")
        .split(";")
        .map((s) => s.trim())
        .filter(Boolean)
        // A film with fourteen listed anything is describing nothing; the page
        // shows a handful, so store a handful.
        .slice(0, 6);

    const genres = genresOf((b.genres?.value ?? "").split(";"), (b.types?.value ?? "").split("; "));

    // Minutes, and only if it is a plausible running time — Wikidata holds the
    // occasional 0 or 6000, and the Movie CHECK constraint rejects both.
    const minutes = b.runtime ? Math.round(Number(b.runtime.value)) : NaN;

    if (byQid.has(qid)) continue;
    byQid.set(qid, {
      qid,
      title: filmTitle(title).slice(0, 300),
      originalTitle: (b.original?.value ?? ROMANISED[qid]?.[1])?.slice(0, 300) ?? null,
      imdbId: b.imdb?.value ?? null,
      releaseDate: date,
      days: daysFrom(qid, b.dates?.value),
      types: (b.types?.value ?? "").split("; ").filter(Boolean),
      runtime: Number.isFinite(minutes) && minutes > 0 && minutes <= 1000 ? minutes : null,
      directors: list(b.directors?.value),
      countries: list(b.countries?.value),
      genres,
      sitelinks: Number(b.sitelinks?.value ?? 0),
    });
  }

  return [...byQid.values()];
}

/**
 * Slugs are minted in memory against every slug already taken.
 *
 * The alternative — one findUnique per film to test for a collision — is a
 * round trip per row, and there are six figures of rows. Titles collide often
 * enough that the suffix path is not an edge case: there are four films called
 * "The Mummy" and a dozen called "Home".
 */
function slugMinter(taken: Set<string>) {
  return (title: string, releaseDate: Date): string => {
    const base = movieSlug(title, releaseDate);
    if (!taken.has(base)) {
      taken.add(base);
      return base;
    }
    for (let n = 2; ; n++) {
      const candidate = `${base}-${n}`;
      if (!taken.has(candidate)) {
        taken.add(candidate);
        return candidate;
      }
    }
  };
}

/** ids and sitelink counts only — the cheap query behind `--sitelinks-only`. */
function sitelinksQuery(year: number): string {
  return `
SELECT ?film ?sitelinks WHERE {
  VALUES ?filmType { ${FILM_TYPES} }
  ?film wdt:P31 ?filmType ; wdt:P345 ?imdb ; wdt:P57 ?director ; wikibase:sitelinks ?sitelinks .
  FILTER(?sitelinks >= ${MIN_SITELINKS})
  FILTER EXISTS { ?film wdt:P577 ?chunkDate . ${yearRange("?chunkDate", year)} }
}
`;
}

async function backfillSitelinks() {
  console.log(`Filling wikidataSitelinks for ${FROM}–${TO} (≥${MIN_SITELINKS})`);
  let updated = 0;

  for (let year = FROM; year <= TO; year++) {
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: {
        Accept: "application/sparql-results+json",
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": SITE_AGENT,
      },
      body: new URLSearchParams({ query: sitelinksQuery(year) }),
      signal: AbortSignal.timeout(180_000),
    });
    if (!res.ok) {
      console.warn(`!  ${year}: HTTP ${res.status}`);
      continue;
    }

    const json = (await res.json()) as { results: { bindings: Binding[] } };
    const pairs = json.results.bindings.flatMap((b) => {
      const qid = b.film?.value.split("/").pop();
      const n = Number(b.sitelinks?.value ?? NaN);
      return qid && /^Q[1-9][0-9]*$/.test(qid) && Number.isFinite(n) ? [[qid, n] as const] : [];
    });

    // One UPDATE per year rather than per film: a VALUES list joined against the
    // table. Only rows that are still null are touched, so a rerun is free.
    for (let i = 0; i < pairs.length; i += 1000) {
      const chunk = pairs.slice(i, i + 1000);
      if (chunk.length === 0) continue;
      const values = chunk.map(([qid, n]) => `('${qid}',${n})`).join(",");
      const count = await prisma.$executeRawUnsafe(
        `UPDATE "Movie" m SET "wikidataSitelinks" = v.n
           FROM (VALUES ${values}) AS v(qid, n)
          WHERE m."wikidataId" = v.qid AND m."wikidataSitelinks" IS NULL`,
      );
      updated += count;
    }

    console.log(`${year}: ${String(pairs.length).padStart(5)} on Wikidata · ${updated} filled so far`);
    await new Promise((r) => setTimeout(r, 300));
  }

  console.log(`\nFilled ${updated.toLocaleString("en-US")} rows.`);
}

/**
 * Fill what a film was missing when it first arrived: director, IMDb id,
 * runtime, genres, countries. Fill-only; the date is `refreshDates`'s.
 */
async function completeKnown(rows: Row[]): Promise<number> {
  const held = await prisma.movie.findMany({
    where: { wikidataId: { in: rows.map((r) => r.qid) } },
    select: { id: true, wikidataId: true, imdbId: true, director: true, runtime: true, genres: true, countries: true },
  });
  const byQid = new Map(rows.map((r) => [r.qid, r]));
  let changed = 0;
  for (const m of held) {
    const r = byQid.get(m.wikidataId!);
    if (!r) continue;
    const data = {
      ...(!m.director && r.directors.length > 0 ? { director: r.directors.join(", ") } : {}),
      ...(!m.imdbId && r.imdbId ? { imdbId: r.imdbId } : {}),
      ...(!m.runtime && r.runtime ? { runtime: r.runtime } : {}),
      ...(m.genres.length === 0 && r.genres.length > 0 ? { genres: r.genres } : {}),
      ...(m.countries.length === 0 && r.countries.length > 0 ? { countries: r.countries } : {}),
    };
    if (Object.keys(data).length === 0) continue;
    await prisma.movie.update({ where: { id: m.id }, data });
    changed += 1;
  }
  return changed;
}

type Held = { id: string; title: string; originalTitle: string | null; director: string | null; releaseDate: Date | null };

/**
 * Give a film that came off a release list the Wikidata item it has since got.
 *
 * Its credits go with the change: the list named a director and the cast with
 * articles, and the credits pass, which reads all of them from the item, only
 * takes films that have none.
 */
async function claim(rows: Row[], unclaimed: Held[], knownQids: Set<string>) {
  for (const r of rows) {
    const at = unclaimed.findIndex(
      (m) =>
        sameFilm(
          { ...m, day: m.releaseDate && isoDate(m.releaseDate) },
          { title: r.title, originalTitle: r.originalTitle, director: r.directors.join(", ") || null, day: isoDate(r.releaseDate) },
        ) &&
        Math.abs((m.releaseDate?.getUTCFullYear() ?? 0) - r.releaseDate.getUTCFullYear()) <= 1,
    );
    if (at < 0) continue;
    const [m] = unclaimed.splice(at, 1);
    knownQids.add(r.qid);
    console.log(`   ${m.title} is ${r.qid}`);
    if (DRY) continue;
    await prisma.$transaction([
      prisma.movieCast.deleteMany({ where: { movieId: m.id } }),
      prisma.movieCrew.deleteMany({ where: { movieId: m.id } }),
      prisma.movie.update({ where: { id: m.id }, data: { wikidataId: r.qid, wikidataSitelinks: r.sitelinks, ...(r.imdbId ? { imdbId: r.imdbId } : {}) } }),
    ]);
  }
}

/** Next year's films that only a release list knows (see listed-films.ts). */
async function importListed(
  year: number,
  knownQids: Set<string>,
  arrived: { title: string; originalTitle: string | null; director: string | null }[],
  mint: (title: string, releaseDate: Date) => string,
) {
  const { films, items } = await listedFilms(year);
  const recent = await prisma.movie.findMany({
    where: { releaseDate: { gte: new Date(Date.UTC(year - 2, 6, 1)) } },
    select: { id: true, wikidataId: true, title: true, originalTitle: true, director: true, releaseDate: true },
  });
  const itemOf = (article: string | null) => (article ? items.get(article) : undefined);
  const byItem = new Map(recent.map((m) => [m.wikidataId, m]));
  const fresh: typeof films = [];
  let dated = 0;
  for (const f of films) {
    const listed = { title: f.title, originalTitle: f.originalTitle, director: f.directors.map((d) => d.name).join(", ") || null, day: f.day };
    const qid = itemOf(f.article);
    const held = byItem.get(qid ?? "") ?? recent.find((m) => sameFilm({ ...m, day: isoDate(m.releaseDate!) }, listed));
    if (held) {
      // The list is all there is to say when a film without an item opens. For the
      // others it only turns "2027" into a day: a list dates the opening at home,
      // and a film first shown at a festival in 2026 is a film of 2026.
      const now = isoDate(held.releaseDate!);
      const sameYear = f.day?.slice(0, 4) === now.slice(0, 4);
      if (f.day && f.day !== now && (!held.wikidataId || (isPlaceholder(now) && sameYear))) {
        dated += 1;
        console.log(`   ${held.title}: ${now} → ${f.day} (list)`);
        held.releaseDate = new Date(`${f.day}T00:00:00Z`);
        if (!DRY) await prisma.movie.update({ where: { id: held.id }, data: { releaseDate: held.releaseDate } });
      }
    } else if (!(qid && knownQids.has(qid)) && !arrived.some((a) => sameFilm(a, listed))) {
      fresh.push(f);
    }
  }

  // "Phil Lord and Christopher Miller" has an article, and is not a person.
  const linked = [...new Set(fresh.flatMap((f) => [...f.directors, ...f.cast]).map((n) => itemOf(n.article)).filter((q) => q !== undefined))];
  const people = new Set<string>();
  if (linked.length > 0) {
    const { results } = await askQleverJson(`SELECT ?film WHERE { ${named(linked)} ?film wdt:P31 wd:Q5 }`);
    for (const b of results.bindings) people.add(b.film!.value.split("/").pop()!);
  }
  /** Only people we can point to by id. A bare name could be anybody with that name. */
  const credits = (names: Name[]) =>
    names.flatMap((n) => {
      const qid = itemOf(n.article);
      return qid && people.has(qid) ? [{ name: n.name, wikidataPersonId: qid }] : [];
    });

  for (const f of fresh) {
    if (DRY) {
      console.log(`   + ${f.day ?? year}  ${f.title} · ${f.directors.map((d) => d.name).join(", ") || "—"} · ${f.countries.join(", ")} · ${credits(f.cast).length} cast`);
      continue;
    }
    const releaseDate = new Date(`${f.day ?? `${year}-01-01`}T00:00:00Z`);
    await prisma.$transaction(async (tx) => {
      const { id: movieId } = await tx.movie.create({
        data: {
          slug: mint(f.title, releaseDate),
          title: f.title,
          originalTitle: f.originalTitle,
          releaseDate,
          director: f.directors.map((d) => d.name).join(", ") || null,
          genres: f.genres,
          countries: f.countries,
          keywords: [],
          originalLanguage: f.language,
        },
      });
      await tx.movieCrew.createMany({ data: credits(f.directors).map((c) => ({ movieId, ...c, job: "Director", department: "Directing" })) });
      await tx.movieCast.createMany({ data: credits(f.cast).map((c, order) => ({ movieId, ...c, order })) });
      await linkCreditsToPeople(tx, movieId);
    });
  }
  console.log(`Release lists for ${year}: ${films.length} films · ${fresh.length} known nowhere else${DRY ? "" : ", inserted"} · ${dated} dates filled`);
}

/**
 * Follow the release dates that move. An upcoming film is postponed more often
 * than not, and a date stored in the spring was simply wrong by the winter:
 * Paranormal Activity said May for a film that opens in October.
 *
 * A film that is out keeps its day. The exceptions are a day that was 13 days
 * late from the start, and an article that puts every release still ahead of us:
 * that film never opened when we thought it did.
 */
async function refreshDates(): Promise<number> {
  const today = isoDate(new Date());
  const held = await prisma.movie.findMany({
    where: { wikidataId: { not: null }, releaseDate: { gte: new Date(Date.UTC(THIS_YEAR - 1, 6, 1)) } },
    select: { id: true, title: true, wikidataId: true, releaseDate: true },
  });
  const { results } = await askQleverJson(
    `SELECT ?film (GROUP_CONCAT(DISTINCT STR(?date); separator=" ") AS ?dates) WHERE {
  ${named(held.map((m) => m.wikidataId!))}
  ?film wdt:P577 ?date
} GROUP BY ?film`,
  );
  await readArticles(held.filter((m) => isPlaceholder(isoDate(m.releaseDate!))).map((m) => [m.wikidataId!, filedArticle(m.wikidataId!)]));
  const onWikidata = new Map(results.bindings.map((b) => [b.film!.value.split("/").pop()!, b.dates?.value]));

  let moved = 0;
  for (const m of held) {
    const qid = m.wikidataId!;
    const now = isoDate(m.releaseDate!);
    const article = written.get(qid) ?? [];
    const all = daysFrom(qid, onWikidata.get(qid));
    // "2026" and "March 2027" side by side are a premiere and a later country.
    const item = isPlaceholder(now) && all.includes(now) ? all.filter((d) => d.slice(0, 4) === now.slice(0, 4)) : all;
    const day = releaseDay(article, item);
    const year = article[0]?.slice(0, 4);
    const next = day ?? (year && year !== now.slice(0, 4) ? `${year}-01-01` : null);
    if (!next || next === now) continue;
    const isOut = now < today && !isPlaceholder(now);
    if (isOut && !slipped.get(qid)?.has(now) && !(article[0] && article[0] > today)) continue;
    console.log(`   ${m.title}: ${now} → ${next}`);
    moved += 1;
    if (!DRY) await prisma.movie.update({ where: { id: m.id }, data: { releaseDate: new Date(`${next}T00:00:00Z`) } });
  }
  return moved;
}

async function main() {
  if (SITELINKS_ONLY) return backfillSitelinks();

  console.log(
    `Wikidata → library: ${FROM}–${TO}, ${NEW_RELEASES ? "every release, dated by Wikidata or filed by a Wikipedia" : `films with an IMDb id, a director and ≥${MIN_SITELINKS} Wikipedia editions`}${DRY ? " (dry run)" : ""}`,
  );

  // Two sets, read once: which QIDs are already ours, and which slugs are spoken
  // for. At a few hundred thousand rows this is a few megabytes and saves one
  // query per film.
  const existing = await prisma.movie.findMany({
    select: { id: true, slug: true, wikidataId: true, tmdbId: true, imdbId: true, title: true, originalTitle: true, director: true, releaseDate: true },
  });
  // Taken from a release list before Wikidata had an item for them.
  const unclaimed = existing.filter((m) => !m.wikidataId && !m.tmdbId);
  // Withheld films count as known, or the next run would bring them back.
  const withheld = await prisma.withheldFilm.findMany({ select: { slug: true, wikidataId: true } });
  const knownQids = new Set(
    [...existing, ...withheld].map((m) => m.wikidataId).filter((q): q is string => !!q),
  );
  // Wikidata sometimes holds one film under two items (Maatrubhumi, 2026), and
  // the second arrived here as "…-2026-2". The shared IMDb id gives it away.
  const knownImdb = new Set(existing.map((m) => m.imdbId).filter((id): id is string => !!id));
  // …and when the second item has no IMDb id yet, the same name, director and
  // year do (Pixar's Gatto, 2027).
  const identity = (title: string, director: string | null, date: Date | null) =>
    date ? `${title.toLowerCase()}|${(director ?? "").toLowerCase()}|${date.getUTCFullYear()}` : null;
  // Both with and without the director, so an item that has none yet is still
  // recognised as the film we hold.
  const knownFilms = new Set(
    existing.flatMap((m) => [identity(m.title, m.director, m.releaseDate), identity(m.title, null, m.releaseDate)]),
  );
  const mint = slugMinter(new Set([...existing, ...withheld].map((m) => m.slug)));
  console.log(`Already here: ${existing.length} films (${knownQids.size} with a QID)\n`);

  if (NEW_RELEASES) {
    await readSchedule();
    for (const [year, filed] of filings) console.log(`Wikipedia files ${filed.size} items under ${year}`);
  }

  let fetched = 0;
  let inserted = 0;
  let known = 0;
  let completed = 0;
  const arrived: { title: string; originalTitle: string | null; director: string | null }[] = [];
  const failedYears: number[] = [];
  const rejected: string[] = [];

  for (let year = FROM; year <= TO; year++) {
    let rows: Row[];
    try {
      rows = await fetchYear(year);
    } catch (e) {
      failedYears.push(year);
      console.warn(`!  ${year}: ${(e as Error).message}`);
      continue;
    }
    fetched += rows.length;

    if (unclaimed.length > 0) await claim(rows.filter((r) => !knownQids.has(r.qid)), unclaimed, knownQids);
    const fresh = rows.filter((r) => {
      if (knownQids.has(r.qid) || (r.imdbId && knownImdb.has(r.imdbId))) return false;
      const key = identity(r.title, r.directors.join(", ") || null, r.releaseDate);
      if (!r.imdbId && knownFilms.has(key)) return false;
      if (r.imdbId) knownImdb.add(r.imdbId);
      knownFilms.add(key);
      return true;
    });
    known += rows.length - fresh.length;
    if (NEW_RELEASES && !DRY) completed += await completeKnown(rows.filter((r) => !fresh.includes(r)));

    for (const r of fresh) knownQids.add(r.qid);
    if (DRY && NEW_RELEASES) for (const r of fresh) console.log(`   + ${isoDate(r.releaseDate)}  ${r.title} · ${r.directors.join(", ") || "—"} · ${r.qid}`);
    arrived.push(...fresh.map((r) => ({ title: r.title, originalTitle: r.originalTitle, director: r.directors.join(", ") || null })));
    if (!DRY && fresh.length > 0) {
      const data = fresh.map((r) => {
        return {
          wikidataId: r.qid,
          imdbId: r.imdbId,
          slug: mint(r.title, r.releaseDate),
          title: r.title,
          originalTitle: r.originalTitle,
          releaseDate: r.releaseDate,
          runtime: r.runtime,
          director: r.directors.join(", ") || null,
          genres: r.genres,
          countries: r.countries,
          keywords: [],
          // Kept because every later backfill — credits, and posters if a
          // credential ever appears — has to choose an order to work through six
          // figures of films, and "how many Wikipedia editions wrote about it" is
          // the only ranking signal these rows arrive with.
          wikidataSitelinks: r.sitelinks,
        };
      });

      // Chunked: one 5,000-row INSERT is a long transaction holding locks for no
      // reason. skipDuplicates covers the case of two QIDs racing to the same
      // slug across an interrupted run.
      //
      // A batch that fails is retried row by row, because a single unacceptable
      // row used to take 499 good ones with it and end the whole run — which is
      // how "-30-" (1959) stopped an import at year 59 of 127. The offending row
      // is named and skipped rather than silently dropped.
      for (let i = 0; i < data.length; i += 500) {
        const batch = data.slice(i, i + 500);
        try {
          const { count } = await prisma.movie.createMany({ data: batch, skipDuplicates: true });
          inserted += count;
        } catch {
          for (const row of batch) {
            try {
              await prisma.movie.create({ data: row });
              inserted += 1;
            } catch (e) {
              rejected.push(`${row.title} (${row.wikidataId}): ${(e as Error).message.split("\n").pop()}`);
            }
          }
        }
      }
    }

    console.log(
      `${year}: ${String(rows.length).padStart(5)} on Wikidata · ${String(fresh.length).padStart(5)} new${DRY ? "" : " · inserted"}`,
    );

    // A courtesy pause between years. The service is free and shared.
    await new Promise((r) => setTimeout(r, 400));
  }

  if (NEW_RELEASES) {
    await importListed(TO, knownQids, arrived, mint);
    console.log(`Release dates moved: ${await refreshDates()}`);
  }

  const total = await prisma.movie.count();
  console.log(
    `\nFetched ${fetched.toLocaleString("en-US")} · already known ${known.toLocaleString("en-US")} · inserted ${inserted.toLocaleString("en-US")}`,
  );
  console.log(`Library now holds ${total.toLocaleString("en-US")} films.`);
  if (NEW_RELEASES) console.log(`Completed ${completed} films already here.`);
  if (untitled.length > 0) {
    console.log(`No English or Latin title yet: ${untitled.length} (${untitled.join(" ")})`);
  }
  if (failedYears.length > 0) {
    console.warn(`Years that did not answer: ${failedYears.join(", ")} — rerun to pick them up.`);
  }
  if (rejected.length > 0) {
    console.warn(`\n${rejected.length} row(s) the database refused:`);
    for (const line of rejected.slice(0, 20)) console.warn(`  ${line}`);
    if (rejected.length > 20) console.warn(`  …and ${rejected.length - 20} more`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
