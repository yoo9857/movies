/** Rows from QLever's Wikidata mirror, with item URLs cut to Q-ids and labels to text. */
export async function askQlever(query: string): Promise<string[][]> {
  const res = await fetch("https://qlever.dev/api/wikidata", {
    method: "POST",
    headers: {
      Accept: "text/tab-separated-values",
      "Content-Type": "application/x-www-form-urlencoded",
      "User-Agent": "CinePixo/0.1 (https://cinepixo.com) node-fetch",
    },
    body: new URLSearchParams({
      query: `PREFIX wd: <http://www.wikidata.org/entity/>
PREFIX wdt: <http://www.wikidata.org/prop/direct/>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
${query}`,
    }),
    signal: AbortSignal.timeout(180_000),
  });
  if (!res.ok) throw new Error(`QLever HTTP ${res.status}`);
  const rows = (await res.text()).trim().split("\n").slice(1);
  return rows.map((r) => r.split("\t").map((c) => c.replace(/^<.*\/|>$|^"|"(@en)?$/g, "")));
}
