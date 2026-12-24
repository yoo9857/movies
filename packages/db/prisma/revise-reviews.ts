// Partial revisions to reviews, and the one way a review changes hands.
//
//   npm run db:revise-reviews -- --edits=deploy-jobs/x.json                    # dry: report only
//   npm run db:revise-reviews -- --edits=deploy-jobs/x.json --apply            # write the edits
//   npm run db:revise-reviews -- --edits=deploy-jobs/x.json --apply --sign=<slug>[,<slug>]
//
// A job is `{ slug, byline?, rating?, edits: [{ find, replace }] }`. Every
// `find` must occur exactly once, all-or-nothing per review (`revise-post.ts`).
//
// `byline` moves a review to the member whose viewing it describes. In
// 2026-12 seventeen reviews were drafted from the owner's own viewing diary and
// filed under four fictional critics, which gives a real evening to somebody
// who does not exist. But the prose, and the rating, came out of a persona
// prompt, so the move is not clerical: the member has to have read the piece
// and agreed that it is what they think. `--sign` names the slugs they said
// that about, one by one; without it a byline job is reported and not written.
import { readFileSync } from "node:fs";
import { z } from "zod";
import "./env";
import { jobFile } from "./job-file";
import { prisma } from "../src/index";
import { revise } from "../src/revise-post";

const jobSchema = z.array(
  z.object({
    slug: z.string().min(1),
    byline: z.string().min(1).optional(),
    rating: z.number().min(0).max(10).multipleOf(0.5).optional(),
    edits: z.array(z.object({ find: z.string().min(8), replace: z.string() })).default([]),
  }),
);

const flag = (name: string) =>
  process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const EDITS = flag("edits");
const SIGNED = new Set((flag("sign") ?? "").split(",").filter(Boolean));
const APPLY = process.argv.includes("--apply");

async function main() {
  if (!EDITS) throw new Error("--edits=<file.json> is required");
  const jobs = jobSchema.parse(JSON.parse(readFileSync(jobFile(EDITS), "utf8")));
  const unknown = [...SIGNED].filter((s) => !jobs.some((j) => j.slug === s && j.byline));
  if (unknown.length > 0) throw new Error(`--sign names no byline job: ${unknown.join(", ")}`);

  let done = 0;
  const skipped: string[] = [];
  for (const job of jobs) {
    const review = await prisma.review.findUnique({
      where: { slug: job.slug },
      select: { id: true, content: true, rating: true, author: { select: { username: true } } },
    });
    if (!review) {
      skipped.push(`${job.slug}: no such review`);
      continue;
    }
    if (job.byline && !SIGNED.has(job.slug)) {
      skipped.push(`${job.slug}: waiting for ${job.byline} to read and sign it (★${review.rating})`);
      continue;
    }
    const author = job.byline
      ? await prisma.user.findUnique({ where: { username: job.byline }, select: { id: true } })
      : null;
    if (job.byline && !author) {
      skipped.push(`${job.slug}: no member called ${job.byline} — register the account first`);
      continue;
    }
    const result = job.edits.length > 0 ? revise(review.content, job.edits) : { content: review.content };
    if ("misses" in result) {
      skipped.push(`${job.slug}: ${result.misses.join("; ")}`);
      continue;
    }
    console.log(
      `${APPLY ? "revised" : "would revise"} ${job.slug} — ${job.edits.length} edit(s)` +
        (job.byline ? `, ${review.author.username} → ${job.byline}` : "") +
        (job.rating != null ? `, ★${review.rating} → ★${job.rating}` : ""),
    );
    if (APPLY) {
      await prisma.review.update({
        where: { id: review.id },
        data: {
          content: result.content,
          ...(author ? { authorId: author.id } : {}),
          ...(job.rating != null ? { rating: job.rating } : {}),
        },
      });
    }
    done += 1;
  }
  for (const line of skipped) console.error(`SKIPPED ${line}`);
  console.log(`\n${done} of ${jobs.length} ${APPLY ? "revised" : "ready — nothing written without --apply"}.`);
  if (skipped.length > 0) process.exitCode = 1;
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
