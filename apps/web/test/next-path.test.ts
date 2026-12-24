import { describe, expect, it } from "vitest";
import { safeNext } from "@/lib/next-path";

describe("safeNext", () => {
  it("keeps a path on this site, query included", () => {
    expect(safeNext("/write?movie=abc")).toBe("/write?movie=abc");
  });
  it("refuses anything a browser would take to another host", () => {
    for (const bad of ["//evil.example", "/\\\\evil.example", "https://evil.example", "javascript:alert(1)", "/\t/evil.example", "write", "", undefined, ["/a", "/b"]]) {
      expect(safeNext(bad as string)).toBeNull();
    }
  });
});
