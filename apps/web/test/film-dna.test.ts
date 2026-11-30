import { describe, expect, it } from "vitest";
import {
  departmentsCovered,
  orderFingerprint,
  pickRelated,
  relatedReason,
  sameFranchise,
} from "@/lib/film-dna";

describe("film DNA fingerprint", () => {
  it("reads in credit-block order and keeps at most two per department", () => {
    const out = orderFingerprint([
      { slug: "e1", name: "Editor One", job: "Editor" },
      { slug: "m", name: "Michael Mann", job: "Director" },
      { slug: "e2", name: "Editor Two", job: "Editor" },
      { slug: "e3", name: "Editor Three", job: "Editor" },
      { slug: "d", name: "Dante Spinotti", job: "Director of Photography" },
    ]);
    expect(out.map((p) => p.job)).toEqual(["Director", "Director of Photography", "Editor", "Editor"]);
  });

  it("counts departments, not people", () => {
    expect(
      departmentsCovered([
        { slug: "a", name: "A", job: "Editor" },
        { slug: "b", name: "B", job: "Editor" },
        { slug: "c", name: "C", job: "Director" },
      ]),
    ).toBe(2);
  });
});

describe("related-film reasons", () => {
  it("names a writer-director once, with both crafts", () => {
    expect(
      relatedReason([
        { name: "Michael Mann", job: "Screenplay" },
        { name: "Dov Hoenig", job: "Editor" },
        { name: "Michael Mann", job: "Director" },
        { name: "Dante Spinotti", job: "Director of Photography" },
      ]),
    ).toBe("Same team: Michael Mann (director, writer), Dante Spinotti (cinematographer), Dov Hoenig (editor).");
  });

  it("stops at four people", () => {
    const via = ["A", "B", "C", "D", "E", "F"].map((name) => ({ name, job: "Screenplay" }));
    expect(relatedReason(via)).toMatch(/and 2 more\.$/);
  });
});

describe("what counts as related", () => {
  it("leaves out sequels the series column missed", () => {
    expect(sameFranchise("The Dark Knight", "The Dark Knight Rises")).toBe(true);
    expect(sameFranchise("Toy Story", "Toy Story 2")).toBe(true);
    expect(sameFranchise("Heat", "Heat Wave")).toBe(false); // one word, and no number after it
    expect(sameFranchise("Alien", "Alien 3")).toBe(true);
    expect(sameFranchise("Rocky", "Rocky II")).toBe(true);
    expect(sameFranchise("Alien", "Aliens")).toBe(false);
    expect(sameFranchise("The Insider", "Heat")).toBe(false);
  });

  it("keeps two places for films by other directors", () => {
    const rows = [
      { id: 1, sharesDirector: true },
      { id: 2, sharesDirector: true },
      { id: 3, sharesDirector: true },
      { id: 4, sharesDirector: true },
      { id: 5, sharesDirector: false },
      { id: 6, sharesDirector: true },
      { id: 7, sharesDirector: false },
    ];
    expect(pickRelated(rows).map((r) => r.id)).toEqual([1, 2, 3, 5, 7]);
  });

  it("fills from the top when there are no other directors", () => {
    const rows = [1, 2, 3, 4, 5, 6].map((id) => ({ id, sharesDirector: true }));
    expect(pickRelated(rows).map((r) => r.id)).toEqual([1, 2, 3, 4, 5]);
  });
});
