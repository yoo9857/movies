import { prisma } from "@cinepixo/db";
import { verifyPassword } from "@cinepixo/db/password";
import { deleteAccountSchema } from "@cinepixo/shared";
import { deleteAccount } from "@/lib/account";
import { ApiError, handle, json, parseJson, requireSameOrigin } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { rateLimit } from "@/lib/rate-limit";
import { destroySession } from "@/lib/session";

export const DELETE = handle(async (request: Request) => {
  requireSameOrigin(request);
  const { id } = await requireUser();
  rateLimit(`account-delete:${id}`, 5, 15 * 60_000);
  const { password } = deleteAccountSchema.parse(await parseJson(request));

  const user = await prisma.user.findUniqueOrThrow({ where: { id }, select: { passwordHash: true, role: true } });
  // 403, not 401: the session is good, and a client must not sign out over a typo.
  if (!(await verifyPassword(password, user.passwordHash))) throw new ApiError(403, "That password is not right");
  // The desk's accounts sign the site's own articles, which would go with them.
  if (user.role === "ADMIN") throw new ApiError(403, "An editor's account cannot be deleted from here");

  await deleteAccount(id);
  await destroySession();
  return json({ ok: true });
});
