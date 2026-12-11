import { describe, expect, it } from "vitest";
import { revise } from "../src/revise-post";

const body = "First paragraph.\n\nFiller that says nothing.\n\nLast paragraph, with a fact.\n";

describe("revise", () => {
  it("rewords a sentence and leaves the rest byte-identical", () => {
    expect(revise(body, [{ find: "with a fact", replace: "with the fact" }])).toEqual({
      content: "First paragraph.\n\nFiller that says nothing.\n\nLast paragraph, with the fact.\n",
    });
  });

  it("deletes a paragraph without leaving a hole where it stood", () => {
    expect(revise(body, [{ find: "Filler that says nothing.", replace: "" }])).toEqual({
      content: "First paragraph.\n\nLast paragraph, with a fact.\n",
    });
  });

  it("refuses the whole post when one edit matches nothing or matches twice", () => {
    // Half of a reviewed set of changes is a piece nobody reviewed.
    const result = revise(body, [
      { find: "with a fact", replace: "x" },
      { find: "not in the piece", replace: "y" },
      { find: "paragraph", replace: "z" },
    ]);
    expect("misses" in result && result.misses).toHaveLength(2);
  });

  it("matches a job written with LF against a body stored with CRLF", () => {
    expect(revise("One.\r\n\r\nTwo.\r\n", [{ find: "One.\n\nTwo.", replace: "Both." }])).toEqual({
      content: "Both.\n",
    });
  });
});
