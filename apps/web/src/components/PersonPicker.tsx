"use client";

// A name field that suggests real people as you type, for /together.
//
// The visible box holds what the reader sees; the hidden field `name` holds
// what is submitted — the chosen person's slug once one is picked (exact), or
// the typed text until then (resolved on the server to the best match). Built
// after the first reader to try the page typed "ma" and "a" and got "no one
// matches", with no way to find out who was there.
import { useEffect, useId, useRef, useState } from "react";

interface Hit {
  slug: string;
  name: string;
  credits: number;
  knownFor: string;
}

const ROLE: Record<string, string> = {
  Cast: "actor",
  Director: "director",
  Screenplay: "writer",
  "Director of Photography": "cinematographer",
  Editor: "editor",
  "Original Music Composer": "composer",
  Producer: "producer",
};

export function PersonPicker({
  name,
  label,
  placeholder,
  initialText,
  initialValue,
}: {
  name: string;
  label: string;
  placeholder: string;
  initialText: string;
  initialValue: string;
}) {
  const [text, setText] = useState(initialText);
  const [value, setValue] = useState(initialValue);
  // A picked person's name is in the box; it is not a query to run again.
  const [picked, setPicked] = useState(initialValue !== "" && initialValue !== initialText);
  const [hits, setHits] = useState<Hit[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const seq = useRef(0);
  const listId = useId();

  useEffect(() => {
    if (picked) return;
    const q = text.trim();
    if (q.length < 2) return;
    const id = ++seq.current;
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/v1/people/suggest?q=${encodeURIComponent(q)}`);
        if (!res.ok || id !== seq.current) return;
        const data = (await res.json()) as { people: Hit[] };
        setHits(data.people);
        setActive(-1);
      } catch {
        /* suggestions are a convenience; the form still submits text */
      }
    }, 180);
    return () => clearTimeout(t);
  }, [text, picked]);

  const pick = (h: Hit) => {
    setText(h.name);
    setValue(h.slug);
    setPicked(true);
    setOpen(false);
    setHits([]);
  };

  return (
    <label className="relative flex flex-col gap-1 text-sm">
      <span className="font-mono text-[11px] uppercase tracking-wide text-muted">{label}</span>
      <input
        type="text"
        value={text}
        autoComplete="off"
        placeholder={placeholder}
        role="combobox"
        aria-controls={listId}
        aria-autocomplete="list"
        aria-expanded={open && hits.length > 0}
        onChange={(e) => {
          setText(e.target.value);
          if (e.target.value.trim().length < 2) {
            seq.current += 1; // an answer still on its way is for longer text
            setHits([]);
          }
          setValue(e.target.value.trim());
          setPicked(false);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (!open || hits.length === 0) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(hits.length - 1, a + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(0, a - 1));
          } else if (e.key === "Enter" && active >= 0) {
            e.preventDefault();
            pick(hits[active]);
          }
        }}
        className="w-64 rounded-lg border border-line bg-surface px-3 py-2"
      />
      <input type="hidden" name={name} value={value} />
      {open && hits.length > 0 && (
        <ul
          id={listId}
          role="listbox"
          className="absolute top-full z-20 mt-1 w-72 overflow-hidden rounded-lg border border-line bg-background shadow-xl"
        >
          {hits.map((h, i) => (
            <li key={h.slug} role="option" aria-selected={i === active}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(h)}
                className={`flex w-full items-baseline justify-between gap-3 px-3 py-2 text-left ${
                  i === active ? "bg-surface-raised" : "hover:bg-surface-raised"
                }`}
              >
                <span className="truncate">{h.name}</span>
                <span className="shrink-0 font-mono text-[10px] text-muted">
                  {ROLE[h.knownFor] ?? (h.knownFor.toLowerCase() || "credited")} · {h.credits}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </label>
  );
}
