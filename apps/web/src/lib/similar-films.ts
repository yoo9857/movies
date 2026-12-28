import { prisma } from "@cinepixo/db";
import { unstable_cache } from "next/cache";

/**
 * "More like this", by kind of film. The people a film shares with others are
 * Film DNA's job, one section up.
 *
 * It took the forty most famous films with any genre in common, so Parasite
 * (comedy, thriller, drama) recommended Frozen, and everything recommended the
 * same few Disney films (2026-12-25).
 */
export interface Kind {
  genres: readonly string[];
  originalLanguage: string | null;
  releaseDate: Date | null;
}

/** "English, Italian" names two; the first is the one most of it is in. */
const language = (f: Kind) => f.originalLanguage?.split(",")[0].trim() || null;

/** A cartoon is not like a live-action film with the same other genres. */
const FORMS = ["Animation", "Documentary"];

export function likeness(a: Kind, b: Kind & { wikidataSitelinks: number | null }): number {
  const shared = a.genres.filter((g) => b.genres.includes(g)).length;
  if (shared === 0) return 0;
  if (FORMS.some((f) => a.genres.includes(f) !== b.genres.includes(f))) return 0;
  const union = new Set([...a.genres, ...b.genres]).size;
  const years =
    a.releaseDate && b.releaseDate
      ? Math.abs(a.releaseDate.getUTCFullYear() - b.releaseDate.getUTCFullYear())
      : 30;
  const sameLanguage = language(a) !== null && language(a) === language(b);
  return (
    3 * (shared / union) +
    // English says little here; Korean or Russian places a film in a cinema.
    (sameLanguage ? (language(a) === "English" ? 0.4 : 1.6) : 0) +
    0.8 * (1 - Math.min(years, 30) / 30) +
    // Known films first among equals: 100 editions is worth about 0.5.
    0.25 * Math.log10(1 + (b.wikidataSitelinks ?? 0))
  );
}

export function rankSimilar<T extends Kind & { slug: string; wikidataSitelinks: number | null }>(
  film: Kind,
  candidates: readonly T[],
  take = 8,
): T[] {
  return [...new Map(candidates.map((c) => [c.slug, c])).values()]
    .map((c) => ({ c, score: likeness(film, c) }))
    .filter((x) => x.score > 0)
    .sort((x, y) => y.score - x.score || x.c.slug.localeCompare(y.c.slug))
    .slice(0, take)
    .map((x) => x.c);
}

const select = {
  id: true,
  slug: true,
  title: true,
  posterPath: true,
  image: true,
  director: true,
  releaseDate: true,
  genres: true,
  originalLanguage: true,
  wikidataSitelinks: true,
} as const;

const orderBy = [{ wikidataSitelinks: { sort: "desc", nulls: "last" } }] as const;

export async function similarFilms(film: Kind & { id: string; castIds: readonly string[] }) {
  const base = { NOT: { id: film.id }, image: { not: null } };
  if (film.genres.length === 0) {
    // Wikidata lists no genre for some films; their cast is all there is.
    if (film.castIds.length === 0) return [];
    return prisma.movie.findMany({
      where: { ...base, cast: { some: { personId: { in: [...film.castIds] } } } },
      orderBy: [...orderBy],
      select,
      take: 8,
    });
  }
  // Two genres in common where the film has two, or the famous crowd out the alike.
  const pairs = film.genres.flatMap((a, i) => film.genres.slice(i + 1).map((b) => [a, b]));
  const near = film.releaseDate
    ? {
        gte: new Date(Date.UTC(film.releaseDate.getUTCFullYear() - 15, 0, 1)),
        lt: new Date(Date.UTC(film.releaseDate.getUTCFullYear() + 16, 0, 1)),
      }
    : undefined;
  const alike =
    pairs.length > 0
      ? { OR: pairs.slice(0, 15).map((p) => ({ genres: { hasEvery: p } })) }
      : { genres: { hasSome: [...film.genres] } };
  const tongue = language(film);
  const [known, contemporary, compatriots] = await Promise.all([
    prisma.movie.findMany({ where: { ...base, ...alike }, orderBy: [...orderBy], select, take: 150 }),
    near
      ? prisma.movie.findMany({
          where: { ...base, ...alike, releaseDate: near },
          orderBy: [...orderBy],
          select,
          take: 150,
        })
      : [],
    tongue && tongue !== "English"
      ? prisma.movie.findMany({
          where: {
            ...base,
            genres: { hasSome: [...film.genres] },
            originalLanguage: { startsWith: tongue },
          },
          orderBy: [...orderBy],
          select,
          take: 80,
        })
      : [],
  ]);
  return rankSimilar(film, [...known, ...contemporary, ...compatriots]);
}

/** The same, computed once a day for a film: up to three wide scans otherwise, per view. */
export const similarFilmsCached = unstable_cache(similarFilms, ["similar-films-v1"], { revalidate: 86_400 });
