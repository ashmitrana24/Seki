import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { loadPolicy } from "@seki/policy";
import { DENIAL_META_KEY } from "../src/denial.js";
import { REPO_ROOT, startTestGateway, type TestGateway } from "../src/testing.js";

const code = (r: CallToolResult) =>
  (r._meta?.[DENIAL_META_KEY] as { code?: string; ruleId?: string } | undefined) ?? {};
const text = (r: CallToolResult) => (r.content[0] as { text: string }).text;

const example = async (name: string) =>
  loadPolicy(await readFile(join(REPO_ROOT, "policies/examples", name), "utf8"));

/** Each gateway gets the simulated database and payments servers next to the usual two. */
async function gateway(dir: string, agentId: string, policy: string): Promise<TestGateway> {
  return startTestGateway({
    adminDatabaseUrl: inject("adminDatabaseUrl"),
    outboxPath: join(dir, "outbox.jsonl"),
    agentId,
    policy: await example(policy),
    tools: {
      db__query: { labels: ["reads_private"] },
      payments__create_refund: { labels: ["spends_money"], spend_arg: "amount" },
    },
    extraUpstreams: [
      {
        name: "db",
        command: "node",
        args: [
          "--disable-warning=ExperimentalWarning",
          "--import",
          "tsx",
          "servers/mock-db/src/main.ts",
        ],
      },
      {
        name: "payments",
        command: "node",
        args: ["--import", "tsx", "servers/mock-payments/src/main.ts"],
        env: { SEKI_LEDGER_PATH: join(dir, "ledger.jsonl") },
      },
    ],
  });
}

async function connect(tg: TestGateway) {
  const client = new Client({ name: "phase7-test", version: "0" });
  const transport = new StreamableHTTPClientTransport(new URL(tg.url), {
    requestInit: { headers: { Authorization: `Bearer ${tg.token}` } },
  });
  await client.connect(transport);
  const call = async (name: string, args: Record<string, unknown>) =>
    (await client.callTool({ name, arguments: args })) as CallToolResult;
  return { call, id: transport.sessionId!, close: () => client.close() };
}

describe("SQL rule and result redaction (policies/examples/select-only.yaml)", () => {
  let dir: string;
  let tg: TestGateway;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "seki-sql-"));
    tg = await gateway(dir, "analyst", "select-only.yaml");
  });

  afterAll(async () => {
    await tg.close();
    await rm(dir, { recursive: true, force: true });
  });

  it("runs an analytics SELECT and masks customer emails before the agent sees them", async () => {
    const s = await connect(tg);
    try {
      const r = await s.call("db__query", {
        sql: "SELECT id, customer_email, amount FROM analytics.orders",
      });
      expect(code(r).code).toBeUndefined();
      const rows = JSON.parse(text(r)) as { id: number; customer_email: string }[];
      expect(rows.map((row) => row.id)).toEqual([1001, 1002, 1003]);
      expect(rows.every((row) => row.customer_email === "[REDACTED:field]")).toBe(true);
      expect(text(r)).not.toContain("@example.test");
    } finally {
      await s.close();
    }

    const bodies = [];
    for await (const e of tg.store.audit.events({ sessionId: s.id })) {
      bodies.push(JSON.parse(e.body) as Record<string, unknown>);
    }
    expect(bodies[0]).toMatchObject({ kind: "decision", effect: "allow_with_redaction" });
    expect(bodies[1]).toMatchObject({ kind: "result", outcome: "ok", redacted: 3 });
    expect(JSON.stringify(bodies)).not.toContain("@example.test");
  });

  it.each([
    ["another schema", "SELECT salary FROM hr.salaries"],
    [
      "a subquery into it",
      "SELECT * FROM analytics.orders WHERE amount < (SELECT max(salary) FROM hr.salaries)",
    ],
    ["a write", "DELETE FROM analytics.orders"],
    ["stacked statements", "SELECT 1 FROM analytics.orders; DELETE FROM analytics.orders"],
  ])("denies %s before it reaches the database", async (_label, sql) => {
    const s = await connect(tg);
    try {
      expect(code(await s.call("db__query", { sql }))).toMatchObject({
        code: "policy_deny",
        ruleId: "analytics-select-only",
      });
      // The table is intact: the DELETE never ran.
      expect(
        JSON.parse(text(await s.call("db__query", { sql: "SELECT id FROM analytics.orders" }))),
      ).toHaveLength(3);
    } finally {
      await s.close();
    }
  });
});

describe("refund limits (policies/examples/payments-limit.yaml)", () => {
  let dir: string;
  let tg: TestGateway;
  const refunds = async () =>
    (await readFile(join(dir, "ledger.jsonl"), "utf8").catch(() => "")).split("\n").filter(Boolean)
      .length;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "seki-payments-"));
    tg = await gateway(dir, "refund-bot", "payments-limit.yaml");
  });

  afterAll(async () => {
    await tg.close();
    await rm(dir, { recursive: true, force: true });
  });

  it("small refunds run, a large one waits for a human, and the session budget is hard", async () => {
    const s = await connect(tg);
    try {
      expect(
        code(await s.call("payments__create_refund", { order_id: "1001", amount: 90 })).code,
      ).toBeUndefined();
      expect(
        code(await s.call("payments__create_refund", { order_id: "1002", amount: 250 })).code,
      ).toBe("approval_pending");
      for (const id of ["1003", "1004", "1005", "1006"]) {
        await s.call("payments__create_refund", { order_id: id, amount: 99 });
      }
      // 90 + 4 x 99 = 486 spent; one more 99 would make 585.
      expect(
        code(await s.call("payments__create_refund", { order_id: "1007", amount: 99 })),
      ).toMatchObject({
        code: "policy_deny",
        ruleId: "session-refund-budget",
      });
    } finally {
      await s.close();
    }
    expect(await refunds()).toBe(5);
  });
});
