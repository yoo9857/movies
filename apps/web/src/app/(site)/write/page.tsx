import { prisma } from "@cinepixo/db";
import type { Metadata } from "next";
import Link from "@/components/Link";
import { redirect } from "next/navigation";
import { ReviewEditor } from "@/components/review/ReviewEditor";
import { getCurrentUser } from "@/lib/auth";
import { editorSeedFilms } from "@/lib/editor-films";
import { pageMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

// Behind a login or a redirect, so it is kept out of the index — `follow`
// stays on so the public pages it links to are still discovered.
export const metadata: Metadata = pageMetadata({
  path: "/write",
  title: "Write a review",
  description: "Write and publish a review on CinePixo.",
  noIndex: true,
});

export default async function WritePage(props: {
  searchParams: Promise<{ movie?: string }>;
}) {
  const sp = await props.searchParams;
  const user = await getCurrentUser();
  if (!user) {
    // Back here afterwards, with the film they had chosen.
    const back = typeof sp.movie === "string" ? `/write?movie=${encodeURIComponent(sp.movie)}` : "/write";
    redirect(`/login?next=${encodeURIComponent(back)}`);
  }

  // Drafts already on the server. Autosave has been creating these all along and
  // nothing ever offered them back — so leaving this page meant the piece was
  // only findable by knowing to look under "My reviews".
  const [movies, drafts] = await Promise.all([
    // `?movie=` is pinned into the seed, so a preset still resolves even though
    // this no longer reads the library. It used to read all 118,811 rows — on a
    // page any logged-in member can open.
    editorSeedFilms(sp.movie ?? null),
    prisma.review.findMany({
      where: { authorId: user.id, status: "DRAFT" },
      orderBy: { updatedAt: "desc" },
      take: 5,
      select: {
        id: true,
        title: true,
        updatedAt: true,
        movie: { select: { title: true } },
      },
    }),
  ]);

  // /write?movie=<id> lets "review this film" links preselect the picker
  const preset = sp.movie && movies.some((m) => m.id === sp.movie) ? sp.movie : "";

  // They may have scored it already with one press; it is not asked twice.
  const scored = preset
    ? (
        await prisma.filmLog.findUnique({
          where: { userId_movieId: { userId: user.id, movieId: preset } },
          select: { rating: true },
        })
      )?.rating
    : null;

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Write a review</h1>
        <p className="text-sm text-muted">as {user.displayName ?? user.username}</p>
      </div>
      {movies.length === 0 && (
        <Link href="/movies" className="text-sm text-accent hover:opacity-80">
          The library is empty. An admin needs to import a film first.
        </Link>
      )}

      {drafts.length > 0 && (
        // One line until asked for: the page is for writing, and five rows of
        // old drafts used to push the editor off a phone's first screen.
        <details className="mt-3 rounded-lg border border-line bg-surface px-4 text-sm">
          <summary className="cursor-pointer py-2.5 text-muted hover:text-foreground">
            Continue a draft <span className="tabular-nums">({drafts.length})</span>
          </summary>
          <ul className="divide-y divide-line border-t border-line">
            {drafts.map((d) => (
              <li key={d.id}>
                <Link
                  href={`/me/reviews/${d.id}/edit`}
                  className="group flex min-h-11 items-center justify-between gap-4 py-2"
                >
                  <span className="min-w-0 flex-1 truncate transition-colors group-hover:text-accent">
                    {d.title.trim() || "Untitled draft"}
                    <span className="text-muted"> · {d.movie.title}</span>
                  </span>
                  <time dateTime={d.updatedAt.toISOString()} className="shrink-0 text-xs text-muted">
                    {d.updatedAt.toLocaleDateString("en-US", { dateStyle: "medium" })}
                  </time>
                </Link>
              </li>
            ))}
          </ul>
        </details>
      )}

      <div className="mt-4">
        <ReviewEditor
          canPublish={Boolean(user.bio?.trim())}
          byline={{ displayName: user.displayName }}
          initialRated={scored != null}
          initial={
            preset
              ? {
                  slug: "",
                  title: "",
                  excerpt: "",
                  verdict: "",
                  content: "",
                  rating: scored ?? 7,
                  status: "DRAFT",
                  spoilers: "NONE",
                  movieId: preset,
                }
              : undefined
          }
          movies={movies}
        />
      </div>
    </div>
  );
}
