/**
 * Bundles every runnable program into one self-contained ESM file under dist/, for the
 * Docker image: the runtime stage then needs no node_modules and no TypeScript loader.
 *
 * dist/seki.mjs resolves migrations at ../migrations (packages/store/src/db.ts uses
 * import.meta.url), so the image copies packages/store/migrations to /app/migrations.
 */
import { build } from "esbuild";

const entryPoints = {
  gateway: "apps/gateway/src/main.ts",
  seki: "apps/cli/src/main.ts",
  "demo-agent": "apps/demo-agent/src/main.ts",
  "mock-email": "servers/mock-email/src/main.ts",
  "mock-files": "servers/mock-files/src/main.ts",
  "mock-db": "servers/mock-db/src/main.ts",
  "mock-payments": "servers/mock-payments/src/main.ts",
};

await build({
  entryPoints,
  outdir: "dist",
  outExtension: { ".js": ".mjs" },
  bundle: true,
  platform: "node",
  target: "node24",
  format: "esm",
  // pg only loads pg-native when asked for it; the image never installs it.
  external: ["pg-native"],
  // CommonJS dependencies call require() for Node built-ins, which ESM output lacks.
  banner: {
    js: "import { createRequire as __sekiCreateRequire } from 'node:module'; const require = __sekiCreateRequire(import.meta.url);",
  },
  legalComments: "none",
  logLevel: "info",
});
