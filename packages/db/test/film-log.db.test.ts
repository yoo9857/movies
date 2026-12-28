import { afterAll, beforeAll, expect, it } from "vitest";
import { createScratchDb, dropScratchDb, scratchUrl } from "./helpers/scratch-db";

const SUFFIX = "filmlog";
let pg: Awaited<ReturnType<typeof createScratchDb>>;
let prisma: typeof import("../src/index").prisma;
let withholdFilms: typeof import("../src/withheld-films").withholdFilms;
let filmLogs: typeof import("../../../apps/web/src/lib/film-log").filmLogs;
const user: Record<string, string> = {};
let movieId = "";

beforeAll(async () => {
  pg = await createScratchDb(SUFFIX);
  process.env.DATABASE_URL = scratchUrl(SUFFIX)!.test;
  ({ prisma } = await import("../src/index"));
  ({ withholdFilms } = await import("../src/withheld-films"));
  ({ filmLogs } = await import("../../../apps/web/src/lib/film-log"));
  for (const username of ["one", "two", "vera_lindqvist"]) {
    user[username] = (
      await prisma.user.create({ data: { username, email: `${username}@example.com`, passwordHash: "x" } })
    ).id;
  }
  movieId = (await prisma.movie.create({ data: { slug: "f", title: "F", wikidataId: "Q1" } })).id;
});

afterAll(async () => {
  await prisma.$disconnect();
  await dropScratchDb(pg, SUFFIX);
});

const log = (who: string, data: object) => prisma.filmLog.create({ data: { userId: user[who], movieId, ...data } });

it("refuses a score off the scale, a blank line and a second record", async () => {
  await expect(log("one", { rating: 7.3 })).rejects.toThrow();
  await expect(log("one", { rating: 10.5 })).rejects.toThrow();
  await expect(log("one", { note: "\n " })).rejects.toThrow();
  await log("one", { rating: 8, note: "Good." });
  await expect(log("one", { rating: 6 })).rejects.toThrow();
});

it("shows neither a private record nor a house voice's", async () => {
  await log("two", { rating: 1, note: "Private.", isPublic: false });
  await log("vera_lindqvist", { rating: 2, note: "Never saw it." });
  const seen = await filmLogs(movieId);
  expect(seen).toMatchObject({ average: 8, count: 1 });
  expect(seen.recent.map((r) => r.note)).toEqual(["Good."]);
});

it("keeps a recorded film in the library", async () => {
  expect(await withholdFilms(prisma, ["Q1"], "test")).toBe(0);
  expect(await prisma.filmLog.count()).toBe(3);
});
