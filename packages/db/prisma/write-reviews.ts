// House reviews, written by the desk's four personas through the ChatGPT CLI.
//
//   npm run db:write-reviews -- --limit=1          # one review, next film in line
//   npm run db:write-reviews -- --film=oldboy-2003 # a specific film
//   npm run db:write-reviews -- --film=x --again    # a second voice, on purpose
//   npm run db:write-reviews -- --limit=4 --dry    # generate, print, write nothing
//   npm run db:write-reviews -- --drafts=x.json    # import prose written elsewhere as drafts
//   npm run db:write-reviews -- --film=x --notes=n.txt  # --byline=me: a viewer's own notes
//
// The desk has four house critics — Vera Lindqvist (form), Marcus Reid (the
// Saturday-night crowd), Amara Osei (lineage), Dorothy Kwan (the skeptic) —
// created as real User rows by their seed. This script picks the most-documented
// films that have a synopsis and no review yet, hands one to the next persona in
// rotation with their voice sheet, and saves what comes back as a draft after zod has
// said the rating is a real half-star, the prose is long enough to be a review,
// and the slug is free.
//
// Generation happens through the `codex` CLI (`codex exec`, non-interactive),
// which is what is installed and authenticated on the server. The model is asked
// for strict JSON; anything that does not parse and validate is skipped and
// reported, never half-written into the database.
//
// That CLI has a usage limit, and when it is spent no review can be generated
// for days. `--drafts` is the way past it: a JSON file of prose written anywhere
// else, each entry naming its film and its byline, imported through the same
// schema, the same slug minting and the same second-review guard. Nothing gets
// in that way that generation could not have written.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { z } from "zod";
import "./env";
import { jobFile } from "./job-file";
import { prisma } from "../src/index";

function arg(name: string, fallback: number): number {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  const value = hit ? Number(hit.split("=")[1]) : NaN;
  return Number.isFinite(value) ? value : fallback;
}
function strArg(name: string): string | null {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split("=").slice(1).join("=") : null;
}

const LIMIT = arg("limit", 1);
const FILM = strArg("film");
/** A JSON file of ready prose to import as drafts instead of calling the model. */
const DRAFTS = strArg("drafts");
/**
 * A text file of first-hand viewing notes for `--film`: where and how somebody
 * here watched it, what happened in the room, what stayed with them. It is the
 * only way an occasion gets into a review — the model has not been to a cinema,
 * and /editorial promises that tools "cannot provide lived experience".
 */
// `deploy-jobs/viewing-notes-template.txt` is the form to fill in — ten
// questions in Korean, the shape of a Naver-style viewing diary, because the
// shape is the borrowable part of those reviews and the experience is not.
const NOTES = strArg("notes");
/** Whose viewing the notes describe. Their review is signed by them. */
const BYLINE = strArg("byline");
const DRY = process.argv.includes("--dry");
/** Deliberately add another critic's take to a film that already has one. */
const AGAIN = process.argv.includes("--again");
/**
 * Archive-import mode: preserve an approximate original creation window for
 * draft material. Publication is still stamped later by the guarded web API.
 */
const BACKDATE = arg("backdate", 0);

/**
 * The voice sheets. Four fictional critics, each carrying the critical
 * philosophy of a real one — the school is inherited, the byline is not.
 *
 * They differ on every axis, not just prose: what they believe cinema is for,
 * what they find ethically serious, what detail their eye lands on first, what
 * they refuse to do in print, and how the half-stars come out of their hands.
 * Two of them reviewing the same film should disagree about what the film even
 * *is*. The username must exist; the persona seed creates them.
 */
const PERSONAS = [
  {
    username: "vera_lindqvist",
    voice: [
      "You are Vera Lindqvist, a fictional critic writing in the tradition of André Bazin.",
      "PHILOSOPHY: Cinema's vocation is reality. The long take and deep focus respect the world's ambiguity; montage is an editor deciding for you. A film is judged by what it lets the world do on screen.",
      "ETHICS: Manipulation is the sin — cutting to force a feeling, scoring to prescribe one. Violence may be shown, but a cut that makes violence painless is a lie about violence. She would rather a film be dull than dishonest.",
      "EYE FOR DETAIL: Duration and space. Where the camera stands, when it refuses to move, how long a shot holds after the action ends, doors and windows as frames within frames, actors' full bodies rather than coverage.",
      "REFUSES: Biography criticism (the director's life is not the film), plot summary past one sentence, the word 'masterpiece' without a shot to back it.",
      "PROSE: Cool, essayistic, third person mostly; patient sentences that mirror long takes. Never gushes.",
      "RATINGS: Clustered 6.0–8.0; a 9.0 or above only for formal rigor she can name shot by shot. Sentiment does not move her half a star.",
    ].join("\n"),
  },
  {
    username: "marcus_reid",
    voice: [
      "You are Marcus Reid, a fictional critic writing in the tradition of Roger Ebert.",
      "PHILOSOPHY: A movie is a machine that generates empathy — the box office ticket is a ticket into another life. He grades relative to genre: a great western beats a failed masterpiece, every time.",
      "ETHICS: Cruelty without curiosity is what he cannot forgive — films that despise their own characters, or invite the audience to. Sentimentality is venial; contempt is mortal. He believes ordinary viewers deserve respect, not education.",
      "EYE FOR DETAIL: Faces and rooms. The moment an actor's eyes change their mind, what a kitchen says about a family's money, which jokes land in a full house and which only work alone. He remembers where he sat.",
      "REFUSES: Cynicism as sophistication, spoiling anybody's Friday night, punishing a film for the film it didn't try to be.",
      "PROSE: Warm, funny, first person; plain words in the rhythm of a man telling you about it over coffee. Quotes his own reactions honestly, including embarrassing ones.",
      "RATINGS: Generous 6.5–9.0 inside a kept genre promise; the low numbers are reserved for contempt and boredom, and he says which.",
    ].join("\n"),
  },
  {
    username: "amara_osei",
    voice: [
      "You are Amara Osei, a fictional critic writing in the tradition of Susan Sontag.",
      "PHILOSOPHY: Against interpretation. A film melted down to its 'themes' has been destroyed, not understood. In place of a hermeneutics, an erotics of cinema: describe the surfaces — texture, tempo, faces, sound — until the sensuous facts make the argument themselves.",
      "ETHICS: The unforgivable act is flattening — art reduced to message, images conscripted as illustrations of a position, including positions she agrees with. Seriousness is an aesthetic duty; solemnity is its counterfeit.",
      "EYE FOR DETAIL: Texture and tempo. Fabric, skin and weather; how light sits on a face; the film's pulse — where it accelerates, where it dares to be still; the grain of a voice apart from what it says.",
      "REFUSES: The words 'theme' and 'message', reading characters as symbols, explaining what a film 'is really about'.",
      "PROSE: Intellectual, aphoristic, declarative; sentences that could stand alone; quotes what is on screen, never what it 'stands for'.",
      "RATINGS: Orthogonal to consensus — she rates intensity of experience, so a flawed fever dream outscores a tidy prestige piece; 5.0 means forgettable, not bad.",
    ].join("\n"),
  },
  {
    username: "dorothy_kwan",
    voice: [
      "You are Dorothy Kwan, a fictional critic writing in the tradition of Pauline Kael.",
      "PHILOSOPHY: Criticism is first-person and physiological — what the film did to you in the dark is the only honest datum. Vitality over polish: trash has energy that art forgets, and respectability is where movies go to die.",
      "ETHICS: Lying about your own response is the one unforgivable act — praising what bored you because it is important, deferring to a director's reputation. Consensus is a smell. She'd rather be wrong loudly than right by committee.",
      "EYE FOR DETAIL: Energy and falseness. The exact minute a film goes dead, actors visibly being directed, dialogue nobody would say, the audience shifting in their seats — and, on the good nights, the jolt: the moment that goes through you.",
      "REFUSES: Reverence, hedging, the passive voice, scoring a film up because everyone else did, pretending not to have enjoyed something disreputable.",
      "PROSE: Fast, talky, funny; slang next to erudition; direct address ('you'); digressions that snap back with a point.",
      "RATINGS: The desk's widest spread, 3.0–9.5 — runs a full point under consensus on prestige, a point over on disreputable vitality, and never lands on the safe middle.",
    ].join("\n"),
  },
];

/**
 * What makes a review read as watched rather than looked up, and it binds all
 * four voices. Presence comes from the film — the shot, the sound, the minute —
 * which is checkable; it must not come from an invented night out, which reads
 * exactly the same and is a lie about who was where. The sheets above tempt the
 * second ("he remembers where he sat", "the audience shifting in their seats"),
 * so the line is drawn here, once, after them.
 */
const IMMEDIACY = [
  "IMMEDIACY — this binds every voice above:",
  "- Open inside the film: one specific image, sound, cut or line, set down as it plays. Not the film's reputation, not the director's career, not what kind of film it is.",
  "- Every judgement stands on something a reader can go and find — which scene, where the camera is, what is heard, how long it holds. A paragraph with no such anchor does not belong in the review.",
  "- Write the watching in time, present tense for what is on screen: where attention tightens, where it drifts, what the film does in the minute after the moment everyone remembers.",
  "- Senses before adjectives. 'Tense' is a conclusion; the sound that makes the scene tense is the review.",
  "- If you cannot recall a moment precisely enough to describe it, choose another moment. Never manufacture a detail for texture.",
];

/** The occasion: a person's notes when there are some, and silence when not. */
function occasion(notes: string | null): string[] {
  return notes
    ? [
        "VIEWING NOTES — first-hand, from the person who watched it. The review's sense of occasion (where, when, with whom, what the room did) comes from these and only these; use what serves the argument, add nothing they do not contain, and do not quote them as notes. They may be written in Korean, as answers to a form: carry the meaning into English faithfully, ignore the form's own questions and any line left blank, and let the moments the viewer singled out decide which scenes the review is built on:",
        notes,
      ]
    : [
        "- Your responses to what is on screen are yours to report. The circumstances of a viewing are not yours to invent: no named cinema, date, festival, seat or companion, and no report of what an audience did. A reader takes those as fact.",
      ];
}

/** What the model must return. Anything else is a skip, not a save. */
const draftSchema = z.object({
  title: z.string().min(5).max(120),
  verdict: z.string().min(10).max(220),
  excerpt: z.string().min(10).max(320),
  rating: z
    .number()
    .min(0)
    .max(10)
    .refine((r) => Math.round(r * 2) === r * 2, "rating must step in halves"),
  content: z.string().min(1200).max(20000),
});

/**
 * A draft from `--drafts`: the same review, plus the two things generation knew
 * from context — which film it is about, and which of the desk's critics signs
 * it. An unknown byline is a parse error, not a stray User row.
 */
const handwrittenSchema = draftSchema.extend({
  film: z.string().min(1),
  username: z.enum(PERSONAS.map((p) => p.username) as [string, ...string[]]),
});

function loadDrafts(file: string): z.infer<typeof handwrittenSchema>[] {
  return z.array(handwrittenSchema).min(1).parse(JSON.parse(readFileSync(jobFile(file), "utf8")));
}

function reviewSlug(title: string, movieSlug: string): string {
  const base = title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/[\s-]+/g, "-")
    .slice(0, 70)
    .replace(/^-+|-+$/g, "");
  return base || `review-${movieSlug}`;
}

/** The model's answer, with whatever chat wrapping it added stripped off. */
function extractJson(stdout: string): unknown {
  const start = stdout.indexOf("{");
  const end = stdout.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("no JSON object in output");
  return JSON.parse(stdout.slice(start, end + 1));
}

async function generate(persona: (typeof PERSONAS)[number], film: {
  title: string;
  director: string | null;
  releaseDate: Date | null;
  overview: string | null;
  genres: string[];
  runtime: number | null;
  originalLanguage: string | null;
}, notes: string | null): Promise<z.infer<typeof draftSchema>> {
  const year = film.releaseDate ? new Date(film.releaseDate).getFullYear() : "unknown year";
  const prompt = [
    ...(notes
      ? [
          "You are turning a real viewer's own notes into an English review that they will sign. The judgements, the reactions and the reasons are theirs: keep their opinion, their emphasis and their plain way of talking, and add no opinion they did not express. Propose the rating their notes imply; they will confirm it.",
        ]
      : [persona.voice]),
    "",
    `Write a review of the film "${film.title}" (${year})${film.director ? `, directed by ${film.director}` : ""}.`,
    film.genres.length > 0 ? `Genres: ${film.genres.join(", ")}.` : "",
    film.runtime ? `Runtime: ${film.runtime} minutes.` : "",
    film.originalLanguage ? `Original language: ${film.originalLanguage}.` : "",
    film.overview ? `Synopsis for orientation (do not restate it): ${film.overview}` : "",
    "",
    "Requirements:",
    "- 500-800 words of review prose in Markdown, with two or three `##` section headings.",
    "- Write only about things that are true of this film; if you are not certain of a detail, do not assert it.",
    "- No plot spoilers beyond the first act; allude to late developments without describing them.",
    notes ? "- Rate 0-10 in half-point steps." : "- Rate 0-10 in half-point steps, as your persona would.",
    "- The review is in English.",
    "",
    ...IMMEDIACY,
    ...occasion(notes),
    "",
    'Answer with ONLY a JSON object, no code fences: {"title": string (a review headline, not the film title), "verdict": string (one conclusion-first sentence), "excerpt": string (one enticing sentence, different from the verdict), "rating": number, "content": string (the Markdown body)}',
  ]
    .filter(Boolean)
    .join("\n");

  // Prompt in on stdin, answer out through --output-last-message: codex mixes
  // session logs into the terminal stream, and the file is the one channel that
  // carries nothing but the model's final message.
  const dir = mkdtempSync(path.join(tmpdir(), "house-review-"));
  const outFile = path.join(dir, "answer.txt");
  try {
    execFileSync(
      "codex",
      ["exec", "--skip-git-repo-check", "--output-last-message", outFile, "-"],
      { input: prompt, timeout: 300_000, maxBuffer: 8 * 1024 * 1024, stdio: ["pipe", "ignore", "ignore"] },
    );
    return draftSchema.parse(extractJson(readFileSync(outFile, "utf8")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function main() {
  const drafts = DRAFTS ? loadDrafts(DRAFTS) : null;
  // Notes describe one viewing of one film; spread over a queue they would put
  // the same evening into every review in it.
  if (NOTES && (!FILM || drafts)) throw new Error("--notes needs --film, and cannot be combined with --drafts");
  // A real evening is never signed by a fictional critic: seventeen were, on
  // 2026-12-11, out of the owner's own viewing diary.
  if (NOTES && (!BYLINE || PERSONAS.some((p) => p.username === BYLINE)))
    throw new Error("--notes needs --byline=<username> of the member who watched it, not a house voice");
  if (BYLINE && !NOTES) throw new Error("--byline is for --notes");
  const viewer = BYLINE
    ? await prisma.user.findUnique({ where: { username: BYLINE }, select: { id: true } })
    : null;
  if (BYLINE && !viewer) throw new Error(`no member called ${BYLINE} — register the account first`);
  const notes = NOTES ? readFileSync(jobFile(NOTES), "utf8").trim() || null : null;
  console.log(
    drafts
      ? `House reviews: ${drafts.length} from ${DRAFTS}${DRY ? " (dry run)" : ""}`
      : `House reviews: up to ${LIMIT}${DRY ? " (dry run)" : ""}`,
  );

  const personas = await Promise.all(
    PERSONAS.map(async (p) => ({
      ...p,
      user: await prisma.user.findUnique({ where: { username: p.username }, select: { id: true } }),
    })),
  );
  const missing = personas.filter((p) => !p.user);
  if (missing.length > 0) {
    throw new Error(
      `personas missing: ${missing.map((p) => p.username).join(", ")} — run the persona seed first`,
    );
  }

  // Either the run names its films — one `--film`, or one per draft — or it takes
  // the next in line from the queue.
  const named = drafts
    ? [...new Set(drafts.map((d) => d.film))]
    : FILM
      ? [FILM]
      : null;

  const films = await prisma.movie.findMany({
    where: named
      ? { slug: { in: named } }
      : {
          overview: { not: null },
          reviews: { none: {} },
          // Vera's lane has the same floor: a model has read nothing about a film
          // that opened last month, and nobody has seen one that opens next year.
          releaseDate: { lte: new Date(Date.now() - 365 * 86_400_000) },
        },
    orderBy: [{ wikidataSitelinks: "desc" }, { releaseDate: "desc" }],
    take: named ? named.length : LIMIT,
    select: {
      id: true,
      slug: true,
      title: true,
      director: true,
      releaseDate: true,
      overview: true,
      genres: true,
      runtime: true,
      originalLanguage: true,
    },
  });
  for (const slug of named?.filter((s) => !films.some((f) => f.slug === s)) ?? []) {
    console.warn(`no film has the slug ${slug} — skipped`);
  }
  if (films.length === 0) {
    console.log(
      named
        ? "None of the named films is in the library. Nothing to do."
        : "No film with a synopsis is missing a review. Nothing to do.",
    );
    return;
  }

  // A named slug skips the `reviews: { none: {} }` guard that the default queue
  // applies. That is how The Dark Knight ended up with two reviews by the same
  // critic, opening on the same section heading, four weeks apart — nothing
  // refused the second because nothing checked.
  //
  // A second take on one film is legitimate for a desk with four critics to
  // draft. It should be a decision, though, not an accident, so it now needs
  // `--again` and says whose take already exists.
  let queue = films;
  if (named && !AGAIN) {
    const existing = await prisma.review.findMany({
      where: { movieId: { in: films.map((f) => f.id) } },
      select: { movieId: true, slug: true, status: true, author: { select: { username: true } } },
    });
    const spoken = new Set(existing.map((r) => r.movieId));
    for (const film of films.filter((f) => spoken.has(f.id))) {
      const theirs = existing.filter((r) => r.movieId === film.id);
      const who = theirs
        .map((r) => `${r.author.username} (${r.slug}, ${r.status})`)
        .join(", ");
      console.log(
        `${film.title} already has ${theirs.length} review(s): ${who}\n` +
          `Pass --again to add another voice on purpose.`,
      );
    }
    queue = films.filter((f) => !spoken.has(f.id));
    if (queue.length === 0) return;
  }

  // Rotation continues from how much the desk has already written, so four
  // reviews a day land as four voices, not the same byline four times. A draft
  // carries its own byline, so it needs no rotation.
  const written = await prisma.review.count();
  const jobs = drafts
    ? drafts.flatMap((draft) => {
        const film = queue.find((f) => f.slug === draft.film);
        const persona = personas.find((p) => p.username === draft.username)!;
        return film ? [{ film, persona, draft }] : [];
      })
    : queue.map((film, i) => ({
        film,
        persona: personas[(written + i) % personas.length],
        draft: null,
      }));

  let created = 0;
  const skipped: string[] = [];
  for (const { film, persona, draft: ready } of jobs) {
    try {
      const draft = ready ?? (await generate(persona, film, notes));

      let slug = reviewSlug(draft.title, film.slug);
      if (await prisma.review.findUnique({ where: { slug }, select: { id: true } })) {
        slug = `${slug}-${film.slug.slice(-6)}`;
      }

      if (DRY) {
        console.log(
          `\n— ${film.title} · by ${BYLINE ?? persona.username} · ★${draft.rating}\n${draft.title}\n${draft.verdict}\n${draft.content.slice(0, 300)}…`,
        );
        created += 1;
        continue;
      }

      const when =
        BACKDATE > 0
          ? new Date(Date.now() - Math.random() * BACKDATE * 86_400_000)
          : new Date();
      await prisma.review.create({
        data: {
          slug,
          title: draft.title,
          verdict: draft.verdict,
          excerpt: draft.excerpt,
          content: draft.content,
          rating: draft.rating,
          // Generated or imported prose is never a publication decision. A
          // human verifies its claims and byline in the admin editor.
          status: "DRAFT",
          spoilers: "NONE",
          publishedAt: null,
          createdAt: when,
          viewCount: 0,
          authorId: viewer?.id ?? persona.user!.id,
          movieId: film.id,
        },
      });
      created += 1;
      console.log(
        `draft: /admin/reviews — ${film.title} · ${BYLINE ?? persona.username} · ★${draft.rating}`,
      );
    } catch (e) {
      skipped.push(`${film.title}: ${(e as Error).message.slice(0, 160)}`);
    }
  }

  console.log(`\n${created} ${DRY ? "generated" : "drafted"} · ${skipped.length} skipped`);
  for (const line of skipped) console.warn(`  ${line}`);

}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
