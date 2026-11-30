import { describe, expect, it } from "vitest";
import { ageOn, allowedNumbers, atAGlance, type DataPack, renderDataPack } from "@/lib/film-data-pack";
import {
  insertGlance,
  mechanicalIssues,
  reviewSlug,
  unmatchedNumbers,
  type VeraDraft,
} from "@/lib/vera-review";
import { parseEngines } from "../scripts/model-cli";

const pack: DataPack = {
  film: {
    id: "m1", slug: "heat-1995", title: "Heat", year: 1995, runtime: 170,
    genres: ["crime film", "drama"], countries: ["United States"], language: "en",
    budget: 60_000_000, revenue: null,
  },
  directors: [{
    name: "Michael Mann", ageAtRelease: 52, filmNumber: 6, totalFilms: 12,
    previous: { title: "The Last of the Mohicans", year: 1992 }, next: { title: "The Insider", year: 1999 },
  }],
  cast: [{
    name: "Al Pacino", character: "Vincent Hanna", withDirector: 1,
    withDirectorTitles: ["The Insider (1999)"], creditNumber: 21, totalCredits: 58,
  }],
  crew: [{ job: "Editor", name: "Dov Hoenig", withDirector: 2, withDirectorTitles: ["Manhunter (1986)", "The Last of the Mohicans (1992)"] }],
  runtimeContext: { genre: "crime film", decade: 1990, peers: 812, medianRuntime: 101, longerThanPct: 97 },
};

const body = (headings: string[]) =>
  [
    "Everyone I know has a job they cannot quite leave, and this is a film about two of them.",
    ...headings.map((h) => `## ${h}\n\nSome honest prose about the film that runs on for a while.`),
  ].join("\n\n");

const draft = (over: Partial<VeraDraft> = {}): VeraDraft => ({
  title: "Two professionals, one diner, and a very long goodbye",
  verdict: "A crime film that earns every one of its minutes.",
  excerpt: "Mann makes a heist picture feel like a marriage.",
  rating: 9,
  content: body(["The setup", "What a heat means", "Mann's sixth", "Where it sags"]),
  ...over,
});

describe("film data pack", () => {
  it("states the arithmetic the review is allowed to use", () => {
    const sheet = renderDataPack(pack);
    expect(sheet).toContain("film 6 of 12");
    expect(sheet).toContain("longer than 97%");
    expect(sheet).toContain("Budget: $60 million");
    const allowed = allowedNumbers(pack);
    for (const n of ["6", "12", "97", "101", "170", "1995", "52"]) expect(allowed.has(n)).toBe(true);
  });

  it("writes the facts box itself", () => {
    expect(atAGlance(pack)).toBe(
      "## At a glance\n\n- **Released:** 1995\n- **Runtime:** 170 minutes\n- **Genre:** crime film, drama\n- **Country:** United States\n- **Directed by:** Michael Mann\n- **Starring:** Al Pacino",
    );
  });

  it("counts age to the birthday", () => {
    expect(ageOn(new Date("1943-02-05"), new Date("1995-02-04"))).toBe(51);
    expect(ageOn(new Date("1943-02-05"), new Date("1995-02-05"))).toBe(52);
  });
});

describe("vera gates", () => {
  it("passes a clean draft", () => {
    expect(mechanicalIssues(draft(), [])).toEqual([]);
  });

  it("wants exactly four sections and an opening", () => {
    expect(mechanicalIssues(draft({ content: body(["a", "b", "c"]) }), [])[0]).toMatch(/four/);
    expect(mechanicalIssues(draft({ content: `## First\n\n${body(["a", "b", "c"])}` }), []).join()).toMatch(
      /does not open with prose/,
    );
  });

  it("refuses banned phrases and the pipeline showing", () => {
    const issues = mechanicalIssues(
      draft({ verdict: "A testament to patience, according to the fact sheet I was given." }),
      [],
    );
    expect(issues).toContain('banned phrase: "testament"');
    expect(issues).toContain('names the pipeline: "fact sheet"');
  });

  it("refuses its own facts box, since ours is inserted", () => {
    expect(mechanicalIssues(draft({ content: body(["At a glance", "b", "c", "d"]) }), []).join()).toMatch(/At a glance/);
  });

  it("refuses a headline that repeats a recent one", () => {
    expect(
      mechanicalIssues(draft(), ["Two professionals, one diner and a long goodbye"]).join(),
    ).toMatch(/too close/);
  });

  it("names numbers the sheet does not state, ignoring link targets", () => {
    const content = "It runs 170 minutes, Mann's 6th, and 1,200 extras appeared. [x](https://e.com/2019)";
    expect(unmatchedNumbers(content, allowedNumbers(pack))).toEqual(["1,200"]);
  });

  it("puts the facts box before the first section", () => {
    const out = insertGlance("Opening line.\n\n## One\n\nText", "## At a glance\n\n- x");
    expect(out).toBe("Opening line.\n\n## At a glance\n\n- x\n\n## One\n\nText");
  });

  it("mints a plain slug", () => {
    expect(reviewSlug("Café Society’s Ending, Re-Read!")).toBe("cafe-societys-ending-re-read");
  });
});

describe("model engines", () => {
  it("defaults to codex and parses accounts", () => {
    expect(parseEngines(undefined)).toEqual([{ kind: "codex", home: null }]);
    expect(parseEngines("codex@/h/.codex-us, claude@/h/.claude-us")).toEqual([
      { kind: "codex", home: "/h/.codex-us" },
      { kind: "claude", home: "/h/.claude-us" },
    ]);
    expect(() => parseEngines("gpt")).toThrow(/unknown/);
  });
});
