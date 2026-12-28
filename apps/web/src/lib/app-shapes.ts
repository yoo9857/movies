// The shapes the app reads. Pure, and pinned by test/app-shapes.test.ts: a phone
// keeps the version it was installed with for years, so a field here may be added
// and never renamed or removed. Everything absent is `null`, never left out.
import { readingMinutes } from "@cinepixo/shared";
import { bylineName, bylinePortrait, isHouseVoice } from "@/lib/house-voices";
import { opening, releaseIso } from "@/lib/release";
import { hosted } from "@/lib/seo";

/** Dates arrive as strings when a cached query answers. */
type Day = Date | string | null;

export interface FilmRow {
  id: string;
  slug: string;
  title: string;
  image: string | null;
  releaseDate: Day;
  director?: string | null;
  genres?: string[];
  reviews?: { rating: number }[];
}

export function filmCard(f: FilmRow) {
  const ratings = f.reviews ?? [];
  return {
    id: f.id,
    slug: f.slug,
    title: f.title,
    year: f.releaseDate ? new Date(f.releaseDate).getUTCFullYear() : null,
    /** "Opens 19 March 2027" while the film is ahead of us. */
    opens: opening(f.releaseDate),
    /** A day, or a year when that is all anybody has announced. */
    released: releaseIso(f.releaseDate) ?? null,
    poster: hosted(f.image) ?? null,
    director: f.director ?? null,
    genres: f.genres ?? [],
    score: ratings.length > 0 ? ratings.reduce((sum, r) => sum + r.rating, 0) / ratings.length : null,
    reviewCount: ratings.length,
  };
}

/** A film as a poster and a line under it. */
export const filmRef = (f: { slug: string; title: string; image: string | null; year?: number | null; releaseDate?: Day }) => ({
  slug: f.slug,
  title: f.title,
  // `year` when the query worked it out; a date from a cache is a string.
  year: f.year ?? (f.releaseDate ? new Date(f.releaseDate).getUTCFullYear() : null),
  poster: hosted(f.image) ?? null,
});

export interface AuthorRow {
  username: string;
  displayName: string | null;
  avatarUrl?: string | null;
}

/** A byline says when it is a house voice; the app prints the label beside it. */
export const byline = (a: AuthorRow) => ({
  username: a.username,
  name: isHouseVoice(a.username) ? (a.displayName ?? a.username) : bylineName(a),
  avatar: hosted(bylinePortrait(a)) ?? null,
  isHouseVoice: isHouseVoice(a.username),
});

export interface ReviewRow {
  slug: string;
  title: string;
  excerpt: string | null;
  rating: number;
  spoilers: "NONE" | "MILD" | "FULL";
  publishedAt: Day;
  content: string;
  helpfulCount: number;
  author: AuthorRow;
}

export const reviewCard = (r: ReviewRow & { movie: FilmRow }) => ({
  slug: r.slug,
  title: r.title,
  excerpt: r.excerpt,
  rating: r.rating,
  spoilers: r.spoilers,
  publishedAt: r.publishedAt ? new Date(r.publishedAt).toISOString() : null,
  minutes: readingMinutes(r.content),
  helpfulCount: r.helpfulCount,
  author: byline(r.author),
  film: filmCard(r.movie),
});

/** What a member recorded about a film, as only they see it. */
export const ownRecord = (l: { rating: number | null; note: string | null; watchedOn: Day; isPublic: boolean; updatedAt: Day }) => ({
  rating: l.rating,
  note: l.note,
  watchedOn: l.watchedOn ? new Date(l.watchedOn).toISOString().slice(0, 10) : null,
  isPublic: l.isPublic,
  updatedAt: new Date(l.updatedAt!).toISOString(),
});

/** A picture's or a video's provenance. The licence asks for it wherever the work is shown. */
export const provenance = (credit: string | null, license: string | null, licenseUrl: string | null, sourceUrl: string | null) =>
  credit || license || sourceUrl ? { credit, license, licenseUrl, sourceUrl } : null;
