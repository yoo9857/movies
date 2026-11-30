import { prisma } from "@cinepixo/db";
import { TOPIC_KIND_LABELS } from "@cinepixo/shared";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { cache } from "react";
import { BoxOfficeBand } from "@/components/BoxOfficeBand";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { CastRail } from "@/components/CastRail";
import { CrewList } from "@/components/CrewList";
import { FilmDNA } from "@/components/FilmDNA";
import { FreeFilmPlayer } from "@/components/FreeFilmPlayer";
import { JsonLd } from "@/components/JsonLd";
import { Poster } from "@/components/Poster";
import { PosterGallery } from "@/components/PosterGallery";
import { ReelDivider, SectionHead } from "@/components/ReelDivider";
import { ReviewIndex } from "@/components/ReviewIndex";
import { ScoreBand } from "@/components/ScoreBand";
import { TrailerEmbed } from "@/components/TrailerEmbed";
import { VideoGallery } from "@/components/VideoGallery";
import { PostRow } from "@/components/blog/PostRow";
import {
  absUrl,
  backdropUrl,
  breadcrumbNode,
  creditIsNotice,
  type Crumb,
  graph,
  imageObjectNode,
  itemListNode,
  movieEntityId,
  movieNode,
  pageMetadata,
  posterUrl,
  primaryImageId,
  reviewEntityId,
  reviewNode,
  topicEntityId,
  webPageNode,
} from "@/lib/seo";

export const dynamic = "force-dynamic";

// `cache` so the metadata pass and the render share one query instead of two.
//
// Slug first — that is the public identity. The id fallback keeps every URL
// minted before slugs existed alive; the page then 301s to the slug, so
// crawlers transfer what those old links earned instead of splitting it.
const getMovie = cache(async (param: string) => {
  if (!/^[a-z0-9-]{1,130}$/i.test(param)) return null;
  const bySlug = await prisma.movie.findUnique({
    where: { slug: param },
    include: movieInclude,
  });
  if (bySlug) return bySlug;
  return prisma.movie.findUnique({
    where: { id: param },
    include: movieInclude,
  });
});

const movieInclude = {
  // The linked Person carries the portrait we own and the page to link to.
  // Forty names is already past what the rail or the JSON-LD can usefully say;
  // a TMDB-seeded ensemble film carries two hundred rows nobody scrolls to.
  cast: {
    orderBy: { order: "asc" as const },
    take: 40,
    include: { person: { select: { slug: true, image: true } } },
  },
  // Crew needs no cap: the importers only write the handful of key jobs, so the
  // table is bounded by role count, not by how big a production was.
  crew: { include: { person: { select: { slug: true } } } },
  // The axes we placed this film on, each with the sentence that justifies it.
  topics: {
    // Themes before motifs (the enum's own order), alphabetical within. Not
    // `sort`: that column is a film's position *inside a topic*, which says
    // nothing about how one film's axes should be listed.
    orderBy: [{ topic: { kind: "asc" as const } }, { topic: { name: "asc" as const } }],
    select: {
      note: true,
      // Timestamps, because they are part of when *this page* last changed —
      // see `dateModified` below.
      createdAt: true,
      topic: { select: { slug: true, name: true, kind: true, updatedAt: true } },
    },
  },
  videos: { orderBy: { sort: "asc" as const } },
  images: { orderBy: [{ kind: "asc" as const }, { sort: "asc" as const }], take: 24 },
  reviews: {
    where: { status: "PUBLISHED" as const },
    orderBy: { publishedAt: "desc" as const },
    select: {
      slug: true,
      title: true,
      rating: true,
      publishedAt: true,
      author: { select: { username: true, displayName: true } },
    },
  },
};

export async function generateMetadata(props: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await props.params;
  const movie = await getMovie(slug);
  // Thrown here, not just in the page: for bots with blocking metadata this is
  // what turns a missing film into a real 404 instead of a soft one.
  if (!movie) notFound();
  // The redirect must fire here, not only in the page body: metadata resolves
  // before the response streams, so this is the last moment a real 308 status
  // can still be sent. Thrown from the body, the shell has already flushed as
  // 200 and the "redirect" degrades to a meta tag only browsers honour —
  // invisible to the crawlers this move is for.
  if (movie.slug !== slug) permanentRedirect(`/movies/${movie.slug}`);

  const year = movie.releaseDate ? new Date(movie.releaseDate).getFullYear() : null;
  const director = movie.crew.find((c) => c.job === "Director")?.name ?? movie.director;
  const reviewCount = movie.reviews.length;

  // Title carries the year, because "Nosferatu" alone is four different films.
  const title = year ? `${movie.title} (${year})` : movie.title;

  // Lead with what this page adds over a database entry: the criticism on it.
  const description =
    movie.overview ??
    [
      director ? `${movie.title}, directed by ${director}.` : `${movie.title}.`,
      reviewCount > 0
        ? `${reviewCount} review${reviewCount === 1 ? "" : "s"} on CinePixo, with full credits.`
        : "Full credits, and the first review is open.",
    ].join(" ");

  return pageMetadata({
    path: `/movies/${movie.slug}`,
    title,
    description,
    /**
     * A film nobody here has written about yet is not asking to be indexed.
     *
     * The library is filled in bulk from Wikidata — six figures of films, each
     * arriving with facts and no criticism. Submitting all of them would offer a
     * search engine tens of thousands of pages that restate a database, which is
     * how a site becomes a thin directory and takes the pages that *are* worth
     * reading down with it.
     *
     * So a film page earns indexing the moment it carries any of our own work: a
     * published review, or a place on one of the editorial axes. Until then it is
     * `noindex, follow` — reachable, browsable, linked, crawled onward from, and
     * not offered as a destination. The sitemap applies the same rule.
     */
    noIndex: movie.reviews.length === 0 && movie.topics.length === 0,
    // No `images`: the segment's `opengraph-image.tsx` draws the house card,
    // which carries the fandom score a bare still cannot.

    keywords: [movie.title, `${movie.title} review`, ...movie.genres, director ?? ""].filter(
      Boolean,
    ),
    markdownPath: `/movies/${movie.slug}.md`,
  });
}

export default async function MoviePage(props: { params: Promise<{ slug: string }> }) {
  const { slug } = await props.params;
  const movie = await getMovie(slug);
  if (!movie) notFound();
  // Reached by the old id URL (or any stale alias): one hop to the real one.
  if (movie.slug !== slug) permanentRedirect(`/movies/${movie.slug}`);

  const { genres, keywords, countries } = movie;
  // The crew table is authoritative; the column is the fallback for films
  // imported before crew existed, and for the Wikidata rows that carry only it.
  const director = movie.crew.find((c) => c.job === "Director")?.name ?? movie.director;
  // Ours, so they lead: themes and motifs are argued film by film, while the
  // keyword strip further down is imported metadata about this film alone.
  const topics = movie.topics.map((mt) => ({ ...mt.topic, note: mt.note }));
  // What this page last changed, not what the Movie row last changed: assigning
  // an axis, or editing one this film carries, rewrites a section of it.
  const modified = [
    ...movie.topics.map((mt) => mt.createdAt),
    ...movie.topics.map((mt) => mt.topic.updatedAt),
  ].reduce((latest, d) => (d > latest ? d : latest), movie.updatedAt);
  const ratings = movie.reviews.map((r) => r.rating);
  const year = movie.releaseDate ? new Date(movie.releaseDate).getFullYear() : null;

  // companies is a JSON column: shape it defensively, it is external data.
  const companies = (Array.isArray(movie.companies) ? movie.companies : [])
    .filter((c): c is { name: string } => typeof (c as { name?: unknown })?.name === "string")
    .slice(0, 8);

  // Other films in the same franchise, if the library has any.
  const seriesEntries = movie.collectionId
    ? await prisma.movie.findMany({
        where: { collectionId: movie.collectionId, NOT: { id: movie.id } },
        orderBy: { releaseDate: "asc" },
        select: { id: true, slug: true, title: true, posterPath: true, image: true, releaseDate: true },
      })
    : [];

  // Blog posts about this film — the other half of `PostMovie`. A piece links
  // here; this is the link back, and it is the only way a film page carries
  // writing that is not a scored review.
  const writing = await prisma.post.findMany({
    where: { status: "PUBLISHED", movies: { some: { movieId: movie.id } } },
    orderBy: { publishedAt: "desc" },
    take: 4,
    select: {
      slug: true,
      title: true,
      dek: true,
      category: true,
      format: true,
      publishedAt: true,
      image: true,
      imageAlt: true,
      author: { select: { username: true, displayName: true } },
    },
  });

  const socials = [
    movie.homepage && { label: "Official site", href: movie.homepage },
    movie.instagram && {
      label: "Instagram",
      href: `https://www.instagram.com/${movie.instagram}/`,
    },
    movie.facebook && { label: "Facebook", href: `https://www.facebook.com/${movie.facebook}/` },
    movie.twitter && { label: "X / Twitter", href: `https://twitter.com/${movie.twitter}` },
    movie.imdbId && { label: "IMDb", href: `https://www.imdb.com/title/${movie.imdbId}/` },
  ].filter((s): s is { label: string; href: string } => Boolean(s));

  // Similar: genre overlap, among films that have artwork, best-documented
  // first. This used to take *any* forty rows of a 119k-film library and then
  // look for overlap among them — so the rail was a handful of arbitrary
  // imports, mostly without posters — and it passed only the TMDB path, which
  // `Poster` has ignored since 2026-07-31, so even films with artwork rendered
  // as blank house cards (reported 2026-11-30 on /movies/possible-love-2026).
  //
  // A film with no genre at all (that one: Wikidata lists none) falls back to
  // films sharing its cast — the people are the one thing every row has.
  const castIds = genres.length > 0 ? [] : movie.cast.flatMap((c) => (c.personId ? [c.personId] : []));
  const similar =
    genres.length > 0 || castIds.length > 0
      ? (
          await prisma.movie.findMany({
            where: {
              NOT: { id: movie.id },
              image: { not: null },
              ...(genres.length > 0
                ? { genres: { hasSome: genres } }
                : { cast: { some: { personId: { in: castIds } } } }),
            },
            orderBy: [{ wikidataSitelinks: { sort: "desc", nulls: "last" } }],
            select: {
              id: true,
              slug: true,
              title: true,
              posterPath: true,
              image: true,
              director: true,
              releaseDate: true,
              genres: true,
              _count: { select: { reviews: { where: { status: "PUBLISHED" } } } },
            },
            take: 40,
          })
        )
          .map((m, rank) => ({
            ...m,
            rank,
            overlap: m.genres.filter((g) => genres.includes(g)).length,
          }))
          .sort(
            (a, b) =>
              b.overlap - a.overlap || b._count.reviews - a._count.reviews || a.rank - b.rank,
          )
          .slice(0, 8)
      : [];

  const metaLine = [
    year,
    movie.certification,
    movie.runtime ? `${movie.runtime} min` : null,
    genres.join(" · ") || null,
  ]
    .filter(Boolean)
    .join("  |  ");

  const path = `/movies/${movie.slug}`;
  const trail: Crumb[] = [
    { name: "Movies", path: "/movies" },
    { name: year ? `${movie.title} (${year})` : movie.title },
  ];

  // The film, its criticism, and the index of that criticism — one graph.
  //
  // `aggregateRating` is emitted here and only here, because this is the page
  // that renders the aggregate. It is the fandom average on the same 0–5 scale
  // the score band shows; nothing is inferred and nothing external is claimed.
  const fandom =
    ratings.length > 0
      ? {
          averageStars: ratings.reduce((s, r) => s + r, 0) / ratings.length / 2,
          reviewCount: ratings.length,
        }
      : null;

  // Nearly every poster here is publisher artwork shown for identification,
  // credited to "© the film's rights holders" — a notice, not a byline. A few
  // thousand are the other thing: a public-domain sheet or a Commons file with
  // a named author and a deed.
  const posterHasAuthor = Boolean(movie.imageCredit) && !creditIsNotice(movie.imageCredit);

  // Described in the graph only when there is something to describe. For an
  // identification poster the honest node would be a credit line and three
  // absences, on eighty thousand pages — an ImageObject whose whole content is
  // what it cannot say is worth less than the bare URL it would replace.
  const artwork =
    posterHasAuthor || movie.imageLicenseUrl
      ? imageObjectNode({
          id: primaryImageId(path),
          url: movie.image,
          caption: year ? `${movie.title} (${year})` : movie.title,
          credit: movie.imageCredit,
          license: movie.imageLicense,
          licenseUrl: movie.imageLicenseUrl,
          sourceUrl: movie.imageSourceUrl,
        })
      : undefined;

  const jsonLd = graph(
    webPageNode({
      path,
      name: year ? `${movie.title} (${year})` : movie.title,
      description: movie.overview ?? movie.tagline,
      kind: "ItemPage",
      // Ours first: the file we host is the one we can name a licence for.
      image:
        (movie.image ? absUrl(movie.image) : null) ??
        backdropUrl(movie.backdropPath, "w1280") ??
        posterUrl(movie.posterPath, "w780"),
      imageId: artwork ? primaryImageId(path) : undefined,
      dateModified: modified,
      hasBreadcrumb: true,
      aboutId: movieEntityId(movie.slug),
      mainEntityId: movieEntityId(movie.slug),
      keywords: [movie.title, ...genres, ...topics.map((t) => t.name)],
      markdownUrl: `${path}.md`,
    }),
    breadcrumbNode(path, trail),
    artwork,
    movieNode(movie, {
      // personSlug points each credit at that person's page, so the graph
      // resolves one human across the site rather than one per film.
      cast: movie.cast.map((c) => ({ ...c, personSlug: c.person?.slug })),
      crew: movie.crew.map((c) => ({ ...c, personSlug: c.person?.slug })),
      companies,
      videos: movie.videos,
      fandom,
      reviewIds: movie.reviews.map((r) => reviewEntityId(r.slug)),
      // References only — the DefinedTerm node with the definition in it lives
      // on the topic's page, which is where the definition is rendered.
      topicIds: topics.map((t) => topicEntityId(t.slug)),
    }),
    // Each review as its own node: identity, author and score, but no body —
    // the body belongs to the review's own page, and duplicating it here would
    // put the same text at two URLs.
    ...movie.reviews.map((r) =>
      reviewNode(
        { ...r, content: "", updatedAt: r.publishedAt },
        { author: r.author, movie, movieById: true },
      ),
    ),
    movie.reviews.length > 0 &&
      itemListNode({
        path,
        name: `Reviews of ${movie.title}`,
        entries: movie.reviews.map((r) => ({
          path: `/reviews/${r.slug}`,
          name: r.title,
          entityId: reviewEntityId(r.slug),
        })),
      }),
  );

  return (
    <article className="space-y-12">
      <JsonLd data={jsonLd} />
      {/* ① Backdrop hero — full bleed, rises behind the nav, lit like a screen */}
      <header className="relative -mt-[8.25rem] left-1/2 w-screen -translate-x-1/2 sm:-mt-[5.5rem]">
        <div className="cx-beam relative min-h-[22rem] overflow-hidden sm:min-h-[28rem]">
          {movie.image ? (
            // Our own artwork, blurred up to backdrop duty — posters are
            // portrait, and pretending otherwise reads as a stretched poster.
            <Image
              src={movie.image}
              alt=""
              fill
              priority
              sizes="100vw"
              className="scale-125 object-cover opacity-25 blur-2xl"
            />
          ) : (
            <div className="absolute inset-0 bg-surface" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-background via-background/40 to-black/20" />
          {/* the house rule, run along the foot of the screen */}
          <div className="cx-perf absolute inset-x-0 bottom-0 z-[1]" aria-hidden="true" />
          {/* sm:pl-48 keeps the hero copy clear of the poster layered below-left */}
          <div className="relative mx-auto flex min-h-[22rem] max-w-5xl flex-col justify-end px-4 pb-8 sm:min-h-[28rem] sm:pl-48">
            <div className="mb-3">
              <Breadcrumbs trail={trail} />
            </div>
            <h1 className="text-balance text-[clamp(1.9rem,6vw,3.25rem)] font-bold leading-[1.1] tracking-tight">
              {movie.title}
            </h1>
            {movie.tagline && (
              <p className="mt-2 text-lg italic text-muted">“{movie.tagline}”</p>
            )}
            <p className="mt-3 font-mono text-xs uppercase tracking-wide text-muted">
              {movie.originalTitle && movie.originalTitle !== movie.title
                ? `${movie.originalTitle}  ·  `
                : ""}
              {metaLine}
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <Link prefetch={false}
                href={`/write`}
                className="rounded-lg bg-accent px-5 py-2.5 text-sm font-semibold text-black hover:opacity-90"
              >
                ✚ Write a review
              </Link>
              {movie.collectionName && (
                <span className="rounded-lg border border-line bg-background/50 px-5 py-2.5 text-sm font-semibold backdrop-blur">
                  {movie.collectionName}
                </span>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* ② Score band — poster layered over it */}
      <div className="relative">
        <div className="sm:pl-44">
          <ScoreBand ratings={ratings} />
        </div>
        <div className="absolute -top-36 left-0 hidden w-36 sm:block">
          <Poster
            path={movie.posterPath}
            image={movie.image}
            title={movie.title}
            year={year}
            director={director}
            genres={genres}
            size="hero"
            className="w-full rounded-xl border border-line shadow-2xl"
          />
        </div>
      </div>

      {/* ③④ Synopsis column + credits list — 2:1 asymmetric */}
      <div className="grid gap-10 sm:grid-cols-[2fr_1fr]">
        <div className="min-w-0">
          {movie.overview && (
            <>
              <SectionHead>Synopsis</SectionHead>
              <p className="mt-3 max-w-[65ch] text-[1.06rem] leading-relaxed text-foreground/95">
                {movie.overview}
              </p>
              {/* A share-alike licence is a licence with terms: name the author,
                  link the licence. The synopsis on most of the library comes from
                  Wikipedia under CC BY-SA, and a page that keeps the text and
                  drops the credit has not used the licence — it has taken the
                  text. TMDB rows carry no line here; the site-wide notice covers
                  them, and the difference is the point. */}
              {movie.overviewSourceUrl && (
                <p className="mt-2 max-w-[65ch] text-xs text-muted">
                  Synopsis from{" "}
                  <a
                    href={movie.overviewSourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-accent hover:opacity-80"
                  >
                    Wikipedia
                  </a>
                  {movie.overviewLicense ? `, ${movie.overviewLicense}` : ""}. Everything below
                  written here.
                </p>
              )}
            </>
          )}
          {/* The same obligation as the line above, for the picture rather than
              the prose. The artwork in `movie.image` is a freely licensed file,
              and it is on this page twice — the poster beside the score band and
              the blurred backdrop behind the title, which is the copy a phone
              gets. Outside the synopsis block on purpose: a film with no
              synopsis still owes the credit. */}
          {movie.image && movie.imageCredit && (
            <p className="mt-2 max-w-[65ch] text-xs text-muted">
              {/* "Poster by © the film's rights holders" is what happens when a
                  page writes one sentence for two different claims. */}
              {posterHasAuthor ? "Poster by " : "Poster "}
              {movie.imageSourceUrl ? (
                <a
                  href={movie.imageSourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-accent hover:opacity-80"
                >
                  {movie.imageCredit}
                </a>
              ) : (
                movie.imageCredit
              )}
              {/* The licence, only where one exists. On an identification
                  poster that column holds "Poster shown for identification" —
                  a use we claim, not terms a reader can take up, and the terms
                  page states it once for the whole library rather than eighty
                  thousand times. */}
              {posterHasAuthor && movie.imageLicense && (
                <>
                  {" ("}
                  {movie.imageLicenseUrl ? (
                    <a
                      href={movie.imageLicenseUrl}
                      target="_blank"
                      rel="license noopener noreferrer"
                      className="text-accent hover:opacity-80"
                    >
                      {movie.imageLicense}
                    </a>
                  ) : (
                    movie.imageLicense
                  )}
                  {")"}
                </>
              )}
              .
            </p>
          )}
          {/* Film DNA — directly under the synopsis, where a reader lands: the
              crew fingerprint, recurring partnerships, and films made by the
              same people, each with its evidence. Renders nothing when fewer
              than three departments are credited. */}
          <FilmDNA movieId={movie.id} collectionName={movie.collectionName ?? null} />
          {/* Ours before the imported: the axes this film sits on, each with
              the sentence that put it there. A film page that showed only TMDB
              keywords was linking out to nothing and arguing nothing. */}
          {topics.length > 0 && (
            <section className="mt-9">
              <SectionHead
                action={
                  <Link prefetch={false} href="/topics" className="font-mono text-[10px] text-muted hover:text-accent">
                    the taxonomy ↗
                  </Link>
                }
              >
                Themes &amp; motifs
              </SectionHead>
              <ul className="mt-3 space-y-3">
                {topics.map((t) => (
                  <li key={t.slug} className="text-sm leading-relaxed">
                    <Link prefetch={false}
                      href={`/topics/${t.slug}`}
                      className="font-semibold transition-colors hover:text-accent"
                    >
                      {t.name}
                    </Link>
                    <span className="ml-2 font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
                      {TOPIC_KIND_LABELS[t.kind]}
                    </span>
                    {t.note && <span className="mt-0.5 block text-muted">{t.note}</span>}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {keywords.length > 0 && (
            <p className="mt-6 border-t border-line pt-3 font-mono text-xs text-muted">
              {keywords.join("  /  ")}
            </p>
          )}
        </div>
        <div>
          <div className="mb-3"><SectionHead>Credits</SectionHead></div>
          <CrewList
            crew={movie.crew.map((c) => ({
              id: c.id,
              name: c.name,
              job: c.job,
              person: c.person,
            }))}
            extra={[
              ...(movie.crew.length === 0 && movie.director
                ? [{ label: "Director", value: movie.director }]
                : []),
              ...(countries.length > 0 ? [{ label: "Country", value: countries.join(", ") }] : []),
              ...(companies.length > 0
                ? [{ label: "Studios", value: companies.map((c) => c.name).join(", ") }]
                : []),
              ...(movie.collectionName
                ? [{ label: "Series", value: movie.collectionName }]
                : []),
            ]}
          />

          {socials.length > 0 && (
            <>
              <div className="mb-3 mt-8"><SectionHead>Official</SectionHead></div>
              <ul className="flex flex-wrap gap-2">
                {socials.map((s) => (
                  <li key={s.href}>
                    <a
                      href={s.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-block rounded-lg border border-line px-3 py-1.5 text-xs text-muted transition-colors hover:border-accent-dim hover:text-foreground"
                    >
                      {s.label} ↗
                    </a>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>

      <ReelDivider />

      {/* ⑤ Box office */}
      <BoxOfficeBand budget={movie.budget} revenue={movie.revenue} />

      {/* ⑥ Cast rail */}
      <CastRail
        cast={movie.cast.map((c) => ({
          id: c.id,
          name: c.name,
          character: c.character,
          profilePath: c.profilePath,
          person: c.person,
        }))}
      />

      {/* ⑦ Videos — picker when a film has several */}
      {/* Our own file first. A trailer we host plays in our own <video> with no
          rented chrome and no third-party request — the same reason the
          billboard prefers it. YouTube is the fallback, not the default. */}
      {movie.trailerFile && (
        <FreeFilmPlayer
          kind="trailer"
          src={movie.trailerFile}
          poster={movie.image}
          title={movie.title}
          duration={movie.trailerFileDuration}
          credit={movie.trailerFileCredit}
          license={movie.trailerFileLicense}
          licenseUrl={movie.trailerFileLicenseUrl}
          sourceUrl={movie.trailerFileSourceUrl}
        />
      )}
      {/* The gallery stands on its own rather than in an else-branch: a film can
          have both our hosted trailer and a shelf of other videos, and an
          earlier `? :` here silently hid the second from the two films that do.
          The bare YouTube embed is the only genuine either/or — it is the same
          single trailer, rented instead of owned. */}
      {movie.videos.length > 0 ? (
        <VideoGallery
          title={movie.title}
          videos={movie.videos.map((v) => ({
            id: v.id,
            youtubeKey: v.youtubeKey,
            name: v.name,
            type: v.type,
            official: v.official,
          }))}
        />
      ) : (
        !movie.trailerFile &&
        movie.trailerKey && <TrailerEmbed youtubeKey={movie.trailerKey} title={movie.title} />
      )}

      {/* ⑦½ The film itself, when it is free. Below the trailer rather than
          above it: the trailer is what a visitor expects on a film page, and
          this is the rarer thing they discover under it. */}
      {movie.filmFile && (
        <FreeFilmPlayer
          src={movie.filmFile}
          poster={movie.image}
          title={movie.title}
          duration={movie.filmFileDuration}
          credit={movie.filmFileCredit}
          license={movie.filmFileLicense}
          licenseUrl={movie.filmFileLicenseUrl}
          sourceUrl={movie.filmFileSourceUrl}
        />
      )}

      {/* ⑧ Artwork gallery */}
      <PosterGallery
        title={movie.title}
        // Only files on our own origin — the imported CDN paths in this table
        // are historical data now, not something the page hands to a browser.
        artwork={movie.images
          // "/uploads/" is our origin; a bare "/x.jpg" is an imported CDN
          // fragment, which also starts with a slash — hence the full prefix.
          .filter((i) => i.path.startsWith("/uploads/"))
          .map((i) => ({ id: i.id, path: i.path, kind: i.kind }))}
      />

      {/* ⑨ The series this film belongs to */}
      {seriesEntries.length > 0 && (
        <section>
          <SectionHead>{movie.collectionName ?? "Series"}</SectionHead>
          <div className="cx-rail mt-3">
            {seriesEntries.map((s) => (
              <Link prefetch={false} key={s.id} href={`/movies/${s.slug}`} className="group w-28">
                <Poster
                  path={s.posterPath}
                  image={s.image}
                  title={s.title}
                  year={s.releaseDate ? new Date(s.releaseDate).getUTCFullYear() : null}
                  size="thumb"
                  sizes="112px"
                  className="aspect-2/3 w-full rounded-lg border border-line transition-transform group-hover:scale-[1.03]"
                />
                <p className="mt-1.5 truncate text-xs group-hover:text-accent transition-colors">
                  {s.title}
                </p>
                <p className="font-mono text-[11px] text-muted">
                  {s.releaseDate ? new Date(s.releaseDate).getFullYear() : ""}
                </p>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* ⑨ Fandom reviews — credits-roll index */}
      <section>
        <SectionHead
          action={
            // Preselect this film — arriving from its own page and still having
            // to find it in the picker is a step nobody should take twice.
            <Link prefetch={false}
              href={`/write?movie=${movie.id}`}
              className="text-sm text-accent hover:opacity-80"
            >
              Write yours →
            </Link>
          }
        >
          Fandom reviews · {movie.reviews.length}
        </SectionHead>
        {movie.reviews.length === 0 ? (
          <p className="mt-4 text-muted">No reviews yet — be the first.</p>
        ) : (
          <div className="mt-4">
            <ReviewIndex reviews={movie.reviews} showMovie={false} />
          </div>
        )}
      </section>

      {/* ⑩ Our blog, on this film — writing that isn't a scored review */}
      {writing.length > 0 && (
        <section>
          <SectionHead
            action={
              <Link prefetch={false} href="/blog" className="text-sm text-accent hover:opacity-80">
                The blog →
              </Link>
            }
          >
            Written here · {writing.length}
          </SectionHead>
          <div className="mt-4 divide-y divide-line border-y border-line">
            {writing.map((p) => (
              <PostRow key={p.slug} post={p} />
            ))}
          </div>
        </section>
      )}

      {/* ⑪ Similar movies */}
      {similar.length > 0 && (
        <section>
          <SectionHead>More like this</SectionHead>
          <div className="cx-rail mt-3">
            {similar.map((m) => (
              <Link prefetch={false} key={m.id} href={`/movies/${m.slug}`} className="group w-28">
                <Poster
                  path={m.posterPath}
                  image={m.image}
                  title={m.title}
                  year={m.releaseDate ? new Date(m.releaseDate).getUTCFullYear() : null}
                  director={m.director}
                  genres={m.genres}
                  size="thumb"
                  sizes="112px"
                  className="aspect-2/3 w-full rounded-lg border border-line transition-transform group-hover:scale-[1.03]"
                />
                <p className="mt-1.5 truncate text-xs group-hover:text-accent transition-colors">
                  {m.title}
                </p>
              </Link>
            ))}
          </div>
        </section>
      )}
    </article>
  );
}
