import { describe, expect, it, vi } from "vitest";

vi.mock("@cinepixo/db", () => ({ prisma: {} }));
import { mergeCast } from "@/lib/merge-cast";
import { rankSimilar } from "@/lib/similar-films";

const film = (slug: string, genres: string[], year: number, lang: string, links: number) => ({
  slug,
  genres,
  originalLanguage: lang,
  releaseDate: new Date(Date.UTC(year, 5, 1)),
  wikidataSitelinks: links,
});

describe("more like this", () => {
  const parasite = film("parasite", ["Comedy", "Thriller", "Drama"], 2019, "Korean", 80);

  it("prefers the same kind of film to a more famous one", () => {
    const ranked = rankSimilar(parasite, [
      film("frozen", ["Animation", "Comedy", "Drama", "Family"], 2013, "English", 110),
      film("the-godfather", ["Crime", "Drama"], 1972, "English", 128),
      film("handmaiden", ["Thriller", "Drama"], 2016, "Korean", 40),
      film("knives-out", ["Comedy", "Thriller", "Drama"], 2019, "English", 50),
    ]).map((f) => f.slug);
    expect(ranked.slice(0, 2).sort()).toEqual(["handmaiden", "knives-out"]);
    expect(ranked).not.toContain("frozen");
  });

  it("lists a film once and leaves out what shares no genre", () => {
    const a = film("a", ["Drama"], 2018, "Korean", 10);
    expect(rankSimilar(parasite, [a, a, film("b", ["Western"], 2019, "Korean", 90)])).toEqual([a]);
  });
});

describe("mergeCast", () => {
  it("joins two rows for one actor and keeps the part", () => {
    expect(
      mergeCast([
        { personId: "song", character: null },
        { personId: "lee", character: "Park Dong-ik" },
        { personId: "song", character: "Kim Ki-taek" },
      ]),
    ).toEqual([
      { personId: "song", character: "Kim Ki-taek" },
      { personId: "lee", character: "Park Dong-ik" },
    ]);
  });

  it("keeps both parts of a double role, and people we cannot identify", () => {
    expect(
      mergeCast([
        { personId: "a", character: "George" },
        { personId: "a", character: "Harry" },
        { personId: null, character: null },
        { personId: null, character: null },
      ]),
    ).toEqual([
      { personId: "a", character: "George / Harry" },
      { personId: null, character: null },
      { personId: null, character: null },
    ]);
  });
});
