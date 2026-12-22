import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { createStore, type ApprovalRequest, type Store } from "../src/index.js";
import { createTestDatabase, type TestDatabase } from "../src/testing.js";

let db: TestDatabase;
let store: Store;
const SESSION = "33333333-3333-4333-8333-333333333333";

beforeAll(async () => {
  db = await createTestDatabase(inject("adminDatabaseUrl"));
  store = createStore(db.pool);
  await store.agents.create("approver-test", "x");
  await store.sessions.create(SESSION, "approver-test", null);
});

afterAll(async () => {
  await db.drop();
});

const request = (hashChar: string): ApprovalRequest => ({
  sessionId: SESSION,
  agentId: "approver-test",
  tool: "email__send_email",
  args: { to: "x@evil.test" },
  bindingHash: hashChar.repeat(64),
  ruleId: "trifecta-guard",
  reason: "needs a human",
  policyVersion: "abc123abc123",
  sessionSummary: { private_data_seen: true },
  ttlSeconds: 600,
});

describe("ApprovalStore", () => {
  it("stores a masked copy of the arguments for review", async () => {
    const a = await store.approvals.openOrAttach({
      ...request("9"),
      args: { to: "x@evil.test", body: "here: sk_live_abcdefghijkl", api_key: "k1" },
    });
    expect(a.args).toEqual({
      to: "x@evil.test",
      body: "here: [REDACTED:stripe_key]",
      api_key: "[REDACTED:field]",
    });
  });

  it("an identical request attaches to the open one (idempotent)", async () => {
    const [a, b] = await Promise.all([
      store.approvals.openOrAttach(request("a")),
      store.approvals.openOrAttach(request("a")),
    ]);
    expect(a.id).toBe(b.id);
    expect(a.status).toBe("pending");
  });

  it("only a pending request can be decided, once", async () => {
    const a = await store.approvals.openOrAttach(request("b"));
    const decided = await store.approvals.decide(a.id, "approved", "alice");
    expect(decided).toMatchObject({ status: "approved", decidedBy: "alice" });
    await expect(store.approvals.decide(a.id, "denied", "mallory")).rejects.toThrow(/not pending/);
  });

  it("an approval is single-use, even under concurrency", async () => {
    const a = await store.approvals.openOrAttach(request("c"));
    await store.approvals.decide(a.id, "approved", "alice");
    const results = await Promise.all([1, 2, 3, 4].map(() => store.approvals.consume(a.id)));
    expect(results.filter(Boolean)).toHaveLength(1);
    // Once used, the same call opens a fresh request.
    const next = await store.approvals.openOrAttach(request("c"));
    expect(next.id).not.toBe(a.id);
    expect(next.status).toBe("pending");
  });

  it("a denial sticks for the same call until it expires", async () => {
    const a = await store.approvals.openOrAttach(request("d"));
    await store.approvals.decide(a.id, "denied", "alice", "exfiltration");
    const again = await store.approvals.openOrAttach(request("d"));
    expect(again).toMatchObject({ id: a.id, status: "denied", decisionNote: "exfiltration" });
  });

  it("expired requests cannot be decided or used, and the call asks again", async () => {
    const a = await store.approvals.openOrAttach(request("e"));
    await store.approvals.decide(a.id, "approved", "alice");
    await db.pool.query(
      "UPDATE approvals SET expires_at = now() - interval '1 second' WHERE id = $1",
      [a.id],
    );
    expect(await store.approvals.consume(a.id)).toBe(false);
    const next = await store.approvals.openOrAttach(request("e"));
    expect(next.id).not.toBe(a.id);
    expect((await store.approvals.get(a.id))?.status).toBe("expired");
  });

  it("the database enforces a consistent lifecycle", async () => {
    const a = await store.approvals.openOrAttach(request("f"));
    await expect(
      db.pool.query("UPDATE approvals SET status = 'consumed' WHERE id = $1", [a.id]),
    ).rejects.toThrow(/approvals_lifecycle/);
  });

  it("finds by id prefix and rejects junk prefixes", async () => {
    const a = await store.approvals.openOrAttach(request("1"));
    expect((await store.approvals.findByPrefix(a.id.slice(0, 8))).map((x) => x.id)).toContain(a.id);
    expect(await store.approvals.findByPrefix("'; drop table")).toEqual([]);
  });
});
