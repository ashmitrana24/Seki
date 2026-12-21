import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: [
      "apps/*/{src,test}/**/*.test.ts",
      "packages/*/{src,test}/**/*.test.ts",
      "servers/*/{src,test}/**/*.test.ts",
      "redteam/**/*.test.ts",
    ],
    environment: "node",
    globalSetup: ["test/global-setup.ts"],
    // Integration tests spawn processes and a database; give them room on slow machines.
    testTimeout: 20_000,
    hookTimeout: 120_000,
  },
});
