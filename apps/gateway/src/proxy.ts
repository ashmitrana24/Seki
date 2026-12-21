import { randomUUID } from "node:crypto";
// The low-level Server is deprecated for ordinary servers in favour of McpServer, but the SDK
// keeps it for "advanced use cases". A transparent proxy is one: it needs raw tools/list and
// tools/call handlers instead of registering tools one by one.
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  ErrorCode,
  ListToolsRequestSchema,
  McpError,
} from "@modelcontextprotocol/sdk/types.js";
import { denied } from "./denial.js";
import type { Logger } from "./logger.js";
import type { ToolRegistry } from "./registry.js";
import { UpstreamUnavailableError, type UpstreamPool } from "./upstreams.js";

export interface ProxyContext {
  pool: UpstreamPool;
  registry: ToolRegistry;
  log: Logger;
  /** Authenticated agent that owns this session. */
  agentId: string;
  /** Firewall session id (the MCP session id for HTTP sessions). */
  sessionId: () => string | undefined;
}

/**
 * One MCP Server instance per agent session (the SDK pattern for stateful streamable HTTP).
 * Authentication happens before this server sees a request (see http.ts). Here: the tool
 * registry gate (only approved definitions are visible or callable). Later phases insert
 * policy, approvals and audit between "resolve tool" and "forward".
 */
// eslint-disable-next-line @typescript-eslint/no-deprecated
export function createProxyServer(ctx: ProxyContext): Server {
  // eslint-disable-next-line @typescript-eslint/no-deprecated
  const server = new Server(
    { name: "agent-action-firewall", version: "0.1.0" },
    { capabilities: { tools: { listChanged: false } } },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => {
    try {
      // Re-read upstream definitions first, so a changed tool is caught before the agent
      // sees its new description.
      await ctx.pool.refreshTools();
      await ctx.registry.sync(ctx.pool.listTools());
    } catch (err) {
      // Registry unavailable (e.g. database down): fail closed, list nothing.
      ctx.log.error({ err, agentId: ctx.agentId }, "tools/list failed");
      throw new McpError(ErrorCode.InternalError, "Tool registry unavailable");
    }
    return { tools: ctx.registry.approved().map((t) => t.tool.definition) };
  });

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const callId = randomUUID();
    const started = performance.now();
    const { name, arguments: args } = request.params;
    const log = ctx.log.child({
      callId,
      agentId: ctx.agentId,
      sessionId: ctx.sessionId(),
      tool: name,
      // Argument VALUES may hold private data; log only their names.
      argKeys: args === undefined ? [] : Object.keys(args).sort(),
    });

    const registered = ctx.registry.get(name);
    if (registered === undefined) {
      log.info({ outcome: "unknown_tool" }, "tools/call");
      // Same code the SDK's own McpServer uses for an unknown tool.
      throw new McpError(ErrorCode.InvalidParams, `Tool ${name} not found`);
    }
    if (registered.status !== "approved") {
      log.warn(
        { outcome: "denied", code: `tool_${registered.status}`, hash: registered.definitionHash },
        "tools/call",
      );
      return registered.status === "rejected"
        ? denied("tool_rejected", `tool ${name} has a rejected definition`, callId)
        : denied(
            "tool_not_approved",
            `tool ${name} has a new or changed definition awaiting review`,
            callId,
          );
    }
    const tool = registered.tool;

    try {
      const result = await ctx.pool.call(tool, args);
      log.info(
        { outcome: result.isError === true ? "tool_error" : "ok", latencyMs: elapsed(started) },
        "tools/call",
      );
      return result;
    } catch (err) {
      if (err instanceof McpError) {
        // Upstream protocol error: pass its code and message through unchanged.
        log.info(
          { outcome: "upstream_mcp_error", code: err.code, latencyMs: elapsed(started) },
          "tools/call",
        );
        throw err;
      }
      // Anything else (crashed upstream, broken pipe) is internal. Log the detail, return a
      // generic error so internals don't leak to the agent.
      log.error(
        { outcome: "upstream_failure", err, latencyMs: elapsed(started) },
        "tools/call failed",
      );
      const message =
        err instanceof UpstreamUnavailableError
          ? `Upstream for tool ${name} is unavailable`
          : `Tool ${name} failed in the gateway (callId ${callId})`;
      throw new McpError(ErrorCode.InternalError, message);
    }
  });

  return server;
}

function elapsed(started: number): number {
  return Math.round((performance.now() - started) * 1000) / 1000;
}
