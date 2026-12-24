// GET /feed.xml — RSS 2.0.
//
// The plain channel a reader validated against was missing the parts that make a
// feed useful once something else consumes it: `atom:link rel="self"` (so a
// reader can find the feed again after the page linking to it moves), a real
// author via dc:creator, the rating, and an image per item. RSS has no fields for
// most of that, hence the three namespaces.
//
// See /feed.json for the same content without the namespace gymnastics.
import { bylineName } from "@/lib/house-voices";
import { prisma } from "@cinepixo/db";
import { POST_CATEGORY_LABELS, POST_FORMAT_LABELS } from "@cinepixo/shared";
import { exportMarkdownBody, postTrustMarkdown } from "@/lib/markdown-export";
import { absUrl, clamp, hosted, plainText, posterUrl } from "@/lib/seo";
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL } from "@/lib/site";

// A feed must reflect what is published right now, and building it at deploy
// time would freeze it — and would need a database during the build.
export const dynamic = "force-dynamic";

const ITEMS = 30;

// Escape user content for XML — feed output must never break out of tags.
function xml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

/**
 * CDATA for the one field that carries markup. The `]]>` split is not paranoia:
 * a review quoting XML would otherwise close the section early and corrupt the
 * rest of the feed.
 */
function cdata(s: string): string {
  return `<![CDATA[${s.replaceAll("]]>", "]]]]><![CDATA[>")}]]>`;
}

/** A post's body with the citations the page prints, appended the same way. */
function withSources(body: string, sources: string[]): string {
  if (sources.length === 0) return body;
  return [
    body.trimEnd(),
    "",
    "## Sources",
    "",
    ...sources.map((s) => `- ${s}`),
    "",
    "Every factual claim above is drawn from these. The reading of them is ours.",
  ].join("\n");
}

export async function GET() {
  // Three kinds of writing feed this feed: signed reviews, blog posts, and the
  // editorial essays that open a topic. All three are published prose with a
  // URL; a reader following the site should hear about any of them, interleaved
  // by date.
  const [reviews, posts, topics] = await Promise.all([
    prisma.review.findMany({
      where: { status: "PUBLISHED" },
      orderBy: { publishedAt: "desc" },
      take: ITEMS,
      select: {
        slug: true,
        title: true,
        excerpt: true,
        verdict: true,
        content: true,
        rating: true,
        publishedAt: true,
        author: { select: { username: true, displayName: true } },
        movie: { select: { title: true, releaseDate: true, posterPath: true, image: true, genres: true } },
      },
    }),
    prisma.post.findMany({
      where: { status: "PUBLISHED" },
      orderBy: { publishedAt: "desc" },
      take: ITEMS,
      select: {
        slug: true,
        title: true,
        dek: true,
        content: true,
        category: true,
        format: true,
        methodNote: true,
        disclosure: true,
        correctionNote: true,
        tags: true,
        sources: true,
        publishedAt: true,
        image: true,
        author: { select: { username: true, displayName: true } },
      },
    }),
    prisma.topic.findMany({
      where: { essay: { not: null } },
      orderBy: { createdAt: "desc" },
      take: ITEMS,
      select: {
        slug: true,
        name: true,
        kind: true,
        description: true,
        essay: true,
        createdAt: true,
      },
    }),
  ]);

  const reviewItems = reviews
    .map((r) => {
      const url = absUrl(`/reviews/${r.slug}`);
      const author = bylineName(r.author);
      const summary = clamp(r.verdict ?? r.excerpt ?? plainText(r.content), 400) ?? r.title;
      const poster = hosted(r.movie.image) ?? posterUrl(r.movie.posterPath, "w342");
      const year = r.movie.releaseDate ? new Date(r.movie.releaseDate).getFullYear() : null;

      const entry = [
        "    <item>",
        `      <title>${xml(r.title)}</title>`,
        `      <link>${xml(url)}</link>`,
        `      <guid isPermaLink="true">${xml(url)}</guid>`,
        `      <description>${xml(summary)}</description>`,
        // The piece itself. Markdown, which is the form it is written and served
        // in — see the .md endpoints. Normalised for life outside this origin:
        // directives translated, relative URLs made absolute.
        `      <content:encoded>${cdata(exportMarkdownBody(r.content))}</content:encoded>`,
        `      <dc:creator>${xml(author)}</dc:creator>`,
        `      <category>${xml(r.movie.title)}</category>`,
        ...r.movie.genres.map((g) => `      <category>${xml(g)}</category>`),
        r.publishedAt ? `      <pubDate>${new Date(r.publishedAt).toUTCString()}</pubDate>` : "",
        poster
          ? `      <media:thumbnail url="${xml(poster)}" />\n      <enclosure url="${xml(poster)}" type="${poster.endsWith(".webp") ? "image/webp" : "image/jpeg"}" length="0" />`
          : "",
        `      <media:rating scheme="urn:cinepixo">${r.rating.toFixed(1)}/10</media:rating>`,
        year ? `      <media:keywords>${xml(`${r.movie.title}, ${year}`)}</media:keywords>` : "",
        "    </item>",
      ]
        .filter(Boolean)
        .join("\n");

      return { date: r.publishedAt ?? new Date(0), entry };
    });

  const postItems = posts.map((p) => {
    const url = absUrl(`/blog/${p.slug}`);
    const author = bylineName(p.author);
    const summary = clamp(p.dek ?? plainText(p.content), 400) ?? p.title;
    const hero = hosted(p.image);

    const entry = [
      "    <item>",
      `      <title>${xml(p.title)}</title>`,
      `      <link>${xml(url)}</link>`,
      `      <guid isPermaLink="true">${xml(url)}</guid>`,
      `      <description>${xml(summary)}</description>`,
      // The body carries its citations here too. This feed reprints a piece in
      // full, and a full reprint that drops the sources is the same lie the
      // blog feed was caught telling — `Post_claims_are_sourced` guards the
      // row, never the render, so every surface has to be checked by hand.
      `      <content:encoded>${cdata(withSources(`${exportMarkdownBody(p.content).trimEnd()}\n\n${postTrustMarkdown({
        formatLabel: POST_FORMAT_LABELS[p.format],
        methodNote: p.methodNote,
        disclosure: p.disclosure,
        correctionNote: p.correctionNote,
      })}`, p.sources))}</content:encoded>`,
      `      <dc:creator>${xml(author)}</dc:creator>`,
      // The shelf, then the tags the page prints. No rating element: a post has
      // no score, and inventing one here would misreport the piece.
      `      <category>${xml(POST_CATEGORY_LABELS[p.category])}</category>`,
      `      <category>${xml(POST_FORMAT_LABELS[p.format])}</category>`,
      ...p.tags.map((t) => `      <category>${xml(t)}</category>`),
      p.publishedAt ? `      <pubDate>${new Date(p.publishedAt).toUTCString()}</pubDate>` : "",
      hero
        ? `      <media:thumbnail url="${xml(hero)}" />\n      <enclosure url="${xml(hero)}" type="${hero.endsWith(".webp") ? "image/webp" : "image/jpeg"}" length="0" />`
        : "",
      "    </item>",
    ]
      .filter(Boolean)
      .join("\n");

    return { date: p.publishedAt ?? new Date(0), entry };
  });

  const topicItems = topics.map((t) => {
    const url = absUrl(`/topics/${t.slug}`);
    const kindLabel = t.kind === "THEME" ? "Theme" : "Motif";
    const summary =
      t.description ?? clamp(plainText(t.essay ?? ""), 400) ?? t.name;

    const entry = [
      "    <item>",
      `      <title>${xml(`${t.name} — a CinePixo ${kindLabel.toLowerCase()}`)}</title>`,
      `      <link>${xml(url)}</link>`,
      `      <guid isPermaLink="true">${xml(url)}</guid>`,
      `      <description>${xml(summary)}</description>`,
      `      <content:encoded>${cdata(exportMarkdownBody(t.essay ?? ""))}</content:encoded>`,
      // Editorial, not signed by one member: the site is the author.
      `      <dc:creator>${xml(SITE_NAME)}</dc:creator>`,
      `      <category>${xml(kindLabel)}</category>`,
      `      <category>Topics</category>`,
      `      <pubDate>${new Date(t.createdAt).toUTCString()}</pubDate>`,
      "    </item>",
    ].join("\n");

    return { date: t.createdAt, entry };
  });

  const merged = [...reviewItems, ...postItems, ...topicItems].sort(
    (a, b) => b.date.getTime() - a.date.getTime(),
  );
  const items = merged
    .slice(0, ITEMS)
    .map((i) => i.entry)
    .join("\n");

  const newest = merged[0]?.date;

  const body = `<?xml version="1.0" encoding="UTF-8"?>
<?xml-stylesheet type="text/xsl" href="/feed.xsl"?>
<rss version="2.0"
     xmlns:atom="http://www.w3.org/2005/Atom"
     xmlns:dc="http://purl.org/dc/elements/1.1/"
     xmlns:content="http://purl.org/rss/1.0/modules/content/"
     xmlns:media="http://search.yahoo.com/mrss/">
  <channel>
    <title>${xml(SITE_NAME)}</title>
    <link>${xml(`${SITE_URL}/`)}</link>
    <atom:link href="${xml(absUrl("/feed.xml"))}" rel="self" type="application/rss+xml" />
    <atom:link href="${xml(absUrl("/feed.json"))}" rel="alternate" type="application/feed+json" />
    <description>${xml(SITE_DESCRIPTION)}</description>
    <language>en-us</language>
    <copyright>${xml(`Reviews © their authors. Published by ${SITE_NAME}.`)}</copyright>
    <generator>CinePixo</generator>
    <docs>https://www.rssboard.org/rss-specification</docs>
    <ttl>60</ttl>
${newest ? `    <lastBuildDate>${new Date(newest).toUTCString()}</lastBuildDate>\n` : ""}    <image>
      <url>${xml(absUrl("/icon-512.png"))}</url>
      <title>${xml(SITE_NAME)}</title>
      <link>${xml(`${SITE_URL}/`)}</link>
    </image>
${items}
  </channel>
</rss>`;

  return new Response(body, {
    headers: {
      "Content-Type": "application/rss+xml; charset=utf-8",
      "Cache-Control": "public, max-age=600, stale-while-revalidate=86400",
    },
  });
}
