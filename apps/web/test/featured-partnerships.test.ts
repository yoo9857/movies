import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ findPerson: vi.fn(), findFilms: vi.fn() }));
vi.mock("@cinepixo/db", () => ({
  Prisma: { sql: () => "" },
  prisma: { person: { findUnique: db.findPerson }, movie: { findMany: db.findFilms } },
}));

import { CRAFTS, FEATURED, featuredPartnerships } from "@/lib/partnerships";

const film = (slug: string, year: number, links: number | null) => ({
  slug,
  title: slug,
  releaseDate: new Date(Date.UTC(year, 0, 1)),
  wikidataSitelinks: links,
});

beforeEach(() => {
  db.findPerson.mockImplementation(async ({ where }: { where: { slug: string } }) => ({
    slug: where.slug,
    name: where.slug,
  }));
  db.findFilms.mockReset();
});

describe("the front page's partnerships", () => {
  it("shows one pair per craft", () => {
    expect(FEATURED.map((f) => f.craft).sort()).toEqual(Object.keys(CRAFTS).sort());
  });

  it("counts every film but names the three best documented, oldest first", async () => {
    db.findFilms.mockResolvedValue([
      film("early", 1960, null),
      film("b", 1970, 50),
      film("minor", 1975, 3),
      film("c", 1980, 90),
      film("d", 1990, 70),
    ]);
    const [pair] = await featuredPartnerships();
    expect(pair).toMatchObject({ count: 5, first: 1960, last: 1990 });
    expect(pair.films.map((f) => f.slug)).toEqual(["b", "c", "d"]);
  });

  it("drops a pair with fewer than three films, or a missing person", async () => {
    db.findFilms.mockResolvedValue([film("a", 1960, 1), film("b", 1961, 1)]);
    expect(await featuredPartnerships()).toEqual([]);

    db.findFilms.mockResolvedValue([film("a", 1960, 1), film("b", 1961, 1), film("c", 1962, 1)]);
    db.findPerson.mockImplementation(async ({ where }: { where: { slug: string } }) =>
      where.slug === FEATURED[0].partner ? null : { slug: where.slug, name: where.slug },
    );
    expect(await featuredPartnerships()).toHaveLength(FEATURED.length - 1);
  });
});
