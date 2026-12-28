import { toStarScale } from "@cinepixo/shared";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { JsonLd } from "@/components/JsonLd";
import { MovieCard } from "@/components/MovieCard";
import { MovieFilterBar } from "@/components/MovieFilterBar";
import { Poster } from "@/components/Poster";
import { RatingHistogram } from "@/components/RatingHistogram";
import { browsePage, facetLists, filteredCount, LAST_PAGE, PER_PAGE, type SortKey, SORTS } from "@/lib/browse-films";
import { movieBrowseIsIndexable } from "@/lib/browse-index";
import { opening } from "@/lib/release";
import {
  breadcrumbNode,
  type Crumb,
  graph,
  hosted,
  itemListNode,
  movieEntityId,
  pageMetadata,
  posterUrl,
  webPageNode,
} from "@/lib/seo";

export const dynamic = "force-dynamic";

/**
 * Canonical path for a browse state.
 *
 * Genre, decade and page change *which* films are listed, so each earns its own
 * indexable URL. Sort order and grid-vs-index only rearrange the same films, so
 * they canonicalise away — otherwise every genre would present as eight
 * near-identical pages competing with one another.
 */
function canonicalPath(genre: string, decade: number | null, page: number): string {
  const params = new URLSearchParams();
  if (genre) params.set("genre", genre);
  if (decade != null) params.set("decade", String(decade));
  if (page > 1) params.set("page", String(page));
  const q = params.toString();
  return q ? `/movies?${q}` : "/movies";
}

function listTitle(genre: string, decade: number | null): string {
  if (genre && decade != null) return `${genre} films of the ${decade}s`;
  if (genre) return `${genre} films`;
  if (decade != null) return `Films of the ${decade}s`;
  return "Movies";
}

function readParams(sp: {
  genre?: string;
  decade?: string;
  page?: string;
}): { genre: string; decade: number | null; page: number } {
  return {
    genre: (sp.genre ?? "").slice(0, 40),
    decade: /^\d{4}$/.test(sp.decade ?? "") ? Number(sp.decade) : null,
    page: Math.max(1, Math.min(LAST_PAGE, Number(sp.page) || 1)),
  };
}

export async function generateMetadata(props: {
  searchParams: Promise<{ genre?: string; decade?: string; page?: string }>;
}): Promise<Metadata> {
  const { genre, decade, page } = readParams(await props.searchParams);
  const base = listTitle(genre, decade);
  const scope = [genre ? genre.toLowerCase() : null, decade != null ? `the ${decade}s` : null]
    .filter(Boolean)
    .join(" from ");

  return pageMetadata({
    path: canonicalPath(genre, decade, page),
    // Self-canonical either way — page 7 of the westerns holds films that are on
    // no other URL, so pointing it at page 1 would tell a crawler they do not
    // exist. It is `noindex` because nobody should arrive there from a search,
    // not because it is a duplicate.
    noIndex: !movieBrowseIsIndexable(genre, decade, page),
    title: page > 1 ? `${base} — page ${page}` : base,
    description: scope
      ? `Films ${scope} in the CinePixo library — full credits, and the criticism written about each one.`
      : "The CinePixo film library — full credits for every film, and the criticism written about it.",
    keywords: [genre, decade != null ? `${decade}s films` : "", "film library"].filter(Boolean),
  });
}

export default async function MoviesPage(props: {
  searchParams: Promise<{
    genre?: string;
    decade?: string;
    sort?: string;
    view?: string;
    page?: string;
  }>;
}) {
  const sp = await props.searchParams;
  const genre = (sp.genre ?? "").slice(0, 40);
  const decade = /^\d{4}$/.test(sp.decade ?? "") ? Number(sp.decade) : null;
  const sort: SortKey = (Object.keys(SORTS) as SortKey[]).includes(sp.sort as SortKey)
    ? (sp.sort as SortKey)
    : "fandom";
  // Posters are the default: a film library is browsed by sight. The dense
  // index stays available for anyone comparing numbers.
  const view = sp.view === "index" ? "index" : "grid";

  const page = Math.max(1, Math.min(LAST_PAGE, Number(sp.page) || 1));

  // Facet lists come from distinct values, not from every row's payload — and
  // both they and the selection count are cached above.
  const [total, cached, facets] = await Promise.all([
    filteredCount(genre, decade, sort),
    browsePage(genre, decade, sort, page),
    facetLists(),
  ]);
  const rows = cached.map((m) => ({ ...m, releaseDate: m.releaseDate && new Date(m.releaseDate) }));

  const allGenres = facets.genres;
  const decades = facets.decades;
  const totalPages = Math.max(1, Math.min(LAST_PAGE, Math.ceil(total / PER_PAGE)));

  const withScores = rows.map((m) => {
    const count = m.reviews.length;
    const avg = count > 0 ? m.reviews.reduce((s, r) => s + r.rating, 0) / count : null;
    return { ...m, count, avg, ratings: m.reviews.map((r) => r.rating) };
  });

  // Fandom average is derived, so the final ordering happens on the page slice.
  const movies =
    sort === "fandom"
      ? [...withScores].sort((a, b) => (b.avg ?? -1) - (a.avg ?? -1) || b.count - a.count)
      : withScores;

  // Editor's pick banner: first page of an unfiltered view only, and only once
  // the library is big enough that pulling one film out doesn't thin the grid.
  const featured =
    !genre && decade == null && page === 1 && total >= 6
      ? ([...movies].sort((a, b) => b.count - a.count).find((m) => m.count > 0) ?? null)
      : null;
  const listed = featured ? movies.filter((m) => m.id !== featured.id) : movies;

  const qs = (patch: Record<string, string | undefined>) => {
    const params = new URLSearchParams();
    // Changing a filter or the sort returns to page 1; only an explicit page
    // patch carries a page through.
    const merged: Record<string, string | undefined> = {
      genre,
      decade: decade?.toString(),
      sort,
      view,
      ...patch,
    };
    for (const [k, v] of Object.entries(merged)) {
      if (!v) continue;
      if (k === "sort" && v === "fandom") continue;
      if (k === "view" && v === "grid") continue;
      if (k === "page" && v === "1") continue;
      params.set(k, v);
    }
    const s = params.toString();
    return s ? `/movies?${s}` : "/movies";
  };

  const cardData = (m: (typeof listed)[number]) => ({
    id: m.id,
    slug: m.slug,
    title: m.title,
    posterPath: m.posterPath,
    image: m.image,
    releaseDate: m.releaseDate,
    director: m.director,
    genres: m.genres,
    fandomAvg: m.avg,
    reviewCount: m.count,
  });

  const path = canonicalPath(genre, decade, page);
  const heading = listTitle(genre, decade);
  const trail: Crumb[] = [
    { name: "Movies", path: "/movies" },
    ...(genre || decade != null ? [{ name: heading }] : []),
  ];

  const jsonLd = graph(
    webPageNode({
      path,
      name: page > 1 ? `${heading} — page ${page}` : heading,
      description: "Films in the CinePixo library, with the criticism written about each one.",
      kind: "CollectionPage",
      hasBreadcrumb: true,
      keywords: [genre, decade != null ? `${decade}s` : ""].filter(Boolean),
    }),
    breadcrumbNode(path, trail),
    listed.length > 0 &&
      itemListNode({
        path,
        name: heading,
        startAt: (page - 1) * PER_PAGE + 1,
        totalItems: total,
        entries: listed.map((m) => ({
          path: `/movies/${m.slug}`,
          name: m.title,
          image: hosted(m.image) ?? posterUrl(m.posterPath, "w342"),
          entityId: movieEntityId(m.slug),
        })),
      }),
  );

  return (
    <div>
      <JsonLd data={jsonLd} />
      {trail.length > 1 && (
        <div className="mb-4">
          <Breadcrumbs trail={trail} />
        </div>
      )}
      <h1 className="text-3xl font-bold tracking-tight">{heading}</h1>

      <MovieFilterBar
        genres={allGenres}
        decades={decades}
        sorts={SORTS}
        activeGenre={genre}
        activeDecade={decade}
        activeSort={sort}
        activeView={view}
        total={total}
        page={page}
        totalPages={totalPages}
        href={qs}
      />

      {/* Editor's pick — asymmetric entry before the index */}
      {featured && featured.count > 0 && (
        <Link prefetch={false}
          href={`/movies/${featured.slug}`}
          className="group relative mt-8 block overflow-hidden rounded-2xl border border-line"
        >
          <div className="relative min-h-[13rem]">
            {featured.image ? (
              <Image
                src={featured.image}
                alt=""
                fill
                sizes="(max-width: 1024px) 100vw, 1024px"
                className="scale-110 object-cover opacity-25 blur-xl transition-opacity group-hover:opacity-35"
              />
            ) : (
              <div className="absolute inset-0 bg-surface" />
            )}
            <div className="absolute inset-0 bg-gradient-to-r from-background/90 via-background/40 to-transparent" />
            <div className="relative flex min-h-[13rem] items-end gap-5 p-6">
              <Poster
                path={featured.posterPath}
                image={featured.image}
                title={featured.title}
                className="hidden w-24 rounded-lg border border-line shadow-xl sm:block"
              />
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-accent">
                  {featured.count > 1 ? "Most discussed" : "Reviewed here"}
                </p>
                <h2 className="mt-1 text-2xl font-bold group-hover:text-accent transition-colors">
                  {featured.title}
                  {featured.releaseDate && (
                    <span className="ml-2 font-normal text-muted">
                      ({featured.releaseDate.getUTCFullYear()})
                    </span>
                  )}
                </h2>
                <p className="mt-1 text-sm text-muted">
                  {featured.avg != null && (
                    <span className="font-mono text-accent">
                      ★ {toStarScale(featured.avg).toFixed(1)}
                    </span>
                  )}{" "}
                  · {featured.count} review{featured.count === 1 ? "" : "s"}
                  {featured.director ? ` · ${featured.director}` : ""}
                </p>
              </div>
            </div>
          </div>
        </Link>
      )}

      {listed.length === 0 ? (
        <p className="mt-10 text-muted">Nothing matches this filter.</p>
      ) : view === "grid" ? (
        /* Poster grid — the default way to browse */
        <div className="mt-8 grid grid-cols-2 gap-x-5 gap-y-7 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {listed.map((m, i) => (
            <MovieCard
              key={m.id}
              movie={cardData(m)}
              rank={sort === "fandom" && m.count > 0 ? i + 1 : undefined}
            />
          ))}
        </div>
      ) : (
        /* Credits-roll index — default view */
        <div className="mt-8 border-t border-line">
          {listed.map((m, i) => (
            <Link prefetch={false}
              key={m.id}
              href={`/movies/${m.slug}`}
              className="group grid grid-cols-[3rem_minmax(0,1fr)_auto] items-center gap-4 border-b border-line py-3.5 pl-1 pr-2 transition-colors hover:bg-surface/60 sm:grid-cols-[3rem_minmax(0,1fr)_8rem_auto]"
            >
              <span className="font-mono text-lg text-muted tabular-nums">
                {String((page - 1) * PER_PAGE + i + 1).padStart(2, "0")}
              </span>
              <span className="min-w-0">
                <span className="font-semibold group-hover:text-accent transition-colors">
                  {m.title}
                </span>
                <span className="text-sm text-muted">
                  {m.releaseDate ? ` (${m.releaseDate.getUTCFullYear()})` : ""}
                  {m.director ? ` · ${m.director}` : ""}
                  {m.genres.length > 0
                    ? ` · ${m.genres.slice(0, 3).join(", ")}`
                    : ""}
                </span>
              </span>
              <span className="hidden sm:block">
                {m.count > 0 && <RatingHistogram ratings={m.ratings} height={22} />}
              </span>
              <span className="text-right">
                <span className="font-mono text-sm tabular-nums">
                  {m.avg != null ? (
                    <span className="text-accent">★ {toStarScale(m.avg).toFixed(1)}</span>
                  ) : (
                    <span className="text-muted">{opening(m.releaseDate) ? "not out yet" : "unread"}</span>
                  )}
                </span>
                <span className="block font-mono text-[11px] text-muted">
                  {m.count > 0
                    ? `${m.count} review${m.count === 1 ? "" : "s"}`
                    : (opening(m.releaseDate) ?? "no reviews yet")}
                </span>
              </span>
            </Link>
          ))}
        </div>
      )}

      {totalPages > 1 && (
        <nav
          className="mt-10 flex items-baseline justify-between font-mono text-sm"
          aria-label="Pagination"
        >
          {page > 1 ? (
            <Link prefetch={false}
              href={qs({ page: String(page - 1) })}
              className="text-muted transition-colors hover:text-foreground"
            >
              ← Previous
            </Link>
          ) : (
            <span />
          )}
          <span className="text-muted tabular-nums">
            {page} / {totalPages}
          </span>
          {page < totalPages ? (
            <Link prefetch={false}
              href={qs({ page: String(page + 1) })}
              className="text-muted transition-colors hover:text-foreground"
            >
              Next →
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}
    </div>
  );
}
