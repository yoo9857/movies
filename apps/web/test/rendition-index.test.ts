import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A rendition must say what its page says. Until 2026-12-28 every film's and
 * person's `.md` answered `index, follow` while the page said `noindex` — some
 * 330,000 thin duplicates, each advertised in a `Link` header.
 */
const db = vi.hoisted(() => ({
  person: { findUnique: vi.fn() },
  movie: { findUnique: vi.fn() },
  review: { findFirst: vi.fn(), findMany: vi.fn() },
  critic: { findUnique: vi.fn() },
  postPerson: { count: vi.fn() },
}));
vi.mock("@cinepixo/db", () => ({ prisma: db }));

import { GET as critic } from "@/app/md/critics/[slug]/route";
import { GET as movie } from "@/app/md/movies/[slug]/route";
import { GET as person } from "@/app/md/people/[slug]/route";
import { GET as review } from "@/app/md/reviews/[slug]/route";
import nextConfig from "../next.config";

const now = new Date("2026-12-28T00:00:00.000Z");
const long = "word ".repeat(150);
const robots = async (get: typeof person) => {
  const res = await get(new Request("http://localhost/x"), { params: Promise.resolve({ slug: "x" }) });
  expect(res.status).toBe(200);
  return res.headers.get("X-Robots-Tag");
};

const film = {
  id: "m", slug: "x", title: "X", releaseDate: null, updatedAt: now, createdAt: now,
  genres: [], keywords: [], countries: [], cast: [], crew: [], topics: [], reviews: [],
};
const writing = (content: string) => ({
  slug: "x", title: "X", content, rating: 7, verdict: null, excerpt: null, tags: [],
  publishedAt: now, updatedAt: now, createdAt: now,
  author: { username: "u", displayName: null }, movie: film,
});
const someone = {
  id: "p", slug: "x", name: "X", bio: null, notes: null, birthDate: null, deathDate: null,
  occupations: [], updatedAt: now, castRoles: [], crewRoles: [],
};

beforeEach(() => {
  db.review.findMany.mockResolvedValue([]);
  db.postPerson.count.mockResolvedValue(0);
});

describe("Markdown renditions follow their page's index rule", () => {
  it("people", async () => {
    db.person.findUnique.mockResolvedValue(someone);
    expect(await robots(person)).toBe("noindex, follow");
    db.person.findUnique.mockResolvedValue({ ...someone, bio: long });
    expect(await robots(person)).toBe("index, follow");
  });

  it("movies", async () => {
    db.movie.findUnique.mockResolvedValue(film);
    expect(await robots(movie)).toBe("noindex, follow");
    db.movie.findUnique.mockResolvedValue({ ...film, reviews: [writing(long)] });
    expect(await robots(movie)).toBe("index, follow");
  });

  it("reviews", async () => {
    db.review.findFirst.mockResolvedValue(writing("Good."));
    expect(await robots(review)).toBe("noindex, follow");
    db.review.findFirst.mockResolvedValue(writing(long));
    expect(await robots(review)).toBe("index, follow");
  });

  it("critics", async () => {
    const profile = { slug: "x", name: "X", bio: "Short.", links: [], updatedAt: now };
    db.critic.findUnique.mockResolvedValue(profile);
    expect(await robots(critic)).toBe("noindex, follow");
    db.critic.findUnique.mockResolvedValue({ ...profile, bio: long });
    expect(await robots(critic)).toBe("index, follow");
  });
});

describe("share cards", () => {
  it("are kept out of the index on film and person pages", async () => {
    const rules = await nextConfig.headers!();
    for (const section of ["movies", "people"]) {
      const rule = rules.find((r) => r.source.startsWith(`/${section}/:slug/:card(opengraph-image`));
      expect(rule?.headers).toEqual([{ key: "X-Robots-Tag", value: "noindex" }]);
    }
  });
});
