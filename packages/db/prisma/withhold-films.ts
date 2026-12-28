// Takes films Wikidata classes as pornography out of the library.
//
//   npm run db:withhold-films                      what would go (writes nothing)
//   npm run db:withhold-films -- --apply
//   npm run db:withhold-films -- --restore=<slug>  bring one back
//
// The bulk import brought 300-odd of them in; AdSense does not allow the site
// to carry them. They move to WithheldFilm whole, and the importer skips both
// what is there and anything new with such a label.
import "./env";
import { prisma } from "../src/index";
import { restoreFilm, withholdFilms } from "../src/withheld-films";
import { isPornographic } from "./film-genres";
import { askQlever } from "./qlever";

const APPLY = process.argv.includes("--apply");
const RESTORE = process.argv.find((a) => a.startsWith("--restore="))?.split("=")[1];

async function main() {
  if (RESTORE) {
    console.log((await restoreFilm(prisma, RESTORE)) ? `${RESTORE} is back` : `${RESTORE} is not withheld`);
    return;
  }
  // Read from both: "pornographic film" is a genre on some items, a type on others.
  const rows = await askQlever(`SELECT DISTINCT ?film ?n WHERE {
      ?film wdt:P31/wdt:P279* wd:Q11424 ; wdt:P31|wdt:P136 ?g . ?g rdfs:label ?n .
      FILTER(LANG(?n) = "en") FILTER(REGEX(?n, "porn|hentai", "i")) }`);
  const qids = [...new Set(rows.filter(([, label]) => isPornographic([label])).map(([q]) => q))];
  // A broken answer must not look like "nothing to do".
  if (qids.length < 500) throw new Error(`Only ${qids.length} films came back`);
  const here = await prisma.movie.findMany({
    where: { wikidataId: { in: qids } },
    orderBy: { wikidataSitelinks: { sort: "desc", nulls: "last" } },
    select: { slug: true, _count: { select: { reviews: true, posts: true, logs: true } } },
  });
  const written = here.filter((m) => m._count.reviews + m._count.posts + m._count.logs > 0);
  console.log(`${here.length} here, ${written.length} kept because somebody wrote about or recorded them`);
  for (const m of written) console.log(`  kept: ${m.slug}`);
  if (!APPLY) {
    console.log(here.map((m) => m.slug).join("\n"));
    return;
  }
  console.log(`${await withholdFilms(prisma, qids, "Classed as pornography on Wikidata")} withheld`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
