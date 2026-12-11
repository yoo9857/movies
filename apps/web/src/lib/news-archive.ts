// The news archive: every blog post published before the news lane was paused.
//
// All 202 of them came out of the same machine — Bing News coverage rewritten
// by a model and published unread — between 2026-08-06 and 2026-09-14, and
// AdSense refused the site for "low value content" while they were its largest
// body of indexable writing. Google names automated rewriting of other outlets'
// reporting as a scaled-content risk and tells publishers who keep such pages
// to exclude them from Search; AdSense's own guidance is that pages without
// substantial added value should not carry ads.
//
// The owner chose to keep them published (2026-11-30): readers still reach
// them from the people and films they are about, the reciprocal blocks stay,
// and nothing is deleted. What changes is what the site *offers*: an archived
// post is `noindex, follow`, out of the sitemap, its Markdown rendition says
// the same, and it carries no ad unit. A post published from today on is
// judged on its own.
export const NEWS_ARCHIVE_BEFORE = new Date("2026-11-30T00:00:00Z");


/**
 * The way out, one post at a time: `Post.reviewedAt`. A person reads the piece
 * against its sources, repairs it, and accepts it; `db:revise-posts --release`
 * stamps the row. The archive was a verdict on how the posts were made, not on
 * each post, so the release is a decision about each post and is never bulk.
 */
export function isArchivedPost(post: {
  publishedAt: Date | string | null;
  reviewedAt?: Date | string | null;
}): boolean {
  if (!post.publishedAt || post.reviewedAt) return false;
  return new Date(post.publishedAt).getTime() < NEWS_ARCHIVE_BEFORE.getTime();
}

/** The same rule as a Prisma filter: published under the new desk, or released. */
export const NOT_ARCHIVED = {
  OR: [{ publishedAt: { gte: NEWS_ARCHIVE_BEFORE } }, { reviewedAt: { not: null } }],
};
