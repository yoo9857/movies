// QLever's mirror of Wikidata: the same CC0 data in a different engine, which
// answers in seconds what the Wikidata service times out on. It counts the time
// our queries take (600 s an hour) and answers 429 past it, so a query should
// not multiply a film's labels by its genres by its countries: ask for each as
// its own row instead (`filmFacts` in import-wikidata.ts).
import { SITE_AGENT } from "../../shared/src/index";

export type Binding = Record<string, { value: string } | undefined>;
export type Answer = { results: { bindings: Binding[] } };

const PREFIXES = `PREFIX wd: <http://www.wikidata.org/entity/>
PREFIX wdt: <http://www.wikidata.org/prop/direct/>
PREFIX p: <http://www.wikidata.org/prop/>
PREFIX psv: <http://www.wikidata.org/prop/statement/value/>
PREFIX wikibase: <http://wikiba.se/ontology#>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX xsd: <http://www.w3.org/2001/XMLSchema#>
`;

async function ask(query: string, accept: string, attempt = 1): Promise<Response> {
  const res = await fetch("https://qlever.dev/api/wikidata", {
    method: "POST",
    headers: { Accept: accept, "Content-Type": "application/x-www-form-urlencoded", "User-Agent": SITE_AGENT },
    body: new URLSearchParams({ query: PREFIXES + query }),
    signal: AbortSignal.timeout(180_000),
  });
  if (res.ok) return res;
  const said = (await res.text()).slice(0, 2000);
  if (res.status !== 429 || attempt === 5) throw new Error(`QLever HTTP ${res.status}: ${said.slice(0, 200)}`);
  // It says how long: "Please retry in 619s".
  const wait = Math.min(Number(said.match(/retry in (\d+)s/)?.[1] ?? attempt * 30) + 5, 1200);
  console.warn(`   QLever asks for patience: ${wait}s`);
  await new Promise((r) => setTimeout(r, wait * 1000));
  return ask(query, accept, attempt + 1);
}

/** Rows as the SPARQL JSON format has them. */
export const askQleverJson = async (query: string): Promise<Answer> =>
  (await (await ask(query, "application/sparql-results+json")).json()) as Answer;

/** Rows with item URLs cut to Q-ids and labels to text. */
export async function askQlever(query: string): Promise<string[][]> {
  const rows = (await (await ask(query, "text/tab-separated-values")).text()).trim().split("\n").slice(1);
  return rows.map((r) => r.split("\t").map((c) => c.replace(/^<.*\/|>$|^"|"(@en)?$/g, "")));
}
