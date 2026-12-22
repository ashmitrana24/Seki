import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { createStore, type Store } from "../src/index.js";
import { createTestDatabase, type TestDatabase } from "../src/testing.js";

let db: TestDatabase;
let store: Store;

beforeAll(async () => {
  db = await createTestDatabase(inject("adminDatabaseUrl"));
  store = createStore(db.pool);
});

afterAll(async () => {
  await db.drop();
});

describe("AgentStore", () => {
  it("issues a token that authenticates, storing only its hash", async () => {
    const issued = await store.agents.create("support-bot", "Support bot");
    expect(issued.token).toMatch(/^seki_[A-Za-z0-9_-]{43}$/);
    expect(await store.agents.authenticate(issued.token)).toBe("support-bot");

    const raw = await db.pool.query<{ token_hash: string; token_prefix: string }>(
      "SELECT token_hash, token_prefix FROM agent_tokens",
    );
    expect(JSON.stringify(raw.rows)).not.toContain(issued.token);
    expect(issued.token.startsWith(raw.rows[0]!.token_prefix)).toBe(true);
  });

  it.each(["", "seki_wrong", "Bearer seki_x", "not-a-token", `seki_${"x".repeat(300)}`])(
    "rejects invalid token %j",
    async (token) => {
      expect(await store.agents.authenticate(token)).toBeNull();
    },
  );

  it("rejects duplicate and malformed agent ids", async () => {
    await store.agents.create("dup-agent", "x");
    await expect(store.agents.create("dup-agent", "x")).rejects.toThrow(/already exists/);
    await expect(store.agents.create("Bad_Id", "x")).rejects.toThrow(/invalid agent id/);
  });

  it("revoking an agent invalidates every token at once (and is idempotent)", async () => {
    const first = await store.agents.create("rotating", "Rotating");
    const second = await store.agents.issueToken("rotating");
    expect(await store.agents.authenticate(second.token)).toBe("rotating");

    expect(await store.agents.revoke("rotating")).toBe(true);
    expect(await store.agents.revoke("rotating")).toBe(true);
    expect(await store.agents.authenticate(first.token)).toBeNull();
    expect(await store.agents.authenticate(second.token)).toBeNull();
    await expect(store.agents.issueToken("rotating")).rejects.toThrow(/revoked/);
  });

  it("revokes one token by prefix; the agent's other tokens keep working", async () => {
    const first = await store.agents.create("one-token", "One token");
    const second = await store.agents.issueToken("one-token");

    expect(await store.agents.revokeToken("one-token", first.tokenPrefix)).toBe("revoked");
    expect(await store.agents.authenticate(first.token)).toBeNull();
    expect(await store.agents.authenticate(second.token)).toBe("one-token");
    expect(await store.agents.isActive("one-token")).toBe(true);

    // Already revoked, or another agent's token: nothing to revoke.
    expect(await store.agents.revokeToken("one-token", first.tokenPrefix)).toBe("not_found");
    expect(await store.agents.revokeToken("support-bot", second.tokenPrefix)).toBe("not_found");
    expect(await store.agents.authenticate(second.token)).toBe("one-token");

    const tokens = await store.agents.listTokens("one-token");
    expect(tokens.map((t) => [t.tokenPrefix, t.revokedAt === null])).toEqual([
      [first.tokenPrefix, false],
      [second.tokenPrefix, true],
    ]);
  });

  it("refuses to guess when two active tokens share a prefix", async () => {
    const issued = await store.agents.create("twin-prefix", "Twin prefix");
    await db.pool.query(
      "INSERT INTO agent_tokens (token_hash, agent_id, token_prefix) VALUES ($1, $2, $3)",
      ["f".repeat(64), "twin-prefix", issued.tokenPrefix],
    );
    expect(await store.agents.revokeToken("twin-prefix", issued.tokenPrefix)).toBe("ambiguous");
    expect(await store.agents.authenticate(issued.token)).toBe("twin-prefix");
  });
});

describe("SessionStore", () => {
  it("binds a session to its agent and records closing", async () => {
    await store.agents.create("session-agent", "x");
    const id = "11111111-1111-4111-8111-111111111111";
    await store.sessions.create(id, "session-agent", { name: "client", version: "1" });
    await store.sessions.close(id);
    const record = await store.sessions.get(id);
    expect(record).toMatchObject({ agentId: "session-agent" });
    expect(record?.closedAt).toBeInstanceOf(Date);
  });

  it("refuses a session for an unknown agent (foreign key)", async () => {
    await expect(
      store.sessions.create("22222222-2222-4222-8222-222222222222", "ghost", null),
    ).rejects.toThrow();
  });
});

describe("ToolStore (FR7 pinning)", () => {
  const obs = (toolName: string, hashChar: string) => ({
    toolName,
    definitionHash: hashChar.repeat(64),
    definition: { description: `v-${hashChar}` },
    flags: [],
  });

  it("new tools are pending by default", async () => {
    expect(await store.tools.observe(obs("email__send_email", "a"), false)).toBe("pending");
    // Observing again is idempotent.
    expect(await store.tools.observe(obs("email__send_email", "a"), false)).toBe("pending");
  });

  it("trust-on-first-use approves a never-seen tool...", async () => {
    expect(await store.tools.observe(obs("files__read_file", "b"), true)).toBe("approved");
  });

  it("...but never a CHANGED definition of a known tool (rug pull)", async () => {
    expect(await store.tools.observe(obs("files__read_file", "c"), true)).toBe("pending");
  });

  it("decides only pending definitions, by exact hash", async () => {
    const decided = await store.tools.decide(
      "files__read_file",
      "c".repeat(64),
      "approved",
      "alice",
    );
    expect(decided).toMatchObject({ status: "approved", decidedBy: "alice" });
    await expect(
      store.tools.decide("files__read_file", "c".repeat(64), "rejected", "mallory"),
    ).rejects.toThrow(/no pending definition/);
    await expect(
      store.tools.decide("files__read_file", "f".repeat(64), "approved", "alice"),
    ).rejects.toThrow(/no pending definition/);
  });

  it("lists by status and tool", async () => {
    const pending = await store.tools.list({ status: "pending" });
    expect(pending.map((r) => r.toolName)).toEqual(["email__send_email"]);
    const history = await store.tools.list({ toolName: "files__read_file" });
    expect(history.map((r) => r.definitionHash[0])).toEqual(["b", "c"]);
  });

  it("the database enforces decision consistency", async () => {
    await expect(
      db.pool.query(
        "UPDATE tool_definitions SET status = 'approved' WHERE tool_name = 'email__send_email'",
      ),
    ).rejects.toThrow(/tool_definitions_decision_consistent/);
  });
});

describe("kill switch (FR10)", () => {
  const request = (sessionId: string, agentId: string, hashChar: string) =>
    store.approvals.openOrAttach({
      sessionId,
      agentId,
      tool: "email__send_email",
      args: {},
      bindingHash: hashChar.repeat(64),
      ruleId: "r",
      reason: "r",
      policyVersion: "v",
      sessionSummary: {},
      ttlSeconds: 600,
    });

  it("revoking a session marks it revoked and expires its open approvals", async () => {
    await store.agents.create("kill-agent", "x");
    const id = "55555555-5555-4555-8555-555555555555";
    await store.sessions.create(id, "kill-agent", null);
    const pending = await request(id, "kill-agent", "5");

    expect(await store.sessions.isRevoked(id)).toBe(false);
    expect(await store.sessions.revoke(id)).toBe(true);
    expect(await store.sessions.isRevoked(id)).toBe(true);
    expect((await store.approvals.get(pending.id))?.status).toBe("expired");
    expect((await store.sessions.list({ agentId: "kill-agent" }))[0]?.revokedAt).not.toBeNull();

    expect(await store.sessions.revoke("66666666-6666-4666-8666-666666666666")).toBe(false);
    expect(await store.sessions.revoke("not-a-uuid")).toBe(false);
    expect(await store.sessions.isRevoked("66666666-6666-4666-8666-666666666666")).toBe(true);
  });

  it("revoking an agent expires its approvals, approved-but-unused ones included", async () => {
    await store.agents.create("kill-agent-2", "x");
    const id = "77777777-7777-4777-8777-777777777777";
    await store.sessions.create(id, "kill-agent-2", null);
    const approved = await request(id, "kill-agent-2", "7");
    await store.approvals.decide(approved.id, "approved", "alice");

    expect(await store.agents.revoke("kill-agent-2")).toBe(true);
    expect(await store.approvals.consume(approved.id)).toBe(false);
    expect((await store.approvals.get(approved.id))?.status).toBe("expired");
    expect(await store.agents.revoke("nobody")).toBe(false);
  });
});

describe("OperatorStore", () => {
  it("issues a token that authenticates, storing only its hash", async () => {
    const issued = await store.operators.create("op-alice", "Alice");
    expect(issued.token).toMatch(/^seki_op_[A-Za-z0-9_-]{43}$/);
    expect(await store.operators.authenticate(issued.token)).toBe("op-alice");

    const raw = await db.pool.query("SELECT * FROM operators WHERE id = 'op-alice'");
    expect(JSON.stringify(raw.rows)).not.toContain(issued.token);
    expect(issued.token.startsWith(issued.tokenPrefix)).toBe(true);
  });

  it.each(["", "seki_op_wrong", "seki_wrong", `seki_op_${"x".repeat(300)}`])(
    "rejects invalid token %j",
    async (token) => {
      expect(await store.operators.authenticate(token)).toBeNull();
    },
  );

  it("rejects duplicate and malformed operator ids", async () => {
    await store.operators.create("op-dup", "x");
    await expect(store.operators.create("op-dup", "x")).rejects.toThrow(/already exists/);
    await expect(store.operators.create("Bad_Id", "x")).rejects.toThrow(/invalid operator id/);
  });

  it("operator and agent tokens never cross over", async () => {
    const op = await store.operators.create("op-cross", "Cross");
    const agent = await store.agents.create("agent-cross", "Cross");
    expect(await store.agents.authenticate(op.token)).toBeNull();
    expect(await store.operators.authenticate(agent.token)).toBeNull();
  });

  it("opens a 12 h session that resolves, and logout closes it", async () => {
    await store.operators.create("op-session", "Session");
    const before = Date.now();
    const session = await store.operators.openSession("op-session");
    const hours = (session.expiresAt.getTime() - before) / 3_600_000;
    expect(hours).toBeGreaterThan(11.9);
    expect(hours).toBeLessThan(12.1);
    expect(await store.operators.resolveSession(session.sessionToken)).toBe("op-session");

    const raw = await db.pool.query("SELECT * FROM operator_sessions");
    expect(JSON.stringify(raw.rows)).not.toContain(session.sessionToken);

    await store.operators.closeSession(session.sessionToken);
    await store.operators.closeSession(session.sessionToken);
    expect(await store.operators.resolveSession(session.sessionToken)).toBeNull();
    expect(await store.operators.resolveSession("")).toBeNull();
    expect(await store.operators.resolveSession("unknown")).toBeNull();
  });

  it("an expired session no longer resolves", async () => {
    await store.operators.create("op-expired", "Expired");
    const session = await store.operators.openSession("op-expired");
    await db.pool.query(
      `UPDATE operator_sessions
          SET created_at = now() - interval '13 hours', expires_at = now() - interval '1 hour'
        WHERE operator_id = 'op-expired'`,
    );
    expect(await store.operators.resolveSession(session.sessionToken)).toBeNull();
  });

  it("revoking an operator kills its token and every session at once (idempotent)", async () => {
    const issued = await store.operators.create("op-revoked", "Revoked");
    const first = await store.operators.openSession("op-revoked");
    const second = await store.operators.openSession("op-revoked");

    expect(await store.operators.revoke("op-revoked")).toBe(true);
    expect(await store.operators.revoke("op-revoked")).toBe(true);
    expect(await store.operators.revoke("nobody")).toBe(false);
    expect(await store.operators.authenticate(issued.token)).toBeNull();
    expect(await store.operators.resolveSession(first.sessionToken)).toBeNull();
    expect(await store.operators.resolveSession(second.sessionToken)).toBeNull();
    await expect(store.operators.openSession("op-revoked")).rejects.toThrow(/not found or revoked/);
    await expect(store.operators.openSession("nobody")).rejects.toThrow(/not found or revoked/);

    const listed = (await store.operators.list()).find((o) => o.id === "op-revoked");
    expect(listed?.revokedAt).not.toBeNull();
  });
});
