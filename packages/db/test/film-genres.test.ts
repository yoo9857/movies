import { describe, expect, it } from "vitest";
import { genresOf } from "../prisma/film-genres";

describe("genresOf", () => {
  it("knows an animated film by its type", () => {
    expect(genresOf(["fantasy film", "comedy film"], ["http://www.wikidata.org/entity/Q202866"])).toEqual([
      "Animation",
      "Fantasy",
      "Comedy",
    ]);
    expect(genresOf(["drama film"], ["http://www.wikidata.org/entity/Q11424"])).toEqual(["Drama"]);
  });

  it("splits a mixed genre into the ones the site filters by", () => {
    expect(genresOf(["comedy horror", "horror film"])).toEqual(["Comedy", "Horror"]);
    expect(genresOf(["film noir"])).toEqual(["Crime"]);
    expect(genresOf(["Jidaigeki", "sword-and-sandal film"])).toEqual(["History", "Adventure"]);
  });

  it("drops what it does not know, object properties included", () => {
    expect(genresOf(["silent film", "independent film", "constructor", "toString", ""])).toEqual([]);
  });

  it("keeps five at most", () => {
    const many = ["drama film", "war film", "horror film", "western film", "crime film", "musical film"];
    expect(genresOf(many)).toHaveLength(5);
  });
});
