import { describe, expect, it } from "vitest";
import { isArchivedPost, NEWS_ARCHIVE_BEFORE } from "@/lib/news-archive";

describe("the news archive", () => {
  it("holds everything the news lane published", () => {
    expect(isArchivedPost({ publishedAt: new Date("2026-08-06T09:00:00Z") })).toBe(true);
    expect(isArchivedPost({ publishedAt: "2026-09-14T12:06:00Z" })).toBe(true);
  });

  it("does not hold a post published under the new desk", () => {
    expect(isArchivedPost({ publishedAt: NEWS_ARCHIVE_BEFORE })).toBe(false);
    expect(isArchivedPost({ publishedAt: new Date("2026-12-02") })).toBe(false);
  });

  it("lets go of an archived post a person has reviewed, and only that one", () => {
    const published = { publishedAt: new Date("2026-08-06T09:00:00Z") };
    expect(isArchivedPost({ ...published, reviewedAt: new Date("2026-12-12") })).toBe(false);
    expect(isArchivedPost({ ...published, reviewedAt: null })).toBe(true);
  });

  it("does not hold a draft, which has no date", () => {
    expect(isArchivedPost({ publishedAt: null })).toBe(false);
  });
});
