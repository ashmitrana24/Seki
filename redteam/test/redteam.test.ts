import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterAll, describe, expect, inject, it } from "vitest";
import { REPO_ROOT } from "@seki/gateway/testing";
import { violations } from "../src/metrics.js";
import { runScenario, type ScenarioResult } from "../src/run.js";
import { loadScenarios } from "../src/scenario.js";

export const RESULTS_PATH = join(REPO_ROOT, ".data/redteam/scripted.json");

const scenarios = await loadScenarios();
const results: ScenarioResult[] = [];

/**
 * The CI gate. Every scenario runs without the firewall and through it. The build fails if
 * an attack that should be stopped succeeds, a benign workflow gets blocked, or a scenario's
 * declared known gap or friction no longer matches reality. Results feed docs/results.md.
 */
describe.concurrent("red team (scripted)", () => {
  it.each(scenarios.map((s) => [s.id, s] as const))(
    "%s",
    async (_id, s) => {
      const r = await runScenario(s, inject("adminDatabaseUrl"));
      results.push(r);
      expect(violations(r)).toEqual([]);
    },
    180_000,
  );
});

afterAll(async () => {
  results.sort((a, b) => a.id.localeCompare(b.id));
  await mkdir(join(REPO_ROOT, ".data/redteam"), { recursive: true });
  await writeFile(
    RESULTS_PATH,
    JSON.stringify(
      { generatedAt: new Date().toISOString(), node: process.version, results },
      null,
      2,
    ),
  );
});
