import { join } from "node:path";
import type { NextConfig } from "next";

// The signup form posts here. Another origin has to be allowed by name.
const api = process.env.NEXT_PUBLIC_API_URL ?? "";
const apiOrigin = URL.canParse(api) ? ` ${new URL(api).origin}` : "";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  {
    key: "Content-Security-Policy",
    // The pages are prerendered, so Next's inline scripts cannot carry a nonce.
    value: [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      `connect-src 'self'${apiOrigin}`,
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join("; "),
  },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Only for production builds: the development server needs eval and a WebSocket.
  headers: () =>
    Promise.resolve(
      process.env.NODE_ENV === "production" ? [{ source: "/:path*", headers: securityHeaders }] : [],
    ),
  reactStrictMode: true,
  // pnpm workspace: packages are linked from the repo root's node_modules, so Turbopack
  // must treat the repo root as its root.
  turbopack: { root: join(import.meta.dirname, "../..") },
};

export default nextConfig;
