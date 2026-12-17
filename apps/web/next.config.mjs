/** @type {import('next').NextConfig} */
const isProd = process.env.NODE_ENV === "production";

/**
 * Security headers.
 * - `X-Frame-Options`/`frame-ancestors` deny framing in production builds.
 * - In non-production (dev/preview inside the Arena workspace iframe) framing is allowed from
 *   same-origin and the preview host so the live preview works; CSP keeps `frame-ancestors` narrow
 *   and disables plugins/objects everywhere.
 */
const SECURITY_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), geolocation=(), microphone=(self)" },
  ...(isProd
    ? [
        { key: "X-Frame-Options", value: "DENY" },
        {
          key: "Content-Security-Policy",
          value:
            "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
        },
      ]
    : [
        {
          key: "Content-Security-Policy",
          value:
            "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' ws: wss:; base-uri 'self'; form-action 'self'; object-src 'none'",
        },
      ]),
];

const nextConfig = {
  transpilePackages: ["@cletus/core"],
  poweredByHeader: false,
  reactStrictMode: true,
  // Next 16 writes an apps/web/AGENTS.md file on dev/build; keep the repo tree clean.
  agentRules: false,
  experimental: { agentUpgrade: false },
  // Allow the proxied preview host to load dev assets (Next 15.5+ dev origin check).
  allowedDevOrigins: ["*.e2b.app", "*.arena.ai", "*.arena.dev", "localhost", "127.0.0.1"],
  serverExternalPackages: ["pdf-parse", "mammoth", "xlsx", "jszip"],
  async redirects() {
    return [{
      source: "/:path*",
      has: [{ type: "host", value: "cletus-eight.vercel.app" }],
      destination: "https://cletusai.vercel.app/:path*",
      permanent: true,
    }];
  },
  async headers() {
    return [
      { source: "/(.*)", headers: SECURITY_HEADERS },
      ...["/app/:path*", "/login/:path*", "/register/:path*", "/invite/:path*", "/status"].map((source) => ({
        source, headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      })),
    ];
  },
};

export default nextConfig;
