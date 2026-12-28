/**
 * Which person pages are offered to a crawler — one decision, written once.
 *
 * Four proxies for "somebody wrote about this person" have failed here:
 * "credited on anything", "has a portrait", "credited on a reviewed film"
 * (1,026 pages off 46 reviews), and "directed a reviewed film". The last left 92
 * pages on 2026-12-28: 79 of them held a filmography and at most eleven words,
 * and the other 13 a generated note of about a hundred. Google crawled George
 * Lucas (a director) and Gertrud Wolle (a note) and declined to index either.
 *
 * So there is no proxy now. A page is offered when it carries prose at the
 * floor a review and a critic profile already have to meet, or when a published
 * post outside the news archive is about the person. Everyone else stays
 * `noindex, follow` — rendered, linked, walkable, not submitted. Nobody
 * qualifies today, and an empty people sitemap is the correct answer to that.
 */
import type { Prisma } from "@cinepixo/db";
import { NOT_ARCHIVED } from "@/lib/news-archive";
import { MIN_REVIEW_WORDS, reviewWordCount } from "@/lib/review-index";

/** The posts that count as writing about somebody. */
export const COUNTED_POST = {
  post: { status: "PUBLISHED", ...NOT_ARCHIVED },
} satisfies Prisma.PostPersonWhereInput;

/**
 * Rows that could qualify. SQL cannot count words for us, so the sitemap loads
 * these few and applies `personIsIndexable` to each.
 */
export const maybeIndexablePerson = (subjectIds: string[]) =>
  ({
    OR: [{ bio: { not: null } }, { notes: { not: null } }, { id: { in: subjectIds } }],
  }) satisfies Prisma.PersonWhereInput;

/** The rule, for the page, its Markdown rendition and the sitemap alike. */
export function personIsIndexable(person: {
  bio: string | null;
  notes: string | null;
  /** Published, un-archived posts that list them as a subject. */
  writtenAbout: number;
}): boolean {
  return (
    person.writtenAbout > 0 ||
    reviewWordCount(`${person.bio ?? ""} ${person.notes ?? ""}`) >= MIN_REVIEW_WORDS
  );
}
