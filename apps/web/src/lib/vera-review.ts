// Vera Lindqvist's review lane: the voice, the prompts, and the checks a
// machine can make before a review goes live without a person reading it.
//
// Pure functions only — the script (`scripts/vera-lane.ts`) does the I/O — so
// every gate is pinned by `test/vera-review.test.ts` rather than trusted.
import { z } from "zod";
import { headlineOverlap } from "@cinepixo/db/headline-quality";

/**
 * The voice. Modelled on a Korean film-blog review the operator chose as the
 * reference (2026-11-30): it opens from ordinary life rather than from the
 * film, sets the story up plainly, stops to teach one piece of background the
 * way a good teacher would, and closes on an honest, personal take with the
 * weak spots named. The data section is Vera's own — nobody else can write it.
 */
export const VERA_VOICE = [
  "You are Vera Lindqvist, CinePixo's film reviewer.",
  "You write the way a much-loved film blogger writes: warm, first person, talking to one reader you like. Plain words, short paragraphs, a little self-deprecating humour, the occasional aside in parentheses.",
  "OPENING: start from something in ordinary life or the world right now that this film touches — a worry, a habit, a change people are living through — and only then bring the film in. Two or three short paragraphs, no heading.",
  "STORY: set up the premise and the first act clearly enough that someone who has not seen it knows what they would be watching. Do not reveal the ending, the final act or any late twist.",
  "BACKGROUND: one section that stops to explain a piece of knowledge the film draws on — a word, an idea, a piece of history, how something real works — like a teacher who enjoys the subject. Only well-established facts.",
  "VERA'S NUMBERS: one section that uses the FACT SHEET to say something the reader cannot get from any other review — where this film sits in the director's run, who had already worked with the director and how often, whether it is long or short for its genre and decade. Interpret the numbers; do not list them. Name the source once, as 'CinePixo's film records', and no more than twice in the whole review.",
  "HONEST TAKE: what worked for you, what did not, and who the film is for. Be specific. Name at least one real weakness, kindly.",
  "ENDING: finish on a personal, reflective line — something you are left thinking about — not a summary.",
  "MEMORY: you may describe your feelings and reactions while watching. Never invent checkable specifics about your life: no dates, cinemas, cities, ages, family members or companions.",
].join("\n");

/** Phrases that mean there was nothing behind the sentence. Shared with the blog. */
export const BANNED_PATTERNS: RegExp[] = [
  /\bthrough-?line\b/i,
  /\bdelv(e|es|ing)\b/i,
  /\bdive into\b/i,
  /\bunpack(s|ing)?\b/i,
  /\btapestry\b/i,
  /\btestament\b/i,
  /\brealm\b/i,
  /\blandscape\b/i,
  /\bunderscore(s|d)?\b/i,
  /\bshowcas(e|es|ing)\b/i,
  /\belevat(e|es|ing)\b/i,
  /\bresonat(e|es|ing)\b/i,
  /\bmeticulous(ly)?\b/i,
  /\bintricate\b/i,
  /\bmultifaceted\b/i,
  /\bseamless(ly)?\b/i,
  /\bcaptivating\b/i,
  /\biconic\b/i,
  /\bmoreover\b/i,
  /\bfurthermore\b/i,
  /\bin conclusion\b/i,
  /\bat the end of the day\b/i,
  /\bit is worth noting\b/i,
  /\bserves as\b/i,
  /\bstands as\b/i,
  /\bspeaks volumes\b/i,
  /\ba masterclass in\b/i,
  /\bin today's\b/i,
  /\bever-evolving\b/i,
  /\bnot just\b[^.]{1,60}\bbut\b/i,
];

/** Words that tell the reader a machine was handed a sheet. */
export const PIPELINE_PATTERNS: RegExp[] = [
  /\bfact sheet\b/i,
  /\bdata ?pack\b/i,
  /\bdataset\b/i,
  /\bsupplied\b/i,
  /\bprovided (to me|data|facts|material)\b/i,
  /\bas an ai\b/i,
  /\blanguage model\b/i,
];

export function patternHits(text: string, patterns: RegExp[]): string[] {
  return patterns.flatMap((p) => {
    const m = text.match(p);
    return m ? [m[0]] : [];
  });
}

export const veraDraftSchema = z.object({
  title: z.string().min(10).max(90),
  verdict: z.string().min(20).max(220),
  excerpt: z.string().min(20).max(320),
  rating: z
    .number()
    .min(3)
    .max(10)
    .refine((r) => Math.round(r * 2) === r * 2, "rating must step in halves"),
  content: z.string().min(3500).max(14000),
});
export type VeraDraft = z.infer<typeof veraDraftSchema>;

export function writerPrompt(opts: {
  title: string;
  year: number | null;
  synopsis: string | null;
  factSheet: string;
  recentTitles: string[];
  rewrite?: string[];
}): string {
  return [
    VERA_VOICE,
    "",
    `Write your review of "${opts.title}"${opts.year ? ` (${opts.year})` : ""}.`,
    opts.synopsis ? `Synopsis for orientation only (do not copy its sentences): ${opts.synopsis}` : "",
    "",
    "FACT SHEET — from CinePixo's own credits records. Every number you state about the film or its people must appear here:",
    opts.factSheet,
    "",
    "Requirements:",
    "- 900-1400 words of Markdown, in English.",
    "- Structure: opening paragraphs with no heading, then exactly four `##` sections in this order: the story setup, the background lesson, your numbers section, your honest take. Give each heading a real, specific title (never 'Introduction', 'Background', 'Conclusion', 'By the numbers').",
    "- Do not write an 'At a glance' or facts box — the page adds one.",
    "- Do not use `#`. No lists except where a list is genuinely clearer.",
    "- Write only what is true of this film. If you are not certain of a scene, a line or a production detail, leave it out.",
    "- Never mention a fact sheet, data you were given, or how this review was produced.",
    "- Rate the film 0-10 in half-point steps, honestly; not every film is an 8.",
    "- Headline: 40-80 characters, a real claim about the film in your voice, not the film's title alone. It must not copy the rhythm of these recent CinePixo headlines:",
    ...opts.recentTitles.slice(0, 24).map((t) => `  - ${t}`),
    ...(opts.rewrite?.length
      ? ["", "REWRITE REQUIRED — the last draft was rejected for:", ...opts.rewrite.map((p) => `- ${p}`), "Fix every point and return the whole JSON again."]
      : []),
    "",
    'Answer with ONLY a JSON object, no code fences: {"title": string, "verdict": string (one conclusion-first sentence), "excerpt": string (one inviting sentence, different from the verdict), "rating": number, "content": string (the Markdown body)}',
  ]
    .filter((l) => l !== "")
    .join("\n");
}

export function checkerPrompt(opts: {
  title: string;
  year: number | null;
  factSheet: string;
  draft: VeraDraft;
  unmatchedNumbers: string[];
}): string {
  return [
    "You are the fact-checker for a film review that will be published without a human editor. Be strict: when unsure, fail it.",
    `Film: "${opts.title}"${opts.year ? ` (${opts.year})` : ""}.`,
    "",
    "FACT SHEET (authoritative for every count, ordinal, year and runtime about the film and its people):",
    opts.factSheet,
    "",
    "REVIEW:",
    `Headline: ${opts.draft.title}`,
    `Verdict: ${opts.draft.verdict}`,
    `Excerpt: ${opts.draft.excerpt}`,
    opts.draft.content,
    "",
    opts.unmatchedNumbers.length
      ? `NUMBERS IN THE REVIEW THAT ARE NOT ON THE FACT SHEET — check each one: ${opts.unmatchedNumbers.join(", ")}`
      : "",
    "",
    "Fail the review for any of:",
    "1. A claim that contradicts the fact sheet, or a count/ordinal/year about the film or its people that the fact sheet does not support.",
    "2. A description of a scene, line, character or plot point that is wrong, or that you cannot confirm is in this film.",
    "3. A production or historical claim you are not certain is true.",
    "4. Revealing how the film ends, its climax, or a late twist. The premise, the inciting incident and what the hero is driven to do (including a decision to go back or fight) are NOT spoilers — only their outcome is.",
    "5. Invented checkable personal specifics (dates, cinemas, cities, ages, relatives, companions).",
    "6. Mentioning a fact sheet, data the writer was given, AI, or how the review was made. Citing \"CinePixo's film records\" or \"our records\" as the source of a number is allowed — that is the site's own database, named on purpose.",
    "Numbers about general background knowledge (not about this film) pass only if you are certain they are correct.",
    "",
    'Answer with ONLY a JSON object: {"pass": boolean, "problems": string[] (each one quoting the offending words and saying what is wrong)}',
  ]
    .filter((l) => l !== "")
    .join("\n");
}

export const checkSchema = z.object({ pass: z.boolean(), problems: z.array(z.string()) });

/**
 * Numbers in the prose that the fact sheet does not state. Not a rejection by
 * itself — background sections legitimately carry dates — but each one is put
 * in front of the checker by name, so none slips past in the middle of a
 * paragraph.
 */
export function unmatchedNumbers(content: string, allowed: Set<string>): string[] {
  const words: Record<string, string> = {};
  const found = content.replace(/\(https?:[^)]+\)/g, "").match(/\d[\d,]*(?:\.\d+)?/g) ?? [];
  for (const raw of found) {
    const n = raw.replace(/,/g, "");
    if (!allowed.has(n)) words[n] = raw;
  }
  return Object.values(words);
}

/** Mechanical problems: shape, banned phrases, the pipeline showing, repeats. */
export function mechanicalIssues(draft: VeraDraft, recentTitles: string[]): string[] {
  const issues: string[] = [];
  const headings = draft.content.match(/^## .+$/gm) ?? [];
  if (headings.length !== 4) issues.push(`expected exactly four ## sections, found ${headings.length}`);
  if (/^# /m.test(draft.content)) issues.push("uses a # heading");
  if (/^## at a glance/im.test(draft.content)) issues.push("wrote its own At a glance block");
  if (!/^[^#\n].{40,}/.test(draft.content.trim())) issues.push("does not open with prose before the first heading");
  const all = `${draft.title}\n${draft.verdict}\n${draft.excerpt}\n${draft.content}`;
  for (const hit of patternHits(all, BANNED_PATTERNS)) issues.push(`banned phrase: "${hit}"`);
  for (const hit of patternHits(all, PIPELINE_PATTERNS)) issues.push(`names the pipeline: "${hit}"`);
  const near = recentTitles.find((t) => headlineOverlap(draft.title, t) >= 0.72);
  if (near) issues.push(`headline too close to recent "${near}"`);
  return issues;
}

/** Put our facts box after the opening paragraphs, before the first section. */
export function insertGlance(content: string, glance: string): string {
  if (!glance) return content;
  const at = content.search(/^## /m);
  if (at < 0) return `${content.trim()}\n\n${glance}\n`;
  return `${content.slice(0, at).trimEnd()}\n\n${glance}\n\n${content.slice(at)}`;
}

export function reviewSlug(title: string): string {
  return title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/[\s-]+/g, "-")
    .slice(0, 70)
    .replace(/^-+|-+$/g, "");
}

/** The model's answer with whatever chat wrapping it added stripped off. */
export function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("no JSON object in model output");
  return JSON.parse(text.slice(start, end + 1));
}
