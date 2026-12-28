import type { NextConfig } from "next";
import { FULL_WIDTH, IMAGE_SIZES } from "./src/lib/image-sizes";

// The Content-Security-Policy is NOT here. It is minted per request in
// src/proxy.ts, because AdSense only supports a nonce-based policy and a nonce
// must be new on every request — see src/lib/csp.ts. Everything below is a
// header whose value never changes, which is exactly what this hook is for.
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  // HSTS — effective once served over HTTPS in production
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

/** Public pages, by name: a route that sets its own Cache-Control must not be here. */
const SECTIONS = "movies|people|reviews|topics|critics|writers|blog";
const PAGES = `${SECTIONS}|search|craft-partnerships|together|watch|stats|about|editorial|contact|privacy|terms`;

const nextConfig: NextConfig = {
  transpilePackages: ["@cinepixo/db", "@cinepixo/shared"],
  poweredByHeader: false, // don't advertise the framework

  // Which user agents get *blocking* metadata instead of streamed metadata.
  //
  // For agents on this list the full <head> — title, canonical, Open Graph,
  // the rel="alternate" markdown links — is present in the initial HTML rather
  // than injected mid-stream. Agents that read HTML once and do not execute
  // scripts otherwise see a page with no metadata at all, which for the AI
  // crawlers robots.txt explicitly welcomes would mean courting them in one
  // file and serving them a bare shell in another.
  //
  // It does not change status codes. A page answers a real 404 as long as nothing
  // of it streams before notFound(), which is why the public pages have no loading.tsx.
  //
  // Setting the option REPLACES Next's default list, so the first line is that
  // default, verbatim (next/dist/shared/lib/router/utils/html-bots.js). The
  // second line adds plain Googlebot — matched by neither default pattern —
  // and the AI agents from robots.txt.
  htmlLimitedBots:
    /[\w-]+-Google|Google-[\w-]+|Chrome-Lighthouse|Slurp|DuckDuckBot|baiduspider|yandex|sogou|bitlybot|tumblr|vkShare|quora link preview|redditbot|ia_archiver|Bingbot|BingPreview|applebot|facebookexternalhit|facebookcatalog|Twitterbot|LinkedInBot|Slackbot|Discordbot|WhatsApp|SkypeUriPreview|Yeti|googleweblight|Googlebot|GoogleOther|GPTBot|ChatGPT-User|OAI-SearchBot|ClaudeBot|Claude-Web|anthropic-ai|PerplexityBot|Amazonbot|Bytespider|meta-externalagent|CCBot|cohere-ai|Diffbot|SemrushBot|AhrefsBot|MJ12bot|DotBot/i,
  images: {
    // Artwork is stored as immutable WebP objects, in the sizes the pages use
    // (src/lib/image-sizes.ts), and served from the bucket. `_next/image` is never
    // asked: it would do the work again and keep it on this server's disk.
    loader: "custom",
    loaderFile: "./src/lib/image-loader.ts",
    imageSizes: [IMAGE_SIZES.small],
    deviceSizes: [FULL_WIDTH],
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: securityHeaders,
      },
      // Next marks every dynamic page `no-store`, and a page marked so cannot be kept
      // by the browser for the back button: going back loaded it all again. A visitor
      // who is not signed in has nothing private on these pages. Members keep
      // `no-store`, or "back" after signing out would show their name.
      ...["/", `/:page(${PAGES})`, `/:section(${SECTIONS})/:slug([^/.]+)`].map((source) => ({
        source,
        missing: [{ type: "cookie" as const, key: "cinepixo_session" }],
        headers: [{ key: "Cache-Control", value: "private, no-cache, max-age=0, must-revalidate" }],
      })),
      {
        // Belt and braces for the admin tree. robots.txt disallows /admin and
        // app/admin/layout.tsx sets a noindex meta tag, but a crawler that cannot
        // fetch a page cannot read a tag inside it — so if an admin URL ever
        // leaks, the header is the directive that still applies. It also covers
        // the client-rendered admin login, which cannot export metadata.
        source: "/admin/:path*",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" }],
      },
      {
        // The JSON API is not a document. Nothing under it should ever surface in
        // a result, whatever a stray link says.
        source: "/api/:path*",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
      // A generated share card is not a page. Google crawled them as URLs and
      // reported them under "crawled, not indexed"; unfurlers ignore this header.
      ...["movies", "people"].map((section) => ({
        source: `/${section}/:slug/:card(opengraph-image.*)`,
        headers: [{ key: "X-Robots-Tag", value: "noindex" }],
      })),
    ];
  },
  async rewrites() {
    return [
      // "Append .md to the URL" is the convention answer engines and doc tooling
      // already try, and it is what the pages advertise via
      // `rel="alternate" type="text/markdown"`. The handlers live at /md/* so they
      // sit outside the /api/ prefix that robots.txt disallows.
      //
      // `:slug` matches lazily up to the literal `.md`, and review slugs and movie
      // ids are both restricted to [a-z0-9-] by their schemas, so there is no
      // ambiguity about where the extension starts.
      { source: "/reviews/:slug.md", destination: "/md/reviews/:slug" },
      { source: "/movies/:slug.md", destination: "/md/movies/:slug" },
      { source: "/people/:slug.md", destination: "/md/people/:slug" },
      { source: "/topics/:slug.md", destination: "/md/topics/:slug" },
      { source: "/blog/:slug.md", destination: "/md/blog/:slug" },
      { source: "/critics/:slug.md", destination: "/md/critics/:slug" },
      // Pre-slug movie URLs (/movies/<cuid>) must answer a real HTTP 308, and
      // the page cannot deliver one: Next streams metadata, so by the time a
      // redirect thrown in the page runs, 200 is already on the wire and the
      // "redirect" degrades to a meta tag only browsers honour. A cuid is
      // recognisable by shape (25 chars, no hyphen — every slug carries one),
      // so those requests are rewritten to a route handler that can still set
      // the status line. Slugs never match and reach the page untouched.
      { source: "/movies/:id(c[a-z0-9]{24})", destination: "/legacy/movies/:id" },
    ];
  },
};

export default nextConfig;
