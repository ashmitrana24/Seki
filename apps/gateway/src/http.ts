import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { isInitializeRequest } from "@modelcontextprotocol/sdk/types.js";
import type { GatewayConfig } from "./config.js";
import type { Logger } from "./logger.js";
import { createProxyServer } from "./proxy.js";
import type { UpstreamPool } from "./upstreams.js";

const REQUEST_ID = /^[A-Za-z0-9._-]{1,128}$/;

interface Session {
  transport: StreamableHTTPServerTransport;
}

export type HttpApp = ReturnType<typeof createHttpApp>;

export function createHttpApp(config: GatewayConfig, pool: UpstreamPool, log: Logger) {
  const app = Fastify({
    loggerInstance: log,
    bodyLimit: config.server.bodyLimitBytes,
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
  // machine talk to the local gateway. Only accept known Host headers on /mcp.
  let hosts: Set<string> | undefined;
  app.addHook("onRequest", (req, reply, done) => {
    if (!req.url.startsWith("/mcp")) {
      done();
      return;
    }
    hosts ??= new Set(allowedHosts(config, (app.server.address() as AddressInfo).port));
    if (!hosts.has(req.headers.host ?? "")) {
      log.warn({ host: req.headers.host }, "rejected request with disallowed Host header");
      void sendJsonRpcError(reply, 403, -32000, "Forbidden: Host header not allowed");
      return;
    }
    done();
  });

  const sessions = new Map<string, Session>();

  app.get("/healthz", () => ({ status: "ok" }));

  app.get("/readyz", async (_req, reply) => {
    const ready = pool.isReady();
    return reply.code(ready ? 200 : 503).send({
      status: ready ? "ready" : "not_ready",
      upstreams: pool.status(),
    });
  });

  const handleMcp = async (req: FastifyRequest, reply: FastifyReply): Promise<void> => {
    const sessionHeader = req.headers["mcp-session-id"];
    const sessionId = typeof sessionHeader === "string" ? sessionHeader : undefined;

    let session = sessionId === undefined ? undefined : sessions.get(sessionId);

    if (session === undefined) {
      if (sessionId !== undefined) {
        return sendJsonRpcError(reply, 404, -32001, "Session not found");
      }
      if (req.method !== "POST" || !isInitializeRequest(req.body)) {
        return sendJsonRpcError(reply, 400, -32000, "Bad Request: no valid session ID provided");
      }
      if (sessions.size >= config.server.maxSessions) {
        return sendJsonRpcError(reply, 503, -32000, "Too many sessions");
      }

      const transport: StreamableHTTPServerTransport = new StreamableHTTPServerTransport({
        sessionIdGenerator: () => randomUUID(),
        onsessioninitialized: (id) => {
          sessions.set(id, { transport });
          log.info({ sessionId: id }, "session opened");
        },
      });
      transport.onclose = () => {
        const id = transport.sessionId;
        if (id !== undefined && sessions.delete(id)) log.info({ sessionId: id }, "session closed");
      };
      const server = createProxyServer({ pool, log, sessionId: () => transport.sessionId });
      await server.connect(transport);
      session = { transport };
    }

    // The transport writes the raw response itself (JSON or an SSE stream).
    reply.hijack();
    await session.transport.handleRequest(req.raw, reply.raw, req.body);
  };

  app.post("/mcp", handleMcp);
  app.get("/mcp", handleMcp);
  app.delete("/mcp", handleMcp);

  return {
    app,
    sessionCount: () => sessions.size,
    closeSessions: async () => {
      await Promise.allSettled([...sessions.values()].map((s) => s.transport.close()));
      sessions.clear();
    },
  };
}

/** Host headers accepted on /mcp. Defaults to localhost names on the port actually bound
 * (which differs from the configured one when the config says port 0). */
function allowedHosts(config: GatewayConfig, port: number): string[] {
  if (config.server.allowedHosts.length > 0) return config.server.allowedHosts;
  return ["localhost", "127.0.0.1", "[::1]"].flatMap((h) => [h, `${h}:${port}`]);
}

function sendJsonRpcError(
  reply: FastifyReply,
  status: number,
  code: number,
  message: string,
): FastifyReply {
  return reply.code(status).send({ jsonrpc: "2.0", error: { code, message }, id: null });
}
