import { prisma } from "@cinepixo/db";
import { usernameSchema } from "@cinepixo/shared";
import { ApiError, handle, json, requireSameOrigin } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";

type Ctx = { params: Promise<{ username: string }> };

async function pair(request: Request, ctx: Ctx) {
  requireSameOrigin(request);
  const user = await requireUser();
  rateLimit(`block:${user.id}`, 60, 60_000);
  const name = usernameSchema.safeParse((await ctx.params).username);
  const other = name.success && (await prisma.user.findUnique({ where: { username: name.data }, select: { id: true } }));
  if (!other) throw new ApiError(404, "Member not found");
  if (other.id === user.id) throw new ApiError(400, "You cannot block yourself");
  return { blockerId: user.id, blockedId: other.id };
}

/** Both are the same whether or not they were already done. */
export const PUT = handle(async (request: Request, ctx: Ctx) => {
  const key = await pair(request, ctx);
  await prisma.userBlock.upsert({ where: { blockerId_blockedId: key }, create: key, update: {} });
  return json({ ok: true });
});

export const DELETE = handle(async (request: Request, ctx: Ctx) => {
  await prisma.userBlock.deleteMany({ where: await pair(request, ctx) });
  return json({ ok: true });
});
