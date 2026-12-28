import { appRegisterSchema } from "@cinepixo/shared";
import { handle, json, parseJson, requireSameOrigin } from "@/lib/api";
import { createAppSession } from "@/lib/app-session";
import { createMember, publicUser } from "@/lib/credentials";
import { clientIp, rateLimit } from "@/lib/rate-limit";

export const POST = handle(async (request: Request) => {
  requireSameOrigin(request);
  rateLimit(`register:${clientIp(request)}`, 5, 60 * 60_000);
  const { device, ...input } = appRegisterSchema.parse(await parseJson(request));
  const user = await createMember(input);
  return json({ token: await createAppSession(user.id, device), user: publicUser(user) }, { status: 201 });
});
