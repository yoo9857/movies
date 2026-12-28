"use client";

// The search field, with films and people offered as you type. A plain GET form
// underneath: Enter with nothing highlighted searches for the text, and it works
// before (or without) JavaScript.
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";

interface Hit {
  href: string;
  label: string;
  detail: string;
}

export function SearchBox({ initial, compact = false }: { initial: string; /** The header's. */ compact?: boolean }) {
  const router = useRouter();
  const go = (href: string) => {
    setOpen(false);
    // The header outlives the page, so its box is emptied for the next search.
    if (compact) {
      setText("");
      setHits([]);
    }
    router.push(href);
  };
  const [text, setText] = useState(initial);
  const [hits, setHits] = useState<Hit[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const seq = useRef(0);
  const listId = useId();

  useEffect(() => {
    const q = text.trim();
    if (q.length < 2 || q === initial) return;
    const id = ++seq.current;
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/v1/search/suggest?q=${encodeURIComponent(q)}`);
        if (!res.ok || id !== seq.current) return;
        const data = (await res.json()) as { hits: Hit[] };
        if (id !== seq.current) return;
        setHits(data.hits);
        setActive(-1);
      } catch {
        /* suggestions are a convenience; the form still searches */
      }
    }, 180);
    return () => clearTimeout(t);
  }, [text, initial]);

  const showing = open && hits.length > 0;

  return (
    <form action="/search" method="get" role="search" className={compact ? "hidden md:block" : "mt-4 flex max-w-md gap-2"}>
      <div className={compact ? "relative" : "relative w-full"}>
        <input
          name="q"
          value={text}
          maxLength={100}
          autoComplete="off"
          aria-label="Search CinePixo"
          placeholder={compact ? "Search…" : "Films, people, reviews, themes…"}
          role="combobox"
          aria-autocomplete="list"
          aria-controls={listId}
          aria-expanded={showing}
          aria-activedescendant={showing && active >= 0 ? `${listId}-${active}` : undefined}
          onChange={(e) => {
            setText(e.target.value);
            setOpen(true);
            setActive(-1);
            seq.current += 1; // an answer still on its way is for other text
            if (e.target.value.trim().length < 2) setHits([]);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={(e) => {
            if (!showing) return;
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(hits.length - 1, a + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(-1, a - 1));
            } else if (e.key === "Escape") {
              setOpen(false);
            } else if (e.key === "Enter" && active >= 0) {
              e.preventDefault();
              go(hits[active].href);
            }
          }}
          className={
            compact
              ? "w-36 rounded-lg border border-line bg-background/60 px-3 py-1.5 text-sm outline-none transition-colors placeholder:text-muted focus:border-accent xl:w-44"
              : "w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-accent"
          }
        />
        <ul
          id={listId}
          role="listbox"
          aria-label="Suggestions"
          hidden={!showing}
          className={`absolute right-0 top-full z-20 mt-1 overflow-hidden rounded-lg border border-line bg-background text-sm shadow-xl ${compact ? "w-80" : "left-0"}`}
        >
          {hits.map((h, i) => (
            <li
              key={h.href}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              // Before blur closes the list from under the click.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => go(h.href)}
              className={`flex cursor-pointer items-baseline justify-between gap-3 px-3 py-2 ${
                i === active ? "bg-surface-raised" : "hover:bg-surface-raised"
              }`}
            >
              <span className="truncate">{h.label}</span>
              <span className="shrink-0 font-mono text-[10px] text-muted">{h.detail}</span>
            </li>
          ))}
        </ul>
      </div>
      {!compact && (
        <button
          type="submit"
          className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-black hover:opacity-90"
        >
          Search
        </button>
      )}
    </form>
  );
}
