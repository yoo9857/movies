import { describe, expect, it } from "vitest";
import { INDEXABLE_PERSON, LEAD_FAME, personIsIndexable } from "@/lib/people-index";

/**
 * The failure this pins: "credited on a reviewed film" made 1,026 person pages
 * indexable off 46 reviews — every name on the call sheet of every film anyone
 * had written about — and the site's sitemap became 84% database rows. A
 * review is about the people who made the film's decisions and carried its
 * scenes; the rule now says so. The other direction is pinned too, because a
 * blanket `noindex` would delist the directors and leads the reviews discuss.
 */
const nobody = { bio: null, notes: null, writtenAbout: 0, fame: 0, castRoles: [], crewRoles: [] };

describe("personIsIndexable", () => {
  it("does not offer a name merely credited on a reviewed film", () => {
    expect(
      personIsIndexable({
        ...nobody,
        fame: LEAD_FAME - 1,
        castRoles: [{ reviewed: true }],
        crewRoles: [
          { job: "Screenplay", reviewed: true },
          { job: "Director of Photography", reviewed: true },
        ],
      }),
    ).toBe(false);
  });

  it("does not offer a director or lead of films nobody reviewed", () => {
    expect(
      personIsIndexable({
        ...nobody,
        fame: 99,
        castRoles: [{ reviewed: false }],
        crewRoles: [{ job: "Director", reviewed: false }],
      }),
    ).toBe(false);
  });

  it("offers the director and the known performers of a reviewed film", () => {
    expect(personIsIndexable({ ...nobody, crewRoles: [{ job: "Director", reviewed: true }] })).toBe(true);
    expect(
      personIsIndexable({ ...nobody, fame: LEAD_FAME, castRoles: [{ reviewed: true }] }),
    ).toBe(true);
  });

  it("offers anyone we wrote about, credits or none", () => {
    expect(personIsIndexable({ ...nobody, bio: "Ours." })).toBe(true);
    expect(personIsIndexable({ ...nobody, notes: "Ours." })).toBe(true);
    expect(personIsIndexable({ ...nobody, writtenAbout: 1 })).toBe(true);
  });

  it("has a sitemap clause for every way a page qualifies", () => {
    // Five ways in the predicate, five in the query. Add one to either and
    // this is the reminder to add it to the other.
    expect(INDEXABLE_PERSON.OR).toHaveLength(5);
  });
});
