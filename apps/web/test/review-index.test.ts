import { describe, expect, it } from "vitest";
import { MIN_REVIEW_WORDS, reviewIsIndexable, reviewWordCount } from "@/lib/review-index";

describe("reviewIsIndexable", () => {
  it("does not offer a one-line note", () => {
    expect(reviewIsIndexable({ content: "It was a good movie." })).toBe(false);
  });

  it("offers a review at the floor and not one word under it", () => {
    expect(reviewIsIndexable({ content: "word ".repeat(MIN_REVIEW_WORDS) })).toBe(true);
    expect(reviewIsIndexable({ content: "word ".repeat(MIN_REVIEW_WORDS - 1) })).toBe(false);
  });

  it("does not count markdown punctuation or emoji as words", () => {
    expect(reviewWordCount("## --- 🔥 🔥 *** good")).toBe(1);
  });
});
