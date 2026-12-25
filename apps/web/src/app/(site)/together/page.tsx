import type { Metadata } from "next";
import Link from "next/link";
import { JsonLd } from "@/components/JsonLd";
import { PersonPicker } from "@/components/PersonPicker";
import { findPerson, roleLabel, sharedFilms, suggestPeople } from "@/lib/partnerships";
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

/** One click each, for a reader who does not have two names in mind. */
const EXAMPLES: [string, string, string][] = [
  ["martin-scorsese", "robert-de-niro", "Scorsese & De Niro"],
  // "-2" is the composer; the bare slug is another John Williams.
  ["steven-spielberg", "john-williams-2", "Spielberg & John Williams"],
  ["bong-joon-ho", "song-kang-ho", "Bong Joon-ho & Song Kang-ho"],
  ["christopher-nolan", "hans-zimmer", "Nolan & Hans Zimmer"],
  ["hayao-miyazaki", "joe-hisaishi", "Miyazaki & Joe Hisaishi"],
  ["wes-anderson", "robert-yeoman", "Wes Anderson & Robert Yeoman"],
  ["quentin-tarantino", "samuel-l-jackson", "Tarantino & Samuel L. Jackson"],
];

export default async function TogetherPage(props: { searchParams: Promise<{ a?: string; b?: string }> }) {
  const sp = await props.searchParams;
  const a = (sp.a ?? "").slice(0, 80);
  const b = (sp.b ?? "").slice(0, 80);
  const [pa, pb] = a && b ? await Promise.all([findPerson(a), findPerson(b)]) : [null, null];
  const films = pa && pb && pa.id !== pb.id ? await sharedFilms(pa.id, pb.id) : [];
  // When a name finds no one (too short, misspelt), offer who it might be,
  // each a link that keeps the other side as entered.
  const [altA, altB] = await Promise.all([
    a && !pa ? suggestPeople(a, 5) : [],
    b && !pb ? suggestPeople(b, 5) : [],
  ]);
  const shown = (raw: string, p: { slug: string; name: string } | null) =>
    p && raw === p.slug ? p.name : raw;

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

      <ol className="grid max-w-3xl gap-2 text-sm text-muted sm:grid-cols-3">
        <li>
          <span className="font-mono text-accent">1</span> Type two or three letters of a name — actor,
          director, writer, cinematographer, editor or composer.
        </li>
        <li>
          <span className="font-mono text-accent">2</span> Pick the person from the list. It shows what
          they are known for and how many credits they have.
        </li>
        <li>
          <span className="font-mono text-accent">3</span> Do the same for the second person and press
          the button.
        </li>
      </ol>

      <form action="/together" method="get" className="flex flex-wrap items-end gap-3">
        <PersonPicker
          key={`a:${a}`}
          name="a"
          label="First person"
          placeholder="e.g. Scorsese"
          initialText={shown(a, pa)}
          initialValue={a}
        />
        <PersonPicker
          key={`b:${b}`}
          name="b"
          label="Second person"
          placeholder="e.g. De Niro"
          initialText={shown(b, pb)}
          initialValue={b}
        />
        <button className="rounded-lg bg-accent px-5 py-2 text-sm font-semibold text-black hover:opacity-90">
          Find shared films
        </button>
      </form>

      <div className="text-sm">
        <p className="font-mono text-[11px] uppercase tracking-wide text-muted">Or try one</p>
        <p className="mt-2 flex flex-wrap gap-2">
          {EXAMPLES.map(([x, y, label]) => (
            <Link
              prefetch={false}
              key={label}
              href={`/together?a=${x}&b=${y}`}
              className="rounded-full border border-line px-3 py-1 hover:border-accent-dim hover:text-accent"
            >
              {label}
            </Link>
          ))}
        </p>
      </div>

      {a && b && (
        <section aria-live="polite">
          {!pa || !pb ? (
            <div className="space-y-3 text-muted">
              {(
                [
                  [a, pa, altA, (s: string) => `/together?a=${s}&b=${encodeURIComponent(b)}`],
                  [b, pb, altB, (s: string) => `/together?a=${encodeURIComponent(a)}&b=${s}`],
                ] as const
              ).map(([raw, hit, alts, to]) =>
                hit ? null : (
                  <div key={raw}>
                    <p>
                      No one in the records matches &ldquo;{raw}&rdquo;
                      {raw.trim().length < 2 ? " — type at least two letters" : ""}.
                    </p>
                    {alts.length > 0 && (
                      <p className="mt-1">
                        Did you mean{" "}
                        {alts.map((p, i) => (
                          <span key={p.slug}>
                            {i > 0 && ", "}
                            <Link prefetch={false} href={to(p.slug)} className="text-accent hover:opacity-80">
                              {p.name}
                            </Link>
                          </span>
                        ))}
                        ?
                      </p>
                    )}
                  </div>
                ),
              )}
            </div>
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
