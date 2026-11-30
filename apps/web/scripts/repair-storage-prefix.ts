// Put objects where their URLs say they are.
//
//   npx tsx scripts/repair-storage-prefix.ts --dry            # count, copy nothing
//   npx tsx scripts/repair-storage-prefix.ts                  # copy what is misplaced
//   npx tsx scripts/repair-storage-prefix.ts --only=Movie.image --limit=500
//
// Found 2026-11-30 (reported on /movies/toxic-a-fairy-tale-for-grown-ups-2026):
// a quarter to two-fifths of the film posters written on 2026-08-03 — the day
// storage moved to the bucket — 404 at `…/cinepixo/films/2026/08/<uuid>.webp`
// while the very same object answers 200 at `…/films/2026/08/<uuid>.webp`. The
// poster lanes running that day wrote keys without the `cinepixo/` prefix the
// public URL carries; `objectKey()` in lib/media/storage.ts fixed the writer
// later (for the blog's images), but nothing went back for the posters. So the
// files were never lost — they are one folder up.
//
// Repair is a server-side copy into the key the URL asks for. Nothing is
// downloaded, re-encoded or deleted (the bucket is shared with another
// service; a stray root object costs nothing), and the database is untouched:
// every URL stays exactly what it was, and starts to resolve.
import "../../../packages/db/prisma/env";
import { CopyObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { prisma } from "@cinepixo/db";

const arg = (name: string) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=").slice(1).join("=") ?? null;
const DRY = process.argv.includes("--dry");
const ONLY = arg("only");
const LIMIT = Number(arg("limit") ?? 0);
const CONCURRENCY = Number(arg("concurrency") ?? 16);

const PUBLIC = (process.env.S3_PUBLIC_URL ?? "").replace(/\/+$/, "");
const BUCKET = process.env.S3_BUCKET ?? "";
const PREFIX = (() => {
  try {
    return new URL(PUBLIC).pathname.replace(/^\/+|\/+$/g, "");
  } catch {
    return "";
  }
})();
if (!PUBLIC || !BUCKET || !PREFIX) throw new Error("S3_PUBLIC_URL with a path prefix and S3_BUCKET are required");
const ORIGIN = new URL(PUBLIC).origin;

const client = new S3Client({
  endpoint: process.env.S3_ENDPOINT,
  region: process.env.S3_REGION ?? "us-east-1",
  credentials: { accessKeyId: process.env.S3_ACCESS_KEY!, secretAccessKey: process.env.S3_SECRET_KEY! },
  forcePathStyle: false,
});

/** Every column that holds a URL minted by putPublicObject. */
const COLUMNS: { table: string; column: string }[] = [
  { table: "Movie", column: "image" },
  { table: "Movie", column: "trailerFile" },
  { table: "Movie", column: "filmFile" },
  { table: "Person", column: "image" },
  { table: "Post", column: "image" },
  { table: "Critic", column: "avatarUrl" },
  { table: "User", column: "avatarUrl" },
];

async function status(url: string): Promise<number> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(20_000) });
      if (res.status < 500) return res.status;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
  }
  return 599;
}

const totals = { checked: 0, ok: 0, misplaced: 0, copied: 0, lost: 0, failed: 0 };
const lostSamples: string[] = [];

async function repair(url: string) {
  totals.checked += 1;
  if ((await status(url)) === 200) {
    totals.ok += 1;
    return;
  }
  const key = url.slice(PUBLIC.length + 1); // films/2026/08/x.webp
  if ((await status(`${ORIGIN}/${key}`)) !== 200) {
    totals.lost += 1;
    if (lostSamples.length < 10) lostSamples.push(url);
    return;
  }
  totals.misplaced += 1;
  if (DRY) return;
  try {
    await client.send(
      new CopyObjectCommand({
        Bucket: BUCKET,
        CopySource: `${BUCKET}/${key}`,
        Key: `${PREFIX}/${key}`,
        MetadataDirective: "COPY",
      }),
    );
    totals.copied += 1;
  } catch (e) {
    totals.failed += 1;
    if (totals.failed <= 5) console.warn(`copy failed ${key}: ${(e as Error).message}`);
  }
}

async function main() {
  for (const { table, column } of COLUMNS) {
    if (ONLY && ONLY !== `${table}.${column}`) continue;
    const rows = await prisma.$queryRawUnsafe<{ url: string }[]>(
      `SELECT "${column}" AS url FROM "${table}" WHERE "${column}" LIKE $1 ${LIMIT ? `LIMIT ${LIMIT}` : ""}`,
      `${PUBLIC}/%`,
    );
    const before = { ...totals };
    let i = 0;
    const worker = async () => {
      while (i < rows.length) {
        const url = rows[i++].url;
        await repair(url);
        if (totals.checked % 2000 === 0) {
          console.log(`  … ${totals.checked} checked · ${totals.misplaced} misplaced · ${totals.copied} copied · ${totals.lost} lost`);
        }
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
    console.log(
      `${table}.${column}: ${rows.length} URLs · misplaced ${totals.misplaced - before.misplaced} · ` +
        `copied ${totals.copied - before.copied} · lost ${totals.lost - before.lost}`,
    );
  }
  console.log(`\n${DRY ? "DRY " : ""}total: ${JSON.stringify(totals)}`);
  if (lostSamples.length) console.log(`lost (in neither place), samples:\n  ${lostSamples.join("\n  ")}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
