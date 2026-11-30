// Film DNA, on the film page: who made it, which of them keep working
// together, and the films the same people made. Every line carries its
// evidence — a name, a count, a span of years — and nothing is generated prose.
// Data and rules: `lib/film-dna.ts`.
import Link from "next/link";
import { unstable_cache } from "next/cache";
import { Poster } from "@/components/Poster";
import { SectionHead } from "@/components/ReelDivider";
import { filmDna, JOB_LABEL, relatedReason } from "@/lib/film-dna";

// A day is fresh enough: credits change when an import runs, not per request,
// and the related-films query walks every credit of five people.
const cachedDna = unstable_cache(
  (movieId: string, collectionName: string | null) => filmDna(movieId, collectionName),
  ["film-dna-v1"],
  { revalidate: 86_400 },
);

const years = (a: number | null, b: number | null) =>
  a && b ? (a === b ? `${a}` : `${a}–${b}`) : a ? `${a}` : "";

export async function FilmDNA({
  movieId,
  collectionName,
}: {
  movieId: string;
  collectionName: string | null;
}) {
  const dna = await cachedDna(movieId, collectionName);
  if (!dna) return null;

  return (
    <section className="mt-9" aria-labelledby="film-dna">
      <SectionHead>
        <span id="film-dna">Film DNA</span>
      </SectionHead>
      <p className="mt-2 max-w-[65ch] text-sm text-muted">
        The people who made this film, the partnerships it belongs to, and the other films the same
        hands made — from CinePixo&rsquo;s credits records.
      </p>

      {/* The fingerprint: one line per department, as a credit block reads. */}
      <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        {dna.fingerprint.map((p) => (
          <div key={`${p.job}-${p.slug}`} className="contents">
            <dt className="font-mono text-[11px] uppercase tracking-wide text-muted">
              {JOB_LABEL[p.job] ?? p.job}
            </dt>
            <dd>
              <Link prefetch={false} href={`/people/${p.slug}`} className="hover:text-accent">
                {p.name}
              </Link>
            </dd>
          </div>
        ))}
      </dl>

      {dna.partnerships.length > 0 && (
        <div className="mt-6">
          <h3 className="font-mono text-[11px] uppercase tracking-[0.18em] text-muted">
            This team has worked together before
          </h3>
          <ul className="mt-2 space-y-1.5 text-sm">
            {dna.partnerships.map((p) => (
              <li key={`${p.director.slug}-${p.partner.slug}-${p.role}`}>
                <Link prefetch={false} href={`/people/${p.director.slug}`} className="hover:text-accent">
                  {p.director.name}
                </Link>{" "}
                <span className="text-muted">×</span>{" "}
                <Link prefetch={false} href={`/people/${p.partner.slug}`} className="hover:text-accent">
                  {p.partner.name}
                </Link>{" "}
                <span className="text-muted">
                  ({(JOB_LABEL[p.role] ?? p.role).toLowerCase()}) — {p.films} films
                  {years(p.firstYear, p.lastYear) ? `, ${years(p.firstYear, p.lastYear)}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="mt-3 text-xs">
        <Link prefetch={false} href="/craft-partnerships" className="text-accent hover:opacity-80">
          Every director partnership, by decade →
        </Link>
      </p>

      {dna.related.length > 0 && (
        <div className="mt-6">
          <h3 className="font-mono text-[11px] uppercase tracking-[0.18em] text-muted">
            Made by the same people
          </h3>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2">
            {dna.related.map((f) => (
              <li key={f.slug}>
                <Link prefetch={false}
                  href={`/movies/${f.slug}`}
                  className="group flex gap-3 rounded-lg border border-line p-2 hover:border-accent-dim"
                >
                  <Poster
                    path={f.posterPath}
                    image={f.image}
                    title={f.title}
                    year={f.year}
                    director={f.director}
                    genres={f.genres}
                    size="thumb"
                    sizes="56px"
                    className="aspect-2/3 w-14 shrink-0 rounded"
                  />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold group-hover:text-accent">
                      {f.title}
                      {f.year ? <span className="font-normal text-muted"> ({f.year})</span> : null}
                    </span>
                    <span className="mt-0.5 block text-xs leading-snug text-muted">
                      {relatedReason(f.via)}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
