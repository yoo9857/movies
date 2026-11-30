import type { Metadata } from "next";
import { unstable_cache } from "next/cache";
import Link from "next/link";
import { JsonLd } from "@/components/JsonLd";
import {
  CRAFTS,
  type CraftKey,
  DECADES,
  parseCraft,
  parseDecade,
  partnerships,
} from "@/lib/partnerships";
import { breadcrumbNode, type Crumb, graph, pageMetadata, webPageNode } from "@/lib/seo";

const DESCRIPTION =
  "The longest working partnerships between film directors and their cinematographers, editors, composers and writers — by decade, with every film as evidence.";

/**
 * One indexable view — the bare hub. Every filter combination is the same
 * page reshuffled, so those are `noindex, follow` with the hub as canonical:
 * a crawler may walk them, the index gets one page that argues something.
 */
export async function generateMetadata(props: {
  searchParams: Promise<{ craft?: string; decade?: string }>;
}): Promise<Metadata> {
  const sp = await props.searchParams;
  const filtered = Boolean(sp.craft || sp.decade);
  return pageMetadata({
    path: "/craft-partnerships",
    title: "Director partnerships: cinematographers, editors, composers",
    description: DESCRIPTION,
    noIndex: filtered,
    keywords: [
      "director cinematographer collaborations",
      "director editor partnerships",
      "director composer collaborations",
      "frequent collaborators film directors",
    ],
  });
}

const TRAIL: Crumb[] = [{ name: "Partnerships" }];

// The all-time query walks every director credit against every craft credit;
// a day is fresh enough for something that changes when an import runs.
const cached = unstable_cache(
  (craft: CraftKey, decade: number | null) => partnerships(craft, decade),
  ["craft-partnerships-v1"],
  { revalidate: 86_400 },
);

const href = (craft: CraftKey, decade: number | null) =>
  `/craft-partnerships?craft=${craft}${decade ? `&decade=${decade}` : ""}`;

export default async function CraftPartnershipsPage(props: {
  searchParams: Promise<{ craft?: string; decade?: string }>;
}) {
  const sp = await props.searchParams;
  const craft = parseCraft(sp.craft);
  const decade = parseDecade(sp.decade);
  const rows = await cached(craft, decade);
  const c = CRAFTS[craft];

  const jsonLd = graph(
    webPageNode({ path: "/craft-partnerships", name: "Director partnerships", description: DESCRIPTION }),
    breadcrumbNode("/craft-partnerships", TRAIL),
  );

  return (
    <div className="space-y-8">
      <JsonLd data={jsonLd} />
      <header>
        <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-accent">Partnerships</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight">Who directors keep working with</h1>
        <p className="mt-3 max-w-2xl text-muted">
          A film&rsquo;s look, cut and sound often belong to a partnership that lasts decades. These
          are the directors and {c.noun}s who made the most films together
          {decade ? ` in the ${decade}s` : ""} — three or more — counted from CinePixo&rsquo;s credits
          records, with every film listed. Looking for two particular people?{" "}
          <Link prefetch={false} href="/together" className="text-accent hover:opacity-80">
            See what they made together
          </Link>
          .
        </p>
      </header>

      <nav aria-label="Craft" className="flex flex-wrap gap-2">
        {(Object.keys(CRAFTS) as CraftKey[]).map((k) => (
          <Link prefetch={false}
            key={k}
            href={href(k, decade)}
            className={`rounded-full border px-3 py-1 text-sm ${
              k === craft ? "border-accent text-accent" : "border-line text-muted hover:text-foreground"
            }`}
          >
            {CRAFTS[k].label}
          </Link>
        ))}
      </nav>
      <nav aria-label="Decade" className="-mt-4 flex flex-wrap gap-1.5 font-mono text-xs">
        <Link prefetch={false}
          href={href(craft, null)}
          className={`rounded px-2 py-0.5 ${decade == null ? "bg-accent text-black" : "text-muted hover:text-foreground"}`}
        >
          All time
        </Link>
        {DECADES.map((d) => (
          <Link prefetch={false}
            key={d}
            href={href(craft, d)}
            className={`rounded px-2 py-0.5 ${decade === d ? "bg-accent text-black" : "text-muted hover:text-foreground"}`}
          >
            {d}s
          </Link>
        ))}
      </nav>

      {rows.length === 0 ? (
        <p className="text-muted">No partnership of three films or more in this slice of the records.</p>
      ) : (
        <ol className="divide-y divide-line border-y border-line">
          {rows.map((r, i) => (
            <li key={`${r.director.slug}-${r.partner.slug}`} className="grid gap-2 py-4 sm:grid-cols-[3rem_1fr]">
              <span className="font-mono text-2xl font-bold text-muted">{String(i + 1).padStart(2, "0")}</span>
              <div className="min-w-0">
                <p className="text-lg font-semibold">
                  <Link prefetch={false} href={`/people/${r.director.slug}`} className="hover:text-accent">
                    {r.director.name}
                  </Link>{" "}
                  <span className="text-muted">×</span>{" "}
                  <Link prefetch={false} href={`/people/${r.partner.slug}`} className="hover:text-accent">
                    {r.partner.name}
                  </Link>
                </p>
                <p className="font-mono text-xs text-muted">
                  {r.films.length} films · {c.noun}
                  {r.first && r.last ? ` · ${r.first === r.last ? r.first : `${r.first}–${r.last}`}` : ""}
                </p>
                <p className="mt-1.5 text-sm leading-relaxed">
                  {r.films.map((f, j) => (
                    <span key={f.slug}>
                      {j > 0 && <span className="text-muted"> · </span>}
                      <Link prefetch={false} href={`/movies/${f.slug}`} className="hover:text-accent">
                        {f.title}
                      </Link>
                      {f.year ? <span className="text-muted"> ({f.year})</span> : null}
                    </span>
                  ))}
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
      <p className="text-xs text-muted">
        Counts come from credits imported from Wikidata and can be incomplete for older or smaller films; a
        partnership missing a film here is missing it in the records, not in history.
      </p>
    </div>
  );
}
