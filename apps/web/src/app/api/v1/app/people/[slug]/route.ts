import { slugSchema } from "@cinepixo/shared";
import { ApiError, handle, json } from "@/lib/api";
import { personScreen } from "@/lib/app-data";

export const GET = handle(async (_request: Request, ctx: { params: Promise<{ slug: string }> }) => {
  const slug = slugSchema.safeParse((await ctx.params).slug);
  const screen = slug.success && (await personScreen(slug.data));
  if (!screen) throw new ApiError(404, "Person not found");
  return json(screen);
});
