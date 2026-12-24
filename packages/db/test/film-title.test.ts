import { describe, expect, it } from "vitest";
import { latinTitle, readable } from "../prisma/film-title";

describe("latinTitle", () => {
  it("prefers the film's own title when it is in Latin letters", () => {
    expect(latinTitle("Fêlés", "hu=Boldogságterápia")).toBe("Fêlés");
  });
  it("takes a widely read edition over an alphabetically earlier one", () => {
    expect(latinTitle(undefined, "da=Haren@@fr=Le Lièvre (film, 2026)@@ko=산토끼")).toBe("Le Lièvre");
  });
  it("keeps parentheses that belong to the title", () => {
    expect(latinTitle(undefined, "it=Quasi (Grazia)")).toBe("Quasi (Grazia)");
  });
  it("gives nothing for a title no English page can print", () => {
    expect(latinTitle("짱구", "ja=チャング@@ko=짱구")).toBeNull();
    expect(readable("올공, 2030 나라를 살리다")).toBeNull();
    expect(readable("!!!")).toBeNull();
  });
});
