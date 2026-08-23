import { describe, expect, it } from "vitest";
import { generatedHeadlineIssues, headlineOverlap } from "../src/headline-quality";

describe("headlineOverlap", () => {
  it("catches the same site headline with a few words rearranged", () => {
    expect(
      headlineOverlap(
        "Charles Melton Joins Naruto as Kakashi Hatake",
        "Charles Melton Joins Destin Daniel Cretton's Naruto as Kakashi Hatake",
      ),
    ).toBeGreaterThanOrEqual(0.72);
  });

  it("does not confuse two different stories about the same actor", () => {
    expect(
      headlineOverlap(
        "Dakota Johnson Turns Venice Sheer Dressing Into a Career Reset",
        "Dakota Johnson Leaves a Superhero Franchise After One Film",
      ),
    ).toBeLessThan(0.72);
  });
});

describe("generatedHeadlineIssues", () => {
  it("rejects overlong and near-repeated generated headlines", () => {
    const recent = "Ron Perlman Joins Seasons, Drew Hancock's New Horror Film";
    const issues = generatedHeadlineIssues({
      title: `${recent} for Amazon MGM With Lily James and Jack Reynor Attached`,
      recentTitles: [recent],
    });
    expect(issues).toHaveLength(2);
  });

  it("accepts a concise, distinct, factual headline", () => {
    expect(
      generatedHeadlineIssues({
        title: "Why Seasons Needs Ron Perlman's Face Before It Needs a Monster",
        recentTitles: ["Ron Perlman Looks Back at Hellboy"],
      }),
    ).toEqual([]);
  });
});
