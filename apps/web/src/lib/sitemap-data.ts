/**
 * The sitemap tree: one index, one file per kind of thing.
 *
 * This replaces a single flat sitemap.ts for two reasons, neither of which is
 * URL count (the 50k limit is nowhere in sight):
 *
 *  · **the index is legible.** /sitemap.xml now says what the site *contains* —
 *    pages, reviews, movies, people, critics — and each section's lastmod says
 *    which shelf moved. A crawler that only wants new reviews fetches one small
 *    file instead of everything.
 *  · **humans open these files.** Every file carries an xml-stylesheet
 *    instruction, so a browser shows the index as a folder listing and each
 *    section as a table, in the house style. The XML underneath is unchanged
 *    and strictly standard; crawlers never see the difference.
 *
 * Everything is emitted by hand rather than through MetadataRoute because the
 * stylesheet instruction is exactly the part the framework's sitemap
 * convention cannot express.
 */
import { prisma } from "@cinepixo/db";
import { postCategorySlug } from "@cinepixo/shared";
import { NOT_ARCHIVED } from "@/lib/news-archive";
import { bylinePortrait } from "@/lib/house-voices";
import { COUNTED_POST, maybeIndexablePerson, personIsIndexable } from "@/lib/people-index";
import { bodyPictureUrls } from "@/lib/post-visuals";
import { MIN_REVIEW_WORDS, reviewIsIndexable, reviewWordCount } from "@/lib/review-index";
import { absUrl, backdropUrl, posterUrl } from "@/lib/seo";
import { unstable_cache } from "next/cache";
import { REVISED } from "@/lib/site";

export interface SitemapUrl {
  url: string;
  lastModified?: Date;
  changeFrequency?: "daily" | "weekly" | "monthly";
  priority?: number;
  images?: string[];
}

export const SECTIONS = [
  "pages",
  "reviews",
  "blog",
  "movies",
  "people",
  "topics",
  "critics",
  "writers",
] as const;
export type Section = (typeof SECTIONS)[number];

/** Newest timestamp in a set of rows, or undefined when there are none. */
function newest(dates: (Date | null | undefined)[]): Date | undefined {
  let latest: Date | undefined;
  for (const d of dates) {
    if (d && (!latest || d > latest)) latest = d;
  }
  return latest;
}

/** Reviews long enough to be offered — and to make a film or a writer offered. */
async function indexableReviewIds(): Promise<string[]> {
  const rows = await prisma.review.findMany({
    where: { status: "PUBLISHED" },
    select: { id: true, content: true },
  });
  return rows.filter(reviewIsIndexable).map((r) => r.id);
}

/** One section's URLs, plus the newest change inside it (for the index). */
export async function sectionUrls(section: Section): Promise<SitemapUrl[]> {
  switch (section) {
    case "reviews": {
      const reviews = await prisma.review.findMany({
        where: { id: { in: await indexableReviewIds() } },
        orderBy: { updatedAt: "desc" },
        select: {
          slug: true,
          updatedAt: true,
          movie: { select: { image: true, posterPath: true, backdropPath: true } },
        },
      });
      // Reviews are the reason the site exists, so they outrank the library.
      return reviews.map((r) => ({
        url: absUrl(`/reviews/${r.slug}`),
        lastModified: r.updatedAt,
        changeFrequency: "monthly",
        priority: 0.9,
        // Our own poster first — the TMDB helpers answer undefined by design,
        // which had quietly left every review entry imageless.
        images: [
          r.movie.image ? absUrl(r.movie.image) : undefined,
          backdropUrl(r.movie.backdropPath, "w1280"),
          posterUrl(r.movie.posterPath, "w780"),
        ].filter((u): u is string => Boolean(u)),
      }));
    }
    case "blog": {
      // Every published post outside the news archive. A post is not a database
      // row with a page around it, so there is no thin-page threshold — but the
      // archived news rewrites are `noindex` (`lib/news-archive.ts`), and a
      // sitemap that submits a noindex URL contradicts itself.
      const posts = await prisma.post.findMany({
        where: { status: "PUBLISHED", ...NOT_ARCHIVED },
        orderBy: { updatedAt: "desc" },
        select: { slug: true, updatedAt: true, image: true, content: true },
      });
      return posts.map((p) => ({
        url: absUrl(`/blog/${p.slug}`),
        lastModified: p.updatedAt,
        // A post is finished when it is published; corrections happen, wholesale
        // rewrites do not.
        changeFrequency: "monthly",
        // Level with a review: both are writing of ours that exists nowhere
        // else, and both are what the site is here to be read for.
        priority: 0.9,
        // The hero and every photograph in the article. The page exposes body
        // images through ordinary <img> elements too; listing them here gives
        // image crawlers one complete inventory and an explicit landing page.
        images: [
          ...new Set(
            [p.image, ...bodyPictureUrls(p.content)].filter(
              (image): image is string => Boolean(image),
            ),
          ),
        ].map(absUrl),
      }));
    }
    case "movies": {
      // The ids first: asked as two `some` clauses under an OR, PostgreSQL walked
      // all 124,000 films to find 86 (407 ms against 3 ms, 2026-12-28).
      const [reviewed, onAxis] = await Promise.all([
        prisma.review.findMany({
          where: { id: { in: await indexableReviewIds() } },
          select: { movieId: true },
        }),
        prisma.movieTopic.findMany({ select: { movieId: true } }),
      ]);
      const movies = await prisma.movie.findMany({
        // Only films carrying something of ours — a published review, or a place
        // on an editorial axis. The library itself is six figures deep and grows
        // from Wikidata, so submitting every row would mean offering a crawler
        // tens of thousands of pages that restate a database. The page metadata
        // marks those `noindex, follow` for the same reason; a film joins this
        // file the moment someone writes about it.
        where: { id: { in: [...new Set([...reviewed, ...onAxis].map((r) => r.movieId))] } },
        orderBy: { updatedAt: "desc" },
        select: {
          slug: true,
          updatedAt: true,
          posterPath: true,
          backdropPath: true,
          image: true,
          // A film page renders the axes it carries and the sentence written for
          // each, so an assignment — or an edit to an axis it sits on — changes
          // the page while the Movie row is untouched. Reporting only
          // Movie.updatedAt told crawlers nothing had changed on the day every
          // film page gained a section.
          topics: { select: { createdAt: true, topic: { select: { updatedAt: true } } } },
        },
      });
      return movies.map((m) => ({
        url: absUrl(`/movies/${m.slug}`),
        lastModified: newest([
          m.updatedAt,
          ...m.topics.flatMap((t) => [t.createdAt, t.topic.updatedAt]),
        ]),
        changeFrequency: "weekly",
        priority: 0.7,
        // Our own file first — an image on our origin is one Google can attribute
        // to this page rather than to every site using the same CDN path.
        images: [
          m.image ? absUrl(m.image) : undefined,
          posterUrl(m.posterPath, "w780"),
          backdropUrl(m.backdropPath, "w1280"),
        ].filter((u): u is string => Boolean(u)),
      }));
    }
    case "people": {
      // Carrying something written *about them* — the rule itself, and why
      // "credited on a reviewed film" was not it, is in lib/people-index.ts.
      //
      // "Credited on anything" was the bar while the library was hand-built. The
      // bulk import made it useless — hundreds of thousands of people, each with
      // a name and a filmography restating a database, would be a sitemap past
      // the 50,000-URL limit and an index full of pages nobody wrote. The page
      // metadata marks the rest `noindex, follow`, exactly as it does for films.
      //
      // "Or a portrait we own" was the next version of that mistake, and it
      // lasted until the portrait pass ran: 173 imported faces became 27,000,
      // and this section went from a few hundred URLs to 27,118 pages of
      // database with photographs attached. A portrait is not writing. It
      // renders on the page; it does not put the page in the sitemap.
      // Post subjects first, as ids: joined in one query this took 0.6 s.
      const subjects = new Set(
        (await prisma.postPerson.findMany({ where: COUNTED_POST, select: { personId: true } })).map(
          (s) => s.personId,
        ),
      );
      const people = await prisma.person.findMany({
        where: maybeIndexablePerson([...subjects]),
        orderBy: { updatedAt: "desc" },
        select: { id: true, slug: true, updatedAt: true, image: true, bio: true, notes: true },
      });
      const offered = people.filter((p) => personIsIndexable({ ...p, writtenAbout: Number(subjects.has(p.id)) }));
      return offered.map((p) => ({
        url: absUrl(`/people/${p.slug}`),
        lastModified: p.updatedAt,
        changeFrequency: "monthly",
        priority: 0.5,
        // Only our own object — a TMDB path is not ours to advertise as media.
        images: p.image ? [absUrl(p.image)] : [],
      }));
    }
    case "topics": {
      // Same rule as people: a topic page with no films yet is thin — it joins
      // the sitemap once the curation exists.
      const topics = await prisma.topic.findMany({
        where: { movies: { some: {} } },
        orderBy: { updatedAt: "desc" },
        select: {
          slug: true,
          updatedAt: true,
          movies: {
            orderBy: { sort: "asc" },
            take: 3,
            select: { movie: { select: { image: true } } },
          },
        },
      });
      return topics.map((t) => ({
        url: absUrl(`/topics/${t.slug}`),
        lastModified: t.updatedAt,
        changeFrequency: "monthly",
        priority: 0.6,
        images: t.movies.flatMap((m) => (m.movie.image ? [absUrl(m.movie.image)] : [])),
      }));
    }
    case "critics": {
      const critics = await prisma.critic.findMany({
        orderBy: { updatedAt: "desc" },
        select: { slug: true, updatedAt: true, avatarUrl: true, bio: true },
      });
      // Same floor as the page.
      return critics.filter((c) => reviewWordCount(c.bio ?? "") >= MIN_REVIEW_WORDS).map((c) => ({
        url: absUrl(`/critics/${c.slug}`),
        lastModified: c.updatedAt,
        changeFrequency: "monthly",
        priority: 0.6,
        images: c.avatarUrl ? [c.avatarUrl] : [],
      }));
    }
    case "writers": {
      const writers = await prisma.user.findMany({
        where: {
          OR: [
            { reviews: { some: { id: { in: await indexableReviewIds() } } } },
            { posts: { some: { status: "PUBLISHED" } } },
          ],
        },
        orderBy: { updatedAt: "desc" },
        select: {
          username: true,
          updatedAt: true,
          avatarUrl: true,
          posts: {
            where: { status: "PUBLISHED" },
            orderBy: { updatedAt: "desc" },
            take: 1,
            select: { updatedAt: true },
          },
          reviews: {
            where: { status: "PUBLISHED" },
            orderBy: { updatedAt: "desc" },
            take: 1,
            select: { updatedAt: true },
          },
        },
      });
      return writers.map((writer) => {
        const lastModified = newest([
          writer.updatedAt,
          writer.posts[0]?.updatedAt,
          writer.reviews[0]?.updatedAt,
        ]);
        return {
          url: absUrl(`/writers/${writer.username}`),
          lastModified,
          changeFrequency: "monthly" as const,
          priority: 0.7,
          images: [bylinePortrait(writer)].filter((u): u is string => Boolean(u)),
        };
      });
    }
    case "pages": {
      // The handful of listing pages. Their lastmod is derived from the newest
      // row they list, not `new Date()` — claiming freshness on every fetch
      // means nothing.
      const [review, movie, critic, writer, person, topic, post, shelfRows] = await Promise.all([
        prisma.review.findFirst({
          where: { status: "PUBLISHED" },
          orderBy: { updatedAt: "desc" },
          select: { updatedAt: true },
        }),
        latestEdit("movie"),
        prisma.critic.findFirst({ orderBy: { updatedAt: "desc" }, select: { updatedAt: true } }),
        prisma.user.findFirst({
          where: {
            OR: [
              { reviews: { some: { status: "PUBLISHED" } } },
              { posts: { some: { status: "PUBLISHED" } } },
            ],
          },
          orderBy: { updatedAt: "desc" },
          select: { updatedAt: true },
        }),
        latestEdit("person"),
        prisma.topic.findFirst({ orderBy: { updatedAt: "desc" }, select: { updatedAt: true } }),
        prisma.post.findFirst({
          where: { status: "PUBLISHED" },
          orderBy: { updatedAt: "desc" },
          select: { updatedAt: true },
        }),
        // One row per shelf that has anything on it. A shelf with no posts is a
        // heading and a blurb — the same thin page an empty topic would be, and
        // it joins this file the moment something is filed there.
        prisma.post.groupBy({
          by: ["category"],
          where: { status: "PUBLISHED", ...NOT_ARCHIVED },
          _max: { updatedAt: true },
        }),
      ]);
      const anything = newest([
        review?.updatedAt,
        movie?.updatedAt,
        critic?.updatedAt,
        writer?.updatedAt,
        person?.updatedAt,
        topic?.updatedAt,
        post?.updatedAt,
      ]);
      const writersChanged = newest([writer?.updatedAt, review?.updatedAt, post?.updatedAt]);

      // Genre and decade states of /movies are deliberately absent: they are
      // `noindex` (`lib/browse-index.ts`). Offer one there and submit it here in
      // the same commit.

      // The blog's shelves. Each is a real canonical URL with its own heading,
      // blurb and pagination, and — like the genre and decade states above —
      // nothing else on the site announces them.
      const shelves: SitemapUrl[] = shelfRows.map((s) => ({
        url: absUrl(`/blog/category/${postCategorySlug(s.category)}`),
        lastModified: s._max.updatedAt ?? undefined,
        changeFrequency: "weekly" as const,
        priority: 0.7,
      }));

      return [
        // `https://host/` here against `https://host` in the rendered canonical:
        // the same resource by RFC 3986 (an empty path is "/"), and both are
        // normalised to one URL before anything indexes them. Left as the root
        // spelling a sitemap conventionally carries.
        { url: absUrl("/"), lastModified: anything, changeFrequency: "daily", priority: 1 },
        { url: absUrl("/reviews"), lastModified: review?.updatedAt, changeFrequency: "daily", priority: 0.9 },
        // The blog front. Level with /reviews: it is the other half of what this
        // site publishes, and the one a reader arriving from a search for a name
        // rather than a film lands on.
        // Only while it lists something un-archived; the page applies the same rule.
        ...(shelfRows.length > 0
          ? [{ url: absUrl("/blog"), lastModified: post?.updatedAt, changeFrequency: "daily" as const, priority: 0.9 }]
          : []),
        // The blog's own feed. Listed because it is a distinct, subscribable
        // resource — the site feed interleaves reviews and topic essays, which
        // is not what someone following Off Camera asked for.
        // Not while it is empty: every post was unpublished on 2026-12-25.
        ...(post
          ? [{ url: absUrl("/blog/feed.xml"), lastModified: post.updatedAt, changeFrequency: "daily" as const, priority: 0.4 }]
          : []),
        { url: absUrl("/movies"), lastModified: movie?.updatedAt, changeFrequency: "weekly", priority: 0.8 },
        { url: absUrl("/people"), lastModified: person?.updatedAt, changeFrequency: "weekly", priority: 0.6 },
        { url: absUrl("/topics"), lastModified: topic?.updatedAt, changeFrequency: "weekly", priority: 0.7 },
        { url: absUrl("/critics"), lastModified: critic?.updatedAt, changeFrequency: "weekly", priority: 0.7 },
        { url: absUrl("/writers"), lastModified: writersChanged, changeFrequency: "weekly", priority: 0.7 },
        // The free shelf changes whenever an import lands a new file, and it is
        // the one listing whose contents exist nowhere else on the web as a set.
        { url: absUrl("/watch"), lastModified: movie?.updatedAt, changeFrequency: "weekly", priority: 0.7 },
        { url: absUrl("/stats"), lastModified: review?.updatedAt, changeFrequency: "weekly", priority: 0.5 },
        // The credits tools — their bare pages only; every filter or name pair
        // is noindex with the bare page as canonical.
        { url: absUrl("/craft-partnerships"), lastModified: movie?.updatedAt, changeFrequency: "weekly", priority: 0.7 },
        { url: absUrl("/together"), lastModified: new Date("2026-11-30T00:00:00.000Z"), changeFrequency: "monthly", priority: 0.6 },
        { url: absUrl("/about"), lastModified: critic?.updatedAt, changeFrequency: "monthly", priority: 0.6 },
        { url: absUrl("/editorial"), lastModified: new Date(REVISED.editorial), changeFrequency: "monthly", priority: 0.6 },
        // The pages an ad network, a rights holder or a regulator looks for
        // first. Rarely changed, always present.
        { url: absUrl("/contact"), lastModified: anything, changeFrequency: "monthly", priority: 0.4 },
        { url: absUrl("/privacy"), lastModified: new Date(REVISED.privacy), changeFrequency: "monthly", priority: 0.3 },
        { url: absUrl("/terms"), lastModified: new Date(REVISED.terms), changeFrequency: "monthly", priority: 0.3 },
        ...shelves,
      ];
    }
  }
}

/**
 * When a film or a person last changed. Neither table has an index on it (they
 * are the two the imports write to), so the scan is kept for the ten minutes the
 * sitemaps are themselves cached for.
 */
const latestIso = unstable_cache(
  async (table: "movie" | "person") => {
    const { _max } =
      table === "movie"
        ? await prisma.movie.aggregate({ _max: { updatedAt: true } })
        : await prisma.person.aggregate({ _max: { updatedAt: true } });
    return _max.updatedAt?.toISOString() ?? null;
  },
  ["sitemap-latest-edit"],
  { revalidate: 600 },
);
const latestEdit = async (table: "movie" | "person") => {
  const iso = await latestIso(table);
  return iso ? { updatedAt: new Date(iso) } : null;
};

/** Section lastmods for the index — one cheap query per shelf. */
export async function sectionLastmods(): Promise<Record<Section, Date | undefined>> {
  const [review, movie, critic, writer, person, topic, assignment, post] = await Promise.all([
    prisma.review.findFirst({
      where: { status: "PUBLISHED" },
      orderBy: { updatedAt: "desc" },
      select: { updatedAt: true },
    }),
    latestEdit("movie"),
    prisma.critic.findFirst({ orderBy: { updatedAt: "desc" }, select: { updatedAt: true } }),
    prisma.user.findFirst({
      where: {
        OR: [
          { reviews: { some: { status: "PUBLISHED" } } },
          { posts: { some: { status: "PUBLISHED" } } },
        ],
      },
      orderBy: { updatedAt: "desc" },
      select: { updatedAt: true },
    }),
    latestEdit("person"),
    // Only axes with films, so this matches what the topics section contains.
    prisma.topic.findFirst({
      where: { movies: { some: {} } },
      orderBy: { updatedAt: "desc" },
      select: { updatedAt: true },
    }),
    prisma.movieTopic.findFirst({ orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
    prisma.post.findFirst({
      where: { status: "PUBLISHED" },
      orderBy: { updatedAt: "desc" },
      select: { updatedAt: true },
    }),
  ]);
  // The film shelf moves when an assignment lands, not only when a Movie row is
  // written — same reason the per-URL lastmod above folds these in.
  const films = newest([movie?.updatedAt, assignment?.createdAt, topic?.updatedAt]);
  const anything = newest([
    review?.updatedAt,
    films,
    critic?.updatedAt,
    writer?.updatedAt,
    person?.updatedAt,
    topic?.updatedAt,
    post?.updatedAt,
  ]);
  return {
    pages: anything,
    reviews: review?.updatedAt,
    blog: post?.updatedAt,
    movies: films,
    people: person?.updatedAt,
    topics: topic?.updatedAt,
    critics: critic?.updatedAt,
    writers: newest([writer?.updatedAt, review?.updatedAt, post?.updatedAt]),
  };
}

/* ── XML emission ────────────────────────────────────────────── */

const xmlEscape = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

const STYLE_PI = `<?xml-stylesheet type="text/xsl" href="/sitemap.xsl"?>`;

export function urlsetXml(urls: SitemapUrl[]): string {
  const body = urls
    .map((u) => {
      const parts = [
        `  <url>`,
        `    <loc>${xmlEscape(u.url)}</loc>`,
        u.lastModified ? `    <lastmod>${u.lastModified.toISOString()}</lastmod>` : null,
        u.changeFrequency ? `    <changefreq>${u.changeFrequency}</changefreq>` : null,
        u.priority != null ? `    <priority>${u.priority}</priority>` : null,
        ...(u.images ?? []).map(
          (img) => `    <image:image><image:loc>${xmlEscape(img)}</image:loc></image:image>`,
        ),
        `  </url>`,
      ];
      return parts.filter((p) => p !== null).join("\n");
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
${STYLE_PI}
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${body}
</urlset>`;
}

export function indexXml(lastmods: Record<Section, Date | undefined>): string {
  const body = SECTIONS.map((s) => {
    const lastmod = lastmods[s];
    return [
      `  <sitemap>`,
      `    <loc>${xmlEscape(absUrl(`/sitemaps/${s}.xml`))}</loc>`,
      lastmod ? `    <lastmod>${lastmod.toISOString()}</lastmod>` : null,
      `  </sitemap>`,
    ]
      .filter((p) => p !== null)
      .join("\n");
  }).join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
${STYLE_PI}
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${body}
</sitemapindex>`;
}

export function sitemapResponse(xml: string): Response {
  return new Response(xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=600, stale-while-revalidate=86400",
    },
  });
}
