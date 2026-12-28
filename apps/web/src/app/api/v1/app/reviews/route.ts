import { z } from "zod";
import { handle, json } from "@/lib/api";
import { reviewsScreen } from "@/lib/app-data";
import { getCurrentUser } from "@/lib/auth";

const pageSchema = z.coerce.number().int().min(1).max(500).default(1);

export const GET = handle(async (request: Request) => {
  const page = pageSchema.parse(new URL(request.url).searchParams.get("page") ?? undefined);
  return json(await reviewsScreen(await getCurrentUser(), page));
});
