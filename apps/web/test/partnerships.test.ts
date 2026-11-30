import { describe, expect, it } from "vitest";
import { cleanQuery, parseCraft, parseDecade, roleLabel } from "@/lib/partnerships";

describe("name queries", () => {
  it("normalises spaces and takes LIKE wildcards literally", () => {
    expect(cleanQuery("  Robert   De  Niro ")).toBe("Robert De Niro");
    expect(cleanQuery("100%_\\")).toBe("100");
  });
});

describe("partnership filters", () => {
  it("accepts only known crafts, defaulting to cinematography", () => {
    expect(parseCraft("editing")).toBe("editing");
    expect(parseCraft("producing")).toBe("cinematography");
    expect(parseCraft(undefined)).toBe("cinematography");
    expect(parseCraft("constructor")).toBe("cinematography"); // not an own key of CRAFTS
  });

  it("accepts only listed decades", () => {
    expect(parseDecade("1990")).toBe(1990);
    expect(parseDecade("1995")).toBeNull();
    expect(parseDecade("1990; drop table")).toBeNull();
    expect(parseDecade(undefined)).toBeNull();
  });

  it("names roles in plain words", () => {
    expect(roleLabel(["Director", "Screenplay"])).toBe("director, writer");
    expect(roleLabel(["Cast"])).toBe("actor");
  });
});
