// Films that are not out yet, and the two things Wikidata gets wrong about them:
// it often has no release date at all, and some of the dates it has are 13 days
// late. Wikipedia fills both. The functions are pure where they can be, so the
// choices are pinned by packages/db/test/upcoming.test.ts.
import { SITE_AGENT } from "../../shared/src/index";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** "Sometime in 2027" is stored as 1 January 2027, on Wikidata and here. */
export const isPlaceholder = (day: string) => day.endsWith("-01-01");
export const isoDate = (d: Date) => d.toISOString().slice(0, 10);

/**
 * The dates in an article's `{{Film date|2027|1|22|Sundance|2027|3|5|US}}`,
 * earliest first: "2027-01-22", or "2027-03" and "2027" where no day is known.
 */
export function filmDates(wikitext: string): string[] {
  const text = wikitext
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<ref[^>]*\/>/gi, "")
    .replace(/<ref[\s\S]*?<\/ref>/gi, "")
    // A piped link carries a "|" that is not a parameter: [[Sundance Film Festival|Sundance]].
    .replace(/\[\[[^\]]*\]\]/g, "");
  const start = text.search(/\{\{\s*film ?date(?: and age)?\s*\|/i);
  if (start < 0) return [];
  let depth = 0;
  let end = start;
  for (; end < text.length; end++) {
    if (text.startsWith("{{", end)) { depth++; end++; }
    else if (text.startsWith("}}", end) && (end++, --depth === 0)) break;
  }
  const inside = text.slice(start + 2, end - 1).replace(/\{\{[^{}]*\}\}/g, "");
  const parts = inside.split("|").slice(1).map((s) => s.trim()).filter((s) => !s.includes("="));
  const upTo = (v: string | undefined, max: number) =>
    v && /^\d{1,2}$/.test(v) && Number(v) >= 1 && Number(v) <= max ? v.padStart(2, "0") : null;
  const dates: string[] = [];
  for (let i = 0; i < parts.length; i++) {
    if (!/^20\d\d$/.test(parts[i])) continue;
    const month = upTo(parts[i + 1], 12);
    const day = month && upTo(parts[i + 2], 31);
    dates.push([parts[i], month, day].filter(Boolean).join("-"));
  }
  return dates.sort();
}

/**
 * Undo a date entered under the wrong calendar.
 *
 * Much of Sundance 2027 was typed into Wikidata as *Julian* dates (21 films of
 * ours carried the result on 2026-12-28). The query services convert those to Gregorian, so a 22 January premiere
 * arrives as 4 February. No film has opened by the Julian calendar in a century:
 * the day that was typed is the day that was meant.
 */
export function julianAsTyped(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 13);
  return isoDate(d);
}

const daysApart = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

/**
 * The release day to store for a film that is not out yet.
 *
 * Within a week of each other the two sources are naming different countries,
 * and the earlier is the first release. Further apart, one of them missed a
 * postponement; the article's date carries a citation and gets edited first.
 */
export function releaseDay(wikipedia: string[], wikidata: string[]): string | null {
  const first = (dates: string[]) => dates.filter((d) => DAY.test(d) && !isPlaceholder(d)).sort()[0] ?? null;
  const article = first(wikipedia);
  const item = first(wikidata);
  if (!article || !item) return article ?? item;
  if (daysApart(article, item) <= 7) return article < item ? article : item;
  return article;
}

export interface Filing {
  /** Wikipedia editions that file the film under the year. */
  editions: string[];
  /** The English article, which is where a release day is read. */
  article: string | null;
  /** The English article files it under "Upcoming films" and no year: no date is known. */
  undatedInEnglish: boolean;
}

/**
 * Whether a year in a category is worth taking. English speaks first when it has
 * an article; otherwise the film's own edition does (a Japanese film is dated by
 * the Japanese one).
 */
export const isFiled = (f: Filing) =>
  f.editions.includes("en") || (f.editions.length > 0 && !f.undatedInEnglish);

type Page = {
  ns: number;
  title: string;
  pageprops?: { wikibase_item?: string };
  langlinks?: { lang: string; title: string }[];
  revisions?: { slots: { main: { content: string } } }[];
};
type Step = { from: string; to: string; tofragment?: string };
type Reply = {
  query?: { pages?: Page[]; search?: { title: string }[]; normalized?: Step[]; redirects?: Step[] };
  parse?: { text: string };
  continue?: Record<string, string>;
};

/** One request at a time per caller: Wikipedia answers "too many requests" quickly. */
async function wikipedia(lang: string, params: Record<string, string>): Promise<Reply> {
  const url = `https://${lang}.wikipedia.org/w/api.php?${new URLSearchParams({ action: "query", format: "json", formatversion: "2", ...params })}`;
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { headers: { "User-Agent": SITE_AGENT }, signal: AbortSignal.timeout(30_000) }).catch(() => null);
    if (res?.ok) return (await res.json()) as Reply;
    if (attempt === 4) throw new Error(`${lang}.wikipedia HTTP ${res?.status ?? "timeout"}`);
    await sleep((Number(res?.headers.get("retry-after")) || attempt * 4) * 1000);
  }
}

/** Every article in a category, one level of subcategories deep, by Wikidata id. */
async function filmsIn(lang: string, category: string, depth: number): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  let next: Record<string, string> | undefined = {};
  while (next) {
    const reply: Reply = await wikipedia(lang, {
      generator: "categorymembers", gcmtitle: category, gcmlimit: "500", gcmtype: "page|subcat",
      prop: "pageprops", ppprop: "wikibase_item", ...next,
    });
    for (const p of reply.query?.pages ?? []) {
      if (p.ns === 14 && depth > 0) for (const [q, t] of await filmsIn(lang, p.title, depth - 1)) found.set(q, t);
      const qid = p.pageprops?.wikibase_item;
      if (p.ns === 0 && qid && !/^List of /.test(p.title)) found.set(qid, p.title);
    }
    next = reply.continue;
  }
  return found;
}

/** The same category in every language that has it. */
async function editionsOf(category: string): Promise<{ lang: string; title: string }[]> {
  const reply = await wikipedia("en", { prop: "langlinks", titles: category, lllimit: "500" });
  return [{ lang: "en", title: category }, ...(reply.query?.pages?.[0]?.langlinks ?? [])];
}

/**
 * Which films each Wikipedia files under `years`, and the dates the English
 * articles give. Wikidata cannot answer this: on 2026-12-28 it had no release
 * date for 165 films that a Wikipedia listed under 2027, Gundam and Lords of War
 * among them, and the importer selects by date.
 */
export async function filedUnder(years: number[]): Promise<{ filings: Map<number, Map<string, Filing>>; upcoming: Map<string, string> }> {
  const upcoming = await filmsIn("en", "Category:Upcoming films", 1);
  const filings = new Map<number, Map<string, Filing>>();

  for (const year of years) {
    const filed = new Map<string, Filing>();
    const editions = await editionsOf(`Category:${year} films`);
    // Four at once, each on its own language's site.
    const queue = [...editions];
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        for (let e = queue.shift(); e; e = queue.shift()) {
          const { lang, title } = e;
          const films = await filmsIn(lang, title, lang === "en" ? 1 : 0).catch((err: Error) => {
            console.warn(`!  ${lang}: ${err.message}`);
            return new Map<string, string>();
          });
          for (const [qid, article] of films) {
            const f = filed.get(qid) ?? { editions: [], article: null, undatedInEnglish: false };
            f.editions.push(lang);
            if (lang === "en") f.article = article;
            filed.set(qid, f);
          }
        }
      }),
    );
    for (const [qid, f] of filed) f.undatedInEnglish = upcoming.has(qid) && !f.editions.includes("en");
    filings.set(year, filed);
  }

  return { filings, upcoming };
}

/** Where each title asked for ended up, through normalising and redirects. */
function landings(query: Reply["query"], asked: string[]) {
  const steps = new Map([...(query?.normalized ?? []), ...(query?.redirects ?? [])].map((r) => [r.from, r]));
  return asked.map((title) => {
    const seen = new Set<string>();
    let at = title;
    // A redirect into a section is a subject without an article of its own.
    let whole = true;
    for (let step = steps.get(at); step && !seen.has(at); step = steps.get(at)) {
      seen.add(at);
      whole &&= !step.tofragment;
      at = step.to;
    }
    return { title, at, whole };
  });
}

/** The opening of each article, which is where the infobox is, by the title asked for. */
export async function articleLeads(titles: string[]): Promise<Map<string, string>> {
  const leads = new Map<string, string>();
  for (let i = 0; i < titles.length; i += 50) {
    const asked = titles.slice(i, i + 50);
    const { query } = await wikipedia("en", { titles: asked.join("|"), prop: "revisions", rvprop: "content", rvslots: "main", rvsection: "0", redirects: "1" });
    const texts = new Map((query?.pages ?? []).map((p) => [p.title, p.revisions?.[0]?.slots.main.content]));
    for (const { title, at, whole } of landings(query, asked)) {
      const text = whole ? texts.get(at) : undefined;
      if (text) leads.set(title, text);
    }
  }
  return leads;
}

/** The dates in the English articles, by Wikidata id. */
export async function articleDates(articles: Map<string, string>): Promise<Map<string, string[]>> {
  const leads = await articleLeads([...new Set(articles.values())]);
  const dates = new Map<string, string[]>();
  for (const [qid, title] of articles) {
    const found = filmDates(leads.get(title) ?? "");
    if (found.length > 0) dates.set(qid, found);
  }
  return dates;
}

/** The release lists for a year: "List of Japanese films of 2027" and its siblings. */
export async function listTitles(year: number): Promise<string[]> {
  const reply = await wikipedia("en", { list: "search", srsearch: `intitle:"films of ${year}"`, srlimit: "100" });
  return (reply.query?.search ?? []).map((s) => s.title).filter((t) => t.startsWith("List of ") && t.endsWith(` films of ${year}`));
}

export async function pageHtml(title: string): Promise<string> {
  const reply = await wikipedia("en", { action: "parse", page: title, prop: "text", redirects: "1" });
  return reply.parse?.text ?? "";
}

/** Article title → Wikidata id, through redirects. */
export async function articleItems(titles: string[]): Promise<Map<string, string>> {
  const items = new Map<string, string>();
  for (let i = 0; i < titles.length; i += 50) {
    const asked = titles.slice(i, i + 50);
    const { query } = await wikipedia("en", { titles: asked.join("|"), prop: "pageprops", ppprop: "wikibase_item", redirects: "1" });
    const byTitle = new Map((query?.pages ?? []).map((p) => [p.title, p.pageprops?.wikibase_item]));
    for (const { title, at, whole } of landings(query, asked)) {
      const item = byTitle.get(at);
      if (item && whole) items.set(title, item);
    }
  }
  return items;
}
