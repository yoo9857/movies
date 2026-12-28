import { prisma } from "@cinepixo/db";
import { unstable_cache } from "next/cache";
import { HOUSE_VOICES } from "@/lib/house-voices";
import { released } from "@/lib/release";

/** What a film page shows of its members' records. Private ones never leave here. */
export async function filmLogs(movieId: string, hiddenAuthors: string[] = []) {
  // A house voice has not seen anything.
  const where = { movieId, isPublic: true, userId: { notIn: hiddenAuthors }, user: { username: { notIn: [...HOUSE_VOICES] } } };
  const [score, recent] = await Promise.all([
    prisma.filmLog.aggregate({ where, _avg: { rating: true }, _count: { rating: true } }),
    prisma.filmLog.findMany({
      where: { ...where, note: { not: null } },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      take: 6,
      select: {
        id: true,
        rating: true,
        note: true,
        user: { select: { username: true, displayName: true } },
      },
    }),
  ]);
  return { average: score._avg.rating, count: score._count.rating, recent };
}

/** The films most people have seen, for a member with nothing recorded yet. */
export const wellKnownFilms = unstable_cache(
  () =>
    prisma.movie.findMany({
      where: { image: { not: null }, wikidataSitelinks: { gte: 50 }, releaseDate: released() },
      orderBy: [{ wikidataSitelinks: "desc" }, { id: "asc" }],
      take: 400,
      select: { id: true, slug: true, title: true, image: true, releaseDate: true },
    }),
  ["well-known-films"],
  { revalidate: 86_400 },
);
