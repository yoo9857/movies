// "Who they keep working with", on a person page — the question fans ask
// about a director or an actor that a filmography lists but never answers.
// Every row links to the films themselves (/together), so the count is evidence,
// not decoration. Data: `collaborators()` in lib/partnerships.ts.
import Link from "next/link";
import { unstable_cache } from "next/cache";
import { collaborators, roleLabel } from "@/lib/partnerships";

const cached = unstable_cache((personId: string) => collaborators(personId), ["person-collaborators-v1"], {
  revalidate: 86_400,
});

const span = (a: number | null, b: number | null) =>
  a && b ? (a === b ? `${a}` : `${a}–${b}`) : a ? `${a}` : "";

export async function FrequentCollaborators({
  personId,
  slug,
  name,
}: {
  personId: string;
  slug: string;
  name: string;
}) {
  const rows = await cached(personId);

  return (
    <section>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="font-mono text-[11px] uppercase tracking-[0.16em] text-muted">Frequent collaborators</h2>
        <Link prefetch={false} href={`/together?a=${slug}`} className="text-xs text-accent hover:opacity-80">
          Films with someone else →
        </Link>
      </div>
      {rows.length === 0 ? (
        <p className="mt-3 text-sm text-muted">
          No one in CinePixo&rsquo;s credits records shares three or more films with {name}.
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-line border-y border-line text-sm">
          {rows.map((r) => (
            <li key={r.slug} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
              <span>
                <Link prefetch={false} href={`/people/${r.slug}`} className="font-medium hover:text-accent">
                  {r.name}
                </Link>
                <span className="ml-2 font-mono text-[11px] text-muted">{roleLabel([r.role])}</span>
              </span>
              <Link
                prefetch={false}
                href={`/together?a=${slug}&b=${r.slug}`}
                className="font-mono text-xs text-muted hover:text-accent"
              >
                {r.films} films{span(r.first, r.last) ? ` · ${span(r.first, r.last)}` : ""} →
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
