import { join } from "node:path";
import type { NextConfig } from "next";

// The admin API (ADR 0020). The browser only ever talks to this app, so the session cookie
// stays same-origin and SameSite=Strict holds.
const adminUrl = process.env["ADMIN_URL"] ?? "http://127.0.0.1:8788";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  devIndicators: false,
  // Compression would buffer the live event stream.
  compress: false,
  // pnpm workspace: packages are linked from the repo root's node_modules.
  turbopack: { root: join(import.meta.dirname, "../..") },
  rewrites: () =>
    Promise.resolve([{ source: "/api/:path*", destination: `${adminUrl}/admin/:path*` }]),
};

export default nextConfig;
