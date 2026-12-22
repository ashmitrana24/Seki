import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import type { ServerResponse } from "node:http";
import Fastify, { type FastifyRequest } from "fastify";
import { z } from "zod";
import {
  AdminError,
  decideApproval,
  decideTool,
  revokeAgent,
  revokeSession,
  revokeTool,
} from "@seki/admin";
import { maskSecrets } from "@seki/shared";
import {
  AGENT_ID,
  ApprovalStoreError,
  ToolStoreError,
  type Approval,
  type Store,
} from "@seki/store";
import { AuditFeed } from "./audit-feed.js";
import type { GatewayConfig } from "./config.js";
import { localHosts, type LiveSession } from "./http.js";
import type { Logger } from "./logger.js";

export type AdminConfig = NonNullable<GatewayConfig["admin"]>;

export interface AdminDeps {
  config: AdminConfig;
  store: Store;
  log: Logger;
  liveSessions: () => LiveSession[];
}

export interface AdminServer {
  url: string;
  close: () => Promise<void>;
}

const COOKIE = "seki_session";
/** How many recent events a new feed connection starts with. */
const BACKFILL = 50;
/** Keep-alive comment, and how often a live feed re-checks its session. */
const HEARTBEAT_MS = 15_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const loginBody = z.object({ token: z.string().max(300) }).strict();
const noteBody = z
  .object({ note: z.string().max(2000).optional() })
  .strict()
  .nullish();
const toolBody = z
  .object({
    hash: z
      .string()
      .regex(/^[0-9a-f]{4,64}$/)
      .optional(),
  })
  .strict()
  .nullish();
const uuidParam = z.object({ id: z.string().regex(UUID) });
const agentParam = z.object({ id: z.string().regex(AGENT_ID) });
const toolParam = z.object({ name: z.string().min(3).max(200) });
const approvalsQuery = z.object({
  status: z.enum(["pending", "approved", "denied", "expired", "consumed"]).optional(),
});
const toolsQuery = z.object({
  status: z.enum(["pending", "approved", "rejected"]).optional(),
  name: z.string().min(3).max(200).optional(),
});

/**
 * The dashboard's API (ADR 0019, 0020), on its own listener. Every route but login needs a
 * live operator session; every mutating request must come from an allowed Origin. Actions
 * go through @seki/admin, so each is audited under the operator, like the CLI's.
 */
export async function startAdmin({
  config,
  store,
  log,
  liveSessions,
}: AdminDeps): Promise<AdminServer> {
  const app = Fastify({ loggerInstance: log, genReqId: () => randomUUID() });
  const feed = new AuditFeed(store.pool, log);
  const streams = new Set<ServerResponse>();
  const operators = new WeakMap<FastifyRequest, string>();
  const operatorOf = (req: FastifyRequest): string => {
    const id = operators.get(req);
    if (id === undefined) throw new Error("route reached without an operator session");
    return id;
  };

  // DNS rebinding: only known Host headers.
  let hosts: Set<string> | undefined;
  app.addHook("onRequest", async (req, reply) => {
    hosts ??= new Set(
      config.allowedHosts.length > 0
        ? config.allowedHosts
        : localHosts((app.server.address() as AddressInfo).port),
    );
    if (!hosts.has(req.headers.host ?? "")) {
      return reply.code(403).send({ error: "host_not_allowed" });
    }
  });

  // Cross-site request forgery: a state change must come from the dashboard's origin.
  // SameSite=Strict already keeps the cookie off cross-site requests; this is the second lock.
  const origins = new Set(config.allowedOrigins);
  app.addHook("onRequest", async (req, reply) => {
    if (req.method === "GET" || req.method === "HEAD") return;
    if (!origins.has(req.headers.origin ?? "")) {
      log.warn(
        { origin: req.headers.origin, url: req.url },
        "admin request from disallowed origin",
      );
      return reply.code(403).send({ error: "origin_not_allowed" });
    }
  });

  // Authentication: a live, unexpired session of an active operator, on every request.
  app.addHook("onRequest", async (req, reply) => {
    if (req.routeOptions.url === "/admin/login") return;
    const token = readCookie(req.headers.cookie, COOKIE);
    if (token === undefined) return reply.code(401).send({ error: "unauthenticated" });
    let operatorId: string | null;
    try {
      operatorId = await store.operators.resolveSession(token);
    } catch (err) {
      log.error({ err }, "operator session check unavailable");
      return reply.code(503).send({ error: "unavailable" });
    }
    if (operatorId === null) return reply.code(401).send({ error: "unauthenticated" });
    operators.set(req, operatorId);
  });

  app.setErrorHandler(async (err, req, reply) => {
    if (err instanceof AdminError) {
      return reply
        .code(err.code === "not_found" ? 404 : 409)
        .send({ error: err.code, message: err.message });
    }
    if (err instanceof ApprovalStoreError || err instanceof ToolStoreError) {
      return reply.code(409).send({ error: "conflict", message: err.message });
    }
    if (err instanceof z.ZodError) {
      return reply.code(400).send({ error: "invalid_request", message: z.prettifyError(err) });
    }
    const status = (err as { statusCode?: number }).statusCode;
    if (status !== undefined && status >= 400 && status < 500) {
      return reply.code(status).send({ error: "invalid_request", message: (err as Error).message });
    }
    req.log.error({ err }, "admin request failed");
    return reply.code(500).send({ error: "internal" });
  });

  app.post("/admin/login", async (req, reply) => {
    const { token } = loginBody.parse(req.body);
    const operatorId = await store.operators.authenticate(token);
    if (operatorId === null) {
      log.warn("operator login refused");
      return reply.code(401).send({ error: "invalid_token" });
    }
    const session = await store.transaction(async (tx) => {
      const opened = await tx.operators.openSession(operatorId);
      await tx.audit.append({ kind: "admin", action: "operator.login", actor: operatorId });
      return opened;
    });
    const maxAge = Math.floor((session.expiresAt.getTime() - Date.now()) / 1000);
    void reply.header(
      "set-cookie",
      sessionCookie(session.sessionToken, maxAge, config.secureCookie),
    );
    return { operator: operatorId, expiresAt: session.expiresAt };
  });

  app.post("/admin/logout", async (req, reply) => {
    const token = readCookie(req.headers.cookie, COOKIE) ?? "";
    await store.transaction(async (tx) => {
      await tx.operators.closeSession(token);
      await tx.audit.append({ kind: "admin", action: "operator.logout", actor: operatorOf(req) });
    });
    void reply.header("set-cookie", sessionCookie("", 0, config.secureCookie));
    return { ok: true };
  });

  app.get("/admin/me", (req) => ({ operator: operatorOf(req) }));

  app.get("/admin/approvals", async (req) => {
    const { status } = approvalsQuery.parse(req.query);
    const rows = await store.approvals.list(status === undefined ? {} : { status });
    return { approvals: rows.map(maskApproval) };
  });

  app.get("/admin/approvals/:id", async (req) => {
    const { id } = uuidParam.parse(req.params);
    const [found] = await store.approvals.findByPrefix(id);
    if (found === undefined) throw new AdminError("not_found", `approval ${id} not found`);
    return { approval: maskApproval(found) };
  });

  for (const [verb, decision] of [
    ["approve", "approved"],
    ["deny", "denied"],
  ] as const) {
    app.post(`/admin/approvals/:id/${verb}`, async (req) => {
      const { id } = uuidParam.parse(req.params);
      const { note } = noteBody.parse(req.body) ?? {};
      const decided = await decideApproval(
        store,
        { idOrPrefix: id, decision, note },
        operatorOf(req),
      );
      return { approval: maskApproval(decided) };
    });
  }

  app.get("/admin/sessions", () => ({ sessions: liveSessions() }));

  app.post("/admin/sessions/:id/revoke", async (req) => {
    const { id } = uuidParam.parse(req.params);
    await revokeSession(store, id, operatorOf(req));
    return { ok: true };
  });

  app.get("/admin/agents", async () => ({ agents: await store.agents.list() }));

  // The kill switch.
  app.post("/admin/agents/:id/revoke", async (req) => {
    const { id } = agentParam.parse(req.params);
    await revokeAgent(store, id, operatorOf(req));
    return { ok: true };
  });

  app.get("/admin/tools", async (req) => {
    const { status, name } = toolsQuery.parse(req.query);
    const tools = await store.tools.list({
      ...(status === undefined ? {} : { status }),
      ...(name === undefined ? {} : { toolName: name }),
    });
    return { tools };
  });

  for (const [verb, decision] of [
    ["approve", "approved"],
    ["reject", "rejected"],
  ] as const) {
    app.post(`/admin/tools/:name/${verb}`, async (req) => {
      const { name } = toolParam.parse(req.params);
      const { hash } = toolBody.parse(req.body) ?? {};
      const tool = await decideTool(store, { name, decision, hashPrefix: hash }, operatorOf(req));
      return { tool };
    });
  }

  app.post("/admin/tools/:name/revoke", async (req) => {
    const { name } = toolParam.parse(req.params);
    return { tools: await revokeTool(store, name, operatorOf(req)) };
  });

  app.get("/admin/audit/verify", async () => ({ chain: await store.audit.verify() }));

  // Live audit feed (Server-Sent Events). Each event's id is its seq, so a reconnecting
  // browser sends Last-Event-ID and resumes exactly after the last event it saw.
  app.get("/admin/events", async (req, reply) => {
    const lastId = req.headers["last-event-id"];
    let cursor =
      typeof lastId === "string" && /^\d{1,19}$/.test(lastId)
        ? lastId
        : await store.audit.cursorForLast(BACKFILL);
    const token = readCookie(req.headers.cookie, COOKIE) ?? "";

    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    });
    streams.add(res);

    let closed = false;
    let running = false;
    let again = false;
    const pump = async (): Promise<void> => {
      if (running) {
        again = true;
        return;
      }
      running = true;
      try {
        do {
          again = false;
          for await (const e of store.audit.events({ afterSeq: cursor })) {
            if (closed) return;
            res.write(
              `id: ${e.seq}\nevent: audit\ndata: {"seq":"${e.seq}","hash":"${e.hash}","event":${e.body}}\n\n`,
            );
            cursor = e.seq;
          }
          // `again` is set by wake-ups that arrive while this loop awaits the database.
          // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
        } while (again && !closed);
      } catch (err) {
        // The cursor stays where it was; the next wake-up retries from there.
        log.warn({ err }, "audit feed read failed");
      } finally {
        running = false;
      }
    };
    const wake = () => void pump();
    const unsubscribe = feed.subscribe(wake);

    // A feed outliving its session (logout, expiry, revocation) is cut off at the next beat.
    const heartbeat = setInterval(() => {
      store.operators.resolveSession(token).then(
        (id) => {
          if (closed) return;
          if (id === null) res.end();
          else res.write(": keep-alive\n\n");
        },
        (err: unknown) => {
          log.warn({ err }, "feed session check failed");
        },
      );
    }, HEARTBEAT_MS);
    heartbeat.unref();

    res.on("close", () => {
      closed = true;
      clearInterval(heartbeat);
      unsubscribe();
      streams.delete(res);
    });
    wake();
  });

  // Open feeds would keep the listener from closing.
  app.addHook("preClose", (done) => {
    for (const res of streams) res.end();
    done();
  });

  await feed.start();
  try {
    await app.listen({ host: config.host, port: config.port });
  } catch (err) {
    await feed.close();
    throw err;
  }
  const address = app.server.address() as AddressInfo;
  const host = address.family === "IPv6" ? `[${address.address}]` : address.address;
  return {
    url: `http://${host}:${address.port}`,
    close: async () => {
      await feed.close();
      await app.close();
    },
  };
}

/** What the dashboard shows of an approval: secrets in the arguments are masked. */
function maskApproval(a: Approval): Approval {
  return { ...a, args: maskSecrets(a.args).value };
}

function sessionCookie(value: string, maxAgeSeconds: number, secure: boolean): string {
  return [
    `${COOKIE}=${value}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
    `Max-Age=${Math.max(0, maxAgeSeconds)}`,
    ...(secure ? ["Secure"] : []),
  ].join("; ");
}

/** One cookie's value from a Cookie header; undefined if absent. */
export function readCookie(header: string | undefined, name: string): string | undefined {
  if (header === undefined) return undefined;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq !== -1 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return undefined;
}
