/**
 * Which film pages are offered to a crawler: those carrying a review long enough
 * to be offered itself, or a place on an editorial axis. The page and its
 * Markdown rendition both ask here; the sitemap's `where` says the same in SQL.
 */
import { reviewIsIndexable } from "@/lib/review-index";

export function movieIsIndexable(movie: {
  reviews: { content: string }[];
  topics: unknown[];
}): boolean {
  return movie.topics.length > 0 || movie.reviews.some(reviewIsIndexable);
}
