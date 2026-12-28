import { prisma } from "@cinepixo/db";
import { handle, json } from "@/lib/api";
import { requireUser } from "@/lib/auth";

export const GET = handle(async () => {
  const user = await requireUser();
  const rows = await prisma.userBlock.findMany({
    where: { blockerId: user.id },
    orderBy: { createdAt: "desc" },
    select: { blocked: { select: { username: true, displayName: true } } },
  });
  return json({ members: rows.map(({ blocked }) => ({ username: blocked.username, name: blocked.displayName ?? blocked.username })) });
});
