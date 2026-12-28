import { appLoginSchema } from "@cinepixo/shared";
import { handle, json, parseJson, requireSameOrigin } from "@/lib/api";
import { createAppSession } from "@/lib/app-session";
import { authenticate, publicUser } from "@/lib/credentials";
import { clientIp, rateLimit } from "@/lib/rate-limit";

export const POST = handle(async (request: Request) => {
  requireSameOrigin(request);
  // The same window as the site's: two doors, one lock.
  rateLimit(`login:ip:${clientIp(request)}`, 10, 60_000);
  const { device, ...input } = appLoginSchema.parse(await parseJson(request));
  const user = await authenticate(input);
  return json({ token: await createAppSession(user.id, device), user: publicUser(user) });
});
