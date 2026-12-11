/**
 * Which person pages are offered to a crawler — one decision, written once.
 *
 * The page's `noindex` and the sitemap's `where` used to be two hand-kept
 * copies of the same rule, and the rule itself was "credited on a film that has
 * a review". That is the third version of one mistake (after "credited on
 * anything" and "has a portrait"): 46 reviews made 1,026 people indexable —
 * 84% of every URL the site submitted — because a review of a film was taken
 * as writing about its whole call sheet. A second-unit name on a reviewed film
 * has a page that restates a database and links to a review that never
 * mentions them. AdSense read the result as "low value content".
 *
 * So a page is offered when something written here is plausibly *about the
 * person*: our own prose on the page, a published post outside the news
 * archive that names them as a subject, or a review of a film they directed or are a known performer in. Everyone else stays
 * `noindex, follow` — rendered, linked, walkable, not submitted.
 */
import type { Prisma } from "@cinepixo/db";
import { NEWS_ARCHIVE_BEFORE } from "@/lib/news-archive";

/** Crew jobs a review is about. `job` values come from the credit import. */
export const PRINCIPAL_JOBS = ["Director"];

/**
 * A performer a review is plausibly about. `MovieCast.order` cannot say: it is
 * Wikidata statement order, not billing (Heat lists Pacino 17th). `Person.fame`
 * — credits on widely documented films, stored by `db:person-fame` — is the
 * signal the rest of the site already ranks leads by, so a cast member counts
 * when their career holds at least this many such films.
 */
export const LEAD_FAME = 8;

const reviewed = { movie: { reviews: { some: { status: "PUBLISHED" } } } } as const;

/** The sitemap's side of the rule. */
export const INDEXABLE_PERSON = {
  OR: [
    { bio: { not: null } },
    { notes: { not: null } },
    // An archived news rewrite is itself `noindex`; it cannot be the reason
    // another page is offered.
    { posts: { some: { post: { status: "PUBLISHED", publishedAt: { gte: NEWS_ARCHIVE_BEFORE } } } } },
    { crewRoles: { some: { job: { in: PRINCIPAL_JOBS }, ...reviewed } } },
    { fame: { gte: LEAD_FAME }, castRoles: { some: reviewed } },
  ],
} satisfies Prisma.PersonWhereInput;

/** The page's side of the rule, over rows it has already loaded. */
export function personIsIndexable(person: {
  bio: string | null;
  notes: string | null;
  /** Published, un-archived posts that list them as a subject. */
  writtenAbout: number;
  /** `reviewed`: the credit's film has at least one published review. */
  fame: number;
  castRoles: { reviewed: boolean }[];
  crewRoles: { job: string; reviewed: boolean }[];
}): boolean {
  return (
    person.bio != null ||
    person.notes != null ||
    person.writtenAbout > 0 ||
    person.crewRoles.some((c) => c.reviewed && PRINCIPAL_JOBS.includes(c.job)) ||
    (person.fame >= LEAD_FAME && person.castRoles.some((c) => c.reviewed))
  );
}
