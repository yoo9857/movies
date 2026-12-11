// The pure half of `prisma/revise-posts.ts`: exact-once replacement over a
// Markdown body. Kept free of the database so the rule itself can be tested.
const lf = (s: string) => s.replace(/\r\n/g, "\n");

/** The revised body, or the edits that did not match exactly once. */
export function revise(
  content: string,
  edits: { find: string; replace: string }[],
): { content: string } | { misses: string[] } {
  let body = lf(content);
  const misses: string[] = [];
  for (const { find, replace } of edits) {
    const needle = lf(find);
    const hits = body.split(needle).length - 1;
    if (hits !== 1) {
      misses.push(`${hits}× "${needle.slice(0, 60)}${needle.length > 60 ? "…" : ""}"`);
      continue;
    }
    body = body.replace(needle, () => lf(replace));
  }
  if (misses.length > 0) return { misses };
  // A deleted paragraph leaves its blank lines behind on both sides.
  return { content: body.replace(/\n{3,}/g, "\n\n").trim() + "\n" };
}
