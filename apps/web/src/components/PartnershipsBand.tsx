// The front page's way into the credits tools: four partnerships, each with
// its evidence, and the two pages that answer the same question for anyone else.
import Link from "next/link";
import { CRAFTS, type FeaturedPartnership } from "@/lib/partnerships";

export function PartnershipsBand({ pairs }: { pairs: FeaturedPartnership[] }) {
  return (
    <section>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="font-mono text-[11px] uppercase tracking-[0.2em] text-muted">
          Who makes films together
        </h2>
        <Link href="/craft-partnerships" className="text-sm text-muted hover:text-foreground">
          All partnerships →
        </Link>
      </div>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted">
        A film&rsquo;s look, cut and sound often belong to two people who kept finding each other.
        Counted from our credits records.
      </p>
      <ul className="mt-4 divide-y divide-line border-y border-line">
        {pairs.map((p) => (
          <li
            key={`${p.director.slug}-${p.partner.slug}`}
            className="grid gap-x-8 gap-y-1.5 py-5 sm:grid-cols-[1fr_auto]"
          >
            <p className="text-xl font-semibold tracking-tight sm:text-2xl">
              <Link prefetch={false} href={`/people/${p.director.slug}`} className="hover:text-accent">
                {p.director.name}
              </Link>{" "}
              <span className="font-normal text-muted">×</span>{" "}
              <Link prefetch={false} href={`/people/${p.partner.slug}`} className="hover:text-accent">
                {p.partner.name}
              </Link>
            </p>
            <p className="font-mono text-xs text-muted sm:self-center sm:text-right">
              <span className="text-accent">{p.count} films</span> · {CRAFTS[p.craft].noun}
              {p.first && p.last ? ` · ${p.first}–${p.last}` : ""}
            </p>
            <p className="text-sm leading-relaxed text-muted sm:col-span-2">
              {p.films.map((f, i) => (
                <span key={f.slug}>
                  {i > 0 && " · "}
                  <Link
                    prefetch={false}
                    href={`/movies/${f.slug}`}
                    className="text-foreground/85 hover:text-accent"
                  >
                    {f.title}
                  </Link>
                  {f.year ? ` (${f.year})` : ""}
                </span>
              ))}
            </p>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-sm text-muted">
        Two other names in mind?{" "}
        <Link
          href="/together"
          className="font-semibold text-foreground underline decoration-accent underline-offset-4 hover:text-accent"
        >
          See what they made together
        </Link>
      </p>
    </section>
  );
}
