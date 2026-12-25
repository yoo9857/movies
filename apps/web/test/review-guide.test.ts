import { describe, expect, it } from "vitest";
import { reviewSearchTitle, titleAdvice } from "@/lib/review-guide";

describe("reviewSearchTitle", () => {
  it("names the film a headline leaves out", () => {
    expect(reviewSearchTitle("The Tree at the End", "Landscape in the Mist", 1988)).toBe(
      "Landscape in the Mist (1988) review: The Tree at the End",
    );
    expect(reviewSearchTitle("so..?", "Avengers: Doomsday", null)).toBe("Avengers: Doomsday review: so..?");
  });

  it("does not name it twice, whatever the punctuation", () => {
    const title = "Marty Supreme: The Ball Never Stops";
    expect(reviewSearchTitle(title, "Marty Supreme", 2025)).toBe(title);
    // "Her" inside "Where" is not the film.
    expect(reviewSearchTitle("Where It Hurts", "Her", 2013)).toBe("Her (2013) review: Where It Hurts");
  });
});

describe("titleAdvice", () => {
  it("speaks up for a title that says nothing", () => {
    expect(titleAdvice("so..?", "Avengers: Doomsday")).toMatch(/opinion/);
    expect(titleAdvice("Young hearts", "Young Hearts")).toMatch(/added for you/);
    expect(titleAdvice("Young Hearts Review", "Young Hearts")).toMatch(/added for you/);
  });

  it("stays quiet for an empty field and for a real headline", () => {
    expect(titleAdvice("  ", "Heat")).toBeNull();
    expect(titleAdvice("The Tree at the End", "Landscape in the Mist")).toBeNull();
    expect(titleAdvice("계단으로 그린 계급의 지도 한 장", "Parasite")).toBeNull();
  });
});
