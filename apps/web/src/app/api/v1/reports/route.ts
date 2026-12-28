import { prisma } from "@cinepixo/db";
import { reportInputSchema } from "@cinepixo/shared";
import { ApiError, handle, json, parseJson, requireSameOrigin } from "@/lib/api";
import { getCurrentUser } from "@/lib/auth";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { reportedContent } from "@/lib/reports";

/** Open to people without an account: what they saw, they saw without one. */
export const POST = handle(async (request: Request) => {
  requireSameOrigin(request);
  rateLimit(`report:${clientIp(request)}`, 20, 60 * 60_000);
  const { targetType, target, reason, note } = reportInputSchema.parse(await parseJson(request));
  const user = await getCurrentUser();
  const content = await reportedContent(targetType, target);
  if (!content) throw new ApiError(404, "That is no longer here");

  const data = { targetType, targetId: content.id, excerpt: content.excerpt, reason, note: note ?? null };
  if (!user) {
    await prisma.contentReport.create({ data });
  } else {
    // Reported twice is one report, looked at again.
    await prisma.contentReport.upsert({
      where: { reporterId_targetType_targetId: { reporterId: user.id, targetType, targetId: content.id } },
      create: { ...data, reporterId: user.id },
      update: { reason, note: data.note, excerpt: data.excerpt, createdAt: new Date(), resolvedAt: null, removed: null },
    });
  }
  return json({ ok: true }, { status: 201 });
});
