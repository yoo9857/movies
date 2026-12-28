import { prisma } from "@cinepixo/db";
import Link from "next/link";
import { RemoveNote } from "@/components/log/RemoveNote";

export const dynamic = "force-dynamic";

/** Members' public lines, newest first, so an abusive one is found without visiting every film. */
export default async function AdminFilmLinesPage() {
  const lines = await prisma.filmLog.findMany({
    // "Only me" means nobody else, the desk included.
    where: { isPublic: true, note: { not: null } },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    take: 200,
    select: {
      id: true,
      note: true,
      rating: true,
      updatedAt: true,
      user: { select: { username: true } },
      movie: { select: { slug: true, title: true } },
    },
  });

  return (
    <div>
      <h1 className="text-2xl font-bold">Film lines</h1>
      <p className="mt-2 text-sm text-muted">
        The newest 200 public lines members left on films. Removing one keeps the score.
      </p>
      {lines.length === 0 ? (
        <p className="mt-8 text-muted">None yet.</p>
      ) : (
        <ul className="mt-6 divide-y divide-line border-y border-line text-sm">
          {lines.map((l) => (
            <li key={l.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-3">
              <span className="min-w-0 flex-1 basis-60 break-words">{l.note}</span>
              <Link href={`/movies/${l.movie.slug}#seen`} prefetch={false} className="text-muted hover:text-accent">
                {l.movie.title}
              </Link>
              <span className="font-mono text-xs text-muted">
                @{l.user.username} · {l.rating == null ? "no score" : `★ ${(l.rating / 2).toFixed(1)}`} ·{" "}
                {l.updatedAt.toISOString().slice(0, 10)}
              </span>
              <RemoveNote id={l.id} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
