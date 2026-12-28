// The front page's rails, shared by the site and the app.
import { prisma } from "@cinepixo/db";
import { unstable_cache } from "next/cache";
import { featuredPartnerships } from "@/lib/partnerships";
import { releasedSince } from "@/lib/release";

/**
 * The shelf's newest twelve, and the stat tiles' four counts — cached.
 *
 * The first version of this page selected *every* movie with its reviews joined
 * and sliced twelve in JS, which was fine at 60 films and a 1.5s full-table scan
 * at 115,000. The rails only ever show a handful of rows, so a handful of rows
 * is what gets asked for; the counts change by the minute while imports run, but
 * nobody needs them to — ten minutes stale is still an honest number.
 *
 * `unstable_cache` serializes through JSON, so anything date-shaped comes back a
 * string; consumers re-wrap with `new Date()` where they need a year.
 */
//
// The rail used to be the newest *imports* — whatever the last Wikidata pass
// happened to add, mostly films with no artwork, each captioned "review it
// first". On the front page that read as a database dump (2026-11-30, while
// AdSense was refusing the site for low-value content). It is now the newest
// films actually in cinemas or out, that have a picture to show.
export const libraryRail = unstable_cache(
  () =>
    prisma.movie.findMany({
      where: {
        image: { not: null },
        // Known in a few languages: the newest release was a dub with one article,
        // third on the front page as if it were a new film (2026-12-25).
        wikidataSitelinks: { gte: 8 },
        releaseDate: releasedSince(new Date(Date.now() - 2 * 365 * 86_400_000)),
      },
      orderBy: [{ releaseDate: "desc" }, { wikidataSitelinks: "desc" }],
      take: 12,
      select: {
        id: true,
        slug: true,
        title: true,
        posterPath: true,
        image: true,
        releaseDate: true,
        genres: true,
        reviews: { where: { status: "PUBLISHED" }, select: { rating: true } },
      },
    }),
  ["home-library-rail-known"],
  { revalidate: 300 },
);

/**
 * Top rated, computed where the reviews are.
 *
 * Grouping Review by movie is bounded by how many films have been written
 * about — a number that grows at the speed of criticism, not of imports. The
 * weighting (shrunk toward the mean by `n / (n + 2)`) is unchanged; only the
 * 115,000-row detour to compute it is gone.
 */
export const topRatedRail = unstable_cache(
  async () => {
    const grouped = await prisma.review.groupBy({
      by: ["movieId"],
      where: { status: "PUBLISHED" },
      _avg: { rating: true },
      _count: { _all: true },
    });
    const ranked = grouped
      .map((g) => ({
        movieId: g.movieId,
        n: g._count._all,
        avg: g._avg.rating ?? 0,
        weighted: (g._avg.rating ?? 0) * (g._count._all / (g._count._all + 2)),
      }))
      .sort((a, b) => b.weighted - a.weighted || a.movieId.localeCompare(b.movieId))
      .slice(0, 10);
    if (ranked.length === 0) return [];
    const movies = await prisma.movie.findMany({
      where: { id: { in: ranked.map((r) => r.movieId) } },
      select: { id: true, slug: true, title: true, posterPath: true, image: true },
    });
    const byId = new Map(movies.map((m) => [m.id, m]));
    return ranked.flatMap((r) => {
      const m = byId.get(r.movieId);
      return m ? [{ ...m, n: r.n, avg: r.avg }] : [];
    });
  },
  ["home-top-rated"],
  { revalidate: 300 },
);

/** Changes only when a credits import runs, so a day is fresh enough. */
export const partnershipsBand = unstable_cache(featuredPartnerships, ["home-featured-partnerships"], {
  revalidate: 86_400,
});
