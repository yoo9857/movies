import { prisma } from "@cinepixo/db";
import { SectionHead } from "@/components/ReelDivider";
import { StarRating } from "@/components/StarRating";
import { getCurrentUser } from "@/lib/auth";
import { filmLogs } from "@/lib/film-log";
import { bylineName } from "@/lib/house-voices";
import { FilmLogBox } from "./FilmLogBox";
import { RemoveNote } from "./RemoveNote";

/**
 * Members' scores, kept apart from the review average above: a press on a star
 * and an argued review are different things, and neither goes in the graph.
 */
export async function FilmLogSection({ movieId, slug, title }: { movieId: string; slug: string; title: string }) {
  const user = await getCurrentUser();
  const [mine, { average, count, recent }] = await Promise.all([
    user
      ? prisma.filmLog.findUnique({
          where: { userId_movieId: { userId: user.id, movieId } },
          select: { rating: true, note: true, watchedOn: true, isPublic: true },
        })
      : null,
    filmLogs(movieId),
  ]);

  return (
    <section id="seen" className="scroll-mt-28">
      <SectionHead
        action={
          average != null ? (
            <span className="font-mono text-xs text-muted">
              ★ {(average / 2).toFixed(1)} from {count} member{count === 1 ? "" : "s"}
            </span>
          ) : undefined
        }
      >
        Seen it?
      </SectionHead>
      <div className="mt-4">
        <FilmLogBox
          movieId={movieId}
          slug={slug}
          title={title}
          signedIn={user !== null}
          initial={mine && { ...mine, watchedOn: mine.watchedOn?.toISOString().slice(0, 10) ?? null }}
        />
      </div>
      {recent.length > 0 && (
        <ul className="mt-6 divide-y divide-line border-y border-line">
          {recent.map((r) => (
            <li key={r.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-3 text-sm">
              <span className="min-w-0 flex-1 basis-60 break-words">{r.note}</span>
              <span className="text-xs text-muted">{bylineName(r.user)}</span>
              {r.rating != null && <StarRating rating={r.rating} showNumber={false} />}
              {user?.role === "ADMIN" && <RemoveNote id={r.id} />}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
