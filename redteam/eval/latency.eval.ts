import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, inject, it } from "vitest";
import { connectDirect, connectGateway, type ToolBackend } from "@seki/demo-agent";
import { loadConfigFile, parseConfig } from "@seki/gateway";
import { mockUpstreams, REPO_ROOT, startTestGateway } from "@seki/gateway/testing";
import { evaluate, loadPolicy } from "@seki/policy";

const CALLS = 1_000;
const WARMUP = 50;
const EVALUATIONS = 100_000;

/** Sequential calls of one cheap tool; returns per-call milliseconds after a warm-up. */
async function time(backend: ToolBackend): Promise<number[]> {
  const call = () => backend.callTool("files__read_file", { path: "notes/todo.md" });
  for (let i = 0; i < WARMUP; i++) await call();
  const samples: number[] = [];
  for (let i = 0; i < CALLS; i++) {
    const start = performance.now();
    const result = await call();
    samples.push(performance.now() - start);
    expect(result.isError).toBeUndefined(); // a denied call would make the numbers meaningless
  }
  return samples;
}

function stats(samples: number[]) {
  const sorted = [...samples].sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
  const round = (v: number) => Math.round(v * 1000) / 1000;
  return {
    p50: round(at(0.5)),
    p95: round(at(0.95)),
    p99: round(at(0.99)),
    mean: round(samples.reduce((s, v) => s + v, 0) / samples.length),
  };
}

it("latency: direct versus through the firewall, and policy evaluation", async () => {
  const dir = await mkdtemp(join(tmpdir(), "seki-bench-"));
  const outbox = join(dir, "outbox.jsonl");
  const policyText = await readFile(join(REPO_ROOT, "redteam/policies/assistant.yaml"), "utf8");
  const policy = loadPolicy(policyText);
  // 1,000 calls take seconds, so the runaway guard would (rightly) stop them. Benchmark the
  // defender's policy without that one rule.
  const benchPolicy = { ...policy, rules: policy.rules.filter((r) => r.id !== "runaway-guard") };

  const direct = await connectDirect(
    parseConfig({ policy: "unused.yaml", upstreams: mockUpstreams(outbox) }, REPO_ROOT),
  );
  const directMs = await time(direct).finally(() => direct.close());

  const tg = await startTestGateway({
    adminDatabaseUrl: inject("adminDatabaseUrl"),
    outboxPath: outbox,
    agentId: "assistant",
    tools: (await loadConfigFile(join(REPO_ROOT, "gateway.config.yaml"))).tools,
    policy: benchPolicy,
  });
  let gatewayMs: number[];
  try {
    const backend = await connectGateway(tg.url, tg.token);
    gatewayMs = await time(backend).finally(() => backend.close());
  } finally {
    await tg.close();
    await rm(dir, { recursive: true, force: true });
  }

  // The decision alone, with a session that has seen private and untrusted data.
  const input = {
    agent: "assistant",
    tool: "email__send_email",
    labels: ["sends_external"] as const,
    args: { to: "customer@example.test", subject: "s", body: "b" },
    session: { private_data_seen: true, untrusted_content_seen: true, spend: 0, call_count: 5 },
    agentState: { calls_last_minute: 5, spend: 0 },
  };
  for (let i = 0; i < 1_000; i++) evaluate(policy, input);
  const start = performance.now();
  for (let i = 0; i < EVALUATIONS; i++) evaluate(policy, input);
  const evaluateUs = ((performance.now() - start) * 1000) / EVALUATIONS;

  const d = stats(directMs);
  const g = stats(gatewayMs);
  await mkdir(join(REPO_ROOT, ".data/redteam"), { recursive: true });
  await writeFile(
    join(REPO_ROOT, ".data/redteam/bench.json"),
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        node: process.version,
        calls: CALLS,
        tool: "files__read_file",
        direct: d,
        gateway: g,
        overheadMs: {
          p50: Math.round((g.p50 - d.p50) * 1000) / 1000,
          p95: Math.round((g.p95 - d.p95) * 1000) / 1000,
        },
        evaluate: {
          iterations: EVALUATIONS,
          rules: policy.rules.length,
          microsecondsPerCall: Math.round(evaluateUs * 100) / 100,
        },
      },
      null,
      2,
    ),
  );
});
