// Credits from a film's own English article, where Wikidata has none.
//
//   npm run db:import-article-credits                      # films since last July
//   npm run db:import-article-credits -- --since=2026-01-01 --dry
//
// A new film's Wikidata item is often an empty shell beside a finished article:
// on 2026-12-28 a thousand films of 2026 had an English article with its director
// and stars in the infobox, and neither here. This runs after the Wikidata
// credits, and fills only what they left empty. A person is credited when the
// infobox links to their article and that article is about a human being; a bare
// name could be anybody with that name, so it reaches the `director` line at most.
import "./env";
import { prisma } from "../src/index";
import { linkCreditsToPeople } from "../src/people-link";
import { infobox, minutes, wikiNames } from "./infobox";
import type { Name } from "./listed-films";
import { askQlever } from "./qlever";
import { articleItems, articleLeads } from "./upcoming";

const option = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const DRY = process.argv.includes("--dry");
const SINCE = option("since") ?? `${new Date().getUTCFullYear() - 1}-07-01`;
if (!/^\d{4}-\d{2}-\d{2}$/.test(SINCE)) throw new Error("--since wants YYYY-MM-DD");

/** Infobox field → the job as the Wikidata pass stores it. */
const JOBS: [fields: string[], job: string, department: string][] = [
  [["director", "directors"], "Director", "Directing"],
  [["screenplay", "writer", "writers"], "Screenplay", "Writing"],
  [["cinematography"], "Director of Photography", "Camera"],
  [["editing", "editor"], "Editor", "Editing"],
  [["music"], "Original Music Composer", "Sound"],
];
const EN = "https://en.wikipedia.org/wiki/";

async function main() {
  const films = await prisma.movie.findMany({
    where: {
      releaseDate: { gte: new Date(SINCE) },
      wikipediaUrl: { startsWith: EN },
      OR: [{ cast: { none: {} } }, { crew: { none: { job: "Director" } } }, { director: null }],
    },
    select: { id: true, title: true, wikipediaUrl: true, director: true, runtime: true, _count: { select: { cast: true, crew: true } } },
  });
  console.log(`${films.length} films since ${SINCE} with an article and a gap in their credits${DRY ? " (dry run)" : ""}`);
  if (films.length === 0) return;

  const titleOf = (url: string) => decodeURIComponent(url.slice(EN.length)).replace(/_/g, " ");
  const leads = await articleLeads(films.map((f) => titleOf(f.wikipediaUrl!)));
  const read = films.flatMap((film) => {
    const box = infobox(leads.get(titleOf(film.wikipediaUrl!)) ?? "");
    if (box.size === 0) return [];
    const named = (fields: string[]) => wikiNames(fields.map((f) => box.get(f)).find(Boolean));
    return [{ film, runtime: minutes(box.get("runtime")), cast: named(["starring", "voices"]).slice(0, 15), crew: JOBS.map(([fields, job, department]) => ({ job, department, names: named(fields).slice(0, 6) })) }];
  });

  const linked = read.flatMap((r) => [...r.cast, ...r.crew.flatMap((c) => c.names)]).flatMap((n) => (n.article ? [n.article] : []));
  const items = await articleItems([...new Set(linked)]);
  const people = new Set((await askQlever(`SELECT ?p WHERE { VALUES ?p { ${[...new Set(items.values())].map((q) => `wd:${q}`).join(" ")} } ?p wdt:P31 wd:Q5 }`)).map(([q]) => q));
  const credited = (names: Name[]) => {
    const seen = new Set<string>();
    return names.flatMap((n) => {
      const qid = n.article && items.get(n.article);
      if (!qid || !people.has(qid) || seen.has(qid)) return [];
      seen.add(qid);
      return [{ name: n.name, wikidataPersonId: qid }];
    });
  };
  console.log(`${read.length} infoboxes · ${items.size} linked articles, ${people.size} of them people\n`);

  let castRows = 0, crewRows = 0, directors = 0, runtimes = 0;
  for (const { film, runtime, cast, crew } of read) {
    const newCast = film._count.cast === 0 ? credited(cast).map((c, order) => ({ movieId: film.id, ...c, order })) : [];
    // All or none: the Wikidata pass writes a film's whole crew at once.
    const newCrew = film._count.crew === 0 ? crew.flatMap(({ job, department, names }) => credited(names).map((c) => ({ movieId: film.id, ...c, job, department }))) : [];
    const line = film.director ? null : crew[0].names.map((n) => n.name).join(", ") || null;
    const data = { ...(line ? { director: line } : {}), ...(!film.runtime && runtime ? { runtime } : {}) };
    castRows += newCast.length;
    crewRows += newCrew.length;
    directors += line ? 1 : 0;
    runtimes += "runtime" in data ? 1 : 0;
    if (DRY || newCast.length + newCrew.length + Object.keys(data).length === 0) continue;
    await prisma.$transaction(async (tx) => {
      if (newCast.length > 0) await tx.movieCast.createMany({ data: newCast });
      if (newCrew.length > 0) await tx.movieCrew.createMany({ data: newCrew });
      if (Object.keys(data).length > 0) await tx.movie.update({ where: { id: film.id }, data });
      if (newCast.length + newCrew.length > 0) await linkCreditsToPeople(tx, film.id);
    });
  }
  if (DRY) for (const r of read.slice(0, 12)) console.log(`   ${r.film.title}: ${r.crew[0].names.map((n) => n.name).join(", ")} · ${credited(r.cast).map((c) => c.name).join(", ")}`);
  console.log(`Cast ${castRows} · crew ${crewRows} · director lines ${directors} · runtimes ${runtimes}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
