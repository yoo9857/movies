import { prisma } from "@cinepixo/db";
import { handle, json, requireSameOrigin } from "@/lib/api";
import { requireAdmin } from "@/lib/auth";

// Takes a member's line off a film page. The score stays: it is the words that
// can be abusive.
export const DELETE = handle(async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
  requireSameOrigin(request);
  await requireAdmin();
  const { id } = await ctx.params;
  await prisma.filmLog.updateMany({ where: { id }, data: { note: null } });
  return json({ ok: true });
});
