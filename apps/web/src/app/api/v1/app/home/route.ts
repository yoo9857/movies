import { handle, json } from "@/lib/api";
import { homeScreen } from "@/lib/app-data";
import { getCurrentUser } from "@/lib/auth";

export const GET = handle(async () => json(await homeScreen(await getCurrentUser())));
