import { handle, json } from "@/lib/api";
import { CONTACT_EMAIL, SITE_URL } from "@/lib/site";

/**
 * What the app asks when it opens. `minimumBuild` is the way out of a release
 * that turns out to be broken: anything older is told to update.
 */
export const GET = handle(async () =>
  json(
    {
      minimumBuild: Number(process.env.IOS_MINIMUM_BUILD) || 1,
      storeUrl: process.env.IOS_STORE_URL || null,
      termsUrl: `${SITE_URL}/terms`,
      privacyUrl: `${SITE_URL}/privacy`,
      editorialUrl: `${SITE_URL}/editorial`,
      supportEmail: CONTACT_EMAIL,
    },
    { headers: { "Cache-Control": "public, max-age=300" } },
  ),
);
