import { join } from "node:path";
import type { NextConfig } from "next";

// The admin API (ADR 0020). The browser only ever talks to this app, so the session cookie
// stays same-origin and SameSite=Strict holds.
const adminUrl = process.env["ADMIN_URL"] ?? "http://127.0.0.1:8788";

const repoRoot = join(import.meta.dirname, "../..");

const nextConfig: NextConfig = {
  // The Docker image sets this to get a self-contained server. Not the default, because
  // `next start` does not support it.
  ...(process.env["NEXT_OUTPUT"] === "standalone" && {
    output: "standalone",
    outputFileTracingRoot: repoRoot,
  }),
  // No page may frame the console: a click on "Approve once" must never be tricked out of
  // someone who thinks they are clicking something else.
  headers: () =>
    Promise.resolve([
      {
        source: "/:path*",
        headers: [
          {
            key: "Content-Security-Policy",
            value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'",
          },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
    ]),
  reactStrictMode: true,
  devIndicators: false,
  // Compression would buffer the live event stream.
  compress: false,
  // pnpm workspace: packages are linked from the repo root's node_modules.
  turbopack: { root: repoRoot },
  rewrites: () =>
    Promise.resolve([{ source: "/api/:path*", destination: `${adminUrl}/admin/:path*` }]),
};

export default nextConfig;
