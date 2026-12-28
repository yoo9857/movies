import { prisma } from "@cinepixo/db";
import { filmLogInputSchema } from "@cinepixo/shared";
import { ApiError, handle, json, parseJson, requireSameOrigin } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { assertOut } from "@/lib/film-out";
import { rateLimit } from "@/lib/rate-limit";

type Ctx = { params: Promise<{ movieId: string }> };

/** Records a film, or changes the fields sent. A field left out stays as it was. */
export const PUT = handle(async (request: Request, ctx: Ctx) => {
  requireSameOrigin(request);
  const user = await requireUser();
  rateLimit(`film-log:${user.id}`, 60, 60_000);
  const { movieId } = await ctx.params;
  const { watchedOn, ...rest } = filmLogInputSchema.parse(await parseJson(request));
  const data = {
    ...rest,
    ...(watchedOn === undefined ? {} : { watchedOn: watchedOn && new Date(`${watchedOn}T00:00:00Z`) }),
  };

  const movie = await prisma.movie.findUnique({ where: { id: movieId }, select: { releaseDate: true } });
  if (!movie) throw new ApiError(404, "Film not found");
  assertOut(movie);
  const log = await prisma.filmLog.upsert({
    where: { userId_movieId: { userId: user.id, movieId } },
    create: { userId: user.id, movieId, ...data },
    update: data,
    select: { rating: true, note: true, watchedOn: true, isPublic: true },
  });
  return json({ log });
});

export const DELETE = handle(async (request: Request, ctx: Ctx) => {
  requireSameOrigin(request);
  const user = await requireUser();
  const { movieId } = await ctx.params;
  // deleteMany: taking away what is already gone is a success.
  await prisma.filmLog.deleteMany({ where: { userId: user.id, movieId } });
  return json({ ok: true });
});
