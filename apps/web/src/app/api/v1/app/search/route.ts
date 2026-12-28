import { z } from "zod";
import { handle, json } from "@/lib/api";
import { searchScreen } from "@/lib/app-data";
import { getCurrentUser } from "@/lib/auth";
import { clientIp, rateLimit } from "@/lib/rate-limit";

const querySchema = z.string().trim().min(1).max(100);

export const GET = handle(async (request: Request) => {
  // Typing asks once per pause, so a minute of it is well under this.
  rateLimit(`app-search:${clientIp(request)}`, 60, 60_000);
  return json(await searchScreen(querySchema.parse(new URL(request.url).searchParams.get("q") ?? ""), await getCurrentUser()));
});
