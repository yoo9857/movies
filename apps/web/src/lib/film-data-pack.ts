// The facts a Vera review is built on, pulled from our own credits tables.
//
// The library is a Wikidata import, so any single value here exists elsewhere.
// What does not exist elsewhere in this form is the arithmetic across 770k cast
// rows and 465k crew rows: which film this is in the director's run, how many
// times the lead and the director had already worked together, whether the
// runtime is long *for its genre and decade*. That arithmetic is the reviewer's
// angle, and it is also the fact sheet the automatic check holds the prose to —
// so every number a review may state comes out of `allowedNumbers()` below.
import { prisma } from "@cinepixo/db";
import { OUT } from "@/lib/release-sql";

export interface TitledYear {
  title: string;
  year: number | null;
}

export interface DataPack {
  film: {
    id: string;
    slug: string;
    title: string;
    year: number | null;
    runtime: number | null;
    genres: string[];
    countries: string[];
    language: string | null;
    budget: number | null;
    revenue: number | null;
  };
  directors: {
    name: string;
    ageAtRelease: number | null;
    filmNumber: number | null;
    totalFilms: number;
    previous: TitledYear | null;
    next: TitledYear | null;
  }[];
  cast: {
    name: string;
    character: string | null;
    withDirector: number;
    withDirectorTitles: string[];
    creditNumber: number | null;
    totalCredits: number;
  }[];
  crew: {
    job: string;
    name: string;
    withDirector: number;
    withDirectorTitles: string[];
  }[];
  runtimeContext: {
    genre: string;
    decade: number;
    peers: number;
    medianRuntime: number;
    longerThanPct: number;
  } | null;
}

const KEY_CREW = ["Screenplay", "Director of Photography", "Editor", "Original Music Composer"];
const yearOf = (d: Date | null): number | null => (d ? new Date(d).getUTCFullYear() : null);

/** Whole years between two dates, birthday-exact. */
export function ageOn(birth: Date, on: Date): number {
  const b = new Date(birth);
  const o = new Date(on);
  let age = o.getUTCFullYear() - b.getUTCFullYear();
  const before =
    o.getUTCMonth() < b.getUTCMonth() ||
    (o.getUTCMonth() === b.getUTCMonth() && o.getUTCDate() < b.getUTCDate());
  if (before) age -= 1;
  return age;
}

export async function buildDataPack(slug: string): Promise<DataPack | null> {
  const movie = await prisma.movie.findUnique({
    where: { slug },
    select: {
      id: true, slug: true, title: true, releaseDate: true, runtime: true, genres: true,
      countries: true, originalLanguage: true, budget: true, revenue: true, overview: true,
      crew: {
        where: { personId: { not: null }, job: { in: ["Director", ...KEY_CREW] } },
        select: { personId: true, name: true, job: true, person: { select: { birthDate: true } } },
      },
    },
  });
  if (!movie) return null;

  // `MovieCast.order` is Wikidata's statement order, not billing — Heat lists
  // Diane Venora first and Al Pacino seventeenth. Who leads a film is read off
  // two other signals. First, whether the character is named in the film's
  // synopsis: a synopsis is about its leads, so Simba and Scar are in The Lion
  // King's and Ed the hyena is not. Second, careers: the filmographies holding
  // the most widely documented films, which puts Pacino and De Niro on top of
  // Heat. Career weight alone ranked Jim Cummings (Ed) first in The Lion King,
  // because prolific voice actors have long, famous filmographies.
  const synopsis = (movie.overview ?? "").toLowerCase();
  const leads = await prisma.$queryRaw<{ personId: string; name: string; character: string | null }[]>`
    SELECT x."personId", min(x.name) AS name, min(x.character) AS character
    FROM "MovieCast" x
    LEFT JOIN "MovieCast" o ON o."personId" = x."personId"
    LEFT JOIN "Movie" m ON m.id = o."movieId" AND m."wikidataSitelinks" >= 30 AND ${OUT}
    WHERE x."movieId" = ${movie.id} AND x."personId" IS NOT NULL
    GROUP BY x."personId"
    ORDER BY
      bool_or(
        char_length(split_part(coalesce(x.character, ''), ' ', 1)) >= 3
        AND strpos(${synopsis}, lower(split_part(x.character, ' ', 1))) > 0
      ) DESC,
      count(DISTINCT m.id) DESC,
      min(x."order") ASC
    LIMIT 5`;

  const release = movie.releaseDate;
  const directorRows = movie.crew.filter((c) => c.job === "Director");
  const dirIds = [...new Set(directorRows.map((d) => d.personId!))];

  const directors = await Promise.all(
    directorRows
      .filter((d, i, all) => all.findIndex((x) => x.personId === d.personId) === i)
      .map(async (d) => {
        const films = await prisma.$queryRaw<{ id: string; title: string; releaseDate: Date | null }[]>`
          SELECT DISTINCT m.id, m.title, m."releaseDate"
          FROM "MovieCrew" c JOIN "Movie" m ON m.id = c."movieId"
          WHERE c."personId" = ${d.personId} AND c.job = 'Director' AND ${OUT}
          ORDER BY m."releaseDate" ASC`;
        const at = films.findIndex((f) => f.id === movie.id);
        const pick = (i: number): TitledYear | null =>
          i >= 0 && i < films.length ? { title: films[i].title, year: yearOf(films[i].releaseDate) } : null;
        return {
          name: d.name,
          ageAtRelease: d.person?.birthDate && release ? ageOn(d.person.birthDate, release) : null,
          filmNumber: at >= 0 ? at + 1 : null,
          totalFilms: films.length,
          previous: at > 0 ? pick(at - 1) : null,
          next: at >= 0 ? pick(at + 1) : null,
        };
      }),
  );

  // Titles of the *other* films a person made with this film's director(s).
  const withDirector = async (table: "MovieCast" | "MovieCrew", personId: string) => {
    if (dirIds.length === 0) return { n: 0, titles: [] as string[] };
    const rows =
      table === "MovieCast"
        ? await prisma.$queryRaw<{ title: string; releaseDate: Date | null }[]>`
            SELECT DISTINCT m.title, m."releaseDate"
            FROM "MovieCast" x
            JOIN "MovieCrew" d ON d."movieId" = x."movieId" AND d.job = 'Director' AND d."personId" = ANY(${dirIds})
            JOIN "Movie" m ON m.id = x."movieId"
            WHERE x."personId" = ${personId} AND x."movieId" <> ${movie.id} AND ${OUT}
            ORDER BY m."releaseDate" ASC NULLS LAST`
        : await prisma.$queryRaw<{ title: string; releaseDate: Date | null }[]>`
            SELECT DISTINCT m.title, m."releaseDate"
            FROM "MovieCrew" x
            JOIN "MovieCrew" d ON d."movieId" = x."movieId" AND d.job = 'Director' AND d."personId" = ANY(${dirIds})
            JOIN "Movie" m ON m.id = x."movieId"
            WHERE x."personId" = ${personId} AND x."movieId" <> ${movie.id} AND x.job <> 'Director' AND ${OUT}
            ORDER BY m."releaseDate" ASC NULLS LAST`;
    return {
      n: rows.length,
      titles: rows.map((r) => (yearOf(r.releaseDate) ? `${r.title} (${yearOf(r.releaseDate)})` : r.title)),
    };
  };

  const cast = await Promise.all(
    leads
      .filter((c) => !dirIds.includes(c.personId))
      .map(async (c) => {
        const [collab, career] = await Promise.all([
          withDirector("MovieCast", c.personId!),
          prisma.$queryRaw<{ total: number; before: number }[]>`
            SELECT count(DISTINCT m.id)::int AS total,
                   count(DISTINCT m.id) FILTER (WHERE m."releaseDate" < ${release})::int AS before
            FROM "MovieCast" x JOIN "Movie" m ON m.id = x."movieId"
            WHERE x."personId" = ${c.personId} AND ${OUT}`,
        ]);
        return {
          name: c.name,
          character: c.character,
          withDirector: collab.n,
          withDirectorTitles: collab.titles.slice(0, 6),
          creditNumber: release ? career[0].before + 1 : null,
          totalCredits: career[0].total,
        };
      }),
  );

  const crew = await Promise.all(
    movie.crew
      .filter((c) => KEY_CREW.includes(c.job) && !dirIds.includes(c.personId!))
      .map(async (c) => {
        const collab = await withDirector("MovieCrew", c.personId!);
        return { job: c.job, name: c.name, withDirector: collab.n, withDirectorTitles: collab.titles.slice(0, 6) };
      }),
  );

  let runtimeContext: DataPack["runtimeContext"] = null;
  const genre = movie.genres[0];
  const year = yearOf(release);
  if (genre && year && movie.runtime) {
    const decade = Math.floor(year / 10) * 10;
    const [row] = await prisma.$queryRaw<{ n: number; med: number | null; below: number | null }[]>`
      SELECT count(*)::int AS n,
             percentile_cont(0.5) WITHIN GROUP (ORDER BY runtime) AS med,
             avg((runtime < ${movie.runtime})::int)::float AS below
      FROM "Movie"
      WHERE ${genre} = ANY(genres) AND runtime BETWEEN 40 AND 400
        AND "releaseDate" >= ${new Date(Date.UTC(decade, 0, 1))}
        AND "releaseDate" < ${new Date(Date.UTC(decade + 10, 0, 1))}`;
    if (row && row.n >= 30 && row.med != null && row.below != null) {
      runtimeContext = {
        genre,
        decade,
        peers: row.n,
        medianRuntime: Math.round(row.med),
        longerThanPct: Math.round(row.below * 100),
      };
    }
  }

  return {
    film: {
      id: movie.id,
      slug: movie.slug,
      title: movie.title,
      year,
      runtime: movie.runtime,
      genres: movie.genres,
      countries: movie.countries,
      language: movie.originalLanguage,
      budget: movie.budget,
      revenue: movie.revenue,
    },
    directors,
    cast,
    crew,
    runtimeContext,
  };
}

const money = (n: number) =>
  n >= 1e6 ? `$${Math.round(n / 1e5) / 10} million` : `$${Math.round(n).toLocaleString("en-US")}`;

/** The fact sheet as the model reads it. Plain lines, nothing to interpret. */
export function renderDataPack(p: DataPack): string {
  const f = p.film;
  const lines: string[] = [
    `FILM: ${f.title}${f.year ? ` (${f.year})` : ""}`,
    f.runtime ? `Runtime: ${f.runtime} minutes` : "",
    f.genres.length ? `Genres: ${f.genres.join(", ")}` : "",
    f.countries.length ? `Countries: ${f.countries.join(", ")}` : "",
    f.budget ? `Budget: ${money(f.budget)}` : "",
    f.revenue ? `Box office: ${money(f.revenue)}` : "",
  ];
  for (const d of p.directors) {
    lines.push(
      `DIRECTOR: ${d.name}` +
        (d.ageAtRelease != null ? `, aged ${d.ageAtRelease} at release` : "") +
        (d.filmNumber ? `. This is film ${d.filmNumber} of ${d.totalFilms} they directed in our records` : ""),
    );
    if (d.previous) lines.push(`  Their film before this: ${d.previous.title}${d.previous.year ? ` (${d.previous.year})` : ""}`);
    if (d.next) lines.push(`  Their film after this: ${d.next.title}${d.next.year ? ` (${d.next.year})` : ""}`);
  }
  for (const c of p.cast) {
    lines.push(
      `CAST: ${c.name}${c.character ? ` as ${c.character}` : ""}` +
        (c.creditNumber ? `. Screen credit ${c.creditNumber} of ${c.totalCredits} in our records` : "") +
        `. Other films with this director: ${c.withDirector}` +
        (c.withDirectorTitles.length ? ` — ${c.withDirectorTitles.join("; ")}` : ""),
    );
  }
  for (const c of p.crew) {
    lines.push(
      `${c.job.toUpperCase()}: ${c.name}. Other films with this director: ${c.withDirector}` +
        (c.withDirectorTitles.length ? ` — ${c.withDirectorTitles.join("; ")}` : ""),
    );
  }
  if (p.runtimeContext) {
    const r = p.runtimeContext;
    lines.push(
      `RUNTIME IN CONTEXT: among ${r.peers} ${r.genre} films of the ${r.decade}s in our records, the median runtime is ${r.medianRuntime} minutes; this film is longer than ${r.longerThanPct}% of them`,
    );
  }
  return lines.filter(Boolean).join("\n");
}

/** Every number the fact sheet states — the set a review's numbers are checked against. */
export function allowedNumbers(p: DataPack): Set<string> {
  return new Set(renderDataPack(p).match(/\d+(?:\.\d+)?/g) ?? []);
}

/** The "At a glance" block, written by us so the model cannot get it wrong. */
export function atAGlance(p: DataPack): string {
  const f = p.film;
  const rows = [
    f.year ? `- **Released:** ${f.year}` : "",
    f.runtime ? `- **Runtime:** ${f.runtime} minutes` : "",
    f.genres.length ? `- **Genre:** ${f.genres.slice(0, 3).join(", ")}` : "",
    f.countries.length ? `- **Country:** ${f.countries.slice(0, 3).join(", ")}` : "",
    p.directors.length ? `- **Directed by:** ${p.directors.map((d) => d.name).join(", ")}` : "",
    p.cast.length ? `- **Starring:** ${p.cast.slice(0, 3).map((c) => c.name).join(", ")}` : "",
  ].filter(Boolean);
  return rows.length ? `## At a glance\n\n${rows.join("\n")}` : "";
}
