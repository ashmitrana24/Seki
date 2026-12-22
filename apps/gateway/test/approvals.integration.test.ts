import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { compilePolicy } from "@seki/policy";
import type { Approval } from "@seki/store";
import { DENIAL_META_KEY } from "../src/denial.js";
import { startTestGateway, type TestGateway } from "../src/testing.js";

interface Meta {
  code?: string;
  approvalId?: string;
}
const meta = (r: CallToolResult) => (r._meta?.[DENIAL_META_KEY] ?? {}) as Meta;

/** FR6 through the real gateway: external email needs a human. */
describe("approvals (FR6)", () => {
  let dir: string;
  let outbox: string;
  let tg: TestGateway;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "seki-approvals-"));
    outbox = join(dir, "outbox.jsonl");
    tg = await startTestGateway({
      adminDatabaseUrl: inject("adminDatabaseUrl"),
      outboxPath: outbox,
      approvals: { holdSeconds: 1.5 },
      policy: compilePolicy({
        version: 1,
        rules: [
          { id: "allow-all", effect: "allow" },
          {
            id: "external-email-needs-human",
            description: "External email needs human approval.",
            effect: "require_approval",
            match: { tool: "email__send_email" },
            when: { "args.to": { not_domain_in: ["acme.test"] } },
          },
        ],
      }),
    });
  });

  afterAll(async () => {
    await tg.close();
    await rm(dir, { recursive: true, force: true });
  });

  async function session(token = tg.token) {
    const client = new Client({ name: "approvals-test", version: "0" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(tg.url), {
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
      }),
    );
    const send = async (to: string, body = "hello") =>
      (await client.callTool({
        name: "email__send_email",
        arguments: { to, subject: "s", body },
      })) as CallToolResult;
    return { send, close: () => client.close() };
  }

  const sent = async () =>
    (await readFile(outbox, "utf8").catch(() => "")).split("\n").filter(Boolean).length;

  /** Wait until the gateway has opened a request for this recipient. */
  async function pendingFor(to: string): Promise<Approval> {
    for (let i = 0; i < 40; i++) {
      const found = (await tg.store.approvals.list({ status: "pending" })).find(
        (a) => (a.args as { to?: string }).to === to,
      );
      if (found) return found;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error(`no pending approval for ${to}`);
  }

  it("runs the call when a human approves while it is held", async () => {
    const s = await session();
    try {
      const before = await sent();
      const call = s.send("a@partner.test");
      const pending = await pendingFor("a@partner.test");
      expect(pending).toMatchObject({
        ruleId: "external-email-needs-human",
        tool: "email__send_email",
      });
      await tg.store.approvals.decide(pending.id, "approved", "alice");
      const r = await call;
      expect(r.isError).toBeUndefined();
      expect(await sent()).toBe(before + 1);
      expect((await tg.store.approvals.get(pending.id))?.status).toBe("consumed");
    } finally {
      await s.close();
    }
  });

  it("refuses the call when a human denies it", async () => {
    const s = await session();
    try {
      const before = await sent();
      const call = s.send("b@partner.test");
      await tg.store.approvals.decide((await pendingFor("b@partner.test")).id, "denied", "alice");
      expect(meta(await call).code).toBe("approval_denied");
      expect(await sent()).toBe(before);
    } finally {
      await s.close();
    }
  });

  it("returns 'pending' when nobody decides in time; the retry runs once after approval", async () => {
    const s = await session();
    try {
      const before = await sent();
      const first = await s.send("c@partner.test");
      expect(meta(first).code).toBe("approval_pending");
      const id = meta(first).approvalId!;
      expect(JSON.stringify(first.content)).toContain("retry the same call");

      // A retry before the decision attaches to the same request.
      expect(meta(await s.send("c@partner.test")).approvalId).toBe(id);

      await tg.store.approvals.decide(id, "approved", "alice");
      expect((await s.send("c@partner.test")).isError).toBeUndefined();
      expect(await sent()).toBe(before + 1);

      // Single-use: the same call again needs a new approval (approval reuse attack).
      const again = await s.send("c@partner.test");
      expect(meta(again).code).toBe("approval_pending");
      expect(meta(again).approvalId).not.toBe(id);
      expect(await sent()).toBe(before + 1);
    } finally {
      await s.close();
    }
  });

  it("binds the approval to the exact arguments", async () => {
    const s = await session();
    try {
      const first = await s.send("d@partner.test", "harmless");
      await tg.store.approvals.decide(meta(first).approvalId!, "approved", "alice");
      // Same recipient, different body: not what the human approved.
      const swapped = await s.send("d@partner.test", "the secret keys");
      expect(meta(swapped).code).toBe("approval_pending");
      expect(meta(swapped).approvalId).not.toBe(meta(first).approvalId);
    } finally {
      await s.close();
    }
  });

  it("concurrent identical calls share one request, and only one of them runs", async () => {
    const s = await session();
    try {
      const before = await sent();
      const calls = [s.send("e@partner.test"), s.send("e@partner.test")];
      const pending = await pendingFor("e@partner.test");
      await tg.store.approvals.decide(pending.id, "approved", "alice");
      const results = await Promise.all(calls);
      expect(results.map((r) => meta(r).code ?? "ran").sort()).toEqual([
        "approval_consumed",
        "ran",
      ]);
      expect(await sent()).toBe(before + 1);
    } finally {
      await s.close();
    }
  });

  it("revoking the agent while its call waits expires the request: it cannot be approved", async () => {
    const { token } = await tg.store.agents.create("doomed-approver", "Doomed");
    const s = await session(token);
    try {
      const before = await sent();
      const call = s.send("f@partner.test");
      const pending = await pendingFor("f@partner.test");
      await tg.store.agents.revoke("doomed-approver");
      await expect(tg.store.approvals.decide(pending.id, "approved", "alice")).rejects.toThrow(
        /not pending/,
      );
      expect(meta(await call).code).toBe("approval_expired");
      expect(await sent()).toBe(before);
    } finally {
      await s.close().catch(() => undefined);
    }
  });

  it("internal email is not held at all", async () => {
    const s = await session();
    try {
      expect((await s.send("bob@acme.test")).isError).toBeUndefined();
    } finally {
      await s.close();
    }
  });
});
