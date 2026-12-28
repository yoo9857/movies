import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type * as Search from "../../../apps/web/src/lib/search";
import { createScratchDb, dropScratchDb, scratchUrl } from "./helpers/scratch-db";

/**
 * "harry" answered with ten silent shorts by men called Harry and no Harry
 * Potter (2026-12-28): the search had no order at all. These run the real
 * queries, because the ranking lives in SQL.
 */
const SUFFIX = "search";
let db: Client;
let search: typeof Search;

const FILMS: [slug: string, title: string, year: number, links: number, original?: string][] = [
  ["hp1", "Harry Potter and the Philosopher's Stone", 2001, 99],
  ["hp2", "Harry Potter and the Chamber of Secrets", 2002, 94],
  ["dirty", "Dirty Harry", 1971, 56],
  ["masks", "People and Masks", 1913, 2],
  ["heat95", "Heat", 1995, 60],
  ["heat13", "The Heat", 2013, 35],
  ["body", "Body Heat", 1981, 30],
  ["heat72", "Heat", 1972, 12],
  ["spider", "Spider-Man", 2002, 84],
  ["spiderfan", "Spiderman Fan Film", 2010, 1],
  ["amelie", "Amélie", 2001, 78, "Le Fabuleux Destin d'Amélie Poulain"],
  ["amelie2", "Take Care of Amelie", 1949, 4],
  ["elan", "ÉLAN", 1990, 3],
  ["schindler", "Schindler's List", 1993, 95],
  ["matrix", "The Matrix", 1999, 100],
  ["inception", "Inception", 2010, 97],
  ["percent", "100% Wolf", 2020, 9],
  ["lotr", "The Lord of the Rings: The Two Towers", 2002, 86],
  ["herbie", "Herbie: Fully Loaded", 2005, 34],
  ["theload", "The Load", 2017, 6],
  ["road", "Mad Max: Fury Road", 2015, 80],
  ["parasite", "Parasite", 2019, 99, "기생충"],
  ["stalker", "Stalker", 1979, 60, "Сталкер"],
];

beforeAll(async () => {
  db = await createScratchDb(SUFFIX);
  for (const [slug, title, year, links, original] of FILMS) {
    await db.query(
      `INSERT INTO "Movie" ("id","slug","title","originalTitle","releaseDate","wikidataSitelinks","updatedAt")
       VALUES ($1,$1,$2,$3,$4,$5,CURRENT_TIMESTAMP)`,
      [slug, title, original ?? null, `${year}-06-01`, links],
    );
  }
  const people: [string, string, number, string, string][] = [
    ["piel", "Harry Piel", 0, "masks", "Director"],
    ["hgw", "Harry Gregson-Williams", 43, "matrix", "Original Music Composer"],
    ["nolan", "Christopher Nolan", 12, "inception", "Director"],
  ];
  for (const [id, name, fame, movie, job] of people) {
    await db.query(
      `INSERT INTO "Person" ("id","slug","name","fame","updatedAt") VALUES ($1,$1,$2,$3,CURRENT_TIMESTAMP)`,
      [id, name, fame],
    );
    await db.query(
      `INSERT INTO "MovieCrew" ("id","movieId","personId","name","job") VALUES ($1,$2,$1,$3,$4)`,
      [id, movie, name, job],
    );
  }
  await db.query(
    `INSERT INTO "Person" ("id","slug","name","fame","updatedAt") VALUES ('none','none','Harry Nobody',90,CURRENT_TIMESTAMP)`,
  );
  process.env.DATABASE_URL = scratchUrl(SUFFIX)!.test;
  search = await import("../../../apps/web/src/lib/search");
});

afterAll(async () => {
  const { prisma } = await import("../src");
  await prisma.$disconnect();
  if (db) await dropScratchDb(db, SUFFIX);
});

const films = async (q: string) => (await search.searchMovies(q)).map((m) => m.slug);

describe("searchMovies", () => {
  it("puts the films people mean first", async () => {
    expect(await films("harry")).toEqual(["hp1", "hp2", "dirty", "masks"]);
  });
  it("prefers the exact title, and the famous one of two", async () => {
    expect((await films("heat")).slice(0, 2)).toEqual(["heat95", "heat13"]);
  });
  it("takes a year beside the title", async () => {
    expect((await films("heat 1972"))[0]).toBe("heat72");
  });
  it.each([
    ["hary poter", "hp1"],
    ["inceptoin", "inception"],
    ["spiderman", "spider"],
    ["spider man", "spider"],
    ["amelie", "amelie"],
    ["AMÉLIE", "amelie"],
    ["elan", "elan"],
    ["schindlers list", "schindler"],
    ["matrix", "matrix"],
    ["potter harry", "hp1"],
    ["fabuleux destin", "amelie"],
    ["nolan", "inception"],
    ["기생충", "parasite"],
    ["сталкер", "stalker"],
    ["ha", "hp1"],
  ])("%s → %s", async (q, slug) => {
    expect((await films(q))[0]).toBe(slug);
  });
  it("reads a real word one letter off both ways", async () => {
    const found = await search.searchMovies("load");
    expect(found.map((m) => m.slug)).toEqual(expect.arrayContaining(["herbie", "theload", "lotr"]));
    expect(found.map((m) => m.slug)).not.toContain("road");
    expect(found.find((m) => m.slug === "lotr")?.readAs).toBe("lord");
    expect((await films("load of the rings"))[0]).toBe("lotr");
  });
  it("does not second-guess a well-known match", async () => {
    expect((await search.searchMovies("heat")).some((m) => m.readAs)).toBe(false);
  });
  it("treats punctuation as nothing, never as a wildcard", async () => {
    expect(await films("%")).toEqual([]);
    expect(await films("  _ ' ")).toEqual([]);
    expect(await films("100%")).toEqual(["percent"]);
  });
  it("does not match the middle of a word", async () => {
    expect(await films("atrix")).not.toContain("percent");
    expect(await films("eat")).toEqual([]);
  });
});

describe("searchPeople", () => {
  it("ranks by fame and leaves out people with no credits", async () => {
    expect((await search.searchPeople("harry")).map((p) => p.slug)).toEqual(["hgw", "piel"]);
  });
  it("forgives a spelling", async () => {
    expect((await search.searchPeople("cristopher nolen"))[0]?.slug).toBe("nolan");
  });
});
