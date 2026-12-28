import { describe, expect, it } from "vitest";
import {
  deniedHost,
  fillAnswerSchema,
  fillPrompt,
  notAPoster,
  posterRatio,
  languageOk,
  pageNamesFilm,
  pageStatesRuntime,
  posterShaped,
  trailerTitleOk,
} from "@/lib/codex-fill";

describe("a source page must name the film", () => {
  it("accepts the title and the year", () => {
    expect(pageNamesFilm("Coyote vs. Acme is a 2026 American film", "Coyote vs. Acme", 2026)).toBe(true);
  });
  it("tolerates a year either side, and accents", () => {
    expect(pageNamesFilm("Amélie premiered in 2001", "Amelie", 2002)).toBe(true);
  });
  it("refuses the right title in the wrong decade — a remake", () => {
    expect(pageNamesFilm("The Lion King (2019) remake", "The Lion King", 1994)).toBe(false);
  });
  it("refuses a page missing a title word", () => {
    expect(pageNamesFilm("Coyote documentary 2026", "Coyote vs. Acme", 2026)).toBe(false);
  });
});

describe("notAPoster", () => {
  const en = (file: string) => `https://upload.wikimedia.org/wikipedia/en/a/a1/${file}`;
  const commons = (file: string) => `https://upload.wikimedia.org/wikipedia/commons/a/a1/${file}`;
  it("refuses a logo, the cover of the book, and a photograph of the director", () => {
    expect(notAPoster(en("4_Kids_Walk_Into_a_Bank_graphic_novel_cover.jpg"), "4 Kids Walk Into a Bank")).toBe(true);
    expect(notAPoster(en("Condorito_Alcalde_Logo.webp"), "Condorito: Alcalde")).toBe(true);
    expect(notAPoster(commons("Nathalie_Teirlinck_%282026%29_A.jpg"), "Jonah Was Here")).toBe(true);
  });
  it("keeps posters, whatever words their titles use", () => {
    expect(notAPoster(en("Sister_Brother_Manhole_Cover_film_poster.jpg"), "Sister Brother Manhole Cover")).toBe(false);
    expect(notAPoster(en("Pocket_Novel.jpg"), "Pocket Novel")).toBe(false);
    expect(notAPoster(commons("Falling_House2026.jpg"), "Falling House")).toBe(false);
    expect(notAPoster(commons("Anfa_8_%282026%29_official_film_poster.jpg"), "Anfa 8")).toBe(false);
  });
});

describe("posterRatio", () => {
  it("takes the 4:5 and 9:16 posters Wikipedia holds, not squares or stills", () => {
    expect(posterRatio(283, 352)).toBe(true);
    expect(posterRatio(258, 322)).toBe(true);
    expect(posterRatio(237, 421)).toBe(true);
    expect(posterRatio(316, 316)).toBe(false);
    expect(posterRatio(421, 237)).toBe(false);
  });
});

describe("poster shape and hosts", () => {
  it("wants a one-sheet, not a banner or a thumbnail", () => {
    expect(posterShaped(780, 1155)).toBe(true);
    expect(posterShaped(1280, 720)).toBe(false);
    expect(posterShaped(180, 270)).toBe(false);
  });
  it("refuses marketplaces, pin boards and social sites", () => {
    expect(deniedHost("https://i.pinimg.com/x.jpg")).toBe(true);
    expect(deniedHost("https://m.media-amazon.com/images/x.jpg")).toBe(true);
    expect(deniedHost("https://www.instagram.com/p/abc")).toBe(true);
    expect(deniedHost("https://upload.wikimedia.org/wikipedia/en/a/ab/Poster.jpg")).toBe(false);
    expect(deniedHost("not a url")).toBe(true);
  });
});

describe("runtime must be printed on the page", () => {
  it("finds minutes and hours-and-minutes", () => {
    expect(pageStatesRuntime("Running time 103 minutes", 103)).toBe(true);
    expect(pageStatesRuntime("Runtime: 1h 43m", 103)).toBe(true);
    expect(pageStatesRuntime("상영시간 103분", 103)).toBe(true);
  });
  it("refuses a number the page does not state, and absurd values", () => {
    expect(pageStatesRuntime("Running time 104 minutes", 103)).toBe(false);
    expect(pageStatesRuntime("12 min", 12)).toBe(false);
  });
});

describe("official trailers only", () => {
  it("accepts a studio trailer title", () => {
    expect(trailerTitleOk("Coyote vs. Acme | Official Trailer", "Coyote vs. Acme")).toBe(true);
  });
  it("refuses reactions, fan edits and videos that are not trailers", () => {
    expect(trailerTitleOk("Coyote vs Acme Trailer REACTION", "Coyote vs. Acme")).toBe(false);
    expect(trailerTitleOk("Coyote vs Acme fan made trailer", "Coyote vs. Acme")).toBe(false);
    expect(trailerTitleOk("Coyote vs Acme behind the scenes", "Coyote vs. Acme")).toBe(false);
    expect(trailerTitleOk("Road Runner Official Trailer", "Coyote vs. Acme")).toBe(false);
  });
});

describe("language and the answer shape", () => {
  it("needs a plain language name the page also states", () => {
    expect(languageOk("Korean", "Original language: Korean")).toBe(true);
    expect(languageOk("korean", "Korean")).toBe(false);
    expect(languageOk("Korean", "Language: Japanese")).toBe(false);
  });
  it("accepts nulls for whatever was not found", () => {
    expect(fillAnswerSchema.parse({ poster: null, trailer: null }).poster).toBeNull();
  });
  it("asks only for what is missing", () => {
    const p = fillPrompt({ title: "X", year: 2026, director: null, imdbId: null, wikidataId: "Q1", missing: ["trailer"] });
    expect(p).toContain('"trailer"');
    expect(p).not.toContain('"poster":');
  });
});
