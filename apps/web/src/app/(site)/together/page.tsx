import type { Metadata } from "next";
import Link from "next/link";
import { JsonLd } from "@/components/JsonLd";
import { findPerson, roleLabel, sharedFilms } from "@/lib/partnerships";
import { breadcrumbNode, type Crumb, graph, pageMetadata, webPageNode } from "@/lib/seo";

const DESCRIPTION =
  "Type two names — actors, directors, writers, cinematographers, editors or composers — and see every film they were both credited on, and in what role.";

/** The bare tool is indexable; a particular pair is a query result, not a page. */
export async function generateMetadata(props: {
  searchParams: Promise<{ a?: string; b?: string }>;
}): Promise<Metadata> {
  const sp = await props.searchParams;
  return pageMetadata({
    path: "/together",
    title: "What did they make together? Shared film credits",
    description: DESCRIPTION,
    noIndex: Boolean(sp.a || sp.b),
    keywords: ["movies two actors were in together", "films with both", "shared filmography"],
  });
}

const TRAIL: Crumb[] = [{ name: "Together" }];

export default async function TogetherPage(props: { searchParams: Promise<{ a?: string; b?: string }> }) {
  const sp = await props.searchParams;
  const a = (sp.a ?? "").slice(0, 80);
  const b = (sp.b ?? "").slice(0, 80);
  const [pa, pb] = a && b ? await Promise.all([findPerson(a), findPerson(b)]) : [null, null];
  const films = pa && pb && pa.id !== pb.id ? await sharedFilms(pa.id, pb.id) : [];

  const jsonLd = graph(
    webPageNode({ path: "/together", name: "What did they make together?", description: DESCRIPTION }),
    breadcrumbNode("/together", TRAIL),
  );

  return (
    <div className="space-y-8">
      <JsonLd data={jsonLd} />
      <header>
        <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-accent">Together</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight">What did they make together?</h1>
        <p className="mt-3 max-w-2xl text-muted">
          Two names in, every film they share out — on screen or behind the camera, with each
          person&rsquo;s role — from CinePixo&rsquo;s credits records. For the partnerships that defined
          careers, see{" "}
          <Link prefetch={false} href="/craft-partnerships" className="text-accent hover:opacity-80">
            who directors keep working with
          </Link>
          .
        </p>
      </header>

      <form action="/together" method="get" className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-mono text-[11px] uppercase tracking-wide text-muted">First person</span>
          <input
            name="a"
            defaultValue={a}
            placeholder="Martin Scorsese"
            className="w-64 rounded-lg border border-line bg-surface px-3 py-2"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-mono text-[11px] uppercase tracking-wide text-muted">Second person</span>
          <input
            name="b"
            defaultValue={b}
            placeholder="Robert De Niro"
            className="w-64 rounded-lg border border-line bg-surface px-3 py-2"
          />
        </label>
        <button className="rounded-lg bg-accent px-5 py-2 text-sm font-semibold text-black hover:opacity-90">
          Find shared films
        </button>
      </form>

      {a && b && (
        <section aria-live="polite">
          {!pa || !pb ? (
            <p className="text-muted">
              No one in the records matches{" "}
              {!pa ? `"${a}"` : ""}
              {!pa && !pb ? " or " : ""}
              {!pb ? `"${b}"` : ""}. Try the full name as it appears on a film page.
            </p>
          ) : pa.id === pb.id ? (
            <p className="text-muted">Both names point to {pa.name}. Try two different people.</p>
          ) : (
            <>
              <h2 className="text-xl font-semibold">
                <Link prefetch={false} href={`/people/${pa.slug}`} className="hover:text-accent">{pa.name}</Link>{" "}
                <span className="text-muted">&amp;</span>{" "}
                <Link prefetch={false} href={`/people/${pb.slug}`} className="hover:text-accent">{pb.name}</Link>
                <span className="ml-2 font-mono text-sm font-normal text-muted">
                  {films.length} film{films.length === 1 ? "" : "s"} together
                </span>
              </h2>
              {films.length === 0 ? (
                <p className="mt-2 text-muted">The records hold no film crediting both.</p>
              ) : (
                <ul className="mt-3 divide-y divide-line border-y border-line">
                  {films.map((f) => (
                    <li key={f.slug} className="flex flex-wrap items-baseline justify-between gap-2 py-2.5">
                      <Link prefetch={false} href={`/movies/${f.slug}`} className="font-medium hover:text-accent">
                        {f.title}
                        {f.year ? <span className="font-normal text-muted"> ({f.year})</span> : null}
                      </Link>
                      <span className="font-mono text-xs text-muted">
                        {pa.name.split(" ").at(-1)}: {roleLabel(f.rolesA)} · {pb.name.split(" ").at(-1)}:{" "}
                        {roleLabel(f.rolesB)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}
