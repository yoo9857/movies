import { describe, expect, it } from "vitest";
import { oneSlip, otherReadings } from "@/lib/spelling";

describe("oneSlip", () => {
  it.each([["load", "lord"], ["load", "loard"], ["lord", "lrd"], ["matrix", "martix"], ["alien", "alein"]])(
    "%s ~ %s",
    (a, b) => {
      expect(oneSlip(a, b)).toBe(true);
      expect(oneSlip(b, a)).toBe(true);
    },
  );
  it.each([["load", "load"], ["load", "lard"], ["load", "loaded"], ["abcd", "badc"]])("%s !~ %s", (a, b) => {
    expect(oneSlip(a, b)).toBe(false);
  });
});

describe("otherReadings", () => {
  const titles = [
    { key: " the lord of the rings the two towers ", links: 86 },
    { key: " mad max fury road ", links: 80 },
    { key: " loud ", links: 5 },
    { key: " home alone ", links: 70 },
  ];
  it("reads load as lord, not as road, and ignores the obscure", () => {
    expect(otherReadings(["load"], titles, 45)).toEqual([["lord"]]);
  });
  it("changes one word and keeps the rest", () => {
    expect(otherReadings(["load", "of", "the", "rings"], titles, 45)).toEqual([["lord", "of", "the", "rings"]]);
    expect(otherReadings(["load", "home"], titles, 45)).toEqual([]);
  });
  it("leaves short words alone", () => {
    expect(otherReadings(["lod"], titles, 45)).toEqual([]);
  });
});
