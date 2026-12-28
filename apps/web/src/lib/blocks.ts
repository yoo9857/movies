import { prisma } from "@cinepixo/db";

/** Whom this viewer does not want to see. Nobody, when nobody is signed in. */
export async function blockedIds(viewerId: string | null | undefined): Promise<string[]> {
  if (!viewerId) return [];
  const rows = await prisma.userBlock.findMany({ where: { blockerId: viewerId }, select: { blockedId: true } });
  return rows.map((r) => r.blockedId);
}
