// What a page in the browser needs of this package, without zod. A client component
// that imports one constant from "@cinepixo/shared" ships the whole validator to every
// reader (34 KB on each film page until 2026-12-28): import "@cinepixo/shared/text".

/** The longest line a member may write about a film. */
export const FILM_NOTE_MAX = 200;

// ── Reading helpers ──────────────────────────────────────────────

// Words per minute for prose; deliberately conservative for criticism.
const WPM = 220;

export function readingMinutes(markdown: string): number {
  const words = markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#>*_`~\[\]()!|:-]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  // CJK has no spaces — count characters and treat ~500/min
  const cjk = (markdown.match(/[ㄱ-힝一-鿿぀-ヿ]/g) ?? []).length;
  const minutes = words / WPM + cjk / 500;
  return Math.max(1, Math.round(minutes));
}

export function countWords(markdown: string): number {
  const latin = markdown.trim().split(/\s+/).filter(Boolean).length;
  const cjk = (markdown.match(/[ㄱ-힝一-鿿぀-ヿ]/g) ?? []).length;
  return cjk > latin ? cjk : latin;
}

// Section headings (## / ###) for the table of contents. Slugs match the ids
// the renderer assigns, so anchors line up.
export function headingSlug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9가-힣\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 80);
}

export function extractHeadings(markdown: string): { level: 2 | 3; text: string; id: string }[] {
  const out: { level: 2 | 3; text: string; id: string }[] = [];
  const seen = new Map<string, number>();
  // ignore headings inside fenced code
  const body = markdown.replace(/```[\s\S]*?```/g, "");
  for (const line of body.split("\n")) {
    const m = /^(##|###)\s+(.+?)\s*$/.exec(line);
    if (!m) continue;
    const text = m[2].replace(/[*_`]/g, "").trim();
    let id = headingSlug(text) || "section";
    const n = seen.get(id) ?? 0;
    seen.set(id, n + 1);
    if (n > 0) id = `${id}-${n + 1}`;
    out.push({ level: m[1] === "##" ? 2 : 3, text, id });
  }
  return out;
}
