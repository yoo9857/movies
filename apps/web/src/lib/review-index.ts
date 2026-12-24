/**
 * Which reviews are offered to a crawler.
 *
 * Any member can publish, and "It was a good movie." is a legitimate thing for
 * one to say. It is not a destination: on 2026-12-24 a one-word review, a
 * nine-word one and a five-word one were in the sitemap and one of them was on
 * the front page, while AdSense was refusing the site for low-value content.
 * Below the floor a review stays published and linked, and is
 * `noindex, follow`, out of the sitemap and off the front page.
 *
 * The shortest long-form piece here is over 500 words and the longest note is
 * nine, so the exact number is not delicate.
 */
export const MIN_REVIEW_WORDS = 150;

export function reviewWordCount(content: string): number {
  return content.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

export function reviewIsIndexable(review: { content: string }): boolean {
  return reviewWordCount(review.content) >= MIN_REVIEW_WORDS;
}
