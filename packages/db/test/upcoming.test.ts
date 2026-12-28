import { describe, expect, it } from "vitest";
import { filmDates, isFiled, julianAsTyped, releaseDay } from "../prisma/upcoming";

describe("filmDates", () => {
  it("reads every release and puts the earliest first", () => {
    expect(filmDates("| released = {{Film date|2027|1|29|United States|2027|1|21|Italy}}")).toEqual(["2027-01-21", "2027-01-29"]);
  });
  it("is not thrown by a piped link, a reference or a named parameter", () => {
    const text = "{{Infobox film\n| released = {{Film date|df=y|2027|1|24|[[Sundance Film Festival|Sundance]]|ref1=<ref>{{cite web|date=2026|title=x}}</ref>|2027|04|02}}\n}}";
    expect(filmDates(text)).toEqual(["2027-01-24", "2027-04-02"]);
  });
  it("keeps a year or a month as no more than that", () => {
    expect(filmDates("{{Filmdate|2027}}")).toEqual(["2027"]);
    expect(filmDates("{{film date|2027|6}}")).toEqual(["2027-06"]);
  });
  it("ignores a template that was commented out", () => {
    expect(filmDates("<!-- {{Film date|2027|5|5}} -->")).toEqual([]);
  });
});

describe("releaseDay", () => {
  it("takes the first country when the sources are days apart", () => {
    expect(releaseDay(["2027-01-15"], ["2027-01-14"])).toBe("2027-01-14");
  });
  it("follows the article when a film has moved", () => {
    expect(releaseDay(["2027-10-22"], ["2027-05-21"])).toBe("2027-10-22");
  });
  it("never calls a bare year a release day", () => {
    expect(releaseDay(["2027"], ["2027-01-01"])).toBeNull();
    expect(releaseDay([], ["2027-01-01", "2027-09-17"])).toBe("2027-09-17");
  });
});

describe("julianAsTyped", () => {
  it("gives back the festival day that was typed", () => {
    expect(julianAsTyped("2027-02-04")).toBe("2027-01-22");
    expect(julianAsTyped("2027-01-08")).toBe("2026-12-26");
  });
});

describe("isFiled", () => {
  it("lets English overrule, and a film's own edition speak when English is silent", () => {
    expect(isFiled({ editions: ["en"], article: null, undatedInEnglish: false })).toBe(true);
    expect(isFiled({ editions: ["ja"], article: null, undatedInEnglish: false })).toBe(true);
    expect(isFiled({ editions: ["uk"], article: null, undatedInEnglish: true })).toBe(false);
    expect(isFiled({ editions: [], article: null, undatedInEnglish: false })).toBe(false);
  });
});
