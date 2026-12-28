import { describe, expect, it, vi } from "vitest";

vi.mock("@cinepixo/db", () => ({ prisma: {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers() }));

import { bearerToken, hashToken } from "@/lib/app-session";
import { byline, filmCard, filmRef, provenance, reviewCard } from "@/lib/app-shapes";

const film = { id: "m1", slug: "heat-1995", title: "Heat", image: "https://cdn.example/a.webp", releaseDate: new Date("1995-12-15"), director: "Michael Mann", genres: ["Crime"], reviews: [{ rating: 9 }, { rating: 8 }] };

describe("what the app reads", () => {
  // An installed app cannot be changed: a field may join this list, never leave it.
  it("keeps every field a film card was shipped with", () => {
    expect(filmCard(film)).toEqual({
      id: "m1", slug: "heat-1995", title: "Heat", year: 1995, opens: null, released: "1995-12-15",
      poster: "https://cdn.example/a.webp", director: "Michael Mann", genres: ["Crime"], score: 8.5, reviewCount: 2,
    });
  });
  it("says null, not nothing, and never divides by no reviews", () => {
    expect(filmCard({ id: "m", slug: "s", title: "T", image: null, releaseDate: null })).toEqual({
      id: "m", slug: "s", title: "T", year: null, opens: null, released: null, poster: null, director: null, genres: [], score: null, reviewCount: 0,
    });
  });
  it("reads a date that came back from a cache as a string", () => {
    expect(filmRef({ slug: "s", title: "T", image: null, releaseDate: "1995-12-15T00:00:00.000Z" }).year).toBe(1995);
    expect(filmCard({ ...film, releaseDate: "2999-03-19T00:00:00.000Z" }).opens).toBe("Opens 19 March 2999");
    expect(filmCard({ ...film, releaseDate: "2999-01-01T00:00:00.000Z" })).toMatchObject({ opens: "Expected 2999", released: "2999" });
  });
  it("labels a house voice and shows no face for it", () => {
    expect(byline({ username: "vera_lindqvist", displayName: "Vera Lindqvist", avatarUrl: "https://cdn.example/v.webp" })).toEqual({
      username: "vera_lindqvist", name: "Vera Lindqvist", avatar: null, isHouseVoice: true,
    });
    expect(byline({ username: "sam", displayName: null })).toEqual({ username: "sam", name: "sam", avatar: null, isHouseVoice: false });
  });
  it("gives a review its reading time, not its text", () => {
    const card = reviewCard({ slug: "r", title: "R", excerpt: null, rating: 8, spoilers: "NONE", publishedAt: new Date("2026-12-01"), content: "word ".repeat(660), helpfulCount: 0, author: { username: "sam", displayName: "Sam" }, movie: film });
    expect(card.minutes).toBe(3);
    expect(card).not.toHaveProperty("content");
  });
  it("carries a credit whenever there is one to carry", () => {
    expect(provenance(null, null, null, null)).toBeNull();
    expect(provenance("A. Person", "CC BY 4.0", null, null)).toEqual({ credit: "A. Person", license: "CC BY 4.0", licenseUrl: null, sourceUrl: null });
  });
});

describe("app tokens", () => {
  it("reads only a token of ours, whole", () => {
    const token = `cpx_${"a".repeat(43)}`;
    expect(bearerToken(`Bearer ${token}`)).toBe(token);
    for (const bad of [null, "", token, `Bearer ${token}x`, `Bearer ${token.slice(0, -1)}`, "Bearer eyJhbGciOi.J9.x", `Bearer ${token} `]) {
      expect(bearerToken(bad)).toBeNull();
    }
  });
  it("stores what the database accepts, and not the token", () => {
    expect(hashToken("cpx_x")).toMatch(/^[0-9a-f]{64}$/);
  });
});
