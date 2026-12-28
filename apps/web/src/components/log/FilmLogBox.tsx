"use client";

// "Seen it?": one press on the stars is a saved record. The line, the day and
// the privacy switch come after, for whoever wants them.
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { FILM_NOTE_MAX } from "@cinepixo/shared";
import { RateStars } from "./RateStars";

export interface MyLog {
  rating: number | null;
  note: string | null;
  /** YYYY-MM-DD */
  watchedOn: string | null;
  isPublic: boolean;
}

export async function saveLog(movieId: string, body: Partial<MyLog>): Promise<string | null> {
  try {
    const res = await fetch(`/api/v1/my/films/${movieId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.ok) return null;
    const data = await res.json().catch(() => null);
    return data?.details?.[0]?.message ?? data?.error ?? "Could not save";
  } catch {
    return "Network error. Try again.";
  }
}

export function FilmLogBox({
  movieId,
  slug,
  title,
  signedIn,
  initial,
}: {
  movieId: string;
  slug: string;
  title: string;
  signedIn: boolean;
  initial: MyLog | null;
}) {
  const router = useRouter();
  // The score pressed before signing up, brought back by `next`.
  const carried = Number(useSearchParams().get("rate"));
  const pending = !initial && carried >= 1 && carried <= 10 && Number.isInteger(carried) ? carried : null;
  const [log, setLog] = useState<MyLog | null>(initial);
  const [note, setNote] = useState(initial?.note ?? "");
  const [watchedOn, setWatchedOn] = useState(initial?.watchedOn ?? "");
  const [isPublic, setIsPublic] = useState(initial?.isPublic ?? true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function save(change: Partial<MyLog>, done: string) {
    setBusy(true);
    setMessage(null);
    const before = log;
    setLog({ rating: null, note: null, watchedOn: null, isPublic, ...log, ...change });
    const error = await saveLog(movieId, change);
    setBusy(false);
    if (error) {
      setLog(before);
      setMessage(error);
      return;
    }
    setMessage(done);
    router.refresh();
  }

  function rate(rating: number) {
    if (!signedIn) {
      router.push(`/register?next=${encodeURIComponent(`/movies/${slug}?rate=${rating}#seen`)}`);
      return;
    }
    void save({ rating }, "Saved to your films.");
  }

  async function remove() {
    setBusy(true);
    const res = await fetch(`/api/v1/my/films/${movieId}`, { method: "DELETE" }).catch(() => null);
    setBusy(false);
    if (!res?.ok) return setMessage("Could not remove it. Try again.");
    setLog(null);
    setNote("");
    setWatchedOn("");
    setMessage("Removed.");
    router.refresh();
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <RateStars value={log?.rating ?? pending} onRate={rate} label={title} disabled={busy} />
        <p className="text-sm text-muted" role="status">
          {message ??
            (log
              ? "In your films."
              : pending && signedIn
                ? "Press your score once more to save it."
                : "Seen it? Press a star.")}
        </p>
      </div>

      {log && (
        <form
          className="mt-4 max-w-xl space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void save({ note: note.trim() || null, watchedOn: watchedOn || null, isPublic }, "Saved.");
          }}
        >
          <label className="block text-sm">
            <span className="text-muted">One line about it (optional)</span>
            <input
              value={note}
              maxLength={FILM_NOTE_MAX}
              onChange={(e) => setNote(e.target.value)}
              className="mt-1 w-full rounded-lg border border-line bg-background px-3 py-2 text-base outline-none focus:border-accent sm:text-sm"
            />
          </label>
          <div className="flex flex-wrap items-end gap-x-5 gap-y-3 text-sm">
            <label>
              <span className="block text-muted">Watched on</span>
              <input
                type="date"
                value={watchedOn}
                min="1890-01-01"
                onChange={(e) => setWatchedOn(e.target.value)}
                className="mt-1 rounded-lg border border-line bg-background px-3 py-2 text-base outline-none focus:border-accent sm:text-sm"
              />
            </label>
            <label className="flex items-center gap-2 py-2">
              <input
                type="checkbox"
                checked={!isPublic}
                onChange={(e) => setIsPublic(!e.target.checked)}
                className="h-4 w-4 accent-[var(--accent)]"
              />
              Only me
            </label>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-accent px-4 py-2 font-semibold text-black hover:opacity-90 disabled:opacity-50"
            >
              Save
            </button>
            <button
              type="button"
              onClick={remove}
              disabled={busy}
              className="py-2 text-muted hover:text-foreground disabled:opacity-50"
            >
              Remove
            </button>
          </div>
          <p className="text-xs text-muted">
            {isPublic
              ? "Your score counts here and your line shows with your name. The date is only for you."
              : "Nobody else sees this record."}{" "}
            <Link href={`/write?movie=${movieId}`} prefetch={false} className="text-accent hover:opacity-80">
              Say more in a review
            </Link>
          </p>
        </form>
      )}
    </div>
  );
}
