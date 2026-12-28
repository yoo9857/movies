import { z } from "zod";
import { handle, json } from "@/lib/api";
import { filmsScreen } from "@/lib/app-data";
import { facetLists, LAST_PAGE, type SortKey, SORTS } from "@/lib/browse-films";

const querySchema = z.object({
  genre: z.string().max(40).default(""),
  decade: z.coerce.number().int().min(1870).max(2100).nullable().default(null),
  sort: z.enum(Object.keys(SORTS) as [SortKey, ...SortKey[]]).default("fandom"),
  page: z.coerce.number().int().min(1).max(LAST_PAGE).default(1),
});

export const GET = handle(async (request: Request) => {
  const { genre, decade, sort, page } = querySchema.parse(Object.fromEntries(new URL(request.url).searchParams));
  const [screen, facets] = await Promise.all([
    filmsScreen(genre, decade, sort, page),
    // The filters do not change from one page to the next.
    page === 1 ? facetLists() : null,
  ]);
  return json({ ...screen, facets: facets && { ...facets, sorts: Object.entries(SORTS).map(([key, label]) => ({ key, label })) } });
});
