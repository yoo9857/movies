import { afterAll, beforeAll, expect, it } from "vitest";
import { createScratchDb, dropScratchDb, scratchUrl } from "./helpers/scratch-db";

const SUFFIX = "withheld";
let pg: Awaited<ReturnType<typeof createScratchDb>>;
let prisma: typeof import("../src/index").prisma;
let lib: typeof import("../src/withheld-films");

const snapshot = async () =>
  (
    await pg.query(`SELECT to_jsonb(m) AS film,
      (SELECT jsonb_agg(to_jsonb(c) ORDER BY c.id) FROM "MovieCast" c WHERE c."movieId" = m.id) AS cast_rows,
      (SELECT jsonb_agg(to_jsonb(c)) FROM "MovieCrew" c WHERE c."movieId" = m.id) AS crew
      FROM "Movie" m ORDER BY m.id`)
  ).rows;

beforeAll(async () => {
  pg = await createScratchDb(SUFFIX);
  process.env.DATABASE_URL = scratchUrl(SUFFIX)!.test;
  ({ prisma } = await import("../src/index"));
  lib = await import("../src/withheld-films");
  for (const [n, qid] of [["a", "Q1"], ["b", "Q2"], ["c", "Q3"]]) {
    await prisma.movie.create({
      data: {
        slug: `film-${n}`,
        title: `Film "${n}" é`,
        wikidataId: qid,
        genres: ["Drama", "Science Fiction"],
        budget: 1234.5,
        companies: [{ name: "X" }],
        releaseDate: new Date("1972-06-12"),
        cast: { create: [{ name: "One", order: 0 }, { name: "Two", character: "T", order: 1 }] },
        crew: { create: [{ name: "Dir", job: "Director", department: "Directing" }] },
      },
    });
  }
  await prisma.review.create({
    data: {
      slug: "about-b",
      title: "About b",
      content: "Words about it.",
      rating: 7,
      author: { create: { username: "writer", email: "w@example.com", passwordHash: "x" } },
      movie: { connect: { slug: "film-b" } },
    },
  });
});

afterAll(async () => {
  await prisma.$disconnect();
  await dropScratchDb(pg, SUFFIX);
});

it("takes a film out whole, spares a reviewed one, and puts it back unchanged", async () => {
  const before = await snapshot();
  expect(await lib.withholdFilms(prisma, ["Q1", "Q2", "Q999"], "test")).toBe(1);
  const left = await prisma.movie.findMany({ select: { slug: true }, orderBy: { slug: "asc" } });
  expect(left.map((m) => m.slug)).toEqual(["film-b", "film-c"]);
  expect(await prisma.withheldFilm.count()).toBe(1);

  expect(await lib.restoreFilm(prisma, "film-a")).toBe(true);
  expect(await snapshot()).toEqual(before);
  expect(await prisma.withheldFilm.count()).toBe(0);
  expect(await lib.restoreFilm(prisma, "film-a")).toBe(false);
});
