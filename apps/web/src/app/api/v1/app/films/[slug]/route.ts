import { slugSchema } from "@cinepixo/shared";
import { ApiError, handle, json } from "@/lib/api";
import { filmScreen } from "@/lib/app-data";
import { getCurrentUser } from "@/lib/auth";

export const GET = handle(async (_request: Request, ctx: { params: Promise<{ slug: string }> }) => {
  const slug = slugSchema.safeParse((await ctx.params).slug);
  const screen = slug.success && (await filmScreen(slug.data, await getCurrentUser()));
  if (!screen) throw new ApiError(404, "Film not found");
  return json(screen);
});
