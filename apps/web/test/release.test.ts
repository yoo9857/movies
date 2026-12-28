import { describe, expect, it } from "vitest";
import { isReleased, opening, releaseIso, releasedSince, upcoming } from "@/lib/release";

const newYearsDay = new Date("2027-01-01T09:00:00Z");

describe("a film dated only to a year", () => {
  it("does not open on New Year's Day", () => {
    expect(isReleased("2027-01-01", newYearsDay)).toBe(false);
    expect(isReleased("2027-01-01", new Date("2027-08-01"))).toBe(false);
    expect(releasedSince(new Date("2025-01-01"), newYearsDay).not).toEqual(new Date("2027-01-01T00:00:00Z"));
  });
  it("is published as the year", () => {
    expect(releaseIso("2027-01-01")).toBe("2027");
    expect(releaseIso(new Date("2027-06-30"))).toBe("2027-06-30");
    expect(releaseIso(null)).toBeUndefined();
  });
});

describe("isReleased", () => {
  it("follows the day otherwise, and an older year has long passed", () => {
    expect(isReleased("2026-12-28", new Date("2026-12-28T08:00:00Z"))).toBe(true);
    expect(isReleased("2027-03-19", newYearsDay)).toBe(false);
    expect(isReleased("2026-01-01", newYearsDay)).toBe(true);
    expect(isReleased(null)).toBe(false);
  });
});

describe("opening", () => {
  const today = new Date("2026-12-28");
  it("names the day, or only the year, while the film is ahead", () => {
    expect(opening("2027-03-19", today)).toBe("Opens 19 March 2027");
    expect(opening("2027-01-01", today)).toBe("Expected 2027");
  });
  it("says nothing about a film that is out, or whose year has begun", () => {
    expect(opening("2026-12-25", today)).toBeNull();
    expect(opening("2027-01-01", new Date("2027-01-02"))).toBeNull();
  });
});

describe("upcoming", () => {
  it("keeps this year's undated films until summer", () => {
    expect(upcoming(new Date("2027-02-01"))).toHaveProperty("OR");
    expect(upcoming(new Date("2027-07-01"))).not.toHaveProperty("OR");
  });
});
