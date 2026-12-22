import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { createStore, type Store } from "@seki/store";
import { createTestDatabase, type TestDatabase } from "@seki/store/testing";
import {
  AdminError,
  decideApproval,
  decideTool,
  findApproval,
  revokeAgent,
  revokeSession,
  revokeTool,
} from "../src/index.js";

let db: TestDatabase;
let store: Store;
const SESSION = "55555555-5555-4555-8555-555555555555";

beforeAll(async () => {
  db = await createTestDatabase(inject("adminDatabaseUrl"));
  store = createStore(db.pool);
  await store.agents.create("admin-agent", "Admin agent");
  await store.sessions.create(SESSION, "admin-agent", null);
});

afterAll(async () => {
  await db.drop();
});

/** The newest audit record, parsed. */
async function lastAudit(): Promise<Record<string, unknown> | undefined> {
  const { rows } = await db.pool.query<{ body: string }>(
    "SELECT body FROM audit_events ORDER BY seq DESC LIMIT 1",
  );
  return rows[0] === undefined ? undefined : (JSON.parse(rows[0].body) as Record<string, unknown>);
}

const auditCount = async () => {
  const { rows } = await db.pool.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM audit_events",
  );
  return rows[0]?.n ?? 0;
};

const codeOf = (p: Promise<unknown>) =>
  p.then(
    () => "resolved",
    (err: unknown) => (err instanceof AdminError ? err.code : String(err)),
  );

const openApproval = async (bindingChar: string) =>
  (
    await store.approvals.openOrAttach({
      sessionId: SESSION,
      agentId: "admin-agent",
      tool: "email__send_email",
      args: { to: "x@example.test" },
      bindingHash: bindingChar.repeat(64),
      ruleId: "trifecta-guard",
      reason: "needs a human",
      policyVersion: "abc123abc123",
      sessionSummary: {},
      ttlSeconds: 600,
    })
  ).id;

describe("approvals", () => {
  it("decides by id and returns the decided approval, audited under the actor", async () => {
    const id = await openApproval("1");
    const decided = await decideApproval(
      store,
      { idOrPrefix: id, decision: "approved", note: "ok" },
      "op-ana",
    );
    expect(decided).toMatchObject({ id, status: "approved", decidedBy: "op-ana" });
    expect(await lastAudit()).toMatchObject({
      kind: "approval",
      action: "approved",
      actor: "op-ana",
      approvalId: id,
      note: "ok",
    });
  });

  it("reports not_found and ambiguous by code, and audits nothing", async () => {
    const before = await auditCount();
    expect(await codeOf(findApproval(store, "ffffffff"))).toBe("not_found");
    // Two ids that share a prefix: a short form that matches both must not pick one.
    for (const [char, id] of [
      ["3", "abcdabcd-0000-4000-8000-000000000001"],
      ["4", "abcdabcd-0000-4000-8000-000000000002"],
    ] as const) {
      await db.pool.query("UPDATE approvals SET id = $2 WHERE id = $1", [
        await openApproval(char),
        id,
      ]);
    }
    expect(await codeOf(findApproval(store, "abcdabcd"))).toBe("ambiguous");
    expect(
      await codeOf(decideApproval(store, { idOrPrefix: "ffffffff", decision: "denied" }, "x")),
    ).toBe("not_found");
    expect(await auditCount()).toBe(before);
  });

  it("a failed decision leaves no audit record", async () => {
    const id = await openApproval("2");
    await decideApproval(store, { idOrPrefix: id, decision: "denied" }, "op-ana");
    const before = await auditCount();
    await expect(
      decideApproval(store, { idOrPrefix: id, decision: "approved" }, "op-ana"),
    ).rejects.toThrow(/not pending/);
    expect(await auditCount()).toBe(before);
  });
});

describe("tools", () => {
  const observe = (hashChar: string) =>
    store.tools.observe(
      {
        toolName: "files__read",
        definitionHash: hashChar.repeat(64),
        definition: { v: hashChar },
        flags: [],
      },
      false,
    );

  it("reports ambiguous when several are pending, then decides by hash prefix", async () => {
    await observe("a");
    await observe("b");
    expect(
      await codeOf(decideTool(store, { name: "files__read", decision: "approved" }, "x")),
    ).toBe("ambiguous");
    const decided = await decideTool(
      store,
      { name: "files__read", decision: "approved", hashPrefix: "aaaa" },
      "op-ana",
    );
    expect(decided).toMatchObject({ status: "approved", decidedBy: "op-ana" });
    expect(await lastAudit()).toMatchObject({ action: "tool.approve", actor: "op-ana" });
    expect(
      await codeOf(
        decideTool(store, { name: "files__read", decision: "rejected", hashPrefix: "zz" }, "x"),
      ),
    ).toBe("not_found");
  });

  it("revokes and returns the revoked definitions", async () => {
    const revoked = await revokeTool(store, "files__read", "op-ana");
    expect(revoked.map((r) => r.definitionHash)).toEqual(["a".repeat(64)]);
    expect(await lastAudit()).toMatchObject({ action: "tool.revoke", actor: "op-ana" });
  });
});

describe("kill switches", () => {
  it("revokes a session, audited; unknown sessions are not_found", async () => {
    await revokeSession(store, SESSION, "op-ana");
    expect(await lastAudit()).toMatchObject({
      action: "session.revoke",
      actor: "op-ana",
      sessionId: SESSION,
    });
    expect(await codeOf(revokeSession(store, "99999999-9999-4999-8999-999999999999", "x"))).toBe(
      "not_found",
    );
  });

  it("revokes an agent, audited; unknown agents are not_found", async () => {
    await revokeAgent(store, "admin-agent", "op-ana");
    expect(await store.agents.isActive("admin-agent")).toBe(false);
    expect(await lastAudit()).toMatchObject({
      action: "agent.revoke",
      actor: "op-ana",
      agentId: "admin-agent",
    });
    expect(await codeOf(revokeAgent(store, "nobody", "x"))).toBe("not_found");
  });
});
