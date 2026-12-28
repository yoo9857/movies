import { prisma } from "@cinepixo/db";
import { z } from "zod";
import { handle, json } from "@/lib/api";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { searchMovies, searchPeople } from "@/lib/search";

const querySchema = z.string().trim().min(1).max(100);

// Case-insensitive on purpose, and a PostgreSQL-migration regression when it
// wasn't: SQLite's LIKE ignores case, Postgres's does not, so "parasite"
// suddenly stopped finding "Parasite". `mode: "insensitive"` maps to ILIKE,
// which is exactly what the trigram indexes in the constraints migration were
// built to serve.
const ci = (value: string) => ({ contains: value, mode: "insensitive" as const });

export const GET = handle(async (request: Request) => {
  rateLimit(`search:${clientIp(request)}`, 30, 60_000);

  const url = new URL(request.url);
  const q = querySchema.parse(url.searchParams.get("q") ?? "");

  const [reviews, posts, foundMovies, critics, foundPeople, topics] = await Promise.all([
    prisma.review.findMany({
      where: {
        status: "PUBLISHED",
        // The body too, not just the title: on a site whose product is
        // long-form writing, a phrase someone remembers from a review has to
        // find it. Served by Review_content_trgm.
        OR: [{ title: ci(q) }, { excerpt: ci(q) }, { verdict: ci(q) }, { content: ci(q) }],
      },
      orderBy: { publishedAt: "desc" },
      take: 10,
      select: {
        slug: true,
        title: true,
        excerpt: true,
        rating: true,
        movie: { select: { title: true } },
      },
    }),
    // Blog posts, searched like reviews: the body too, because the phrase a
    // reader remembers from a piece about a person is in the prose and not in
    // the headline. Served by Post_content_trgm.
    prisma.post.findMany({
      where: {
        status: "PUBLISHED",
        OR: [{ title: ci(q) }, { dek: ci(q) }, { content: ci(q) }, { tags: { has: q } }],
      },
      orderBy: { publishedAt: "desc" },
      take: 10,
      select: {
        slug: true,
        title: true,
        dek: true,
        category: true,
        format: true,
        publishedAt: true,
        people: { orderBy: { sort: "asc" }, select: { person: { select: { name: true } } } },
      },
    }),
    searchMovies(q, 10),
    prisma.critic.findMany({
      where: { name: ci(q) },
      take: 10,
      select: { slug: true, name: true, bio: true },
    }),
    searchPeople(q, 10),
    // The definition is searched as well as the name: someone typing "stairs"
    // should find the motif whose definition is about height as status, even
    // though the word is not in its title.
    prisma.topic.findMany({
      where: { movies: { some: {} }, OR: [{ name: ci(q) }, { description: ci(q) }] },
      orderBy: [{ kind: "asc" }, { name: "asc" }],
      take: 10,
      select: {
        slug: true,
        name: true,
        kind: true,
        description: true,
        _count: { select: { movies: true } },
      },
    }),
  ]);

  // Rows, not `_count`, which groups the whole credits table to count these ten.
  const counts = await prisma.person.findMany({
    where: { id: { in: foundPeople.map((p) => p.id) } },
    select: { id: true, castRoles: { select: { id: true } }, crewRoles: { select: { id: true } } },
  });

  return json({
    reviews,
    posts: posts.map((p) => ({
      slug: p.slug,
      title: p.title,
      dek: p.dek,
      category: p.category,
      format: p.format,
      publishedAt: p.publishedAt,
      // Who the piece is about, flattened — a consumer of this endpoint should
      // not have to walk a join table to answer "is this the actor I meant?".
      about: p.people.map((x) => x.person.name),
    })),
    movies: foundMovies.map(({ id, slug, title, image, posterPath, releaseDate, director }) => ({
      id,
      slug,
      title,
      image,
      posterPath,
      releaseDate,
      director,
    })),
    critics,
    topics: topics.map((t) => ({
      slug: t.slug,
      name: t.name,
      kind: t.kind,
      description: t.description,
      films: t._count.movies,
    })),
    people: foundPeople.map((p) => {
      const n = counts.find((c) => c.id === p.id);
      return {
        slug: p.slug,
        name: p.name,
        image: p.image,
        credits: (n?.castRoles.length ?? 0) + (n?.crewRoles.length ?? 0),
      };
    }),
  });
});
