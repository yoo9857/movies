"use client";

// Star rating. Tap or slide across the stars for halves; the − and + buttons and
// the arrow keys move by 0.5 on the underlying 0–10 scale, which is the only way
// to say 7.5 with a thumb.
import { useRef, useState } from "react";

const LABELS: [number, string][] = [
  [10, "A masterpiece"],
  [9, "Extraordinary"],
  [8, "Excellent"],
  [7, "Very good"],
  [6, "Good"],
  [5, "Fine"],
  [4, "Flawed"],
  [3, "Weak"],
  [2, "Bad"],
  [1, "Awful"],
  [0, "Unwatchable"],
];

function verdictWord(value: number): string {
  for (const [min, label] of LABELS) if (value >= min) return label;
  return "";
}

const STAR = "M10 1.5l2.6 5.3 5.9.9-4.2 4.1 1 5.8L10 14.9l-5.3 2.7 1-5.8L1.5 7.7l5.9-.9L10 1.5z";

/** Where on the row of stars → a score in half stars, never below half of one. */
export function scoreAt(x: number, left: number, width: number): number {
  if (width <= 0) return 1;
  return Math.max(1, Math.min(10, Math.ceil(((x - left) / width) * 10)));
}

function Row({ className }: { className: string }) {
  return (
    <span className={`flex ${className}`} aria-hidden="true">
      {[0, 1, 2, 3, 4].map((i) => (
        <svg key={i} viewBox="0 0 20 20" className="h-11 w-11 shrink-0 p-1 sm:h-10 sm:w-10">
          <path fill="currentColor" d={STAR} />
        </svg>
      ))}
    </span>
  );
}

const step =
  "grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-line text-lg text-muted transition-colors hover:border-accent-dim hover:text-foreground disabled:opacity-35 sm:h-9 sm:w-9";

export function StarPicker({
  value,
  onChange,
  rated = true,
  id,
}: {
  value: number; // 0–10
  onChange: (v: number) => void;
  /** False until the author has chosen: an untouched picker shows no score. */
  rated?: boolean;
  id?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const row = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const shown = hover ?? (rated ? value : null);

  const at = (x: number) => {
    const box = row.current!.getBoundingClientRect();
    return scoreAt(x, box.left, box.width);
  };
  const nudge = (by: number) => onChange(Math.max(0, Math.min(10, (rated ? value : 7) + by)));

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <div
        ref={row}
        id={id}
        className="relative w-fit cursor-pointer touch-pan-y select-none rounded outline-none focus-visible:ring-2 focus-visible:ring-accent"
        role="slider"
        tabIndex={0}
        aria-label="Your score"
        aria-valuemin={0}
        aria-valuemax={10}
        aria-valuenow={rated ? value : 0}
        aria-valuetext={
          rated
            ? `${(value / 2).toFixed(value % 1 ? 2 : 1)} of 5 stars, ${verdictWord(value)}`
            : "Not rated yet"
        }
        onPointerDown={(e) => {
          dragging.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          onChange(at(e.clientX));
        }}
        onPointerMove={(e) => {
          if (dragging.current) onChange(at(e.clientX));
          else if (e.pointerType === "mouse") setHover(at(e.clientX));
        }}
        onPointerUp={() => {
          dragging.current = false;
          setHover(null);
        }}
        onPointerCancel={() => {
          dragging.current = false;
          setHover(null);
        }}
        onPointerLeave={() => setHover(null)}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight" || e.key === "ArrowUp") nudge(0.5);
          else if (e.key === "ArrowLeft" || e.key === "ArrowDown") nudge(-0.5);
          else if (e.key === "Home") onChange(0);
          else if (e.key === "End") onChange(10);
          else return;
          e.preventDefault();
        }}
      >
        <Row className="text-muted/35" />
        <span
          className="absolute inset-y-0 left-0 overflow-hidden"
          style={{ width: `${(shown ?? 0) * 10}%` }}
        >
          <Row className="text-accent" />
        </span>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          className={step}
          aria-label="Lower the score by half a point"
          disabled={rated && value <= 0}
          onClick={() => nudge(-0.5)}
        >
          −
        </button>
        <button
          type="button"
          className={step}
          aria-label="Raise the score by half a point"
          disabled={rated && value >= 10}
          onClick={() => nudge(0.5)}
        >
          +
        </button>
        <span className="ml-1 min-w-32 text-sm" aria-hidden="true">
          {shown === null ? (
            <span className="text-muted">Tap or slide to rate</span>
          ) : (
            <>
              <span className="font-mono text-xl font-bold tabular-nums text-accent">
                {shown.toFixed(1)}
              </span>
              <span className="text-muted">/10 · {verdictWord(shown)}</span>
            </>
          )}
        </span>
      </div>
    </div>
  );
}
