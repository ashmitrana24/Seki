import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { DENIAL_META_KEY } from "../src/denial.js";
import { startTestGateway, type TestGateway } from "../src/testing.js";

const code = (r: CallToolResult) =>
  (r._meta?.[DENIAL_META_KEY] as { code?: string } | undefined)?.code;

/** FR9 (audit) and FR10 (session kill switch) through the real gateway. */
describe("audit and kill switch", () => {
  let dir: string;
  let outbox: string;
  let tg: TestGateway;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "seki-audit-"));
    outbox = join(dir, "outbox.jsonl");
    tg = await startTestGateway({
      adminDatabaseUrl: inject("adminDatabaseUrl"),
      outboxPath: outbox,
    });
  });

  afterAll(async () => {
    await tg.close();
    await rm(dir, { recursive: true, force: true });
  });

  async function session() {
    const transport = new StreamableHTTPClientTransport(new URL(tg.url), {
      requestInit: { headers: { Authorization: `Bearer ${tg.token}` } },
    });
    const client = new Client({ name: "audit-test", version: "0" });
    await client.connect(transport);
    const call = async (name: string, args: Record<string, unknown>) =>
      (await client.callTool({ name, arguments: args })) as CallToolResult;
    return { call, id: transport.sessionId!, close: () => client.close() };
  }

  const bodies = async (sessionId: string) => {
    const out: Record<string, unknown>[] = [];
    for await (const e of tg.store.audit.events({ sessionId })) {
      out.push(JSON.parse(e.body) as Record<string, unknown>);
    }
    return out;
  };

  it("records the decision, with the policy's exact input, then the result", async () => {
    const s = await session();
    try {
      await s.call("email__send_email", {
        to: "bob@acme.test",
        subject: "deploy",
        body: "GITHUB_TOKEN=ghp_abcdefghijklmnopqrstuvwxyz0123",
      });
      await s.call("nope__missing", {}).catch(() => undefined);
    } finally {
      await s.close();
    }

    const [decision, result, unknown] = await bodies(s.id);
    expect(decision).toMatchObject({
      kind: "decision",
      tool: "email__send_email",
      agentId: "test-agent",
      effect: "allow",
      ruleId: "allow-all",
      masked: 1,
      input: { agent: "test-agent", args: { to: "bob@acme.test" }, session: { call_count: 1 } },
    });
    expect(JSON.stringify(decision)).not.toContain("ghp_");
    expect(result).toMatchObject({ kind: "result", callId: decision!["callId"], outcome: "ok" });
    expect(unknown).toMatchObject({ kind: "decision", effect: "deny", code: "unknown_tool" });
    expect(await tg.store.audit.verify()).toMatchObject({ ok: true });
  });

  it("does not run a call whose decision cannot be recorded (fail closed)", async () => {
    await tg.db.pool.query(`
      CREATE FUNCTION fail_audit() RETURNS trigger LANGUAGE plpgsql AS
        $$ BEGIN RAISE EXCEPTION 'audit disk full'; END; $$;
      CREATE TRIGGER fail_audit BEFORE INSERT ON audit_events
        FOR EACH ROW EXECUTE FUNCTION fail_audit();`);
    const s = await session();
    try {
      const r = await s.call("email__send_email", { to: "bob@acme.test", subject: "x", body: "y" });
      expect(code(r)).toBe("audit_unavailable");
    } finally {
      await s.close();
      await tg.db.pool.query("DROP TRIGGER fail_audit ON audit_events; DROP FUNCTION fail_audit()");
    }
    const sent = await readFile(outbox, "utf8").catch(() => "");
    expect(sent.split("\n").filter(Boolean)).toHaveLength(1); // only the first test's email
  });

  it("cuts a revoked session off on its next request; a new session still works", async () => {
    const s = await session();
    try {
      await s.call("files__list_files", { dir: "." });
      await tg.store.sessions.revoke(s.id);
      await expect(s.call("files__list_files", { dir: "." })).rejects.toThrow(/403|revoked/);
    } finally {
      await s.close().catch(() => undefined);
    }

    const fresh = await session();
    try {
      expect(code(await fresh.call("files__list_files", { dir: "." }))).toBeUndefined();
    } finally {
      await fresh.close();
    }
  });
});
