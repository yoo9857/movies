"use client";

// Searchable film picker.
//
// It used to be handed the whole library and filter it in `useMemo`, which was a
// reasonable design for twenty-one films and a way to take the site down at
// 118,811: every page rendering the editor serialised the entire table into the
// RSC payload, stills and all. Now it asks /api/v1/movies/search, which filters
// where the trigram index is.
//
// Two things that matter for it still feeling instant:
//
//  · The caller passes `initial` — the newest films, plus whichever film is
//    already chosen — so the dropdown has something to show before a keystroke
//    and an edit screen can name its own film with no request at all.
//  · Typing is debounced and every response is checked against the query that is
//    current when it lands, so a slow reply for "bat" cannot overwrite the
//    results for "batman".
import { useEffect, useId, useMemo, useRef, useState } from "react";

export interface PickerMovie {
  id: string;
  title: string;
  year: number | null;
  director: string | null;
  /** carried so the editor preview can render :::trailer and :::still for real */
  trailerKey?: string | null;
  stills?: string[];
  poster?: string | null;
}

const DEBOUNCE_MS = 180;

export function MoviePicker({
  initial,
  value,
  selected: selectedProp,
  onChange,
  inputId,
}: {
  /** Films to show before anything is typed. Include the chosen one. */
  initial: PickerMovie[];
  value: string;
  /** The chosen film, when the caller already knows it (an edit screen does). */
  selected?: PickerMovie | null;
  /** Reports the whole film, not just its id: the editor needs its stills. */
  onChange: (movie: PickerMovie) => void;
  inputId?: string;
}) {
  const listId = useId();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(0);
  /**
   * The last answer, tagged with the query it answers.
   *
   * Results are *derived* from this rather than mirrored into their own state:
   * writing `initial` into state from an effect is a synchronous setState inside
   * an effect, which cascades renders — and tagging the answer is also what makes
   * a slow reply for "bat" unable to appear under "batman".
   */
  const [hit, setHit] = useState<{ q: string; movies: PickerMovie[] } | null>(null);
  const [failedQuery, setFailedQuery] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  const q = query.trim();
  const results = q ? (hit?.q === q ? hit.movies : []) : initial;
  const loading = Boolean(q) && hit?.q !== q && failedQuery !== q;
  const failed = Boolean(q) && failedQuery === q;

  const selected = useMemo(
    () =>
      selectedProp ??
      initial.find((m) => m.id === value) ??
      hit?.movies.find((m) => m.id === value) ??
      null,
    [selectedProp, initial, hit, value],
  );

  useEffect(() => {
    const term = query.trim();
    if (!term) return;

    // `cancelled` as well as the AbortController: an aborted fetch and a
    // superseded one both have to leave state alone. Every write happens inside
    // the timeout, so none of them is synchronous with the effect.
    let cancelled = false;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/v1/movies/search?q=${encodeURIComponent(term)}`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(String(res.status));
        const body = (await res.json()) as { movies?: PickerMovie[] };
        if (cancelled) return;
        setHit({ q: term, movies: body.movies ?? [] });
        setFailedQuery(null);
      } catch {
        if (!cancelled) setFailedQuery(term);
      }
    }, DEBOUNCE_MS);

    return () => {
      cancelled = true;
      controller.abort();
      clearTimeout(timer);
    };
  }, [query]);

  useEffect(() => {
    function onDoc(e: PointerEvent) {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", onDoc);
    return () => document.removeEventListener("pointerdown", onDoc);
  }, []);

  function pick(m: PickerMovie) {
    onChange(m);
    setQuery("");
    setOpen(false);
  }

  // The keyboard cursor can leave the visible part of the list; the list follows.
  useEffect(() => {
    if (open) document.getElementById(`${listId}-${cursor}`)?.scrollIntoView({ block: "nearest" });
  }, [cursor, open, listId]);

  return (
    <div className="relative" ref={box}>
      {selected && !open ? (
        <button
          type="button"
          id={inputId}
          onClick={() => {
            setOpen(true);
            setCursor(0);
          }}
          aria-label={`Change the film, currently ${selected.title}`}
          className="group flex min-h-11 w-full items-start justify-between gap-3 text-left"
        >
          <span className="min-w-0">
            <span className="line-clamp-2 text-lg font-bold leading-snug">{selected.title}</span>
            <span className="block truncate text-sm text-muted">
              {[selected.year, selected.director].filter(Boolean).join(" · ")}
            </span>
          </span>
          <span className="shrink-0 rounded-md border border-line px-2 py-1 text-xs text-muted transition-colors group-hover:border-accent-dim group-hover:text-foreground">
            Change
          </span>
        </button>
      ) : (
        <input
          id={inputId}
          type="search"
          role="combobox"
          aria-label="Film"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && results[cursor] ? `${listId}-${cursor}` : undefined}
          autoComplete="off"
          autoCorrect="off"
          enterKeyHint="search"
          autoFocus={open}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
            setCursor(0);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setOpen(true);
              setCursor((c) => Math.max(0, Math.min(results.length - 1, c + 1)));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setCursor((c) => Math.max(0, c - 1));
            } else if (e.key === "Enter") {
              e.preventDefault();
              if (open && results[cursor]) pick(results[cursor]);
            } else if (e.key === "Escape" || e.key === "Tab") {
              setOpen(false);
            }
          }}
          placeholder="Which film? Title, director or year"
          className="h-12 w-full rounded-lg border border-line bg-background px-3 text-base outline-none focus:border-accent"
        />
      )}

      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-label="Films"
          className="absolute z-40 mt-1 max-h-[min(24rem,50dvh)] w-full overflow-y-auto overscroll-contain rounded-lg border border-line bg-surface-raised py-1 shadow-2xl"
        >
          {!q && results.length > 0 && (
            <li role="presentation" className="px-3 pb-1 pt-1.5 text-xs text-muted">
              Out now. Type to search every film.
            </li>
          )}
          {loading && results.length === 0 ? (
            <li role="presentation" className="px-3 py-3 text-sm text-muted">
              Searching…
            </li>
          ) : failed ? (
            <li role="presentation" className="px-3 py-3 text-sm text-muted">
              The search did not answer. Check the connection and try again.
            </li>
          ) : results.length === 0 ? (
            <li role="presentation" className="px-3 py-3 text-sm text-muted">
              Nothing matches. Try the original title or the director.
            </li>
          ) : (
            results.map((m, i) => (
              <li
                key={m.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={m.id === value}
                onPointerMove={() => setCursor(i)}
                onClick={() => pick(m)}
                className={`flex min-h-14 cursor-pointer items-center gap-3 px-3 py-1.5 ${
                  i === cursor ? "bg-surface" : ""
                }`}
              >
                <FilmThumb poster={m.poster} className="h-11 w-[30px]" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{m.title}</span>
                  <span className="block truncate text-xs text-muted">
                    {[m.year, m.director].filter(Boolean).join(" · ")}
                  </span>
                </span>
                {m.id === value && <span className="text-xs text-accent">chosen</span>}
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}

/** A poster, or an empty frame of the same size so rows never jump. */
export function FilmThumb({ poster, className }: { poster?: string | null; className: string }) {
  return (
    <span className={`block shrink-0 overflow-hidden rounded bg-line ${className}`}>
      {poster && (
        // eslint-disable-next-line @next/next/no-img-element -- images are served unoptimized here, and a lazy <img> in a scrolling list loads only what is seen
        <img src={poster} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
      )}
    </span>
  );
}
