import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({
  ApiError: class extends Error {
    constructor(
      readonly status: number,
      message: string,
    ) {
      super(message);
    }
  },
}));

import { assertOut } from "@/lib/film-out";

describe("assertOut", () => {
  it("refuses a score for a film nobody has been shown, and says when", () => {
    const nextYear = new Date(Date.UTC(new Date().getUTCFullYear() + 1, 5, 30));
    expect(() => assertOut({ releaseDate: nextYear })).toThrow(/not out yet\. Opens 30 June/);
  });
  it("lets through what is out, and what has no date to go by", () => {
    expect(() => assertOut({ releaseDate: new Date("2019-05-30") })).not.toThrow();
    expect(() => assertOut({ releaseDate: null })).not.toThrow();
  });
});
