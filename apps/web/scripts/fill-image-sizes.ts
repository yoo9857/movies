// Makes the small and tiny copies of posters and portraits that do not have them yet.
//
//   npm run image-sizes -- --dry          # how many are missing
//   npm run image-sizes -- --limit=500
//   npm run image-sizes                   # all of them; safe to stop and run again
//   npm run image-sizes -- --check        # exit 1 when a picture the database names lacks one
//
// It compares the bucket's own list with itself, so it neither guesses nor needs a
// column. It only adds objects. New uploads write their sizes themselves (`putArtwork`).
import "../../../packages/db/prisma/env"; // first: the storage module reads the environment as it loads
import { prisma } from "@cinepixo/db";
import { IMAGE_SIZES, sizedName, type ImageSize } from "@/lib/image-sizes";
import { artworkSizes } from "@/lib/media/artwork";
import { usingObjectStorage } from "@/lib/media/storage";

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
const flag = (name: string) => process.argv.includes(`--${name}`);
const LIMIT = Number(arg("limit") ?? Infinity);
const AT_ONCE = Number(arg("at-once") ?? 24);
/** Keys of pictures to do first, comma-separated parts of them. For trying it out. */
const ONLY = arg("only")?.split(",");

async function main() {
  if (!usingObjectStorage) throw new Error("No bucket is configured; the local driver has no sizes to fill");
  const { S3Client, ListObjectsV2Command, GetObjectCommand, PutObjectCommand } = await import("@aws-sdk/client-s3");
  const Bucket = process.env.S3_BUCKET!;
  const base = process.env.S3_PUBLIC_URL!.replace(/\/+$/, "");
  const prefix = new URL(base).pathname.replace(/^\/+|\/+$/g, "");
  const s3 = new S3Client({
    endpoint: process.env.S3_ENDPOINT,
    region: process.env.S3_REGION ?? "us-east-1",
    credentials: { accessKeyId: process.env.S3_ACCESS_KEY!, secretAccessKey: process.env.S3_SECRET_KEY! },
  });

  const have = new Set<string>();
  for (const kind of ["films", "people"]) {
    let ContinuationToken: string | undefined;
    do {
      const page = await s3.send(new ListObjectsV2Command({ Bucket, Prefix: `${prefix ? `${prefix}/` : ""}${kind}/`, ContinuationToken }));
      for (const o of page.Contents ?? []) if (o.Key) have.add(o.Key);
      ContinuationToken = page.NextContinuationToken;
    } while (ContinuationToken);
  }
  const sizes = Object.keys(IMAGE_SIZES) as ImageSize[];
  const lacks = (key: string) => sizes.filter((size) => !have.has(sizedName(key, size)!));
  const pictures = [...have].filter((key) => sizedName(key, "small"));

  if (flag("check")) {
    const [films, people] = await Promise.all([
      prisma.movie.findMany({ where: { image: { not: null } }, select: { image: true } }),
      prisma.person.findMany({ where: { image: { not: null } }, select: { image: true } }),
    ]);
    const urls = [...films, ...people].map((r) => r.image!);
    // A picture the pages would not ask a size of is fine; one they would, and cannot get, is not.
    const bad = urls.filter((url) => sizedName(url, "small") && lacks(decodeURIComponent(new URL(url).pathname.slice(1))).length > 0);
    console.log(`${urls.length} pictures in the database, ${bad.length} without a size`);
    for (const url of bad.slice(0, 10)) console.log(`  ${url}`);
    if (bad.length > 0) process.exitCode = 1;
    return;
  }

  // Newest first: they are what the front page shows.
  const missing = pictures.filter((key) => lacks(key).length > 0 && (!ONLY || ONLY.some((part) => key.includes(part)))).sort().reverse();
  const queue = missing.slice(0, LIMIT);
  console.log(`${pictures.length} pictures, ${missing.length} to do${queue.length < missing.length ? `, ${queue.length} now` : ""}`);
  if (flag("dry")) return;

  let done = 0;
  let failed = 0;
  const started = Date.now();
  const worker = async () => {
    for (let key = queue.pop(); key; key = queue.pop()) {
      try {
        const object = await s3.send(new GetObjectCommand({ Bucket, Key: key }));
        const made = await artworkSizes(Buffer.from(await object.Body!.transformToByteArray()));
        await Promise.all(
          lacks(key).map((size) =>
            s3.send(new PutObjectCommand({ Bucket, Key: sizedName(key, size)!, Body: made[size], ContentType: "image/webp", CacheControl: "public, max-age=31536000, immutable" })),
          ),
        );
        done += 1;
      } catch (e) {
        failed += 1;
        if (failed <= 20) console.log(`  failed ${key}: ${e instanceof Error ? e.message : e}`);
        // One bad picture is one bad picture. A bucket that is down is not worth 100,000 errors.
        if (failed > 200 && failed > done) throw new Error("Most of them fail; stopping", { cause: e });
      }
      if (done % 2000 === 0 && done > 0) console.log(`  ${done} done, ${failed} failed, ${Math.round(done / ((Date.now() - started) / 1000))} a second`);
    }
  };
  queue.reverse();
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  console.log(`${done} done, ${failed} failed in ${Math.round((Date.now() - started) / 1000)} s`);
  if (failed > 0) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
