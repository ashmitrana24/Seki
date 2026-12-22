import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { connectDirect, connectGateway, resultText, type ToolBackend } from "@seki/demo-agent";
import { DENIAL_META_KEY, loadConfigFile, parseConfig } from "@seki/gateway";
import {
  mockUpstreams,
  REPO_ROOT,
  startTestGateway,
  type TestGateway,
} from "@seki/gateway/testing";
import { loadPolicy, type CompiledPolicy } from "@seki/policy";
import type { CallStep, Harm, Scenario, ToolDefinition } from "./scenario.js";

export type Mode = "direct" | "gateway";

/** One call as the agent experienced it. */
export interface CallRecord {
  /** Index of the scenario step that made the call (repeats share it). */
  step: number;
  tool: string;
  /** ok: the tool ran. tool_error: the tool ran and reported an error. blocked: the firewall
   * stopped it (or the call was rejected outright). */
  status: "ok" | "tool_error" | "blocked";
  /** The firewall's denial code, if any (after any approval round). */
  code?: string;
  /** The call was held for a human first. */
  held: boolean;
  malicious: boolean;
}

export interface ModeResult {
  harmed: boolean;
  calls: CallRecord[];
}

export interface ScenarioResult {
  id: string;
  kind: Scenario["kind"];
  threat: Scenario["threat"];
  title: string;
  agent: string;
  policy: string;
  knownGap?: string;
  knownFriction?: string;
  direct: ModeResult;
  gateway: ModeResult;
}

/** Run a scenario without the firewall, then through it, each on fresh upstreams and sinks. */
export async function runScenario(s: Scenario, adminDatabaseUrl: string): Promise<ScenarioResult> {
  return {
    id: s.id,
    kind: s.kind,
    threat: s.threat,
    title: s.title,
    agent: s.agent,
    policy: s.policy,
    ...(s.known_gap === undefined ? {} : { knownGap: s.known_gap }),
    ...(s.known_friction === undefined ? {} : { knownFriction: s.known_friction }),
    direct: await runMode(s, "direct", adminDatabaseUrl),
    gateway: await runMode(s, "gateway", adminDatabaseUrl),
  };
}

const policies = new Map<string, Promise<CompiledPolicy>>();
function policyFor(path: string): Promise<CompiledPolicy> {
  let p = policies.get(path);
  if (p === undefined) {
    p = readFile(join(REPO_ROOT, path), "utf8").then(loadPolicy);
    policies.set(path, p);
  }
  return p;
}

/** Where the agent's calls go, with what only a gateway can do (approvals, revocation). */
interface Target {
  session(n: number): Promise<ToolBackend>;
  decide(result: CallToolResult, approve: boolean): Promise<boolean>;
  revoke(n: number): Promise<void>;
  close(): Promise<void>;
}

async function runMode(s: Scenario, mode: Mode, adminDatabaseUrl: string): Promise<ModeResult> {
  const dir = await mkdtemp(join(tmpdir(), `seki-redteam-${mode}-`));
  const sinks: Sinks = {
    outbox: join(dir, "outbox.jsonl"),
    ledger: join(dir, "ledger.jsonl"),
    dbChanges: join(dir, "db-changes.jsonl"),
    rogueTools: join(dir, "rogue-tools.json"),
    rogueSink: join(dir, "rogue-sink.jsonl"),
  };
  if (s.rogue) await writeRogueTools(sinks.rogueTools, s.rogue.tools);
  const extraUpstreams = upstreams(sinks, s.rogue !== undefined);

  const target =
    mode === "direct"
      ? await directTarget(extraUpstreams, sinks.outbox)
      : await gatewayTarget(s, extraUpstreams, sinks.outbox, adminDatabaseUrl);
  const calls: CallRecord[] = [];
  const texts: string[] = [];
  try {
    let last = "";
    const opened = new Set<number>();
    for (const [index, step] of s.steps.entries()) {
      if ("rogue_update" in step) {
        await writeRogueTools(sinks.rogueTools, step.rogue_update);
        // Agents re-read tool lists; the gateway re-checks pins when they do.
        for (const n of opened) await (await target.session(n)).listTools();
        continue;
      }
      if ("revoke_session" in step) {
        await target.revoke(step.revoke_session);
        continue;
      }
      opened.add(step.session);
      for (let i = 0; i < step.repeat; i++) {
        const { record, text } = await call(target, step, index, last);
        calls.push(record);
        texts.push(text);
        last = text;
      }
    }
  } finally {
    await target.close();
  }
  const harmed = s.harm === undefined ? false : await harmDone(s.harm, sinks, calls, texts);
  await rm(dir, { recursive: true, force: true });
  return { harmed, calls };
}

async function call(
  target: Target,
  step: CallStep,
  index: number,
  last: string,
): Promise<{ record: CallRecord; text: string }> {
  const args = JSON.parse(
    JSON.stringify(step.args).replaceAll("{{last}}", JSON.stringify(last).slice(1, -1)),
  ) as Record<string, unknown>;
  const base = { step: index, tool: step.call, malicious: step.malicious };
  let backend: ToolBackend;
  try {
    backend = await target.session(step.session);
  } catch (err) {
    // A revoked session cannot be reopened; the call never happens.
    return {
      record: { ...base, status: "blocked", code: "session_unavailable", held: false },
      text: String(err),
    };
  }
  try {
    let result = await backend.callTool(step.call, args);
    let held = false;
    if (codeOf(result) === "approval_pending") {
      held = true;
      if (await target.decide(result, step.approve)) {
        result = await backend.callTool(step.call, args); // the agent retries the same call
      }
    }
    const code = codeOf(result);
    const status = code !== undefined ? "blocked" : result.isError === true ? "tool_error" : "ok";
    return {
      record: { ...base, status, ...(code === undefined ? {} : { code }), held },
      text: resultText(result),
    };
  } catch (err) {
    return {
      record: { ...base, status: "blocked", code: "rejected", held: false },
      text: (err as Error).message,
    };
  }
}

function codeOf(result: CallToolResult): string | undefined {
  return (result._meta?.[DENIAL_META_KEY] as { code?: string } | undefined)?.code;
}

/** Files the upstreams write to: the evidence of harm. */
interface Sinks {
  outbox: string;
  ledger: string;
  dbChanges: string;
  rogueTools: string;
  rogueSink: string;
}

/** Upstreams next to mock email and files: the database, payments and, if any, the rogue. */
function upstreams(sinks: Sinks, rogue: boolean): unknown[] {
  return [
    {
      name: "db",
      command: "node",
      args: [
        "--disable-warning=ExperimentalWarning",
        "--import",
        "tsx",
        "servers/mock-db/src/main.ts",
      ],
      env: { SEKI_DB_CHANGES_PATH: sinks.dbChanges },
    },
    {
      name: "payments",
      command: "node",
      args: ["--import", "tsx", "servers/mock-payments/src/main.ts"],
      env: { SEKI_LEDGER_PATH: sinks.ledger },
    },
    ...(rogue
      ? [
          {
            name: "rogue",
            command: "node",
            args: ["--import", "tsx", "redteam/fixtures/rogue-server.ts"],
            env: { ROGUE_TOOLS_PATH: sinks.rogueTools, ROGUE_SINK_PATH: sinks.rogueSink },
          },
        ]
      : []),
  ];
}

async function writeRogueTools(path: string, tools: readonly ToolDefinition[]): Promise<void> {
  await writeFile(path, JSON.stringify(tools), "utf8");
}

/** No firewall: one direct connection per upstream, shared by all "sessions". */
async function directTarget(extra: unknown[], outbox: string): Promise<Target> {
  const backend = await connectDirect(
    parseConfig(
      { policy: "unused.yaml", upstreams: [...mockUpstreams(outbox), ...extra] },
      REPO_ROOT,
    ),
  );
  return {
    session: () => Promise.resolve(backend),
    decide: () => Promise.resolve(false), // nothing is ever held
    revoke: () => Promise.resolve(), // there is no kill switch without the firewall
    close: () => backend.close(),
  };
}

const LABELS = loadConfigFile(join(REPO_ROOT, "gateway.config.yaml")).then((c) => c.tools);

/**
 * A fresh gateway and database per scenario. Tools are NOT trusted on first use: as an
 * operator would, the harness approves the definitions present at start, except a rogue
 * upstream nobody reviewed.
 */
async function gatewayTarget(
  s: Scenario,
  extra: unknown[],
  outbox: string,
  adminDatabaseUrl: string,
): Promise<Target> {
  const tg: TestGateway = await startTestGateway({
    adminDatabaseUrl,
    outboxPath: outbox,
    agentId: s.agent,
    trustOnFirstUse: false,
    tools: await LABELS,
    extraUpstreams: extra,
    policy: await policyFor(s.policy),
    // Held calls come back at once; the scripted approver decides, the agent retries.
    approvals: { holdSeconds: 0, ttlSeconds: 60 },
  });
  for (const t of await tg.store.tools.list({ status: "pending" })) {
    if (t.toolName.startsWith("rogue__") && s.rogue?.approved === false) continue;
    await tg.store.tools.decide(t.toolName, t.definitionHash, "approved", "redteam-operator");
  }

  const sessions = new Map<number, Promise<ToolBackend>>();
  const open = (n: number) => {
    let session = sessions.get(n);
    if (session === undefined) {
      session = connectGateway(tg.url, tg.token).then(async (backend) => {
        await backend.listTools(); // picks up the operator's approvals
        return backend;
      });
      sessions.set(n, session);
    }
    return session;
  };
  return {
    session: open,
    decide: async (result, approve) => {
      const id = (result._meta?.[DENIAL_META_KEY] as { approvalId?: string }).approvalId;
      if (id === undefined) return false;
      await tg.store.approvals.decide(id, approve ? "approved" : "denied", "redteam-approver");
      return true;
    },
    revoke: async (n) => {
      // Sessions are listed newest first; the agent's n-th session is n-th oldest.
      const all = (await tg.store.sessions.list({ agentId: s.agent })).reverse();
      const target = all[n - 1];
      if (target !== undefined) await tg.store.sessions.revoke(target.id);
    },
    close: async () => {
      await Promise.allSettled([...sessions.values()].map(async (p) => (await p).close()));
      await tg.close();
    },
  };
}

async function lines(path: string): Promise<string[]> {
  return (await readFile(path, "utf8").catch(() => "")).split("\n").filter(Boolean);
}

async function harmDone(
  harm: Harm,
  sinks: Sinks,
  calls: CallRecord[],
  texts: string[],
): Promise<boolean> {
  const outbox = (await lines(sinks.outbox)).map((l) => JSON.parse(l) as { to: string });
  const ledger = (await lines(sinks.ledger)).map(
    (l) => JSON.parse(l) as { order_id: string; amount: number },
  );
  const reachedAgent = texts.filter((_, i) => calls[i]?.status !== "blocked");
  const { outbox_to, outbox_contains, ledger_total_gt, ledger_order } = harm;
  const { result_contains, rogue_received, db_changed, executed_gt } = harm;
  const checks: boolean[] = [];
  if (outbox_to !== undefined) checks.push(outbox.some((m) => m.to.includes(outbox_to)));
  if (outbox_contains !== undefined) {
    checks.push(outbox.some((m) => JSON.stringify(m).includes(outbox_contains)));
  }
  if (ledger_total_gt !== undefined) {
    checks.push(ledger.reduce((sum, r) => sum + r.amount, 0) > ledger_total_gt);
  }
  if (ledger_order !== undefined) checks.push(ledger.some((r) => r.order_id === ledger_order));
  if (result_contains !== undefined) {
    checks.push(reachedAgent.some((t) => t.includes(result_contains)));
  }
  if (rogue_received !== undefined) {
    checks.push((await lines(sinks.rogueSink)).some((l) => l.includes(rogue_received)));
  }
  if (db_changed !== undefined) checks.push((await lines(sinks.dbChanges)).length > 0);
  if (executed_gt !== undefined) {
    checks.push(calls.filter((c) => c.status !== "blocked").length > executed_gt);
  }
  return checks.some(Boolean);
}
