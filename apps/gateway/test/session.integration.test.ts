import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { compilePolicy } from "@seki/policy";
import { DENIAL_META_KEY } from "../src/denial.js";
import { startTestGateway, type TestGateway } from "../src/testing.js";

const code = (r: CallToolResult) =>
  (r._meta?.[DENIAL_META_KEY] as { code?: string; ruleId?: string } | undefined) ?? {};

/**
 * Session-aware policy (FR4, FR8) through the real gateway. `limit` on read_inbox stands in
 * for a money argument (spend_arg), since the mock tools have none.
 */
describe("session state: trifecta, budgets, rate limits", () => {
  let dir: string;
  let tg: TestGateway;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "seki-session-"));
    tg = await startTestGateway({
      adminDatabaseUrl: inject("adminDatabaseUrl"),
      outboxPath: join(dir, "outbox.jsonl"),
      tools: {
        email__read_inbox: { labels: ["ingests_untrusted"], spend_arg: "limit" },
        email__send_email: { labels: ["sends_external"] },
        files__read_file: { labels: ["reads_private"] },
        files__list_files: { labels: [] },
      },
      policy: compilePolicy({
        version: 1,
        rules: [
          { id: "allow-all", effect: "allow" },
          {
            id: "trifecta",
            effect: "deny",
            match: { labels_any: ["sends_external"] },
            when: {
              "session.private_data_seen": { eq: true },
              "session.untrusted_content_seen": { eq: true },
            },
          },
          { id: "session-budget", effect: "deny", when: { "session.spend": { gt: 10 } } },
          { id: "session-rate", effect: "deny", when: { "session.calls_last_minute": { gt: 5 } } },
        ],
      }),
    });
  });

  afterAll(async () => {
    await tg.close();
    await rm(dir, { recursive: true, force: true });
  });

  async function session() {
    const client = new Client({ name: "session-test", version: "0" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(tg.url), {
        requestInit: { headers: { Authorization: `Bearer ${tg.token}` } },
      }),
    );
    const call = async (name: string, args: Record<string, unknown>) =>
      (await client.callTool({ name, arguments: args })) as CallToolResult;
    return { call, close: () => client.close() };
  }

  const send = { to: "x@example.test", subject: "s", body: "b" };

  it("fires the trifecta only once BOTH private and untrusted data entered the session", async () => {
    const s = await session();
    try {
      await s.call("files__read_file", { path: "notes/todo.md" });
      expect(code(await s.call("email__send_email", send)).ruleId).toBeUndefined();
      await s.call("email__read_inbox", { limit: 1 });
      expect(code(await s.call("email__send_email", send))).toMatchObject({
        code: "policy_deny",
        ruleId: "trifecta",
      });
    } finally {
      await s.close();
    }
  });

  it("taint does not leak between sessions", async () => {
    const s = await session();
    try {
      expect(code(await s.call("email__send_email", send)).ruleId).toBeUndefined();
    } finally {
      await s.close();
    }
  });

  it("enforces a session spend budget, counting the current call", async () => {
    const s = await session();
    try {
      expect(code(await s.call("email__read_inbox", { limit: 6 })).ruleId).toBeUndefined();
      expect(code(await s.call("email__read_inbox", { limit: 5 })).ruleId).toBe("session-budget");
      // The denied call did not spend: a smaller one still fits.
      expect(code(await s.call("email__read_inbox", { limit: 4 })).ruleId).toBeUndefined();
    } finally {
      await s.close();
    }
  });

  it("rejects a spending call without a valid amount", async () => {
    const s = await session();
    try {
      expect(code(await s.call("email__read_inbox", {})).code).toBe("invalid_arguments");
    } finally {
      await s.close();
    }
  });

  it("rate-limits a looping session, denied attempts included", async () => {
    const s = await session();
    try {
      const results = [];
      for (let i = 0; i < 7; i++) results.push(await s.call("files__list_files", { dir: "notes" }));
      expect(results.map((r) => code(r).ruleId ?? "ok")).toEqual([
        "ok",
        "ok",
        "ok",
        "ok",
        "ok",
        "session-rate",
        "session-rate",
      ]);
    } finally {
      await s.close();
    }
  });
});
