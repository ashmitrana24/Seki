import { join } from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // pnpm workspace: packages are linked from the repo root's node_modules, so Turbopack
  // must treat the repo root as its root.
  turbopack: { root: join(import.meta.dirname, "../..") },
};

export default nextConfig;
