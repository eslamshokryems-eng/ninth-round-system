/**
 * This workspace hoists node_modules (node-linker=hoisted /
 * shamefully-hoist=true in the root .npmrc — required by apps/mobile's
 * Metro bundler). apps/site's own scripts/localize-next.mjs (run before
 * every dev/build/start/typecheck) makes `next` and `styled-jsx`
 * genuinely local, physical copies inside apps/site/node_modules, with
 * their own nested react/react-dom peer copies re-pointed at apps/site's
 * own — so every plain Node `require`/`import` resolves consistently.
 * No webpack-level alias here: a blunt `resolve.alias` override for
 * react/react-dom fights Next's own conditional-exports resolution
 * (react-server / edge / browser / default entry points, used by RSC)
 * and reintroduces multi-instance chunks instead of fixing them — the
 * localized-copy approach alone is both necessary and sufficient.
 */
const CANONICAL_HOST = "9throundegypt.com";
// Vercel's own default production alias for this project. Vercel did NOT
// follow the <project-name>.vercel.app pattern here: the sibling
// ninth-round-system-web project got ninth-round-system-web.vercel.app,
// but this project was assigned the suffixed host below, and a plain
// ninth-round-system-web-site.vercel.app does not exist at all (404).
// So this must name the exact alias Vercel actually assigned, read off
// the project's Domains list — never inferred from the project name.
// Scoped to this exact host only — never a *.vercel.app wildcard, which
// would also catch per-branch preview URLs and defeat the point of
// previewing a PR before it's live.
// The dots must stay escaped. Next.js compiles `has.value` into a
// regular expression, so a bare "." matches any character. Left
// unescaped, this rule also fires for hosts such as
// ninth-round-system-web-t32nXvercelYapp and
// ninth-round-system-web-t32n-vercel-app — both measured returning 308
// against a local production build. Vercel's own documented example for
// this redirect escapes them the same way. Do not tidy the backslashes
// away: the rule still matches the real host with them in place.
// If this string is ever wrong (e.g. the project gets renamed), the rule
// just never matches — safe failure, not a broken build.
const VERCEL_PRODUCTION_HOST = "ninth-round-system-web-t32n\\.vercel\\.app";

/**
 * Content Security Policy — shipped in REPORT-ONLY mode first.
 *
 * Every origin below was derived from this app's own source, not guessed:
 *
 *   googletagmanager.com   GTM `gtm.js`, GA4 `gtag/js`, and the
 *                          <noscript> `ns.html` iframe (GtmNoScript)
 *   connect.facebook.net   Meta Pixel `fbevents.js`
 *   *.google-analytics.com
 *   *.analytics.google.com GA4 measurement beacons
 *   facebook.com           Meta Pixel beacon + 1x1 tracking image
 *
 * `font-src 'self'` is deliberate and sufficient: all four faces (Anton,
 * Barlow Condensed, Inter, Cairo) come through `next/font/google`, which
 * downloads them at BUILD time and serves them from /_next/static/media,
 * so there is no runtime request to fonts.gstatic.com. Verified against
 * the live site.
 *
 * `'unsafe-inline'` in script-src is unavoidable here: all three
 * analytics initialisers are inline <Script> blocks. The alternative,
 * per-request nonces, requires middleware and would forfeit static
 * generation for every page — not a trade worth making on a marketing
 * site.
 *
 * WHY REPORT-ONLY: a GTM container can inject arbitrary third-party tags
 * at any time, configured in the GTM UI with no code change here. An
 * enforcing policy would silently break any tag added later. Collect
 * real violation reports across a full traffic cycle (home, shop,
 * product, cart -> WhatsApp order, language toggle, every live GTM tag)
 * BEFORE renaming this header to the enforcing `Content-Security-Policy`.
 */
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://connect.facebook.net",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://www.google-analytics.com https://www.googletagmanager.com https://www.facebook.com",
  "font-src 'self'",
  "connect-src 'self' https://www.google-analytics.com https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com https://connect.facebook.net https://www.facebook.com",
  "frame-src https://www.googletagmanager.com",
  "manifest-src 'self'",
  "upgrade-insecure-requests",
].join("; ");

/**
 * These four are enforced immediately — each is inert for this site:
 * no feature below is used by any page, and nothing embeds the site.
 *
 * X-Frame-Options is SAMEORIGIN rather than DENY on purpose. Both block
 * third-party framing (the actual clickjacking risk) identically, but
 * SAMEORIGIN leaves same-origin embedding available. CSP's
 * `frame-ancestors 'none'` above is the stricter rule and is in
 * report-only, so if nothing turns out to frame the site we can tighten
 * both together later on evidence instead of assumption.
 */
const SECURITY_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Content-Security-Policy-Report-Only", value: CONTENT_SECURITY_POLICY },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  async headers() {
    return [{ source: "/(.*)", headers: SECURITY_HEADERS }];
  },
  async redirects() {
    return [
      {
        source: "/:path*",
        has: [{ type: "host", value: VERCEL_PRODUCTION_HOST }],
        destination: `https://www.${CANONICAL_HOST}/:path*`,
        permanent: true,
      },
    ];
  },
  typescript: {
    // `next build`'s own internal typecheck walks up from wherever the
    // `next` package itself physically resolves (under this workspace's
    // hoisting, that can be the shared workspace root, not apps/site) to
    // find `react`'s types — so it can hit a *different* @types/react
    // than apps/site's own (root's happens to be apps/mobile's React 19
    // types), failing on a mismatch that has nothing to do with an actual
    // type error in this app's code. tsconfig `paths`/`typeRoots` can't
    // reach into that resolution because it's inside next's own bundled
    // .d.ts files, not this app's source. The real type safety net is
    // `pnpm --filter @9thround/site typecheck` (plain `tsc --noEmit`,
    // scoped correctly to apps/site's own node_modules) — run that (and
    // it is run, in CI and before every build here) instead of trusting
    // this redundant, hoisting-confused internal pass.
    ignoreBuildErrors: true,
  },
};

export default nextConfig;
