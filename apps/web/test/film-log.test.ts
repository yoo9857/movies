import { filmLogInputSchema } from "@cinepixo/shared";
import { describe, expect, it } from "vitest";
import { safeNext } from "@/lib/next-path";

const ok = (v: unknown) => filmLogInputSchema.safeParse(v).success;

describe("a member's film record", () => {
  it("is complete with a score alone", () => {
    expect(filmLogInputSchema.parse({ rating: 7.5 })).toEqual({ rating: 7.5 });
  });
  it("clears a line that was emptied", () => {
    expect(filmLogInputSchema.parse({ note: "  " })).toEqual({ note: null });
  });
  it.each(["see https://x.test", "www.spam.test", "cheap at deals.shop"])("refuses a link: %s", (note) => {
    expect(ok({ note })).toBe(false);
  });
  it("lets ordinary punctuation through", () => {
    expect(ok({ note: "Slow... then not. 10/10, honestly." })).toBe(true);
  });
  it("refuses a day that has not come, and a score off the scale", () => {
    expect(ok({ watchedOn: "2999-01-01" })).toBe(false);
    expect(ok({ watchedOn: "2024-02-30" })).toBe(false);
    expect(ok({ rating: 7.3 })).toBe(false);
    expect(ok({ rating: 11 })).toBe(false);
  });
  it("survives the trip through sign-up", () => {
    expect(safeNext("/movies/heat-1995?rate=8#seen")).toBe("/movies/heat-1995?rate=8#seen");
  });
});
