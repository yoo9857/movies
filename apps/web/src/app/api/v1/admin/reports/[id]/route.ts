import { prisma } from "@cinepixo/db";
import { z } from "zod";
import { ApiError, handle, json, parseJson, requireSameOrigin } from "@/lib/api";
import { requireAdmin } from "@/lib/auth";
import { takeDown } from "@/lib/reports";

const decisionSchema = z.object({ remove: z.boolean() });

/** Settles a report, and every other open one about the same thing. */
export const POST = handle(async (request: Request, ctx: { params: Promise<{ id: string }> }) => {
  requireSameOrigin(request);
  await requireAdmin();
  const { remove } = decisionSchema.parse(await parseJson(request));
  const report = await prisma.contentReport.findUnique({ where: { id: (await ctx.params).id }, select: { targetType: true, targetId: true } });
  if (!report) throw new ApiError(404, "Report not found");
  if (remove) await takeDown(report.targetType, report.targetId);
  await prisma.contentReport.updateMany({ where: { ...report, resolvedAt: null }, data: { resolvedAt: new Date(), removed: remove } });
  return json({ ok: true });
});
