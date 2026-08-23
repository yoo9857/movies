const STOPWORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "but", "by", "for", "from", "has",
  "have", "in", "into", "is", "it", "its", "not", "of", "on", "or", "that", "the",
  "their", "this", "to", "was", "were", "with",
]);

function tokens(title: string): Set<string> {
  return new Set(
    title
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .split(/\s+/)
      .filter((word) => word.length >= 3 && !STOPWORDS.has(word)),
  );
}

/** How much of the shorter headline is already present in the longer one. */
export function headlineOverlap(a: string, b: string): number {
  const left = tokens(a);
  const right = tokens(b);
  const [small, large] = left.size <= right.size ? [left, right] : [right, left];
  if (small.size === 0) return 0;
  let shared = 0;
  for (const word of small) if (large.has(word)) shared++;
  return shared / small.size;
}

export interface HeadlineCheck {
  title: string;
  recentTitles: string[];
}

/** Mechanical failures worth spending one rewrite on after generation. */
export function generatedHeadlineIssues({ title, recentTitles }: HeadlineCheck): string[] {
  const issues: string[] = [];
  if (title.length > 90) issues.push(`headline is ${title.length} characters; the generated limit is 90`);
  const near = recentTitles.find((other) => headlineOverlap(title, other) >= 0.72);
  if (near) issues.push(`headline is too close to a recent CinePixo headline: "${near}"`);
  return issues;
}
