// What to call a film on an English page when Wikidata has no English title.
// Pure, so the choice can be tested without a network or a database.

/** Latin letters only: the site is in English, and a slug needs something to hold. */
export const readable = (v: string | undefined | null): string | null =>
  v && /[a-z0-9]/i.test(v) && !/[^\p{Script=Latin}\p{Script=Common}\p{M}]/u.test(v) ? v : null;

/** Widely read editions first, so a French film is not introduced by its Hungarian title. */
const ORDER = ["en", "mul", "en-gb", "en-us", "en-ca", "fr", "de", "es", "it", "pt", "pt-br", "nl", "sv", "da", "nb", "fi", "pl", "cs", "id"];

/** "Le Lièvre (film, 2026)" is an article's name; the film is "Le Lièvre". */
const withoutQualifier = (v: string) => v.replace(/\s*\([^()]*(film|movie|\b\d{4}\b)[^()]*\)\s*$/i, "").trim() || v;

/**
 * An English label is usually the plain title, but 130 films arrived as
 * "The Pledge (film)" (2026-12-25). Only a bracket that says film or movie goes:
 * "(500) Days of Summer" and a year in brackets may be the real name. The other
 * words are what Vietnamese, Malay and Spanish pages write there.
 */
export const filmTitle = (v: string) =>
  v.replace(/\s*\([^()]*\b(film|movie|phim|filem|película)\b[^()]*\)\s*$/i, "").trim() || v;

/** `labels` is "lang=title" joined by "@@", the shape the import query returns. */
export function latinTitle(original: string | undefined, labels: string | undefined): string | null {
  const own = readable(original);
  if (own) return own;
  const byLang = new Map<string, string>();
  for (const part of (labels ?? "").split("@@")) {
    const at = part.indexOf("=");
    const title = at > 0 ? readable(part.slice(at + 1).trim()) : null;
    if (title) byLang.set(part.slice(0, at), withoutQualifier(title));
  }
  for (const lang of ORDER) {
    const hit = byLang.get(lang);
    if (hit) return hit;
  }
  return [...byLang.entries()].sort(([a], [b]) => a.localeCompare(b))[0]?.[1] ?? null;
}
