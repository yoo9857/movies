import { handle, json } from "@/lib/api";
import { meScreen } from "@/lib/app-data";
import { requireUser } from "@/lib/auth";

export const GET = handle(async () => json(await meScreen(await requireUser())));
