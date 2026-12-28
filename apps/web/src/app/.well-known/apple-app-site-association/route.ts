// Lets a cinepixo.com link open in the app. Apple reads this file from the domain
// when the app is installed; it names the app by team and bundle id.
export const dynamic = "force-dynamic";

export function GET() {
  const appId = process.env.APPLE_APP_ID;
  // "TEAMID1234.com.cinepixo.app", known once there is a developer account.
  if (!appId) return new Response("Not found", { status: 404 });
  return Response.json({
    applinks: {
      // One segment and no dot: `/movies/heat-1995`, not its Markdown twin.
      details: [{ appIDs: [appId], components: [{ "/": "*.*", exclude: true }, { "/": "/movies/?*" }, { "/": "/people/?*" }, { "/": "/reviews/?*" }] }],
    },
    webcredentials: { apps: [appId] },
  });
}
