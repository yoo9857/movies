import { handle, json, requireSameOrigin } from "@/lib/api";
import { destroyAppSession } from "@/lib/app-session";

/** Signs out the device that asks. Already signed out is a success. */
export const POST = handle(async (request: Request) => {
  requireSameOrigin(request);
  await destroyAppSession();
  return json({ ok: true });
});
