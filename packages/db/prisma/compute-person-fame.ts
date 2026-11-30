// Recompute Person.fame: the number of widely documented films (Wikipedia in
// 30+ languages) each person is credited on, cast or crew.
//
//   npm run db:person-fame
//
// One set-based UPDATE, idempotent: rerun after any import that adds credits
// or refreshes sitelink counts. It only writes rows whose value changed.
import "./env";
import { prisma } from "../src/index";

const THRESHOLD = 30;

async function main() {
  const t = Date.now();
  const changed = await prisma.$executeRaw`
    WITH credits AS (
      SELECT x."personId", x."movieId" FROM "MovieCast" x WHERE x."personId" IS NOT NULL
      UNION
      SELECT y."personId", y."movieId" FROM "MovieCrew" y WHERE y."personId" IS NOT NULL
    ),
    fame AS (
      SELECT c."personId", count(*)::int AS n
      FROM credits c JOIN "Movie" m ON m.id = c."movieId" AND m."wikidataSitelinks" >= ${THRESHOLD}
      GROUP BY c."personId"
    )
    UPDATE "Person" p
    SET fame = coalesce(f.n, 0)
    FROM "Person" q LEFT JOIN fame f ON f."personId" = q.id
    WHERE p.id = q.id AND p.fame IS DISTINCT FROM coalesce(f.n, 0)`;
  const top = await prisma.person.findMany({ orderBy: { fame: "desc" }, take: 5, select: { name: true, fame: true } });
  console.log(`Person.fame: ${changed} rows changed in ${Math.round((Date.now() - t) / 1000)} s`);
  console.log(`top: ${top.map((p) => `${p.name} ${p.fame}`).join(" · ")}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
