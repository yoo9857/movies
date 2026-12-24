import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { bylineName, HOUSE_VOICES, isHouseVoice, ratedByPeople } from "@/lib/house-voices";
import { memberNode } from "@/lib/seo";

describe("house voices", () => {
  it("covers every persona the review writer can sign as", () => {
    const source = readFileSync(
      path.resolve(__dirname, "../../../packages/db/prisma/write-reviews.ts"),
      "utf8",
    );
    const personas = [...source.matchAll(/^\s+username: "([a-z_]+)",$/gm)].map((m) => m[1]);
    expect(personas.length).toBeGreaterThanOrEqual(4);
    expect([...personas].sort()).toEqual([...HOUSE_VOICES].sort());
  });

  it("is never described to a machine as a person", () => {
    const node = memberNode({ username: "vera_lindqvist", displayName: "Vera Lindqvist" });
    expect(node["@type"]).toBe("Organization");
    expect(String(node.description)).toContain("not a person");
  });

  it("leaves members as people", () => {
    expect(isHouseVoice("jbjimenez16")).toBe(false);
    expect(memberNode({ username: "jbjimenez16" })["@type"]).toBe("Person");
  });
});

describe("what a list, a feed or a graph says", () => {
  it("marks the byline where there is no room for the note", () => {
    expect(bylineName({ username: "marcus_reid", displayName: "Marcus Reid" })).toBe("Marcus Reid (AI)");
    expect(bylineName({ username: "someone", displayName: null })).toBe("someone");
  });

  it("does not call a score with a model's rating in it people's", () => {
    const voice = { author: { username: "vera_lindqvist" } };
    const member = { author: { username: "someone" } };
    expect(ratedByPeople([member])).toBe(true);
    expect(ratedByPeople([member, voice])).toBe(false);
    expect(ratedByPeople([])).toBe(false);
  });
});
