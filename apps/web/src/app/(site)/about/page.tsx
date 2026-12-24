import { prisma } from "@cinepixo/db";
import type { Metadata } from "next";
import Link from "next/link";
import { JsonLd } from "@/components/JsonLd";
import {
  breadcrumbNode,
  type Crumb,
  faqNode,
  graph,
  ORG_ID,
  pageMetadata,
  webPageNode,
} from "@/lib/seo";
import { SITE_ABOUT } from "@/lib/site";

export const dynamic = "force-dynamic";

const DESCRIPTION =
  "What CinePixo is, how its ratings work, and who writes here — the editorial rules of a site built around film criticism.";

export const metadata: Metadata = pageMetadata({
  path: "/about",
  title: "About",
  description: DESCRIPTION,
});

const TRAIL: Crumb[] = [{ name: "About" }];

/**
 * The rating rules, written as questions.
 *
 * This is the highest-leverage content on the site for answer engines: when
 * something quotes a CinePixo score, this is where it learns what the number
 * means. Every answer here restates a rule stated elsewhere on this page, so the
 * FAQ markup describes visible content rather than inventing a second version.
 */
const FAQ = [
  {
    q: "What is CinePixo?",
    a: "CinePixo is an independent, English-language site for film criticism. It publishes long-form reviews of individual films — some by members, most so far by our labelled AI house voices — each with a rating and a one-line verdict. Alongside the writing there is a film library with full credits and a directory of the critics the community follows.",
  },
  {
    q: "How does the CinePixo rating scale work?",
    a: "Reviews are scored from 0 to 10 in half-point steps and displayed on a five-star scale, so 9.5 out of 10 is shown as four and three-quarter stars. Half-points exist because the distance between a 7 and an 8 is where most disagreement actually lives.",
  },
  {
    q: "What is the CinePixo score?",
    a: "The plain average of every published review's rating for a film, AI house voices included — no weighting, no secret formula. It is shown together with the distribution, because an average of four stars that splits the room is a different film from one that doesn't.",
  },
  {
    q: "How is the top-rated ranking calculated?",
    a: "Films are ranked by average rating weighted by review count, using avg × n/(n+2). The weighting means a single enthusiastic review cannot outrank a film that many writers have argued for.",
  },
  {
    q: "What are themes and motifs here?",
    a: "A theme is what a film is about — a class divide, the cost of ambition. A motif is what recurs on screen — stairs, rising water, a rehearsal room. Both are editorial: the axis, its definition and the sentence explaining how it shows up in a particular film are written by members of this site, and a film joins an axis only with that sentence attached. Imported keyword lists are shown separately and labelled as such.",
  },
  {
    q: "What is Off Camera, and how is it different from a review?",
    a: "Off Camera is the CinePixo blog: film writing that is not a review. A review argues about one film and carries a score; a blog post covers what a review has no room for — what the people who make films are doing away from the film, an argument the industry is having, how a picture was made, or what to watch next. Posts carry no rating, by design. They are written by the editorial desk rather than by any member.",
  },
  {
    q: "How does CinePixo source what it writes about real people?",
    a: "Every blog post filed under Away From Set or The Argument lists the sources its factual claims rest on, and the page prints all of them. This is enforced in the database, not left to good intentions: a post in either of those categories cannot be published with an empty source list. The reading of the sources is ours; the underlying facts belong to whoever we cited, and corrections are welcome at the contact address.",
  },
  {
    q: "Who can publish a review on CinePixo?",
    a: "Any member with an account can publish. Four house bylines — Vera Lindqvist, Marcus Reid, Amara Osei and Dorothy Kwan — are not people: they are pen names whose reviews are written with AI, and they are labelled that way. Reviews are written in Markdown, signed with the author's name, and are not ordered by an algorithmic feed — the index is chronological and the rankings are stated arithmetic.",
  },
  {
    q: "Where does the film data come from?",
    a: "From open knowledge bases, through our own import tooling: film facts from Wikidata and synopses from Wikipedia, credited under their licence on each film page. Artwork is hosted on our own origin — freely licensed files with their credit, and film posters shown for identification, which remain © their studios. Reviews and ratings are the work of their authors.",
  },
];

export default async function AboutPage() {
  const critics = await prisma.critic.findMany({ orderBy: { name: "asc" } });

  const jsonLd = graph(
    webPageNode({
      path: "/about",
      name: `About CinePixo`,
      description: SITE_ABOUT,
      kind: "AboutPage",
      hasBreadcrumb: true,
      aboutId: ORG_ID,
      speakableSelectors: ["[data-speakable]"],
    }),
    breadcrumbNode("/about", TRAIL),
    faqNode("/about", FAQ),
  );

  return (
    <div className="mx-auto max-w-3xl">
      <JsonLd data={jsonLd} />
      {/* ① Manifesto — deliberately image-free: pure typography */}
      <header className="border-b border-line py-16 text-center sm:py-24">
        <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-accent">
          About CinePixo
        </p>
        <h1 className="mx-auto mt-6 max-w-2xl text-4xl font-bold leading-[1.15] tracking-tight sm:text-5xl">
          We grew up on Ebert reviews<span className="text-accent">.</span>
        </h1>
        <p className="mx-auto mt-6 max-w-xl text-lg leading-relaxed text-muted">
          CinePixo is a fandom home for people who love film <em>criticism</em> as much as film —
          who read the review after the credits, argue about half-stars, and believe a great piece
          of writing can change how you see a movie.
        </p>
      </header>

      {/* ② What we do */}
      <section className="grid gap-x-10 gap-y-8 border-b border-line py-12 sm:grid-cols-3">
        {[
          {
            n: "01",
            t: "We write reviews",
            d: "Every member can publish. Long-form, markdown, no algorithmic feed deciding what matters.",
          },
          {
            n: "02",
            t: "We argue in stars",
            d: "Ratings with distributions, not just averages — a 4.8 that splits the room is more interesting than one that doesn't.",
          },
          {
            n: "03",
            t: "We honor the critics",
            d: "Profiles for the writers and voices who taught this fandom how to watch.",
          },
        ].map((item) => (
          <div key={item.n}>
            <p className="font-mono text-sm text-accent">{item.n}</p>
            <h2 className="mt-2 text-lg font-semibold">{item.t}</h2>
            <p className="mt-2 text-sm leading-relaxed text-muted">{item.d}</p>
          </div>
        ))}
      </section>

      {/* ③ The rules, in the open — and in the exact words the FAQ markup uses,
             so anything quoting a CinePixo score quotes the real definition. */}
      <section className="border-b border-line py-12" data-speakable>
        <h2 className="font-mono text-[11px] uppercase tracking-[0.2em] text-muted">
          How this works
        </h2>
        <dl className="mt-6 space-y-0">
          {FAQ.map((row) => (
            <div
              key={row.q}
              className="flex flex-col gap-1.5 border-b border-line py-5 first:border-t sm:flex-row sm:gap-8"
            >
              <dt className="shrink-0 text-sm font-semibold leading-relaxed text-accent sm:w-56 sm:pt-px">
                {row.q}
              </dt>
              <dd className="text-sm leading-relaxed text-foreground/90">{row.a}</dd>
            </div>
          ))}
        </dl>
      </section>

      {/* ④ Critics wall */}
      {critics.length > 0 && (
        <section className="border-b border-line py-12">
          <h2 className="font-mono text-[11px] uppercase tracking-[0.2em] text-muted">
            The critics we celebrate
          </h2>
          <div className="mt-6 flex flex-wrap items-baseline gap-x-8 gap-y-3">
            {critics.map((c) => (
              <Link
                key={c.slug}
                href={`/critics/${c.slug}`}
                className="text-2xl font-semibold tracking-tight text-foreground/85 transition-colors hover:text-accent"
              >
                {c.name}
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* ⑤ Contact + attribution */}
      <section className="border-b border-line py-12 text-sm leading-relaxed text-muted">
        <h2 className="font-mono text-[11px] uppercase tracking-[0.2em] text-muted">
          The fine print
        </h2>
        <p className="mt-4">
          CinePixo is independently run. Questions, corrections, takedown requests:{" "}
          <a href="mailto:devoh@signpost.kr" className="text-accent hover:opacity-80">
            devoh@signpost.kr
          </a>
          .
        </p>
        <p className="mt-3">
          The library is built with our own tooling: film facts come from open knowledge bases
          (Wikidata; synopses from Wikipedia, credited under their licence on each page), and
          the artwork is hosted on our own origin — freely licensed files carry their credit,
          and film posters are shown for identification and remain © their studios. The
          taxonomy, the criticism and the code grow here — with this community. Reviews and
          ratings are the work of their authors.
        </p>
        <p className="mt-3">
          Writing about real people carries an extra obligation, so{" "}
          <Link href="/blog" className="text-accent hover:opacity-80">
            Off Camera
          </Link>{" "}
          posts about a person or a live argument list their sources on the page — and cannot be
          published without at least one. If we have a fact wrong, tell us at the address above
          and we will correct it and say that we did.
        </p>
        <p className="mt-3">
          Our source hierarchy, first-hand evidence rules, automation policy, disclosures and
          corrections process are published in the{" "}
          <Link href="/editorial" className="text-accent hover:opacity-80">
            Editorial Standards
          </Link>
          .
        </p>
      </section>

      {/* ⑥ Join CTA */}
      <section className="py-14 text-center">
        <h2 className="text-3xl font-bold tracking-tight">
          Your take belongs here<span className="text-accent">.</span>
        </h2>
        <div className="mt-6 flex justify-center gap-3">
          <Link
            href="/register"
            className="rounded-lg bg-accent px-6 py-2.5 text-sm font-semibold text-black hover:opacity-90"
          >
            Create an account
          </Link>
          <Link
            href="/reviews"
            className="rounded-lg border border-line px-6 py-2.5 text-sm font-semibold hover:border-accent-dim"
          >
            Read the reviews first
          </Link>
        </div>
      </section>
    </div>
  );
}
