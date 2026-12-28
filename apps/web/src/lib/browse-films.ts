// Browsing the library: the orders, the filters and the cached pages. Shared by
// `/movies` and the app, so a film is never on page 3 of one and page 4 of the other.
import { Prisma, prisma } from "@cinepixo/db";
import { unstable_cache } from "next/cache";
import { released, upcoming, yearsOnly } from "@/lib/release";

export const SORTS = {
  fandom: "CinePixo rating",
  reviews: "Most reviewed",
  recent: "Recently added",
  year: "Newest releases",
  upcoming: "Upcoming",
} as const;
export type SortKey = keyof typeof SORTS;

export const PER_PAGE = 30;
/** Past this the offset costs more than anybody's thousandth click is worth. */
export const LAST_PAGE = 500;

/**
 * The facet bars, and the counts pagination is built on — cached.
 *
 * Genres and decades are `DISTINCT` scans over the whole library for two lists
 * that change roughly never (a new decade arrives once every ten years); an hour
 * stale costs nothing. Counts are a `COUNT(*)` per (genre, decade) selection —
 * over 115,000 rows for the unfiltered view — and drive `totalPages` and a
 * display total, neither of which needs to track the import scripts minute by
 * minute. Keyed by arguments, so every filter combination counts once per
 * revalidation window instead of once per visitor.
 */
export const facetLists = unstable_cache(
  async () => {
    const [genreRows, yearRows] = await Promise.all([
      prisma.$queryRawUnsafe<{ genre: string }[]>(
        `SELECT DISTINCT UNNEST("genres") AS genre FROM "Movie" ORDER BY genre`,
      ),
      prisma.$queryRawUnsafe<{ decade: number }[]>(
        `SELECT DISTINCT (EXTRACT(YEAR FROM "releaseDate")::int / 10) * 10 AS decade
         FROM "Movie" WHERE "releaseDate" IS NOT NULL ORDER BY decade DESC`,
      ),
    ]);
    return {
      genres: genreRows.map((g) => g.genre),
      decades: yearRows.map((d) => Number(d.decade)),
    };
  },
  ["movies-facets"],
  { revalidate: 3600 },
);

/** Which films a browse state holds. Two of the sorts are about time, and choose. */
const browseWhere = (genre: string, decade: number | null, sort: SortKey): Prisma.MovieWhereInput => ({
  ...(genre ? { genres: { has: genre } } : {}),
  AND: [
    decade != null
      ? { releaseDate: { gte: new Date(Date.UTC(decade, 0, 1)), lt: new Date(Date.UTC(decade + 10, 0, 1)) } }
      : {},
    // "Newest" used to open on whatever was announced furthest ahead.
    sort === "year" ? { releaseDate: released() } : sort === "upcoming" ? upcoming() : {},
  ],
});

export const filteredCount = unstable_cache(
  (genre: string, decade: number | null, sort: SortKey) => prisma.movie.count({ where: browseWhere(genre, decade, sort) }),
  ["movies-filtered-count-v2"],
  { revalidate: 600 },
);

/**
 * One page of films. Every order ends on `id`: with 124,000 films tied on no
 * reviews, an order without a last word can show one of them on two pages and
 * another on none. Ties are broken by how widely a film is documented, so the
 * library opens on films people know.
 *
 * Cached for five minutes, as the front page's rails are: ranking by reviews has
 * to look at every film there is. What comes back from the cache is JSON, so the
 * dates are strings until the page wraps them.
 */
export const browsePage = unstable_cache(
  async (genre: string, decade: number | null, sort: SortKey, page: number) => {
    const where = browseWhere(genre, decade, sort);
    const known = [{ wikidataSitelinks: { sort: "desc" as const, nulls: "last" as const } }, { id: "asc" as const }];
    const select = {
      id: true,
      slug: true,
      title: true,
      posterPath: true,
      image: true,
      releaseDate: true,
      director: true,
      genres: true,
      reviews: { where: { status: "PUBLISHED" as const }, select: { rating: true } },
    };
    const slice = { skip: (page - 1) * PER_PAGE, take: PER_PAGE };

    if (sort !== "upcoming") {
      const orderBy =
        sort === "recent"
          ? [{ createdAt: "desc" as const }, ...known]
          : sort === "year"
            ? [{ releaseDate: "desc" as const }, ...known]
            : [{ reviews: { _count: "desc" as const } }, ...known];
      return prisma.movie.findMany({ where, orderBy, select, ...slice });
    }

    // Soonest first, and a film with only a year after every film with a day:
    // it is stored as 1 January, which would put it first.
    const dated: Prisma.MovieWhereInput = { NOT: { releaseDate: { in: yearsOnly() } } };
    const days = await prisma.movie.count({ where: { AND: [where, dated] } });
    const orderBy = [{ releaseDate: "asc" as const }, ...known];
    const withDay = await prisma.movie.findMany({ where: { AND: [where, dated] }, orderBy, select, ...slice });
    if (withDay.length === PER_PAGE) return withDay;
    const undated = await prisma.movie.findMany({
      where: { AND: [where, { releaseDate: { in: yearsOnly() } }] },
      orderBy,
      select,
      skip: Math.max(0, slice.skip - days),
      take: PER_PAGE - withDay.length,
    });
    return [...withDay, ...undated];
  },
  ["movies-browse-page-v1"],
  { revalidate: 300 },
);
