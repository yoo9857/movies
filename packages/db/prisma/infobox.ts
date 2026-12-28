// What a film's own article says in its infobox, read from the wikitext. Pure, so
// the parsing is pinned by packages/db/test/infobox.test.ts.
import type { Name } from "./listed-films";

/** Cut at a separator only where no template and no link is open. */
function cut(text: string, separator: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < text.length; i++) {
    const two = text.slice(i, i + 2);
    if (two === "{{" || two === "[[") { depth++; i++; }
    else if (two === "}}" || two === "]]") { depth--; i++; }
    else if (depth === 0 && text[i] === separator) { parts.push(text.slice(from, i)); from = i + 1; }
  }
  return [...parts, text.slice(from)];
}

/** The film infobox as its fields: { director: "[[Teyana Taylor]]", … }. */
export function infobox(wikitext: string): Map<string, string> {
  const text = wikitext
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<ref[^>]*\/>/gi, "")
    .replace(/<ref[\s\S]*?<\/ref>/gi, "");
  const start = text.search(/\{\{\s*Infobox film\b/i);
  if (start < 0) return new Map();
  let depth = 0;
  let end = start;
  for (; end < text.length; end++) {
    if (text.startsWith("{{", end)) { depth++; end++; }
    else if (text.startsWith("}}", end) && (end++, --depth === 0)) break;
  }
  const fields = new Map<string, string>();
  for (const part of cut(text.slice(start + 2, end - 1), "|").slice(1)) {
    const at = part.indexOf("=");
    if (at > 0 && part.slice(at + 1).trim()) fields.set(part.slice(0, at).trim().toLowerCase(), part.slice(at + 1).trim());
  }
  return fields;
}

/** "{{ubl|[[Ice Cube]]|Meghan Malloy}}" → names, each with its article if it has one. */
export function wikiNames(value: string | undefined): Name[] {
  if (!value) return [];
  const articles: string[] = [];
  let text = value
    .replace(/\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g, (_, article: string, shown?: string) =>
      // [[#Cast|…]] and [[File:…]] are not people.
      /[#:]/.test(article) ? (shown ?? "") : `\u0001${articles.push(article.replace(/_/g, " ").trim()) - 1}\u0002${shown || article}`,
    )
    // {{ill|Name|es}} is somebody with an article only in Spanish.
    .replace(/\{\{\s*(?:ill|interlanguage link)\s*\|([^|}]+)[^}]*\}\}/gi, "$1");
  // Lists and wrappers, inside out: "{{ubl|a|b}}" → "a\nb", "{{nowrap|a}}" → "a".
  // A footnote is not a name, and {{nihongo}} says one name three ways.
  for (let last = ""; last !== text; ) {
    last = text;
    text = text.replace(/\{\{([^{}]*)\}\}/g, (_, inside: string) => {
      const [template, ...values] = inside.split("|");
      if (/^\s*(?:efn|refn|sfn|notetag|note|r|rp|cn|citation needed|flagicon|nihongo foot)\b/i.test(template)) return "";
      const names = values.filter((p) => !/^\s*[\w-]+\s*=/.test(p));
      return (/^\s*nihongo/i.test(template) ? names.slice(0, 1) : names).join("\n");
    });
  }
  return text
    .replace(/<br\s*\/?>|\*/gi, "\n")
    .replace(/<[^>]+>|'{2,}|\{\{|\}\}/g, "")
    .replace(/&nbsp;/g, " ")
    .split(/[\n,;•·]|\s(?:&|and)\s+(?=\u0001)/)
    .map((part) => ({
      name: part.replace(/\u0001\d+\u0002/g, "").replace(/\s*\([^)]*\)?\s*$/, "").trim(),
      article: articles[Number(part.match(/\u0001(\d+)\u0002/)?.[1])] ?? null,
    }))
    .filter((n) => /\p{L}{2}/u.test(n.name) && n.name.length < 60 && !/^(TBA|TBD|see below|and)$/i.test(n.name));
}

/** "104 minutes" → 104; the first cut listed when there are several. */
export function minutes(value: string | undefined): number | null {
  const n = Number(value?.match(/(\d{2,3})\s*(?:minutes|min\b)/i)?.[1] ?? value?.match(/\bduration\|m=(\d+)/i)?.[1]);
  return n >= 40 && n <= 600 ? n : null;
}
