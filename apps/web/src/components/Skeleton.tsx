/**
 * Loading placeholders, for the few screens that need one.
 *
 * The public pages have none since 2026-12-28. The server makes them in a tenth of a
 * second, and React holds content that follows a placeholder back until 300 ms after
 * the first paint: the skeletons made every page later. `components/Link.tsx` shows
 * that a page is on its way. Search keeps one, because its box navigates without a
 * link. The pulse stops under `prefers-reduced-motion`, and `role="status"` lets a
 * screen reader hear "loading" once.
 */

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`rounded bg-surface-raised ${className}`} aria-hidden="true" />;
}

/**
 * The shared wrapper: pulse (unless the reader asked for stillness), one status
 * announcement, and the page's usual vertical rhythm.
 */
export function SkeletonPage({ children }: { children: React.ReactNode }) {
  return (
    <div
      // As tall as the screen, or the footer shows under it and is thrown down the page
      // when the content arrives: a layout shift of 0.25 on a review (2026-12-28).
      className="min-h-screen animate-pulse space-y-10 motion-reduce:animate-none"
      role="status"
      aria-label="Loading"
    >
      {children}
    </div>
  );
}
