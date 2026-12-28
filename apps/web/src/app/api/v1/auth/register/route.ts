import { registerSchema } from "@cinepixo/shared";
import { handle, json, parseJson, requireSameOrigin } from "@/lib/api";
import { createMember, publicUser } from "@/lib/credentials";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { createSession } from "@/lib/session";

export const POST = handle(async (request: Request) => {
  requireSameOrigin(request);
  // Registration abuse guard: 5 signups per IP per hour
  rateLimit(`register:${clientIp(request)}`, 5, 60 * 60_000);
  const user = await createMember(registerSchema.parse(await parseJson(request)));
  await createSession({ sub: user.id, role: "MEMBER" });
  return json({ user: publicUser(user) }, { status: 201 });
});
