// Genres for films that were imported without them, from QLever's Wikidata mirror.
//
//   npm run db:tag-genres -- --dry
//   npm run db:tag-genres
//
// Two passes, both additive and safe to repeat: every animated film gains
// "Animation", and a film with no genre at all gets what its labels map to.
// Raw SQL, because Prisma's @updatedAt would tell crawlers 7,000 pages changed.
import "./env";
import { prisma } from "../src/index";
import { ANIMATED_TYPES, genresOf } from "./film-genres";
import { askQlever } from "./qlever";

const DRY = process.argv.includes("--dry");
const values = (qids: readonly string[]) => qids.map((q) => `wd:${q}`).join(" ");

async function main() {
  const animated = (
    await askQlever(`SELECT DISTINCT ?film WHERE {
      { VALUES ?t { ${values(ANIMATED_TYPES)} } ?film wdt:P31 ?t }
      UNION { VALUES ?g { ${values([...ANIMATED_TYPES, "Q1107"])} } ?film wdt:P31 wd:Q11424 ; wdt:P136 ?g } }`)
  ).map(([q]) => q);
  // A broken answer must not look like "nothing to do".
  if (animated.length < 1000) throw new Error(`Only ${animated.length} animated films came back`);
  const labels = new Map<string, string[]>();
  for (const [film, label] of await askQlever(`SELECT DISTINCT ?film ?n WHERE {
      VALUES ?t { wd:Q11424 wd:Q226730 ${values(ANIMATED_TYPES)} }
      ?film wdt:P31 ?t ; wdt:P136 ?g . ?g rdfs:label ?n . FILTER(LANG(?n) = "en") }`)) {
    labels.set(film, [...(labels.get(film) ?? []), label]);
  }

  // The empty ones first, so that a cartoon's other genres are not lost to the
  // rule that only a film with no genre is filled.
  const bare = await prisma.$queryRaw<{ qid: string }[]>`
    SELECT "wikidataId" AS qid FROM "Movie" WHERE cardinality(genres) = 0 AND "wikidataId" IS NOT NULL`;
  const byGenres = new Map<string, string[]>();
  for (const { qid } of bare) {
    const genres = genresOf([...(labels.get(qid) ?? [])].sort());
    if (genres.length > 0) byGenres.set(genres.join("|"), [...(byGenres.get(genres.join("|")) ?? []), qid]);
  }
  let filled = 0;
  for (const [key, qids] of byGenres) {
    filled += DRY
      ? qids.length
      : await prisma.$executeRaw`UPDATE "Movie" SET genres = ${key.split("|")}::text[]
          WHERE "wikidataId" = ANY(${qids}::text[]) AND cardinality(genres) = 0`;
  }
  const [{ n }] = await prisma.$queryRaw<{ n: number }[]>`
    SELECT count(*)::int AS n FROM "Movie"
    WHERE "wikidataId" = ANY(${animated}::text[]) AND NOT 'Animation' = ANY(genres)`;
  if (!DRY) {
    await prisma.$executeRaw`UPDATE "Movie" SET genres = array_prepend('Animation', genres)
      WHERE "wikidataId" = ANY(${animated}::text[]) AND NOT 'Animation' = ANY(genres)`;
  }
  console.log(`${DRY ? "[dry] " : ""}${bare.length} films had no genre, ${filled} filled; Animation added to ${n}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
