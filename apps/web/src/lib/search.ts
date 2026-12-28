/**
 * Finding a film or a person from what somebody typed.
 *
 * Until 2026-12-28 this was `ILIKE '%q%'` with no order at all, so "harry"
 * answered with ten silent shorts by people called Harry and no Harry Potter.
 * Now every typed word has to start a word of the title, and the matches are
 * ranked by how much the world has written about them (`wikidataSitelinks`,
 * `Person.fame`) with a lift for an exact title. When nothing well known
 * matches, near spellings join in: "hary poter", "spiderman", and "load" for
 * "lord" (`lib/spelling.ts`).
 *
 * Both sides go through the SQL function `search_key`, which folds accents and
 * punctuation and is what the trigram indexes are built on.
 */
import { Prisma, prisma } from "@cinepixo/db";
import { otherReadings, type Title } from "@/lib/spelling";

export interface MovieHit {
  id: string;
  slug: string;
  title: string;
  image: string | null;
  posterPath: string | null;
  releaseDate: Date | null;
  director: string | null;
  score: number;
  /** The other reading of the words that found it: "lord" for a typed "load". */
  readAs?: string;
}

export interface PersonHit {
  id: string;
  slug: string;
  name: string;
  image: string | null;
  tmdbProfilePath: string | null;
  score: number;
}

/** Below this many Wikipedia editions the best match may be a misspelling's. */
const WELL_KNOWN_FILM = 30;
const WELL_KNOWN_PERSON = 3;
const NEAR = 0.45;
/** A film this well known is worth a second reading of the words. */
const FAMOUS_FILM = 45;

export interface ParsedQuery {
  /** The typed text as `search_key` returns it, without the outer spaces. */
  key: string;
  words: string[];
  /** "heat 1995": a year beside other words narrows by release year. */
  year: number | null;
}

/** `key` is already folded; it holds no punctuation, so no LIKE wildcard. */
export function parseKey(raw: string): ParsedQuery {
  const all = raw.trim().split(/\s+/).filter(Boolean).slice(0, 8);
  const last = all.at(-1) ?? "";
  const year = all.length > 1 && /^(18|19|20)\d\d$/.test(last) ? Number(last) : null;
  return { key: all.join(" "), words: year ? all.slice(0, -1) : all, year };
}

async function parse(q: string): Promise<ParsedQuery> {
  const [row] = await prisma.$queryRaw<{ key: string }[]>`SELECT search_key(${q.slice(0, 100)}) AS key`;
  return parseKey(row?.key ?? "");
}

/**
 * The words a trigram index can look up. In the C locale it sees ASCII letters
 * only, so "기생충" gives it nothing and it would recheck every row through
 * `search_key` (1.9 s). Those words are looked for in the plain column instead.
 */
const startsWords = (key: Prisma.Sql, plain: Prisma.Sql, words: string[]) =>
  Prisma.join(
    words.map((w) =>
      /[a-z0-9]/.test(w)
        ? Prisma.sql`${key} LIKE ${`% ${w}%`}`
        : Prisma.sql`lower(${plain} COLLATE "pg_c_utf8") LIKE ${`%${w}%`}`,
    ),
    " AND ",
  );

/**
 * "a", "ha" and "the" start a word in tens of thousands of titles, and scoring
 * them all took two seconds. Such a query looks at well-known rows only.
 */
const isCommon = (words: string[]) =>
  words.every((w) => /^[a-z0-9]{1,2}$/.test(w) || w === "the" || w === "and");

/** An exact title is worth about twenty times the fame; an opening phrase, three. */
const closeness = (column: Prisma.Sql, phrase: string) => Prisma.sql`(
  CASE WHEN ${column} = ${` ${phrase} `} THEN 3.0
       WHEN ${column} IN (${` the ${phrase} `}, ${` a ${phrase} `}) THEN 2.0
       WHEN ${column} LIKE ${` ${phrase} %`} THEN 1.2
       WHEN ${column} LIKE ${`% ${phrase} %`} THEN 0.9
       WHEN ${column} LIKE ${` ${phrase}%`} THEN 0.6
       ELSE 0.0 END)`;

const T = Prisma.sql`search_key(m.title)`;
const O = Prisma.sql`search_key(m."originalTitle")`;
const N = Prisma.sql`search_key(p.name)`;
const TITLE = Prisma.sql`m.title`;
const ORIGINAL = Prisma.sql`m."originalTitle"`;
const NAME = Prisma.sql`p.name`;

/**
 * Answers to `isCommon` queries, kept an hour. They are the slow ones (0.3 s),
 * there are few of them, and every search box passes through one while typing.
 */
const HOUR = 3_600_000;
const kept = new Map<string, { at: number; rows: Promise<unknown[]> }>();

function keep<T>(id: string, load: () => Promise<T[]>): Promise<T[]> {
  const held = kept.get(id);
  if (held && Date.now() - held.at < HOUR) return held.rows as Promise<T[]>;
  if (kept.size >= 1000) kept.clear();
  const rows = load();
  kept.set(id, { at: Date.now(), rows });
  // A failure is not an answer.
  rows.catch(() => kept.delete(id));
  return rows;
}

/** The two thousand films whose words a slip is checked against. */
const famousTitles = () =>
  keep<Title>(
    "famous titles",
    () => prisma.$queryRaw<Title[]>`
      SELECT search_key(title) AS key, "wikidataSitelinks" AS links
      FROM "Movie" WHERE "wikidataSitelinks" >= ${FAMOUS_FILM}`,
  );

export async function searchMovies(q: string, limit = 10): Promise<MovieHit[]> {
  const parsed = await parse(q);
  if (parsed.words.length === 0) return [];
  const load = () => findMovies(parsed, limit);
  return isCommon(parsed.words) ? keep(`film ${limit} ${parsed.key}`, load) : load();
}

async function findMovies(
  { key, words, year }: ParsedQuery,
  limit: number,
  /** False inside a second reading, which is not read a third way. */
  mayReread = true,
): Promise<MovieHit[]> {
  const phrase = words.join(" ");
  const fame = Prisma.sql`ln(1 + coalesce(m."wikidataSitelinks", 0))`;
  const columns = Prisma.sql`m.id, m.slug, m.title, m.image, m."posterPath", m."releaseDate", m.director,
    coalesce(m."wikidataSitelinks", 0) AS links`;
  // A lone year means the films of that year as well as "1917".
  const alone = /^(18|19|20)\d\d$/.test(key) ? Number(key) : null;
  const inYear = (y: number) =>
    Prisma.sql`m."releaseDate" >= ${`${y}-01-01`}::date AND m."releaseDate" < ${`${y + 1}-01-01`}::date`;
  const yearLift = year
    ? Prisma.sql`(CASE WHEN ${inYear(year)} OR ${T} LIKE ${`% ${year} %`} THEN 5.0 ELSE 0.0 END)`
    : Prisma.sql`0.0`;

  const common = isCommon(words);
  const known = common ? Prisma.sql`m."wikidataSitelinks" >= 20 AND` : Prisma.empty;

  const strict = await prisma.$queryRaw<(MovieHit & { links: number })[]>`
    SELECT * FROM (
      SELECT DISTINCT ON (id) * FROM (
        SELECT ${columns}, (6 + ${fame} + ${closeness(T, phrase)} + ${yearLift})::float8 AS score
        FROM "Movie" m WHERE ${known} ${startsWords(T, TITLE, words)}
        UNION ALL
        SELECT ${columns}, (5.5 + ${fame} + ${closeness(O, phrase)} + ${yearLift})::float8 AS score
        FROM "Movie" m WHERE ${known} ${startsWords(O, ORIGINAL, words)}
        UNION ALL
        -- "nolan" means his films too, below any film with the word in its title
        -- that is about as well known.
        SELECT ${columns}, (4.5 + ${fame} + ${yearLift})::float8 AS score
        FROM "MovieCrew" c JOIN "Movie" m ON m.id = c."movieId"
        WHERE ${!common} AND c.job = 'Director' AND c."personId" IN (
          SELECT p.id FROM "Person" p WHERE ${common ? Prisma.sql`p.fame >= 3 AND` : Prisma.empty} ${startsWords(N, NAME, words)}
          ORDER BY p.fame DESC, p.id LIMIT 40)
        ${
          alone
            ? Prisma.sql`UNION ALL SELECT ${columns}, (5 + ${fame})::float8 AS score FROM "Movie" m WHERE ${inYear(alone)}`
            : Prisma.empty
        }
      ) every_match ORDER BY id, score DESC
    ) best ORDER BY score DESC, "releaseDate" DESC NULLS LAST, id LIMIT ${limit}`;

  const best = Math.max(0, ...strict.map((m) => m.links));
  // Nothing famous, but perhaps one letter away from it.
  const reread = async (): Promise<MovieHit[]> => {
    if (!mayReread || common || best >= FAMOUS_FILM) return [];
    const readings = otherReadings(words, await famousTitles(), Math.max(FAMOUS_FILM, 2 * best));
    const found = await Promise.all(
      readings.map(async (r) =>
        (await findMovies({ key: r.join(" "), words: r, year }, 5, false)).map((m) => ({
          ...m,
          // Below what matches as typed: "start" may well mean start.
          score: m.score - 2.5,
          readAs: r.join(" "),
        })),
      ),
    );
    return found.flat();
  };
  if (phrase.length < 4) return strict;
  if (best >= WELL_KNOWN_FILM) return merge(strict, await reread(), limit);

  const near = nearly<MovieHit>(Prisma.sql`
    SELECT ${columns}, (6 * word_similarity(${phrase}, ${T}) + ${fame} + ${yearLift})::float8 AS score
    FROM "Movie" m WHERE ${phrase} <% ${T}
    ORDER BY score DESC, m.id LIMIT ${limit}`);
  const [nearby, others] = await Promise.all([near, reread()]);
  return merge(strict, [...others, ...nearby], limit);
}

export async function searchPeople(q: string, limit = 12): Promise<PersonHit[]> {
  const parsed = await parse(q);
  if (parsed.words.length === 0) return [];
  const load = () => findPeople(parsed, limit);
  return isCommon(parsed.words) ? keep(`person ${limit} ${parsed.key}`, load) : load();
}

async function findPeople({ words }: ParsedQuery, limit: number): Promise<PersonHit[]> {
  const phrase = words.join(" ");
  const fame = Prisma.sql`ln(1 + p.fame)`;
  const columns = Prisma.sql`p.id, p.slug, p.name, p.image, p."tmdbProfilePath", p.fame`;
  // Only people with credits: a page with nothing on it is a dead result.
  const credited = Prisma.sql`(EXISTS (SELECT 1 FROM "MovieCast" c WHERE c."personId" = p.id)
    OR EXISTS (SELECT 1 FROM "MovieCrew" c WHERE c."personId" = p.id))`;
  const photo = Prisma.sql`(CASE WHEN p.image IS NULL THEN 0.0 ELSE 0.3 END)`;

  const strict = await prisma.$queryRaw<(PersonHit & { fame: number })[]>`
    SELECT ${columns}, (6 + ${fame} + ${photo} + ${closeness(N, phrase)})::float8 AS score
    FROM "Person" p WHERE ${isCommon(words) ? Prisma.sql`p.fame >= 3 AND` : Prisma.empty} ${startsWords(N, NAME, words)} AND ${credited}
    ORDER BY score DESC, p.id LIMIT ${limit}`;
  if (phrase.length < 4 || (strict.length > 0 && Math.max(...strict.map((p) => p.fame)) >= WELL_KNOWN_PERSON)) {
    return strict;
  }
  const near = await nearly<PersonHit>(Prisma.sql`
    SELECT ${columns}, (6 * word_similarity(${phrase}, ${N}) + ${fame} + ${photo})::float8 AS score
    FROM "Person" p WHERE ${phrase} <% ${N} AND ${credited}
    ORDER BY score DESC, p.id LIMIT ${limit}`);
  return merge(strict, near, limit);
}

/** `<%` reads its threshold from a setting, so it is set for one transaction. */
async function nearly<T>(query: Prisma.Sql): Promise<T[]> {
  const [, rows] = await prisma.$transaction([
    prisma.$executeRaw`SELECT set_config('pg_trgm.word_similarity_threshold', ${String(NEAR)}, true)`,
    prisma.$queryRaw<T[]>(query),
  ]);
  return rows;
}

function merge<T extends { id: string; score: number }>(a: T[], b: T[], limit: number): T[] {
  const best = new Map<string, T>();
  for (const row of [...a, ...b]) {
    const held = best.get(row.id);
    if (!held || row.score > held.score) best.set(row.id, row);
  }
  return [...best.values()].sort((x, y) => y.score - x.score).slice(0, limit);
}

/**
 * Reviews and posts are matched on their whole text, so a passing mention
 * counts. One whose headline or film carries the words comes first.
 */
export function headlineFirst<T>(rows: T[], q: string, headline: (row: T) => string): T[] {
  const needle = q.toLowerCase();
  const hit = (row: T) => Number(headline(row).toLowerCase().includes(needle));
  return [...rows].sort((a, b) => hit(b) - hit(a));
}
