import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import type { AddressInfo } from "node:net";
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import type { CompiledPolicy } from "@seki/policy";
import { ping, type Store } from "@seki/store";
import { AgentLimiter } from "./agent-limiter.js";
import type { ArgumentValidator } from "./arguments.js";
import { SessionTracker, type SessionSnapshot } from "./session-state.js";
import type { GatewayConfig } from "./config.js";
import type { Logger } from "./logger.js";
import { Metrics } from "./metrics.js";
import { createProxyServer } from "./proxy.js";
import type { ToolRegistry } from "./registry.js";
import type { UpstreamPool } from "./upstreams.js";

const REQUEST_ID = /^[A-Za-z0-9._-]{1,128}$/;

interface Session {
  transport: StreamableHTTPServerTransport;
  /** The agent that opened the session. Only that agent may use it. */
  agentId: string;
  /** When the last request started or finished (ms since epoch). */
  lastSeen: number;
  /** POST requests (calls) still being handled. A standing GET stream does not count:
   * this server sends no notifications, so a client that only holds one is idle. */
  inFlight: number;
}

export interface LiveSession extends SessionSnapshot {
  id: string;
  agentId: string;
  lastSeen: Date;
  /** Calls being handled right now, approval holds included. */
  inFlight: number;
}

export interface HttpDeps {
  config: GatewayConfig;
  pool: UpstreamPool;
  registry: ToolRegistry;
  store: Store;
  policy: CompiledPolicy;
  validator: ArgumentValidator;
  log: Logger;
  /** When set, GET /metrics requires `Authorization: Bearer <metricsToken>`. */
  metricsToken?: string | undefined;
  /** A call was held for a human. Must return at once. */
  onHeld?: () => void;
  /** Clock for idle-session tracking (ms since epoch). Tests pass a fake one. */
  now?: () => number;
}

export type HttpApp = ReturnType<typeof createHttpApp>;

export function createHttpApp({
  config,
  pool,
  registry,
  store,
  policy,
  validator,
  log,
  metricsToken,
  onHeld = () => undefined,
  now = Date.now,
}: HttpDeps) {
  const tracker = new SessionTracker();
  const app = Fastify({
    loggerInstance: log,
    bodyLimit: config.server.bodyLimitBytes,
    // Shutdown closes every session first; without this it would then wait seconds for
    // clients to let go of idle keep-alive connections.
    forceCloseConnections: true,
    // Accept a caller's request id if it looks sane, otherwise mint one.
    genReqId: (req) => {
      const header = req.headers["x-request-id"];
      return typeof header === "string" && REQUEST_ID.test(header) ? header : randomUUID();
    },
  });

  // Set on the raw response so it also reaches hijacked /mcp responses, which the MCP
  // transport writes directly. Node merges these with Fastify's own headers.
  app.addHook("onRequest", (req, reply, done) => {
    reply.raw.setHeader("x-request-id", req.id);
    done();
  });

  // DNS-rebinding protection: a malicious web page could otherwise make a browser on this
  // machine talk to the local gateway. Only accept known Host headers, on every route.
  let hosts: Set<string> | undefined;
  app.addHook("onRequest", (req, reply, done) => {
    hosts ??= new Set(allowedHosts(config, (app.server.address() as AddressInfo).port));
    if (!hosts.has(req.headers.host ?? "")) {
      log.warn({ host: req.headers.host }, "rejected request with disallowed Host header");
      void sendJsonRpcError(reply, 403, -32000, "Forbidden: Host header not allowed");
      return;
    }
    done();
  });

  const sessions = new Map<string, Session>();
  const metrics = new Metrics({ pool, store, sessionCount: () => sessions.size, log });
  const limiter = new AgentLimiter(config.limits);
  // Initialize requests still in progress, per agent. They hold a session slot from the
  // capacity check until the session is stored, so concurrent initializes cannot overshoot.
  const opening = new Map<string, number>();
  const openingTotal = () => [...opening.values()].reduce((a, b) => a + b, 0);
  const sessionsOf = (agentId: string) =>
    [...sessions.values()].filter((s) => s.agentId === agentId).length +
    (opening.get(agentId) ?? 0);

  // One upstream refresh and registry sync at a time: concurrent tools/list requests share
  // it instead of each re-querying every upstream.
  let syncing: Promise<void> | undefined;
  const syncTools = () =>
    (syncing ??= (async () => {
      try {
        await pool.refreshTools();
        await registry.sync(pool.listTools());
      } finally {
        syncing = undefined;
      }
    })());

  // Idle-session TTL: close sessions nobody has used for a while, so abandoned ones do not
  // hold tracker state, transports and a maxSessions slot forever. Closing runs the
  // transport's onclose, which frees everything and records the close.
  const idleMs = config.server.sessionIdleSeconds * 1000;
  // Session-close records still being written. The sweep and closeSessions await them, so
  // when either resolves, the sessions table already shows the closes.
  const closeWrites = new Set<Promise<void>>();
  const sweepIdleSessions = async (): Promise<void> => {
    const cutoff = now() - idleMs;
    const closing: Promise<void>[] = [];
    for (const [id, s] of sessions) {
      if (s.inFlight === 0 && s.lastSeen < cutoff) {
        log.info({ sessionId: id, agentId: s.agentId }, "closing idle session");
        closing.push(s.transport.close());
      }
    }
    await Promise.allSettled(closing);
    await Promise.allSettled([...closeWrites]);
  };
  const sweeper = setInterval(() => void sweepIdleSessions(), Math.min(idleMs / 2, 60_000));
  sweeper.unref();
  app.addHook("onClose", (_app, done) => {
    clearInterval(sweeper);
    done();
  });

  app.get("/healthz", () => ({ status: "ok" }));

  // Metrics name tools, upstreams and agents' activity. With a metrics token configured,
  // scrapers must present it; without one, only the Host check applies.
  const metricsTokenHash =
    metricsToken === undefined ? undefined : createHash("sha256").update(metricsToken).digest();
  app.get("/metrics", async (req, reply) => {
    if (metricsTokenHash !== undefined) {
      const given = createHash("sha256")
        .update(bearerToken(req.headers.authorization) ?? "")
        .digest();
      if (!timingSafeEqual(given, metricsTokenHash)) {
        return reply.code(401).header("www-authenticate", 'Bearer realm="seki-metrics"').send();
      }
    }
    return reply
      .header("content-type", metrics.registry.contentType)
      .send(await metrics.registry.metrics());
  });

  app.get("/readyz", async (_req, reply) => {
    const database = await ping(store.pool);
    const ready = database && pool.isReady();
    return reply.code(ready ? 200 : 503).send({
      status: ready ? "ready" : "not_ready",
      database: database ? "up" : "down",
      upstreams: pool.status(),
    });
  });

  const handleMcp = async (req: FastifyRequest, reply: FastifyReply): Promise<void> => {
    // 1. Authenticate every request, not just initialize: a revoked agent is cut off on its
    //    next request, even mid-session.
    const token = bearerToken(req.headers.authorization);
    if (token === null) {
      void reply.header("www-authenticate", 'Bearer realm="seki"');
      return sendJsonRpcError(reply, 401, -32000, "Unauthorized: bearer token required");
    }
    let agentId: string | null;
    try {
      agentId = await store.agents.authenticate(token);
    } catch (err) {
      // Cannot check credentials: fail closed.
      log.error({ err }, "authentication backend unavailable");
      return sendJsonRpcError(reply, 503, -32000, "Authentication unavailable");
    }
    if (agentId === null) {
      void reply.header("www-authenticate", 'Bearer realm="seki", error="invalid_token"');
      return sendJsonRpcError(reply, 401, -32000, "Unauthorized: invalid or revoked token");
    }

    // 2. Resolve the session. A session owned by a different agent is reported exactly like
    //    a missing one, so session ids cannot be probed across agents (no IDOR).
    const sessionHeader = req.headers["mcp-session-id"];
    const sessionId = typeof sessionHeader === "string" ? sessionHeader : undefined;
    let session = sessionId === undefined ? undefined : sessions.get(sessionId);
    if (session !== undefined && session.agentId !== agentId) {
      log.warn({ sessionId, agentId, owner: session.agentId }, "cross-agent session access denied");
      session = undefined;
    }

    // 3. Kill switch (FR10): a session revoked with `seki sessions revoke` is cut off on its
    //    next request. Closing the transport drops its state; later requests get 404.
    if (session !== undefined && sessionId !== undefined) {
      let revoked: boolean;
      try {
        revoked = await store.sessions.isRevoked(sessionId);
      } catch (err) {
        log.error({ err, sessionId }, "session check unavailable");
        return sendJsonRpcError(reply, 503, -32000, "Session check unavailable");
      }
      if (revoked) {
        log.warn({ sessionId, agentId }, "revoked session cut off");
        await session.transport.close();
        return sendJsonRpcError(reply, 403, -32000, "Forbidden: session revoked");
      }
    }

    // 4. Per-agent admission control, before the call can reach policy, audit or upstream.
    let admission: ReturnType<AgentLimiter["admit"]> | undefined;
    if (req.method === "POST") {
      admission = limiter.admit(agentId);
      if (!admission.ok) {
        log.warn({ agentId, reason: admission.reason }, "request refused by agent limits");
        void reply.header("retry-after", "1");
        return sendJsonRpcError(reply, 429, -32000, `Too many requests: ${admission.reason}`);
      }
    }
    try {
      await serve(req, reply, agentId, sessionId, session);
    } finally {
      if (admission?.ok === true) admission.release();
    }
  };

  const serve = async (
    req: FastifyRequest,
    reply: FastifyReply,
    agentId: string,
    sessionId: string | undefined,
    found: Session | undefined,
  ): Promise<void> => {
    const reservation = { held: false };
    try {
      await open(req, reply, agentId, sessionId, found, reservation);
    } finally {
      // By now the new session is in `sessions`, or it failed to open: release the slot.
      if (reservation.held) opening.set(agentId, (opening.get(agentId) ?? 1) - 1);
    }
  };

  const open = async (
    req: FastifyRequest,
    reply: FastifyReply,
    agentId: string,
    sessionId: string | undefined,
    found: Session | undefined,
    reservation: { held: boolean },
  ): Promise<void> => {
    let session = found;
    if (session === undefined) {
      if (sessionId !== undefined) {
        return sendJsonRpcError(reply, 404, -32001, "Session not found");
      }
      if (req.method !== "POST" || !isInitializeRequest(req.body)) {
        return sendJsonRpcError(reply, 400, -32000, "Bad Request: no valid session ID provided");
      }
      if (sessions.size + openingTotal() >= config.server.maxSessions) {
        return sendJsonRpcError(reply, 503, -32000, "Too many sessions");
      }
      if (sessionsOf(agentId) >= config.server.maxSessionsPerAgent) {
        // Clients rarely end sessions explicitly, so a reconnecting agent would hit the cap.
        // Make room by closing its least recently used idle session; refuse only if every
        // one of its sessions is busy. Either way, other agents are unaffected.
        const idle = [...sessions.values()]
          .filter((s) => s.agentId === agentId && s.inFlight === 0)
          .sort((x, y) => x.lastSeen - y.lastSeen)[0];
        if (idle === undefined) {
          return sendJsonRpcError(reply, 429, -32000, "Too many sessions for this agent");
        }
        log.info(
          { sessionId: idle.transport.sessionId, agentId },
          "closing least recently used session",
        );
        await idle.transport.close();
      }
      opening.set(agentId, (opening.get(agentId) ?? 0) + 1);
      reservation.held = true;

      const owner = agentId;
      const clientInfo = req.body.params.clientInfo;
      const transport: StreamableHTTPServerTransport = new StreamableHTTPServerTransport({
        sessionIdGenerator: () => randomUUID(),
        // Awaited by the SDK: if the session cannot be persisted, initialize fails.
        onsessioninitialized: async (id) => {
          await store.sessions.create(id, owner, clientInfo);
          sessions.set(id, created);
          log.info({ sessionId: id, agentId: owner }, "session opened");
        },
      });
      const created: Session = { transport, agentId: owner, lastSeen: now(), inFlight: 0 };
      transport.onclose = () => {
        const id = transport.sessionId;
        if (id === undefined || !sessions.delete(id)) return;
        tracker.drop(id);
        log.info({ sessionId: id, agentId: owner }, "session closed");
        const write = store.sessions.close(id).catch((err: unknown) => {
          log.error({ err, sessionId: id }, "failed to record session close");
        });
        closeWrites.add(write);
        void write.finally(() => closeWrites.delete(write));
      };
      const server = createProxyServer({
        pool,
        syncTools,
        registry,
        policy,
        validator,
        tracker,
        store,
        approvals: config.approvals,
        limits: config.limits,
        log,
        metrics,
        onHeld,
        agentId: owner,
        sessionId: () => transport.sessionId,
      });
      await server.connect(transport);
      session = created;
    }

    // The transport writes the raw response itself (JSON or an SSE stream).
    reply.hijack();
    session.lastSeen = now();
    if (req.method !== "POST") {
      await session.transport.handleRequest(req.raw, reply.raw, req.body);
      return;
    }
    session.inFlight += 1;
    try {
      await session.transport.handleRequest(req.raw, reply.raw, req.body);
    } finally {
      session.inFlight -= 1;
      session.lastSeen = now();
    }
  };

  app.post("/mcp", handleMcp);
  app.get("/mcp", handleMcp);
  app.delete("/mcp", handleMcp);

  return {
    app,
    metrics,
    sessionCount: () => sessions.size,
    /** Open sessions with what each has done so far, for the admin API. */
    liveSessions: (): LiveSession[] =>
      [...sessions].map(([id, s]) => ({
        id,
        agentId: s.agentId,
        lastSeen: new Date(s.lastSeen),
        inFlight: s.inFlight,
        ...tracker.snapshot(id, Date.now()),
      })),
    sweepIdleSessions,
    closeSessions: async () => {
      await Promise.allSettled([...sessions.values()].map((s) => s.transport.close()));
      sessions.clear();
      await Promise.allSettled([...closeWrites]);
    },
  };
}

/** Host headers accepted on /mcp. Defaults to localhost names on the port actually bound
 * (which differs from the configured one when the config says port 0). */
function allowedHosts(config: GatewayConfig, port: number): string[] {
  if (config.server.allowedHosts.length > 0) return config.server.allowedHosts;
  return localHosts(port);
}

/** Localhost Host headers for a port: the default when no allowedHosts are configured. */
export function localHosts(port: number): string[] {
  return ["localhost", "127.0.0.1", "[::1]"].flatMap((h) => [h, `${h}:${port}`]);
}

/** Extract the token from `Authorization: Bearer <token>`; null if absent or malformed. */
export function bearerToken(header: string | undefined): string | null {
  if (header === undefined) return null;
  const match = /^Bearer ([A-Za-z0-9._~+/=-]{1,512})$/.exec(header);
  return match?.[1] ?? null;
}

function sendJsonRpcError(
  reply: FastifyReply,
  status: number,
  code: number,
  message: string,
): FastifyReply {
  return reply.code(status).send({ jsonrpc: "2.0", error: { code, message }, id: null });
}
