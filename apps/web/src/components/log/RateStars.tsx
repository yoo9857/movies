"use client";

// Five stars, each half a target. The value is the stored 0–10 scale.
const PATH =
  "M10 1.5l2.6 5.3 5.9.9-4.2 4.1 1 5.8L10 14.9l-5.3 2.7 1-5.8L1.5 7.7l5.9-.9L10 1.5z";

export function RateStars({
  value,
  onRate,
  label,
  disabled = false,
  small = false,
}: {
  value: number | null;
  onRate: (rating: number) => void;
  /** What is being rated, for a screen reader. */
  label: string;
  disabled?: boolean;
  small?: boolean;
}) {
  // Half a star is a button, and a finger needs 24 pixels of it.
  const box = small ? "h-6 w-6" : "h-12 w-12";
  return (
    <div role="group" aria-label={`Rate ${label}`} className="inline-flex">
      {[1, 2, 3, 4, 5].map((star) => {
        const fill = Math.max(0, Math.min(1, (value ?? 0) / 2 - (star - 1)));
        return (
          <span key={star} className={`relative ${box}`}>
            <svg viewBox="0 0 20 20" className="absolute inset-0 h-full w-full p-0.5 text-line" fill="currentColor" aria-hidden="true">
              <path d={PATH} />
            </svg>
            <span className="absolute inset-y-0 left-0 overflow-hidden" style={{ width: `${fill * 100}%` }} aria-hidden="true">
              <svg viewBox="0 0 20 20" className={`${box} max-w-none p-0.5 text-accent`} fill="currentColor">
                <path d={PATH} />
              </svg>
            </span>
            {[star * 2 - 1, star * 2].map((rating, half) => (
              <button
                key={rating}
                type="button"
                disabled={disabled}
                aria-label={`${rating / 2} star${rating === 2 ? "" : "s"}`}
                aria-pressed={value === rating}
                onClick={() => onRate(rating)}
                className={`absolute inset-y-0 w-1/2 cursor-pointer rounded-sm focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-default ${half ? "right-0" : "left-0"}`}
              />
            ))}
          </span>
        );
      })}
    </div>
  );
}
