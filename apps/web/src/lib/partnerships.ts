// Craft partnerships and shared credits — the two questions English-speaking
// fans ask that a filmography page cannot answer (research, 2026-11-30):
// "who does this director keep working with?" and "what have these two people
// made together?". Both are answered from our credits tables alone, and every
// row carries its evidence: the films.
import { prisma } from "@cinepixo/db";

export const CRAFTS = {
  cinematography: { job: "Director of Photography", label: "Cinematography", noun: "cinematographer" },
  editing: { job: "Editor", label: "Editing", noun: "editor" },
  music: { job: "Original Music Composer", label: "Music", noun: "composer" },
  writing: { job: "Screenplay", label: "Writing", noun: "screenwriter" },
} as const;
export type CraftKey = keyof typeof CRAFTS;

export const DECADES = [1920, 1930, 1940, 1950, 1960, 1970, 1980, 1990, 2000, 2010, 2020] as const;

/** Only known values get through; anything else is the default view. */
export function parseCraft(raw: string | undefined): CraftKey {
  // Own keys only: `"constructor" in CRAFTS` is true through the prototype,
  // and ?craft=constructor would then index CRAFTS with a function.
  return raw && Object.hasOwn(CRAFTS, raw) ? (raw as CraftKey) : "cinematography";
}
export function parseDecade(raw: string | undefined): number | null {
  const n = Number(raw);
  return (DECADES as readonly number[]).includes(n) ? n : null;
}

export interface FilmRef {
  slug: string;
  title: string;
  year: number | null;
}

export interface Partnership {
  director: { slug: string; name: string };
  partner: { slug: string; name: string };
  films: FilmRef[];
  first: number | null;
  last: number | null;
}

/**
 * Director × craft partnerships, strongest first. A partnership needs three
 * films (in the decade, when one is chosen) — two can be an accident, three is
 * a working relationship. The director credited as their own writer is not a
 * "partnership", so a person is never paired with themself.
 */
export async function partnerships(craft: CraftKey, decade: number | null, limit = 40): Promise<Partnership[]> {
  const job = CRAFTS[craft].job;
  const from = decade ? new Date(Date.UTC(decade, 0, 1)) : null;
  const to = decade ? new Date(Date.UTC(decade + 10, 0, 1)) : null;
  // Serial, on purpose. Left to itself the planner runs this as a parallel hash
  // join, and the parallel workers' dynamic shared memory overflowed the
  // database container's /dev/shm on 2026-11-30 ("could not resize shared
  // memory segment … No space left on device") — on a PostgreSQL shared with
  // the server's other services. SET LOCAL scopes the change to this
  // transaction; the result is cached for a day, so a slower query is fine.
  const [, rows] = await prisma.$transaction([
    prisma.$executeRaw`SET LOCAL max_parallel_workers_per_gather = 0`,
    prisma.$queryRaw<
    { dirSlug: string; dirName: string; pSlug: string; pName: string; films: FilmRef[]; n: number }[]
  >`
    SELECT d_p.slug AS "dirSlug", d_p.name AS "dirName", c_p.slug AS "pSlug", c_p.name AS "pName",
           count(DISTINCT m.id)::int AS n,
           json_agg(DISTINCT jsonb_build_object(
             'slug', m.slug, 'title', m.title,
             'year', extract(year FROM m."releaseDate")::int)) AS films
    FROM "MovieCrew" d
    JOIN "MovieCrew" c ON c."movieId" = d."movieId" AND c.job = ${job} AND c."personId" <> d."personId"
    JOIN "Movie" m ON m.id = d."movieId"
    JOIN "Person" d_p ON d_p.id = d."personId"
    JOIN "Person" c_p ON c_p.id = c."personId"
    WHERE d.job = 'Director' AND d."personId" IS NOT NULL AND c."personId" IS NOT NULL
      AND m."releaseDate" IS NOT NULL
      AND (${from}::timestamptz IS NULL OR m."releaseDate" >= ${from}::timestamptz)
      AND (${to}::timestamptz IS NULL OR m."releaseDate" < ${to}::timestamptz)
    GROUP BY d_p.slug, d_p.name, c_p.slug, c_p.name
    HAVING count(DISTINCT m.id) >= 3
    ORDER BY n DESC, d_p.name ASC
    LIMIT ${limit}`,
  ]);
  return rows.map((r) => {
    const films = [...r.films].sort((a, b) => (a.year ?? 0) - (b.year ?? 0));
    const years = films.map((f) => f.year).filter((y): y is number => y != null);
    return {
      director: { slug: r.dirSlug, name: r.dirName },
      partner: { slug: r.pSlug, name: r.pName },
      films,
      first: years.length ? Math.min(...years) : null,
      last: years.length ? Math.max(...years) : null,
    };
  });
}

export interface PersonHit {
  id: string;
  slug: string;
  name: string;
  credits: number;
}

/**
 * The person a typed name most likely means: an exact (case-insensitive) name
 * match first, then a prefix match, then any containing match — and among
 * equals, the one with the most credits, since a reader typing "Tom Hanks"
 * means the actor and not a namesake with one short film.
 */
export async function findPerson(name: string): Promise<PersonHit | null> {
  const q = name.trim().replace(/\s+/g, " ").slice(0, 80);
  if (q.length < 2) return null;
  const [hit] = await prisma.$queryRaw<PersonHit[]>`
    SELECT p.id, p.slug, p.name,
           ((SELECT count(*) FROM "MovieCast" x WHERE x."personId" = p.id)
          + (SELECT count(*) FROM "MovieCrew" y WHERE y."personId" = p.id))::int AS credits
    FROM "Person" p
    WHERE p.name ILIKE ${`%${q}%`}
    ORDER BY (lower(p.name) = lower(${q})) DESC,
             (p.name ILIKE ${`${q}%`}) DESC,
             credits DESC
    LIMIT 1`;
  return hit ?? null;
}

export interface SharedFilm extends FilmRef {
  rolesA: string[];
  rolesB: string[];
}

/** Every film both people are credited on, in any role, oldest first. */
export async function sharedFilms(a: string, b: string): Promise<SharedFilm[]> {
  const rows = await prisma.$queryRaw<{ slug: string; title: string; year: number | null; rolesA: string[]; rolesB: string[] }[]>`
    WITH credits AS (
      SELECT "movieId", "personId", 'Cast' AS role FROM "MovieCast" WHERE "personId" IN (${a}, ${b})
      UNION
      SELECT "movieId", "personId", job FROM "MovieCrew" WHERE "personId" IN (${a}, ${b})
    )
    SELECT m.slug, m.title, extract(year FROM m."releaseDate")::int AS year,
           array_agg(DISTINCT c.role) FILTER (WHERE c."personId" = ${a}) AS "rolesA",
           array_agg(DISTINCT c.role) FILTER (WHERE c."personId" = ${b}) AS "rolesB"
    FROM credits c JOIN "Movie" m ON m.id = c."movieId"
    GROUP BY m.id, m.slug, m.title, m."releaseDate"
    HAVING count(DISTINCT c."personId") = 2
    ORDER BY m."releaseDate" ASC NULLS LAST
    LIMIT 200`;
  return rows.map((r) => ({ ...r, rolesA: r.rolesA ?? [], rolesB: r.rolesB ?? [] }));
}

const ROLE: Record<string, string> = {
  Cast: "actor",
  Director: "director",
  Screenplay: "writer",
  "Director of Photography": "cinematographer",
  Editor: "editor",
  "Original Music Composer": "composer",
  Producer: "producer",
};
export const roleLabel = (roles: string[]) => roles.map((r) => ROLE[r] ?? r.toLowerCase()).join(", ");
