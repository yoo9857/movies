import { handle, json } from "@/lib/api";
import { suggestPeople } from "@/lib/partnerships";
import { clientIp, rateLimit } from "@/lib/rate-limit";

// Name suggestions for the /together picker. Read-only and cheap (trigram
// candidates, then credit counts for at most 300 rows), so the limit is set for
// typing speed: a keystroke every 150 ms is ~400 a minute at worst, and the
// client debounces to well under that.
export const GET = handle(async (request: Request) => {
  rateLimit(`suggest:${clientIp(request)}`, 240, 60_000);
  const q = new URL(request.url).searchParams.get("q") ?? "";
  const people = await suggestPeople(q, 8);
  return json(
    { people: people.map(({ slug, name, credits, knownFor }) => ({ slug, name, credits, knownFor })) },
    { headers: { "Cache-Control": "public, max-age=300" } },
  );
});
