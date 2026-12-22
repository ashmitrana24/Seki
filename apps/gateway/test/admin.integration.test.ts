import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { readCookie } from "../src/admin.js";
import { startTestGateway, type TestGateway } from "../src/testing.js";

const ORIGIN = "http://localhost:3001";

/** The dashboard's API on the gateway (ADR 0019, 0020). */
describe("admin API", () => {
  let dir: string;
  let tg: TestGateway;
  let base: string;
  let opToken: string;
  let cookie: string;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "seki-admin-"));
    tg = await startTestGateway({
      adminDatabaseUrl: inject("adminDatabaseUrl"),
      outboxPath: join(dir, "outbox.jsonl"),
      admin: { allowedOrigins: [ORIGIN] },
    });
    base = `${tg.gateway.adminUrl!}/admin`;
    opToken = (await tg.store.operators.create("op-ana", "Ana")).token;
    cookie = await login(opToken);
  });

  afterAll(async () => {
    await tg.close();
    await rm(dir, { recursive: true, force: true });
  });

  interface Call {
    method?: string;
    body?: unknown;
    cookie?: string | undefined;
    origin?: string | undefined;
    headers?: Record<string, string>;
  }

  /** A request as the dashboard sends it: same-origin, with the session cookie. */
  function call(path: string, opts: Call = {}): Promise<Response> {
    const method = opts.method ?? (opts.body === undefined ? "GET" : "POST");
    const headers: Record<string, string> = { ...opts.headers };
    const c = "cookie" in opts ? opts.cookie : cookie;
    if (c !== undefined) headers["cookie"] = `seki_session=${c}`;
    const origin = "origin" in opts ? opts.origin : ORIGIN;
    if (origin !== undefined && method !== "GET") headers["origin"] = origin;
    if (opts.body !== undefined) headers["content-type"] = "application/json";
    return fetch(`${base}${path}`, {
      method,
      headers,
      ...(opts.body === undefined ? {} : { body: JSON.stringify(opts.body) }),
    });
  }

  async function login(token: string): Promise<string> {
    const res = await call("/login", { body: { token }, cookie: undefined });
    expect(res.status).toBe(200);
    const value = readCookie(res.headers.get("set-cookie") ?? "", "seki_session");
    expect(value).toBeDefined();
    return value!;
  }

  async function auditActions(): Promise<string[]> {
    const out = [];
    for await (const e of tg.store.audit.events()) {
      const body = JSON.parse(e.body) as { action?: string; effect?: string; actor?: string };
      out.push(`${body.action ?? body.effect ?? "?"}:${body.actor ?? "-"}`);
    }
    return out;
  }

  const GET_ROUTES = [
    "/me",
    "/approvals",
    "/approvals/11111111-1111-4111-8111-111111111111",
    "/sessions",
    "/agents",
    "/tools",
    "/audit/verify",
    "/events",
  ];
  const POST_ROUTES = [
    "/logout",
    "/approvals/11111111-1111-4111-8111-111111111111/approve",
    "/approvals/11111111-1111-4111-8111-111111111111/deny",
    "/sessions/11111111-1111-4111-8111-111111111111/revoke",
    "/agents/test-agent/revoke",
    "/tools/files__read_file/approve",
    "/tools/files__read_file/reject",
    "/tools/files__read_file/revoke",
  ];

  describe("authentication", () => {
    it("login sets an HttpOnly SameSite=Strict 12 h cookie, audited", async () => {
      const res = await call("/login", { body: { token: opToken }, cookie: undefined });
      const setCookie = res.headers.get("set-cookie") ?? "";
      expect(setCookie).toMatch(/HttpOnly/);
      expect(setCookie).toMatch(/SameSite=Strict/);
      expect(setCookie).not.toMatch(/Secure/);
      const maxAge = Number(/Max-Age=(\d+)/.exec(setCookie)?.[1]);
      expect(maxAge).toBeGreaterThan(43_100);
      expect(maxAge).toBeLessThanOrEqual(43_200);
      expect(await (await call("/me")).json()).toEqual({ operator: "op-ana" });
      expect(await auditActions()).toContain("operator.login:op-ana");
    });

    it("refuses bad tokens, including agent tokens, without saying why", async () => {
      for (const token of ["seki_op_nope", tg.token, ""]) {
        const res = await call("/login", { body: { token }, cookie: undefined });
        expect(res.status).toBe(401);
        expect(res.headers.get("set-cookie")).toBeNull();
      }
    });

    it("every route rejects a missing, unknown, expired or revoked session", async () => {
      const revokedOp = await login((await tg.store.operators.create("op-revoked", "R")).token);
      await tg.store.operators.revoke("op-revoked");
      const expired = await login((await tg.store.operators.create("op-expired", "E")).token);
      await tg.db.pool.query(
        `UPDATE operator_sessions SET created_at = now() - interval '13 hours',
                expires_at = now() - interval '1 hour'
          WHERE operator_id = 'op-expired'`,
      );
      for (const c of [undefined, "made-up", revokedOp, expired]) {
        for (const path of GET_ROUTES) {
          expect((await call(path, { cookie: c })).status, `${path} with ${c}`).toBe(401);
        }
        for (const path of POST_ROUTES) {
          expect((await call(path, { method: "POST", cookie: c })).status, path).toBe(401);
        }
      }
    });

    it("logout ends the session and clears the cookie, audited", async () => {
      const mine = await login(opToken);
      const res = await call("/logout", { method: "POST", cookie: mine });
      expect(res.headers.get("set-cookie")).toMatch(/seki_session=;.*Max-Age=0/);
      expect((await call("/me", { cookie: mine })).status).toBe(401);
      expect((await call("/me")).status).toBe(200);
      expect(await auditActions()).toContain("operator.logout:op-ana");
    });
  });

  describe("request forgery and rebinding", () => {
    it("refuses mutating requests without the dashboard's Origin", async () => {
      for (const origin of [undefined, "http://evil.test", "null"]) {
        expect((await call("/agents/test-agent/revoke", { method: "POST", origin })).status).toBe(
          403,
        );
        const login = await call("/login", { body: { token: opToken }, cookie: undefined, origin });
        expect(login.status).toBe(403);
      }
      expect(await tg.store.agents.isActive("test-agent")).toBe(true);
    });

    it("refuses unknown Host headers", async () => {
      // fetch() never sends a custom Host header, so use node:http.
      const { request } = await import("node:http");
      const status = await new Promise<number | undefined>((resolveStatus, reject) => {
        const req = request(
          `${base}/me`,
          { headers: { host: "evil.test", cookie: `seki_session=${cookie}` } },
          (res) => {
            res.resume();
            resolveStatus(res.statusCode);
          },
        );
        req.on("error", reject);
        req.end();
      });
      expect(status).toBe(403);
    });
  });

  describe("operator actions", () => {
    const SESSION = "22222222-2222-4222-8222-222222222222";
    let approvalId: string;

    beforeAll(async () => {
      await tg.store.agents.create("held-agent", "Held");
      await tg.store.sessions.create(SESSION, "held-agent", null);
      approvalId = (
        await tg.store.approvals.openOrAttach({
          sessionId: SESSION,
          agentId: "held-agent",
          tool: "email__send_email",
          args: { to: "x@evil.test", password: "hunter2" },
          bindingHash: "7".repeat(64),
          ruleId: "trifecta-guard",
          reason: "needs a human",
          policyVersion: "abc123abc123",
          sessionSummary: { private_data_seen: true },
          ttlSeconds: 600,
        })
      ).id;
    });

    it("lists and shows approvals with secrets masked", async () => {
      const list = (await (await call("/approvals?status=pending")).json()) as {
        approvals: { id: string; args: Record<string, string> }[];
      };
      const found = list.approvals.find((a) => a.id === approvalId);
      expect(found?.args["to"]).toBe("x@evil.test");
      expect(found?.args["password"]).not.toBe("hunter2");
      const one = (await (await call(`/approvals/${approvalId}`)).json()) as {
        approval: { ruleId: string };
      };
      expect(one.approval.ruleId).toBe("trifecta-guard");
    });

    it("decides an approval under the operator's name; errors map to 4xx", async () => {
      const res = await call(`/approvals/${approvalId}/deny`, { body: { note: "no" } });
      expect(res.status).toBe(200);
      expect(await tg.store.approvals.findByPrefix(approvalId)).toMatchObject([
        { status: "denied", decidedBy: "op-ana", decisionNote: "no" },
      ]);
      expect((await call(`/approvals/${approvalId}/approve`, { method: "POST" })).status).toBe(409);
      expect(
        (await call("/approvals/33333333-3333-4333-8333-333333333333/approve", { method: "POST" }))
          .status,
      ).toBe(404);
      expect((await call("/approvals/abc/approve", { method: "POST" })).status).toBe(400);
      expect((await call("/approvals?status=maybe")).status).toBe(400);
      expect(await auditActions()).toContain("denied:op-ana");
    });

    it("reviews tools: approve by hash, revoke; ambiguity is 409", async () => {
      for (const c of ["d", "e"]) {
        await tg.store.tools.observe(
          {
            toolName: "files__extra",
            definitionHash: c.repeat(64),
            definition: { v: c },
            flags: [],
          },
          false,
        );
      }
      expect((await call("/tools/files__extra/approve", { method: "POST" })).status).toBe(409);
      const ok = await call("/tools/files__extra/approve", { body: { hash: "dddd" } });
      expect(ok.status).toBe(200);
      const pending = (await (await call("/tools?status=pending&name=files__extra")).json()) as {
        tools: { definitionHash: string }[];
      };
      expect(pending.tools.map((t) => t.definitionHash)).toEqual(["e".repeat(64)]);
      expect((await call("/tools/files__extra/revoke", { method: "POST" })).status).toBe(200);
      expect((await call("/tools/files__extra/revoke", { method: "POST" })).status).toBe(409);
      const actions = await auditActions();
      expect(actions).toContain("tool.approve:op-ana");
      expect(actions).toContain("tool.revoke:op-ana");
    });

    it("revokes a session and an agent (kill switch), audited", async () => {
      expect((await call(`/sessions/${SESSION}/revoke`, { method: "POST" })).status).toBe(200);
      expect(await tg.store.sessions.isRevoked(SESSION)).toBe(true);
      expect((await call("/agents/held-agent/revoke", { method: "POST" })).status).toBe(200);
      expect(await tg.store.agents.isActive("held-agent")).toBe(false);
      expect((await call("/agents/nobody/revoke", { method: "POST" })).status).toBe(404);
      const agents = (await (await call("/agents")).json()) as {
        agents: { id: string; revokedAt: string | null }[];
      };
      expect(agents.agents.find((a) => a.id === "held-agent")?.revokedAt).not.toBeNull();
      const actions = await auditActions();
      expect(actions).toContain("session.revoke:op-ana");
      expect(actions).toContain("agent.revoke:op-ana");
    });

    it("verifies the audit chain", async () => {
      const body = (await (await call("/audit/verify")).json()) as { chain: { ok: boolean } };
      expect(body.chain.ok).toBe(true);
    });
  });

  it("shows live sessions with what they have done", async () => {
    const client = new Client({ name: "admin-test", version: "0" });
    const transport = new StreamableHTTPClientTransport(new URL(tg.url), {
      requestInit: { headers: { Authorization: `Bearer ${tg.token}` } },
    });
    await client.connect(transport);
    try {
      await client.callTool({ name: "files__read_file", arguments: { path: "readme.txt" } });
      const body = (await (await call("/sessions")).json()) as {
        sessions: { id: string; agentId: string; callCount: number; privateDataSeen: boolean }[];
      };
      expect(body.sessions.find((s) => s.id === transport.sessionId)).toMatchObject({
        agentId: "test-agent",
        callCount: 1,
        privateDataSeen: true,
      });
    } finally {
      await client.close();
    }
  });

  describe("live events (SSE)", () => {
    interface FeedEvent {
      id: string;
      seq: string;
      action?: string;
    }

    /** Read the feed until `until` holds, then disconnect. */
    async function readFeed(
      until: (events: FeedEvent[]) => boolean,
      headers: Record<string, string> = {},
      during?: () => Promise<void>,
    ): Promise<FeedEvent[]> {
      const controller = new AbortController();
      const res = await fetch(`${base}/events`, {
        headers: { cookie: `seki_session=${cookie}`, ...headers },
        signal: controller.signal,
      });
      expect(res.headers.get("content-type")).toMatch(/text\/event-stream/);
      const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
      const events: FeedEvent[] = [];
      let buffer = "";
      const timeout = setTimeout(() => {
        controller.abort();
      }, 10_000);
      let started = false;
      try {
        while (!until(events)) {
          if (!started && during !== undefined) {
            started = true;
            await during();
          }
          const { value, done } = await reader.read();
          if (done) break;
          buffer += value;
          let end;
          while ((end = buffer.indexOf("\n\n")) !== -1) {
            const block = buffer.slice(0, end);
            buffer = buffer.slice(end + 2);
            const id = /^id: (\d+)$/m.exec(block)?.[1];
            const data = /^data: (.*)$/m.exec(block)?.[1];
            if (id === undefined || data === undefined) continue;
            const parsed = JSON.parse(data) as { seq: string; event: { action?: string } };
            events.push({ id, seq: parsed.seq, ...parsed.event });
          }
        }
      } finally {
        clearTimeout(timeout);
        controller.abort();
      }
      return events;
    }

    it("backfills recent events in order, then delivers new committed ones live", async () => {
      const events = await readFeed(
        (e) => e.some((x) => x.action === "agent.create"),
        {},
        async () => {
          // A rolled-back append is never announced or shown.
          await tg.store
            .transaction(async (tx) => {
              await tx.audit.append({ kind: "admin", action: "rolled.back", actor: "x" });
              throw new Error("abort");
            })
            .catch(() => undefined);
          await tg.store.transaction((tx) =>
            tx.audit.append({ kind: "admin", action: "agent.create", actor: "live" }),
          );
        },
      );
      expect(events.length).toBeGreaterThan(1);
      const seqs = events.map((e) => BigInt(e.seq));
      expect(seqs).toEqual([...seqs].sort((a, b) => (a < b ? -1 : 1)));
      expect(events.every((e) => e.id === e.seq)).toBe(true);
      expect(events.some((e) => e.action === "rolled.back")).toBe(false);
    });

    it("resumes after Last-Event-ID, with nothing missed or repeated", async () => {
      const all = await readFeed((e) => e.some((x) => x.action === "agent.create"));
      const cut = all[all.length - 3]!;
      const resumed = await readFeed((e) => e.some((x) => x.action === "agent.create"), {
        "last-event-id": cut.id,
      });
      expect(resumed.map((e) => e.seq)).toEqual(all.slice(-2).map((e) => e.seq));
    });
  });
});
