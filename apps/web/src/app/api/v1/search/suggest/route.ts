import { handle, json } from "@/lib/api";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { searchMovies, searchPeople } from "@/lib/search";

// What the search box offers while someone types. The limit is typing speed;
// the client waits for a pause before asking.
export const GET = handle(async (request: Request) => {
  rateLimit(`search-suggest:${clientIp(request)}`, 240, 60_000);
  const q = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 100);
  if (q.length < 2) return json({ hits: [] });
  const [movies, people] = await Promise.all([searchMovies(q, 6), searchPeople(q, 4)]);
  const hits = [
    ...movies.map((m) => ({
      href: `/movies/${m.slug}`,
      label: m.title,
      detail: m.releaseDate ? String(new Date(m.releaseDate).getUTCFullYear()) : "film",
      score: m.score,
    })),
    ...people.map((p) => ({ href: `/people/${p.slug}`, label: p.name, detail: "person", score: p.score })),
  ]
    .sort((a, b) => b.score - a.score)
    .slice(0, 8)
    .map(({ href, label, detail }) => ({ href, label, detail }));
  return json({ hits }, { headers: { "Cache-Control": "public, max-age=300" } });
});
