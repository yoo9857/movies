import { prisma } from "@cinepixo/db";
import type { Metadata } from "next";
import Link from "@/components/Link";
import { redirect } from "next/navigation";
import { RateCard } from "@/components/log/RateCard";
import { SectionHead } from "@/components/ReelDivider";
import { getCurrentUser } from "@/lib/auth";
import { wellKnownFilms } from "@/lib/film-log";
import { pageMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = pageMetadata({
  path: "/me/films",
  title: "My films",
  description: "The films you have seen and what you thought of them.",
  noIndex: true,
});

const PER_PAGE = 60;
const OFFERED = 18;
const grid = "mt-4 grid grid-cols-3 gap-x-4 gap-y-6 sm:grid-cols-6";
const yearOf = (d: Date | string | null) => (d ? new Date(d).getUTCFullYear() : null);

export default async function MyFilmsPage(props: { searchParams: Promise<{ page?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/me/films");
  const page = Math.max(1, Math.min(1000, Math.trunc(Number((await props.searchParams).page)) || 1));

  const [logs, total, known] = await Promise.all([
    prisma.filmLog.findMany({
      where: { userId: user.id },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * PER_PAGE,
      take: PER_PAGE,
      select: {
        rating: true,
        movie: { select: { id: true, slug: true, title: true, image: true, releaseDate: true } },
      },
    }),
    prisma.filmLog.count({ where: { userId: user.id } }),
    page === 1 ? wellKnownFilms() : [],
  ]);
  // Not offered again: what they recorded, and what they reviewed.
  const theirs = known.length
    ? await Promise.all([
        prisma.filmLog.findMany({
          where: { userId: user.id, movieId: { in: known.map((m) => m.id) } },
          select: { movieId: true },
        }),
        prisma.review.findMany({ where: { authorId: user.id }, select: { movieId: true } }),
      ])
    : [];
  const seen = new Set(theirs.flat().map((l) => l.movieId));
  const offered = known.filter((m) => !seen.has(m.id)).slice(0, OFFERED);

  return (
    <div className="space-y-12">
      <header>
        <h1 className="text-2xl font-bold">My films</h1>
        <p className="mt-2 max-w-[60ch] text-muted">
          {total === 0
            ? "Press a star on anything you have seen. It is saved at once."
            : `${total.toLocaleString("en-US")} film${total === 1 ? "" : "s"} recorded.`}
        </p>
      </header>

      {logs.length > 0 && (
        <section>
          <SectionHead>Recorded</SectionHead>
          <ul className={grid}>
            {logs.map(({ movie, rating }) => (
              <RateCard key={movie.id} film={{ ...movie, year: yearOf(movie.releaseDate) }} rating={rating} />
            ))}
          </ul>
          {(page > 1 || total > page * PER_PAGE) && (
            <nav className="mt-6 flex gap-5 text-sm text-accent" aria-label="Pages">
              {page > 1 && <Link href={`/me/films?page=${page - 1}`}>← Newer</Link>}
              {total > page * PER_PAGE && <Link href={`/me/films?page=${page + 1}`}>Older →</Link>}
            </nav>
          )}
        </section>
      )}

      {offered.length > 0 && (
        <section>
          <SectionHead
            action={
              <Link href="/search" className="text-sm text-accent hover:opacity-80">
                Find another film
              </Link>
            }
          >
            Seen any of these?
          </SectionHead>
          <ul className={grid}>
            {offered.map((m) => (
              <RateCard key={m.id} film={{ ...m, year: yearOf(m.releaseDate) }} rating={null} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
