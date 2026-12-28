import { describe, expect, it } from "vitest";
import { maybeIndexablePerson, personIsIndexable } from "@/lib/people-index";
import { MIN_REVIEW_WORDS } from "@/lib/review-index";

/**
 * The failure this pins: every stand-in for "somebody wrote about this person"
 * — a credit, a portrait, a reviewed film, a directed one — filled the sitemap
 * with filmographies, and Google declined them. Only writing counts.
 */
const nobody = { bio: null, notes: null, writtenAbout: 0 };
const words = (n: number) => "word ".repeat(n);

describe("personIsIndexable", () => {
  it("does not offer a page with nothing written on it", () => {
    expect(personIsIndexable(nobody)).toBe(false);
  });

  it("does not offer a short note", () => {
    expect(personIsIndexable({ ...nobody, bio: words(60), notes: words(42) })).toBe(false);
  });

  it("offers prose at the floor, bio and notes together, and not one word under it", () => {
    expect(personIsIndexable({ ...nobody, bio: words(MIN_REVIEW_WORDS - 50), notes: words(50) })).toBe(true);
    expect(personIsIndexable({ ...nobody, bio: words(MIN_REVIEW_WORDS - 51), notes: words(50) })).toBe(false);
  });

  it("offers the subject of a post", () => {
    expect(personIsIndexable({ ...nobody, writtenAbout: 1 })).toBe(true);
  });

  it("has a sitemap clause for every field the rule reads", () => {
    expect(maybeIndexablePerson([]).OR).toHaveLength(Object.keys(nobody).length);
  });
});
