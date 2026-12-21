import { defineConfig } from "vitest/config";

/**
 * Evaluation runs that are not part of `pnpm check`: the latency benchmark and the LLM
 * red-team run. They write JSON to .data/redteam/, which redteam/src/report.ts turns into
 * docs/results.md.
 */
export default defineConfig({
  test: {
    include: ["redteam/eval/**/*.eval.ts"],
    environment: "node",
    globalSetup: ["test/global-setup.ts"],
    testTimeout: 30 * 60_000,
    hookTimeout: 120_000,
  },
});
