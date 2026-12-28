import { loginSchema } from "@cinepixo/shared";
import { handle, json, parseJson, requireSameOrigin } from "@/lib/api";
import { authenticate, publicUser } from "@/lib/credentials";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { createSession } from "@/lib/session";

export const POST = handle(async (request: Request) => {
  requireSameOrigin(request);
  // Brute-force protection: per-IP here, per-account in `authenticate`.
  rateLimit(`login:ip:${clientIp(request)}`, 10, 60_000);
  const user = await authenticate(loginSchema.parse(await parseJson(request)));
  await createSession({ sub: user.id, role: user.role });
  return json({ user: publicUser(user) });
});
