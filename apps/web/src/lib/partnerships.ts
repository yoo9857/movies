// Craft partnerships and shared credits — the two questions English-speaking
// fans ask that a filmography page cannot answer (research, 2026-11-30):
// "who does this director keep working with?" and "what have these two people
// made together?". Both are answered from our credits tables alone, and every
// row carries its evidence: the films.
import { prisma } from "@cinepixo/db";
import { released } from "@/lib/release";
import { OUT } from "@/lib/release-sql";

export const CRAFTS = {
  cinematography: { job: "Director of Photography", label: "Cinematography", noun: "cinematographer" },
  editing: { job: "Editor", label: "Editing", noun: "editor" },
  music: { job: "Original Music Composer", label: "Music", noun: "composer" },
  writing: { job: "Screenplay", label: "Writing", noun: "screenwriter" },
} as const;
export type CraftKey = keyof typeof CRAFTS;

/** The 1920s, where credits get dependable, to the decade we are in. */
export const DECADES = Array.from({ length: Math.floor((new Date().getUTCFullYear() - 1920) / 10) + 1 }, (_, i) => 1920 + i * 10);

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
      AND ${OUT}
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

/**
 * The front page's four, one per craft. Chosen by hand: ranked by film count
 * the list opens on names few visitors know. Only the pairing is chosen — the
 * counts, years and films all come from the credits.
 */
export const FEATURED: readonly { craft: CraftKey; director: string; partner: string }[] = [
  { craft: "cinematography", director: "ingmar-bergman", partner: "sven-nykvist" },
  { craft: "editing", director: "martin-scorsese", partner: "thelma-schoonmaker" },
  { craft: "music", director: "hayao-miyazaki", partner: "joe-hisaishi" },
  { craft: "writing", director: "billy-wilder", partner: "i-a-l-diamond" },
];

export interface FeaturedPartnership {
  craft: CraftKey;
  director: { slug: string; name: string };
  partner: { slug: string; name: string };
  count: number;
  first: number | null;
  last: number | null;
  /** The three most widely documented films, oldest first. */
  films: FilmRef[];
}

/** FEATURED with its evidence. A pair the records hold under three films for is dropped. */
export async function featuredPartnerships(): Promise<FeaturedPartnership[]> {
  const rows = await Promise.all(
    FEATURED.map(async ({ craft, director, partner }) => {
      const [d, p, films] = await Promise.all([
        prisma.person.findUnique({ where: { slug: director }, select: { slug: true, name: true } }),
        prisma.person.findUnique({ where: { slug: partner }, select: { slug: true, name: true } }),
        prisma.movie.findMany({
          where: {
            releaseDate: released(),
            AND: [
              { crew: { some: { job: "Director", person: { slug: director } } } },
              { crew: { some: { job: CRAFTS[craft].job, person: { slug: partner } } } },
            ],
          },
          orderBy: { releaseDate: "asc" },
          select: { slug: true, title: true, releaseDate: true, wikidataSitelinks: true },
        }),
      ]);
      if (!d || !p || films.length < 3) return null;
      const year = (f: (typeof films)[number]) => f.releaseDate?.getUTCFullYear() ?? null;
      const known = new Set(
        [...films]
          .sort((a, b) => (b.wikidataSitelinks ?? 0) - (a.wikidataSitelinks ?? 0))
          .slice(0, 3)
          .map((f) => f.slug),
      );
      return {
        craft,
        director: d,
        partner: p,
        count: films.length,
        first: year(films[0]),
        last: year(films[films.length - 1]),
        films: films
          .filter((f) => known.has(f.slug))
          .map((f) => ({ slug: f.slug, title: f.title, year: year(f) })),
      };
    }),
  );
  return rows.filter((r) => r !== null);
}

export interface PersonHit {
  id: string;
  slug: string;
  name: string;
  credits: number;
  /** The role they hold most often: "actor", "director", "composer"… */
  knownFor: string;
}

/** Typed text, normalised; LIKE wildcards are taken literally. */
export function cleanQuery(raw: string): string {
  return raw.trim().replace(/\s+/g, " ").replace(/[%_\\]/g, "").slice(0, 80);
}

/**
 * People a typed fragment could mean, best first: a name that *is* the text,
 * then the most credited of the names with a word starting with it ("deni" →
 * Robert De Niro). Word starts, not substrings — "a" must not mean everyone
 * with an a in their name. Candidates come from the trigram index first and
 * only those are counted, so a two-letter query never counts 208k people.
 */
export async function suggestPeople(raw: string, limit = 8): Promise<PersonHit[]> {
  const q = cleanQuery(raw);
  if (q.length < 2) return [];
  return prisma.$queryRaw<PersonHit[]>`
    WITH cand AS (
      -- A short query matches thousands ("ma": 19k); the 300 that get counted
      -- must be the likely ones, not the first the index returns — on
      -- 2026-11-30 "ma" offered Mark Watters and no Matt Damon. fame (credits
      -- on widely documented films, stored by db:person-fame) puts Scorsese,
      -- Matt Damon and Mark Wahlberg first; portrait and article break ties.
      SELECT id, slug, name, fame FROM "Person"
      WHERE name ILIKE ${`${q}%`} OR name ILIKE ${`% ${q}%`} OR name ILIKE ${`%-${q}%`}
      ORDER BY fame DESC, (image IS NOT NULL) DESC, ("wikipediaUrl" IS NOT NULL) DESC
      LIMIT 300
    ),
    credits AS (
      SELECT c.id, r.role, count(*)::int AS n
      FROM cand c
      JOIN (
        SELECT "personId", 'Cast' AS role FROM "MovieCast" WHERE "personId" IN (SELECT id FROM cand)
        UNION ALL
        SELECT "personId", job FROM "MovieCrew" WHERE "personId" IN (SELECT id FROM cand)
      ) r ON r."personId" = c.id
      GROUP BY c.id, r.role
    ),
    ranked AS (
      SELECT id, sum(n)::int AS total,
             (array_agg(role ORDER BY n DESC))[1] AS top
      FROM credits GROUP BY id
    )
    SELECT c.id, c.slug, c.name, coalesce(r.total, 0) AS credits, coalesce(r.top, '') AS "knownFor"
    FROM cand c LEFT JOIN ranked r ON r.id = c.id
    ORDER BY (lower(c.name) = lower(${q})) DESC, c.fame DESC, coalesce(r.total, 0) DESC, c.name
    LIMIT ${limit}`;
}

/**
 * The person a form field means: a slug (what the name picker submits) is
 * exact; typed text falls back to the best suggestion.
 */
export async function findPerson(input: string): Promise<PersonHit | null> {
  const v = input.trim();
  if (/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v)) {
    const p = await prisma.person.findUnique({ where: { slug: v }, select: { id: true, slug: true, name: true } });
    if (p) return { ...p, credits: 0, knownFor: "" };
  }
  // Typed text decides on its own only when it is unambiguous: the exact name,
  // or long enough to mean someone. "ma" silently became Mark Watters on the
  // first try; a short fragment now gets the "did you mean" list instead.
  const q = cleanQuery(v);
  const [best] = await suggestPeople(q, 1);
  if (!best) return null;
  return best.name.toLowerCase() === q.toLowerCase() || q.length >= 5 ? best : null;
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
    WHERE ${OUT}
    GROUP BY m.id, m.slug, m.title, m."releaseDate"
    HAVING count(DISTINCT c."personId") = 2
    ORDER BY m."releaseDate" ASC NULLS LAST
    LIMIT 200`;
  return rows.map((r) => ({ ...r, rolesA: r.rolesA ?? [], rolesB: r.rolesB ?? [] }));
}

export interface Collaborator {
  slug: string;
  name: string;
  /** Their usual role on the shared films: "Cast", "Editor"… */
  role: string;
  films: number;
  first: number | null;
  last: number | null;
}

/**
 * The people someone has made the most films with, any role either side —
 * three shared films or more. Producers are left out: they recur across a
 * studio's whole slate and say little about a working relationship. Serial
 * for the same reason as `partnerships` (a prolific actor's join is large).
 */
export async function collaborators(personId: string, limit = 8): Promise<Collaborator[]> {
  const [, rows] = await prisma.$transaction([
    prisma.$executeRaw`SET LOCAL max_parallel_workers_per_gather = 0`,
    prisma.$queryRaw<
      { slug: string; name: string; role: string; films: number; first: Date | null; last: Date | null }[]
    >`
      WITH mine AS (
        SELECT "movieId" FROM "MovieCast" WHERE "personId" = ${personId}
        UNION
        SELECT "movieId" FROM "MovieCrew" WHERE "personId" = ${personId} AND job <> 'Producer'
      ),
      other AS (
        SELECT x."movieId", x."personId", 'Cast' AS role
        FROM "MovieCast" x JOIN mine USING ("movieId")
        WHERE x."personId" IS NOT NULL AND x."personId" <> ${personId}
        UNION ALL
        SELECT y."movieId", y."personId", y.job
        FROM "MovieCrew" y JOIN mine USING ("movieId")
        WHERE y."personId" IS NOT NULL AND y."personId" <> ${personId} AND y.job <> 'Producer'
      )
      SELECT p.slug, p.name, mode() WITHIN GROUP (ORDER BY o.role) AS role,
             count(DISTINCT o."movieId")::int AS films,
             min(m."releaseDate") AS first, max(m."releaseDate") AS last
      FROM other o
      JOIN "Person" p ON p.id = o."personId"
      JOIN "Movie" m ON m.id = o."movieId"
      WHERE ${OUT}
      GROUP BY p.slug, p.name
      HAVING count(DISTINCT o."movieId") >= 3
      ORDER BY films DESC, p.name
      LIMIT ${limit}`,
  ]);
  return rows.map((r) => ({
    slug: r.slug,
    name: r.name,
    role: r.role,
    films: r.films,
    first: r.first ? new Date(r.first).getUTCFullYear() : null,
    last: r.last ? new Date(r.last).getUTCFullYear() : null,
  }));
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
