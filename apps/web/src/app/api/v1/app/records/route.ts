import { handle, json } from "@/lib/api";
import { recordsScreen } from "@/lib/app-data";
import { requireUser } from "@/lib/auth";

/** Writing one is `PUT /api/v1/my/films/<id>`, the same as on the site. */
export const GET = handle(async () => json(await recordsScreen(await requireUser())));
