// Film DNA: a film described by the people who made it, and connected to other
// films through those same people — never through genre, popularity, or prose.
//
// Why this exists (2026-11-30): research into what English-speaking film fans
// keep asking for found "anything shot by <cinematographer>", "who does this
// director usually work with", and "why does this feel like X — is it the DP?"
// among the most recurrent requests, with IMDb and Letterboxd burying crew and
// never summarising a partnership. Our credits tables answer all three, and
// every answer here carries its evidence.
//
// Rules the data forced (each one a way the module would otherwise look broken):
//   · crew, not cast order — Wikidata's cast order is not billing;
//   · no producers — they recur across studios and say little about a film;
//   · the module appears only when at least three creative departments are
//     credited — crew coverage is uneven, and a fingerprint of one name is not one;
//   · a related film must share at least two *different* people — otherwise
//     every film by a writer-director "shares two credits" with all the others —
//     and one of them must be more than a writing credit (source-material
//     creators are credited as writers on every adaptation);
//   · films in the same series are left out — a sequel's nearest neighbour is
//     always its predecessor, which nobody needs a tool to find;
//   · prolific people count for less (weight 1/ln(2 + credits)), so a composer
//     with 300 scores does not make 300 films "related".
import { prisma } from "@cinepixo/db";
import { OUT } from "@/lib/release-sql";

export const DNA_JOBS = [
  "Director",
  "Screenplay",
  "Director of Photography",
  "Editor",
  "Original Music Composer",
] as const;

export const JOB_LABEL: Record<string, string> = {
  Director: "Direction",
  Screenplay: "Screenplay",
  "Director of Photography": "Cinematography",
  Editor: "Editing",
  "Original Music Composer": "Music",
  Cast: "Cast",
};

export interface DnaPerson {
  slug: string;
  name: string;
  job: string;
}

export interface DnaPartnership {
  director: { slug: string; name: string };
  partner: { slug: string; name: string };
  role: string;
  films: number;
  firstYear: number | null;
  lastYear: number | null;
}

export interface DnaRelated {
  slug: string;
  title: string;
  year: number | null;
  image: string | null;
  posterPath: string | null;
  genres: string[];
  director: string | null;
  via: { name: string; slug: string; job: string }[];
}

export interface FilmDna {
  fingerprint: DnaPerson[];
  partnerships: DnaPartnership[];
  related: DnaRelated[];
}

const yearOf = (d: Date | string | null): number | null =>
  d ? new Date(d).getUTCFullYear() : null;

/** Order departments as a credit block reads, and keep at most two per job. */
export function orderFingerprint(people: DnaPerson[]): DnaPerson[] {
  const rank = (job: string) => DNA_JOBS.indexOf(job as (typeof DNA_JOBS)[number]);
  const seen = new Map<string, number>();
  return [...people]
    .sort((a, b) => rank(a.job) - rank(b.job) || a.name.localeCompare(b.name))
    .filter((p) => {
      const n = (seen.get(p.job) ?? 0) + 1;
      seen.set(p.job, n);
      return n <= 2;
    });
}

export function departmentsCovered(people: DnaPerson[]): number {
  return new Set(people.map((p) => p.job)).size;
}

export async function filmDna(movieId: string, collectionName: string | null): Promise<FilmDna | null> {
  const crew = await prisma.$queryRaw<DnaPerson[]>`
    SELECT DISTINCT p.slug, p.name, c.job
    FROM "MovieCrew" c JOIN "Person" p ON p.id = c."personId"
    WHERE c."movieId" = ${movieId} AND c.job IN ('Director', 'Screenplay', 'Director of Photography', 'Editor', 'Original Music Composer')`;
  if (departmentsCovered(crew) < 3) return null;

  const [partnershipRows, relatedRows] = await Promise.all([
    prisma.$queryRaw<
      {
        dirSlug: string; dirName: string; partnerSlug: string; partnerName: string;
        role: string; n: number; first: Date | null; last: Date | null;
      }[]
    >`
      WITH d AS (
        SELECT DISTINCT "personId" FROM "MovieCrew"
        WHERE "movieId" = ${movieId} AND job = 'Director' AND "personId" IS NOT NULL
      ),
      p AS (
        SELECT DISTINCT "personId", job AS role FROM "MovieCrew"
        WHERE "movieId" = ${movieId} AND "personId" IS NOT NULL
          AND job IN ('Screenplay', 'Director of Photography', 'Editor', 'Original Music Composer')
        UNION
        SELECT DISTINCT "personId", 'Cast' FROM "MovieCast"
        WHERE "movieId" = ${movieId} AND "personId" IS NOT NULL
      ),
      dfilms AS (
        SELECT DISTINCT c."movieId", c."personId" AS dir
        FROM "MovieCrew" c JOIN d ON d."personId" = c."personId"
        WHERE c.job = 'Director'
      ),
      pairs AS (
        SELECT p."personId", p.role, df.dir, df."movieId"
        FROM p JOIN dfilms df ON df.dir <> p."personId"
        WHERE (p.role = 'Cast' AND EXISTS (
                 SELECT 1 FROM "MovieCast" x WHERE x."movieId" = df."movieId" AND x."personId" = p."personId"))
           OR (p.role <> 'Cast' AND EXISTS (
                 SELECT 1 FROM "MovieCrew" x WHERE x."movieId" = df."movieId" AND x."personId" = p."personId" AND x.job = p.role))
      )
      SELECT dp.slug AS "dirSlug", dp.name AS "dirName", pp.slug AS "partnerSlug", pp.name AS "partnerName",
             pr.role, count(DISTINCT pr."movieId")::int AS n,
             min(m."releaseDate") AS first, max(m."releaseDate") AS last
      FROM pairs pr
      JOIN "Movie" m ON m.id = pr."movieId"
      JOIN "Person" dp ON dp.id = pr.dir
      JOIN "Person" pp ON pp.id = pr."personId"
      WHERE ${OUT}
      GROUP BY dp.slug, dp.name, pp.slug, pp.name, pr.role
      HAVING count(DISTINCT pr."movieId") >= 3
      ORDER BY n DESC, pp.name ASC
      LIMIT 4`,
    prisma.$queryRaw<
      { movieId: string; title: string; score: number; sharesDirector: boolean; via: { name: string; slug: string; job: string }[] }[]
    >`
      WITH me AS (
        SELECT DISTINCT "personId", job FROM "MovieCrew"
        WHERE "movieId" = ${movieId} AND "personId" IS NOT NULL
          AND job IN ('Director', 'Screenplay', 'Director of Photography', 'Editor', 'Original Music Composer')
      ),
      w AS (
        SELECT me."personId", me.job, 1.0 / ln(2 + count(DISTINCT x."movieId")) AS weight
        FROM me JOIN "MovieCrew" x ON x."personId" = me."personId" AND x.job = me.job
        GROUP BY me."personId", me.job
      ),
      hits AS (
        SELECT DISTINCT x."movieId", x."personId", x.job, w.weight
        FROM w JOIN "MovieCrew" x ON x."personId" = w."personId" AND x.job = w.job
        WHERE x."movieId" <> ${movieId}
      )
      SELECT h."movieId", min(m.title) AS title, sum(h.weight)::float AS score,
             bool_or(h.job = 'Director') AS "sharesDirector",
             json_agg(json_build_object('name', p.name, 'slug', p.slug, 'job', h.job)) AS via
      FROM hits h
      JOIN "Movie" m ON m.id = h."movieId"
      JOIN "Person" p ON p.id = h."personId"
      WHERE (${collectionName}::text IS NULL OR m."collectionName" IS DISTINCT FROM ${collectionName}::text)
        AND ${OUT}
      GROUP BY h."movieId"
      -- Two different people, and at least one of them not credited only as a
      -- writer: Wikidata credits a character's creators as screenwriters on
      -- every adaptation, which made Catwoman (2004) "related" to The Dark
      -- Knight through Bob Kane and Bill Finger alone.
      HAVING count(DISTINCT h."personId") >= 2 AND bool_or(h.job <> 'Screenplay')
      ORDER BY score DESC, max(m."wikidataSitelinks") DESC NULLS LAST
      LIMIT 20`,
  ]);

  const me = await prisma.movie.findUnique({ where: { id: movieId }, select: { title: true } });
  const picked = pickRelated(
    relatedRows.filter((r) => !sameFranchise(me?.title ?? "", r.title)),
  );

  const films = picked.length
    ? await prisma.movie.findMany({
        where: { id: { in: picked.map((r) => r.movieId) } },
        select: {
          id: true, slug: true, title: true, releaseDate: true, image: true, posterPath: true,
          genres: true, director: true,
        },
      })
    : [];
  const byId = new Map(films.map((f) => [f.id, f]));

  return {
    fingerprint: orderFingerprint(crew),
    partnerships: partnershipRows.map((r) => ({
      director: { slug: r.dirSlug, name: r.dirName },
      partner: { slug: r.partnerSlug, name: r.partnerName },
      role: r.role,
      films: r.n,
      firstYear: yearOf(r.first),
      lastYear: yearOf(r.last),
    })),
    related: picked.flatMap((r) => {
      const f = byId.get(r.movieId);
      if (!f) return [];
      return [
        {
          slug: f.slug,
          title: f.title,
          year: yearOf(f.releaseDate),
          image: f.image,
          posterPath: f.posterPath,
          genres: f.genres,
          director: f.director,
          via: r.via,
        },
      ];
    }),
  };
}

const foldTitle = (t: string) =>
  t
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/^(the|a|an) /, "")
    .trim();

/**
 * A sequel or instalment by title, for films Wikidata gives no series: one
 * title is the other plus more ("The Dark Knight" / "The Dark Knight Rises"),
 * or both share a lead before a number ("Toy Story" / "Toy Story 2"). The
 * series column is checked first in SQL; this is the fallback.
 */
export function sameFranchise(a: string, b: string): boolean {
  const x = foldTitle(a);
  const y = foldTitle(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  if (!long.startsWith(`${short} `)) return false;
  // A two-word stem is distinctive enough on its own ("dark knight", "toy
  // story"); a one-word stem only counts when what follows is a number —
  // "Alien 3" is a sequel, "Heat Wave" is another film.
  const rest = long.slice(short.length + 1);
  return short.includes(" ") || /^(\d+|[ivx]+|part \w+)\b/.test(rest);
}

/**
 * Five related films: the three strongest, then the two strongest that do
 * *not* share the director — "who else did this cinematographer shoot for?"
 * is the question fans ask that a director's filmography cannot answer.
 */
export function pickRelated<T extends { sharesDirector: boolean }>(rows: T[], n = 5): T[] {
  const top = rows.slice(0, 3);
  const others = rows.filter((r) => !r.sharesDirector && !top.includes(r)).slice(0, 2);
  const out = [...top, ...others];
  for (const r of rows) {
    if (out.length >= n) break;
    if (!out.includes(r)) out.push(r);
  }
  return out.slice(0, n);
}

const NOUN: Record<string, string> = {
  Director: "director",
  Screenplay: "writer",
  "Director of Photography": "cinematographer",
  Editor: "editor",
  "Original Music Composer": "composer",
};

/**
 * "Same team: Michael Mann (director, writer), Dante Spinotti (cinematographer)."
 * Grouped by person, so a writer-director is named once; at most four people.
 */
export function relatedReason(via: { name: string; job: string }[]): string {
  const byPerson = new Map<string, Set<string>>();
  for (const v of via) {
    const set = byPerson.get(v.name) ?? new Set<string>();
    set.add(v.job);
    byPerson.set(v.name, set);
  }
  const rank = (job: string) => DNA_JOBS.indexOf(job as (typeof DNA_JOBS)[number]);
  const people = [...byPerson.entries()]
    .map(([name, jobs]) => ({ name, jobs: [...jobs].sort((a, b) => rank(a) - rank(b)) }))
    .sort((a, b) => rank(a.jobs[0]) - rank(b.jobs[0]) || a.name.localeCompare(b.name));
  if (people.length === 0) return "";
  const shown = people
    .slice(0, 4)
    .map((p) => `${p.name} (${p.jobs.map((j) => NOUN[j] ?? j.toLowerCase()).join(", ")})`);
  const more = people.length > 4 ? ` and ${people.length - 4} more` : "";
  return `Same team: ${shown.join(", ")}${more}.`;
}
