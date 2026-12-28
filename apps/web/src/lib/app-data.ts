// What each of the app's screens is made of. Rules live where the site keeps them
// (`browse-films`, `home-rails`, `film-dna`, `search`…); this only gathers.
import { prisma } from "@cinepixo/db";
import type { SafeUser } from "@/lib/auth";
import { byline, filmCard, filmRef, ownRecord, provenance, reviewCard } from "@/lib/app-shapes";
import { blockedIds } from "@/lib/blocks";
import { browsePage, filteredCount, LAST_PAGE, PER_PAGE, type SortKey } from "@/lib/browse-films";
import { filmDna, relatedReason } from "@/lib/film-dna";
import { filmLogs } from "@/lib/film-log";
import { libraryRail, partnershipsBand, topRatedRail } from "@/lib/home-rails";
import { mergeCast } from "@/lib/merge-cast";
import { collaborators, CRAFTS } from "@/lib/partnerships";
import { releaseIso } from "@/lib/release";
import { reviewIsIndexable } from "@/lib/review-index";
import { searchMovies, searchPeople } from "@/lib/search";
import { hosted } from "@/lib/seo";
import { similarFilmsCached } from "@/lib/similar-films";
import { SITE_URL } from "@/lib/site";
import { unstable_cache } from "next/cache";

const filmSelect = {
  id: true,
  slug: true,
  title: true,
  image: true,
  releaseDate: true,
  director: true,
  genres: true,
  reviews: { where: { status: "PUBLISHED" as const }, select: { rating: true } },
} as const;

const reviewSelect = {
  slug: true,
  title: true,
  excerpt: true,
  rating: true,
  spoilers: true,
  publishedAt: true,
  content: true,
  helpfulCount: true,
  author: { select: { username: true, displayName: true, avatarUrl: true } },
  movie: { select: filmSelect },
} as const;

/** Newest first; pieces published in one batch share a timestamp, so the id settles it. */
const newest = [{ publishedAt: "desc" as const }, { id: "desc" as const }];

export async function homeScreen(viewer: SafeUser | null) {
  const blocked = await blockedIds(viewer?.id);
  const [published, nowOut, comingUp, topRated, partnerships] = await Promise.all([
    prisma.review.findMany({
      where: { status: "PUBLISHED", authorId: { notIn: blocked } },
      orderBy: newest,
      take: 24,
      select: reviewSelect,
    }),
    libraryRail(),
    browsePage("", null, "upcoming", 1),
    topRatedRail(),
    partnershipsBand(),
  ]);
  return {
    // The same bar as the site's front page: a one-line note is not a lead.
    featured: published.filter(reviewIsIndexable).slice(0, 10).map(reviewCard),
    nowOut: nowOut.map(filmCard),
    comingUp: comingUp.filter((f) => f.image).slice(0, 14).map(filmCard),
    topRated: topRated.map((f) => ({ ...filmCard({ ...f, releaseDate: null }), score: f.avg, reviewCount: f.n })),
    partnerships: partnerships.map(({ craft, ...p }) => ({ ...p, craft: CRAFTS[craft].label })),
  };
}

export async function filmsScreen(genre: string, decade: number | null, sort: SortKey, page: number) {
  const [films, total] = await Promise.all([browsePage(genre, decade, sort, page), filteredCount(genre, decade, sort)]);
  return { films: films.map(filmCard), page, pages: Math.max(1, Math.min(LAST_PAGE, Math.ceil(total / PER_PAGE))), total };
}

/** The credits line-up is the same for everybody and costs the most, so it is kept a day. */
const dnaCached = unstable_cache(filmDna, ["app-film-dna-v1"], { revalidate: 86_400 });

export async function filmScreen(slug: string, viewer: SafeUser | null) {
  const movie = await prisma.movie.findUnique({
    where: { slug },
    include: {
      cast: { orderBy: { order: "asc" }, take: 40, include: { person: { select: { slug: true, image: true } } } },
      crew: { include: { person: { select: { slug: true } } } },
      topics: { orderBy: [{ topic: { kind: "asc" } }, { topic: { name: "asc" } }], select: { note: true, topic: { select: { slug: true, name: true, kind: true } } } },
      videos: { orderBy: { sort: "asc" }, take: 1, select: { youtubeKey: true } },
    },
  });
  if (!movie) return null;

  const blocked = await blockedIds(viewer?.id);
  const [reviews, members, own, dna, similar] = await Promise.all([
    prisma.review.findMany({ where: { movieId: movie.id, status: "PUBLISHED", authorId: { notIn: blocked } }, orderBy: newest, take: 20, select: reviewSelect }),
    filmLogs(movie.id, blocked),
    viewer ? prisma.filmLog.findUnique({ where: { userId_movieId: { userId: viewer.id, movieId: movie.id } } }) : null,
    dnaCached(movie.id, movie.collectionName),
    similarFilmsCached({
      id: movie.id,
      genres: movie.genres,
      originalLanguage: movie.originalLanguage,
      releaseDate: movie.releaseDate,
      castIds: movie.cast.flatMap((c) => (c.personId ? [c.personId] : [])),
    }),
  ]);

  const youtube = movie.trailerKey ?? movie.videos[0]?.youtubeKey ?? null;
  return {
    film: { ...filmCard({ ...movie, reviews }), director: movie.crew.find((c) => c.job === "Director")?.name ?? movie.director },
    originalTitle: movie.originalTitle === movie.title ? null : movie.originalTitle,
    tagline: movie.tagline,
    runtime: movie.runtime,
    certification: movie.certification,
    countries: movie.countries,
    synopsis: movie.overview ? { text: movie.overview, sourceUrl: movie.overviewSourceUrl, license: movie.overviewLicense } : null,
    posterSource: provenance(movie.imageCredit, movie.imageLicense, movie.imageLicenseUrl, movie.imageSourceUrl),
    // Our own file first, as on the site; YouTube's player only when there is none.
    trailer: movie.trailerFile
      ? { url: hosted(movie.trailerFile), youtube: null, source: provenance(movie.trailerFileCredit, movie.trailerFileLicense, movie.trailerFileLicenseUrl, movie.trailerFileSourceUrl) }
      : youtube
        ? { url: null, youtube, source: null }
        : null,
    freeFilm: movie.filmFile
      ? { url: hosted(movie.filmFile), youtube: null, source: provenance(movie.filmFileCredit, movie.filmFileLicense, movie.filmFileLicenseUrl, movie.filmFileSourceUrl) }
      : null,
    cast: mergeCast(movie.cast).map((c) => ({ slug: c.person?.slug ?? null, name: c.name, role: c.character, image: hosted(c.person?.image ?? null) ?? null })),
    crew: movie.crew.map((c) => ({ slug: c.person?.slug ?? null, name: c.name, role: c.job, image: null })),
    topics: movie.topics.map(({ note, topic }) => ({ ...topic, note })),
    reviews: reviews.map(reviewCard),
    members: {
      average: members.average,
      count: members.count,
      lines: members.recent.map((l) => ({ id: l.id, rating: l.rating, note: l.note!, author: byline(l.user) })),
    },
    record: own && ownRecord(own),
    related: (dna?.related ?? []).map((r) => ({
      reason: relatedReason(r.via),
      film: filmRef(r),
    })),
    similar: similar.map(filmRef),
    webUrl: `${SITE_URL}/movies/${movie.slug}`,
  };
}

const collaboratorsCached = unstable_cache(collaborators, ["app-collaborators-v1"], { revalidate: 86_400 });

export async function personScreen(slug: string) {
  const person = await prisma.person.findUnique({
    where: { slug },
    include: {
      castRoles: { select: { character: true, movie: { select: filmSelect } } },
      crewRoles: { select: { job: true, movie: { select: filmSelect } } },
    },
  });
  if (!person) return null;

  // One row per film, however many jobs they did on it.
  const films = new Map<string, { film: ReturnType<typeof filmCard>; roles: Set<string> }>();
  const add = (movie: Parameters<typeof filmCard>[0], role: string) => {
    const entry = films.get(movie.id) ?? { film: filmCard(movie), roles: new Set<string>() };
    entry.roles.add(role);
    films.set(movie.id, entry);
  };
  for (const c of person.crewRoles) add(c.movie, c.job);
  for (const c of person.castRoles) add(c.movie, c.character ?? "Cast");

  return {
    slug: person.slug,
    name: person.name,
    portrait: hosted(person.image) ?? null,
    portraitSource: provenance(person.imageCredit, person.imageLicense, person.imageLicenseUrl, person.imageSourceUrl),
    occupations: person.occupations.slice(0, 5),
    birthDate: releaseIso(person.birthDate) ?? null,
    deathDate: releaseIso(person.deathDate) ?? null,
    birthPlace: person.birthPlace,
    bio: person.bio,
    films: [...films.values()]
      // Newest first; what nobody has dated goes last.
      .sort((a, b) => (b.film.released ?? "").localeCompare(a.film.released ?? "") || a.film.title.localeCompare(b.film.title))
      .map(({ film, roles }) => ({ film, roles: [...roles] })),
    collaborators: await collaboratorsCached(person.id, 8),
    wikipediaUrl: person.wikipediaUrl,
    webUrl: `${SITE_URL}/people/${person.slug}`,
  };
}

const REVIEWS_PER_PAGE = 20;

export async function reviewsScreen(viewer: SafeUser | null, page: number) {
  const where = { status: "PUBLISHED" as const, authorId: { notIn: await blockedIds(viewer?.id) } };
  const [reviews, total] = await Promise.all([
    prisma.review.findMany({ where, orderBy: newest, skip: (page - 1) * REVIEWS_PER_PAGE, take: REVIEWS_PER_PAGE, select: reviewSelect }),
    prisma.review.count({ where }),
  ]);
  return { reviews: reviews.map(reviewCard), page, pages: Math.max(1, Math.ceil(total / REVIEWS_PER_PAGE)), total };
}

export async function reviewScreen(slug: string, viewer: SafeUser | null) {
  const review = await prisma.review.findFirst({
    where: { slug, status: "PUBLISHED" },
    select: { id: true, authorId: true, verdict: true, ...reviewSelect },
  });
  if (!review) return null;
  const voted = viewer ? await prisma.reviewVote.findUnique({ where: { reviewId_userId: { reviewId: review.id, userId: viewer.id } }, select: { id: true } }) : null;
  return {
    review: reviewCard(review),
    verdict: review.verdict,
    /** Markdown, as it is stored. Pictures and links in it may be relative to the site. */
    body: review.content,
    votedHelpful: !!voted,
    isOwn: viewer?.id === review.authorId,
    webUrl: `${SITE_URL}/reviews/${review.slug}`,
  };
}

export async function searchScreen(q: string, viewer: SafeUser | null) {
  const contains = { contains: q, mode: "insensitive" as const };
  const [hits, people, reviews] = await Promise.all([
    searchMovies(q, 20),
    searchPeople(q, 12),
    prisma.review.findMany({
      where: { status: "PUBLISHED", authorId: { notIn: await blockedIds(viewer?.id) }, OR: [{ title: contains }, { content: contains }, { movie: { title: contains } }] },
      orderBy: newest,
      take: 8,
      select: reviewSelect,
    }),
  ]);
  return {
    films: hits.map((m) => filmCard(m)),
    /** Set when another spelling of what was typed is what matched. */
    readAs: hits.find((h) => h.readAs)?.readAs ?? null,
    people: people.map((p) => ({ slug: p.slug, name: p.name, image: hosted(p.image) ?? null })),
    reviews: reviews.map(reviewCard),
  };
}

/** A member's own films, private ones included. */
export async function recordsScreen(viewer: SafeUser) {
  const logs = await prisma.filmLog.findMany({
    where: { userId: viewer.id },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    include: { movie: { select: filmSelect } },
  });
  return { records: logs.map((l) => ({ film: filmCard(l.movie), record: ownRecord(l) })) };
}

export async function meScreen(viewer: SafeUser) {
  const [films, reviews] = await Promise.all([
    prisma.filmLog.aggregate({ where: { userId: viewer.id }, _count: { _all: true }, _avg: { rating: true } }),
    prisma.review.count({ where: { authorId: viewer.id, status: "PUBLISHED" } }),
  ]);
  return {
    id: viewer.id,
    username: viewer.username,
    email: viewer.email,
    name: viewer.displayName ?? viewer.username,
    bio: viewer.bio,
    avatar: hosted(viewer.avatarUrl) ?? null,
    films: films._count._all,
    averageRating: films._avg.rating,
    reviews,
  };
}
