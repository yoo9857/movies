// Partial revisions to posts that already exist — a red pen, not a rewrite.
//
//   npm run db:revise-posts -- --edits=deploy-jobs/x-revisions.json          # dry: report only
//   npm run db:revise-posts -- --edits=deploy-jobs/x-revisions.json --apply  # write
//
// The job file is a list of `{ slug, note?, addSources?, dek?, edits: [{ find, replace }] }`;
// `dek` is the same kind of edit list, applied to the standfirst.
// Every `find` must occur in the post's Markdown **exactly once**; a `replace`
// of "" deletes it. A post is revised all-or-nothing: one edit that matches
// zero times or twice and nothing in that post is written, because half of a
// reviewed set of changes is a piece nobody reviewed. The body the job was
// written against may have moved since (an image pass, an editor) — that is
// what the exact-once rule is for, and why the default is a dry run.
//
// `note` goes to `correctionNote`, which the page prints. /editorial promises a
// visible note when a factual claim changes and none for copy edits, so a job
// that only cuts or rewords should leave it out.
//
// `release: true` on a job, together with the `--release` flag, stamps
// `reviewedAt` and takes the post out of the news archive (indexable, in the
// sitemap, ads allowed). Both are needed on purpose: the file records which
// pieces somebody judged ready, the flag is the person at the keyboard saying
// so today. A plain `--apply` repairs text and releases nothing.
//
// `addSources` appends URLs to `sources`. An update that states what happened
// next is a new factual claim, and `Post_claims_are_sourced` can only prove a
// citation exists for the piece as a whole — so the job that adds the sentence
// is the place that must add where it came from.
import { readFileSync } from "node:fs";
import { z } from "zod";
import "./env";
import { jobFile } from "./job-file";
import { prisma } from "../src/index";
import { revise } from "../src/revise-post";

const jobSchema = z.array(
  z.object({
    slug: z.string().min(1),
    note: z.string().min(10).optional(),
    release: z.boolean().optional(),
    addSources: z.array(z.string().url().regex(/^https?:\/\//)).optional(),
    dek: z.array(z.object({ find: z.string().min(8), replace: z.string() })).optional(),
    // Empty when a piece is released as it stands.
    edits: z.array(z.object({ find: z.string().min(8), replace: z.string() })).default([]),
  }),
);

const EDITS = process.argv.find((a) => a.startsWith("--edits="))?.slice("--edits=".length);
const APPLY = process.argv.includes("--apply");
const RELEASE = process.argv.includes("--release");

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

async function main() {
  if (!EDITS) throw new Error("--edits=<file.json> is required");
  const jobs = jobSchema.parse(JSON.parse(readFileSync(jobFile(EDITS), "utf8")));

  let revised = 0;
  const skipped: string[] = [];
  for (const job of jobs) {
    const post = await prisma.post.findUnique({
      where: { slug: job.slug },
      select: { id: true, content: true, dek: true, correctionNote: true, sources: true },
    });
    if (!post) {
      skipped.push(`${job.slug}: no such post`);
      continue;
    }
    const result = revise(post.content, job.edits);
    const dek = job.dek ? revise(post.dek ?? "", job.dek) : null;
    const misses = [
      ...("misses" in result ? result.misses : []),
      ...(dek && "misses" in dek ? dek.misses.map((m) => `dek ${m}`) : []),
    ];
    if ("misses" in result || misses.length > 0) {
      skipped.push(`${job.slug}: ${misses.join("; ")}`);
      continue;
    }
    console.log(
      `${APPLY ? "revised" : "would revise"} ${job.slug} — ${job.edits.length} edit(s), ` +
        `${words(post.content)} → ${words(result.content)} words${job.note ? ", with a note" : ""}${job.addSources ? `, +${job.addSources.length} source(s)` : ""}${job.release ? (RELEASE ? ", RELEASED from the archive" : ", marked for release (needs --release)") : ""}`,
    );
    if (APPLY) {
      await prisma.post.update({
        where: { id: post.id },
        data: {
          content: result.content,
          ...(dek && "content" in dek ? { dek: dek.content.trim() } : {}),
          ...(job.release && RELEASE ? { reviewedAt: new Date() } : {}),
          ...(job.addSources
            ? { sources: [...new Set([...post.sources, ...job.addSources])] }
            : {}),
          ...(job.note
            ? { correctionNote: [post.correctionNote, job.note].filter(Boolean).join(" ") }
            : {}),
        },
      });
    }
    revised += 1;
  }

  for (const line of skipped) console.error(`SKIPPED ${line}`);
  console.log(
    `\n${revised} of ${jobs.length} post(s) ${APPLY ? "revised" : "ready — nothing written without --apply"}.`,
  );
  if (skipped.length > 0) process.exitCode = 1;
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
