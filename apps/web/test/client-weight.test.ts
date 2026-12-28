import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(import.meta.dirname, "../src");
const files = readdirSync(SRC, { recursive: true, encoding: "utf8" }).map((f) => f.replaceAll("\\", "/"));

describe("what readers download", () => {
  // One constant imported from the package root put zod, 34 KB, on every film page.
  it("does not include the validator", () => {
    const heavy = files.filter((f) => {
      if (!/\.tsx?$/.test(f) || f.includes("admin/")) return false;
      const code = readFileSync(path.join(SRC, f), "utf8");
      return /^(\/\/.*\s*)*"use client"/.test(code) && /^(?!import type).*from "(zod|@cinepixo\/shared)"/m.test(code);
    });
    expect(heavy).toEqual([]);
  });
});

describe("what readers wait for", () => {
  // A loading.tsx makes the page stream: its content waits 300 ms behind the skeleton,
  // and a missing film answers 200, because the status has already left.
  it("is the page and not a skeleton of it", () => {
    expect(files.filter((f) => f.startsWith("app/(site)/") && f.endsWith("/loading.tsx"))).toEqual(["app/(site)/search/loading.tsx"]);
  });
});
