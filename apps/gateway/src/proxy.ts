import { randomUUID } from "node:crypto";
// The low-level Server is deprecated for ordinary servers in favour of McpServer, but the SDK
// keeps it for "advanced use cases". A transparent proxy is one: it needs raw tools/list and
// tools/call handlers instead of registering tools one by one.
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  type CallToolRequest,
  CallToolRequestSchema,
  type CallToolResult,
  ErrorCode,
  ListToolsRequestSchema,
  McpError,
} from "@modelcontextprotocol/sdk/types.js";
import { evaluate, redactResult, type CompiledPolicy } from "@seki/policy";
import { hashCanonical } from "@seki/shared";
import { ApprovalLimitError, type AuditRecord, type Store } from "@seki/store";
import { holdForDecision } from "./approval-flow.js";
import { checkArgumentLimits, type ArgumentValidator } from "./arguments.js";
import type { GatewayConfig } from "./config.js";
import type { SessionTracker } from "./session-state.js";
import { DENIAL_META_KEY, denied } from "./denial.js";
import type { Logger } from "./logger.js";
import { UNKNOWN_TOOL, type Metrics } from "./metrics.js";
import type { ToolRegistry } from "./registry.js";
import { UpstreamUnavailableError, type UpstreamPool } from "./upstreams.js";

export interface ProxyContext {
  pool: UpstreamPool;
  /** Re-read upstream tool lists and sync the registry; concurrent callers share one run. */
  syncTools: () => Promise<void>;
  registry: ToolRegistry;
  policy: CompiledPolicy;
  validator: ArgumentValidator;
  tracker: SessionTracker;
  store: Store;
  approvals: GatewayConfig["approvals"];
  limits: GatewayConfig["limits"];
  log: Logger;
  metrics: Metrics;
  /** Authenticated agent that owns this session. */
  agentId: string;
  /** Firewall session id (the MCP session id for HTTP sessions). */
  sessionId: () => string | undefined;
}

/**
 * One MCP Server instance per agent session (the SDK pattern for stateful streamable HTTP).
 * Authentication happens before this server sees a request (see http.ts). Per call, in order:
 * registry gate (approved definition) -> argument validation -> session-aware policy ->
 * decision recorded in the audit log -> human approval if required -> forward -> result
 * recorded.
 * Any step that cannot decide denies.
 */
// eslint-disable-next-line @typescript-eslint/no-deprecated
export function createProxyServer(ctx: ProxyContext): Server {
  // eslint-disable-next-line @typescript-eslint/no-deprecated
  const server = new Server(
    { name: "seki", version: "0.1.0" },
    { capabilities: { tools: { listChanged: false } } },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => {
    try {
      // Re-read upstream definitions first, so a changed tool is caught before the agent
      // sees its new description.
      await ctx.syncTools();
    } catch (err) {
      // Registry unavailable (e.g. database down): fail closed, list nothing.
      ctx.log.error({ err, agentId: ctx.agentId }, "tools/list failed");
      throw new McpError(ErrorCode.InternalError, "Tool registry unavailable");
    }
    return { tools: ctx.registry.approved().map((t) => t.tool.definition) };
  });

  server.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
    const started = performance.now();
    const tool =
      ctx.registry.get(request.params.name) === undefined ? UNKNOWN_TOOL : request.params.name;
    let outcome = "error";
    try {
      const result = await handleCall(ctx, request, extra.signal);
      outcome = outcomeOf(result);
      return result;
    } finally {
      ctx.metrics.observeCall(tool, outcome, (performance.now() - started) / 1000);
    }
  });

  return server;
}

/** Metric outcome of a returned result: the denial code, or ok / tool_error. */
function outcomeOf(result: CallToolResult): string {
  const meta = result._meta?.[DENIAL_META_KEY] as { code?: unknown } | undefined;
  if (typeof meta?.code === "string") return meta.code;
  return result.isError === true ? "tool_error" : "ok";
}

async function handleCall(
  ctx: ProxyContext,
  request: CallToolRequest,
  signal: AbortSignal,
): Promise<CallToolResult> {
  const callId = randomUUID();
  const started = performance.now();
  const { name, arguments: args } = request.params;
  const sessionId = ctx.sessionId();
  if (sessionId === undefined) throw new McpError(ErrorCode.InternalError, "No session");
  // Registered names are at most ~100 characters. Longer ones are agent noise: keep logs
  // and audit rows from carrying up to a whole request body of it.
  const toolLabel = name.length > MAX_TOOL_NAME ? `${name.slice(0, MAX_TOOL_NAME)}…` : name;
  const log = ctx.log.child({
    callId,
    agentId: ctx.agentId,
    sessionId,
    tool: toolLabel,
    // Argument VALUES may hold private data; log only their names.
    argKeys: args === undefined ? [] : Object.keys(args).sort(),
  });

  // FR9: every call leaves a decision record, and every call that gets past the decision
  // a result record. Returns false if the record could not be written.
  const call = { callId, sessionId, agentId: ctx.agentId, tool: toolLabel };
  const audit = async (record: AuditRecord): Promise<boolean> => {
    try {
      await ctx.store.transaction((tx) => tx.audit.append({ ...call, ...record }));
      return true;
    } catch (err) {
      log.error({ err, kind: record.kind }, "audit write failed");
      ctx.metrics.auditWriteFailure(record.kind);
      return false;
    }
  };
  const auditResult = (outcome: string, details: { approvalId?: string; redacted?: number } = {}) =>
    audit({ kind: "result", outcome, latencyMs: elapsed(started), ...details });

  const limited = checkArgumentLimits(args, ctx.limits);
  if (!limited.ok) {
    log.warn({ outcome: "denied", code: "invalid_arguments", error: limited.error }, "tools/call");
    await audit({ kind: "decision", effect: "deny", code: "invalid_arguments" });
    return denied("invalid_arguments", limited.error, callId);
  }

  const registered = ctx.registry.get(name);
  if (registered === undefined) {
    log.info({ outcome: "unknown_tool" }, "tools/call");
    await audit({ kind: "decision", effect: "deny", code: "unknown_tool" });
    // Same code the SDK's own McpServer uses for an unknown tool.
    throw new McpError(ErrorCode.InvalidParams, `Tool ${toolLabel} not found`);
  }
  if (registered.status !== "approved") {
    const code = registered.status === "rejected" ? "tool_rejected" : "tool_not_approved";
    log.warn({ outcome: "denied", code, hash: registered.definitionHash }, "tools/call");
    await audit({ kind: "decision", effect: "deny", code });
    return code === "tool_rejected"
      ? denied(code, `tool ${name} has a rejected definition`, callId)
      : denied(code, `tool ${name} has a new or changed definition awaiting review`, callId);
  }
  const tool = registered.tool;

  // FR5: arguments must match the tool's schema; unexpected fields are rejected. Enforced
  // in dry-run mode too: dry-run is for trialling policy rules, not for malformed input.
  const callArgs = args ?? {};
  const check = ctx.validator.check(
    registered.definitionHash,
    tool.definition.inputSchema,
    callArgs,
  );
  if (!check.ok) {
    log.warn({ outcome: "denied", code: "invalid_arguments", error: check.error }, "tools/call");
    await audit({ kind: "decision", effect: "deny", code: "invalid_arguments" });
    return denied("invalid_arguments", check.error, callId);
  }

  // FR8: a spending tool must state a valid amount, or spend limits could be skipped.
  const spend = spendOf(registered.spendArg, callArgs);
  if (spend === null) {
    const error = `${registered.spendArg ?? ""} must be a non-negative number`;
    log.warn({ outcome: "denied", code: "invalid_arguments", error }, "tools/call");
    await audit({ kind: "decision", effect: "deny", code: "invalid_arguments" });
    return denied("invalid_arguments", error, callId);
  }

  const facts = {
    sessionId,
    agentId: ctx.agentId,
    labels: registered.labels,
    spend,
    now: Date.now(),
  };

  // No await from here to tracker.record(): check-and-update must be atomic (see
  // SessionTracker), or parallel calls could all pass on the same stale state.
  const evalStarted = performance.now();
  const view = ctx.tracker.view(facts);
  const input = {
    agent: ctx.agentId,
    tool: name,
    labels: registered.labels,
    args: callArgs,
    ...view,
  };
  const decision = evaluate(ctx.policy, input);
  const policyMs = elapsed(evalStarted);
  ctx.metrics.observePolicy(policyMs / 1000);
  ctx.tracker.record(facts, decision.mode === "dry_run" || decision.effect === "allow");
  const decisionLog = {
    decision: decision.effect,
    ruleId: decision.ruleId,
    matched: decision.matched.map((m) => m.id),
    policyVersion: decision.policyVersion,
    policyMs,
  };
  const rule = { ruleId: decision.ruleId, policyVersion: decision.policyVersion };

  // The decision is on record before anything acts on it; if it cannot be recorded, the
  // call does not run (fail closed). The tracker already counted it, which only errs on
  // the strict side. `input` is exactly what the policy saw, so `seki replay` can re-run it.
  const recorded = await audit({
    kind: "decision",
    effect: decision.effect,
    ruleId: decision.ruleId,
    matched: decision.matched,
    policyVersion: decision.policyVersion,
    mode: decision.mode,
    input,
  });
  if (!recorded) {
    log.error({ ...decisionLog, outcome: "denied", code: "audit_unavailable" }, "tools/call");
    return denied(
      "audit_unavailable",
      "the audit log is unavailable, so the call was not run",
      callId,
      rule,
    );
  }

  if (decision.mode === "dry_run") {
    if (decision.effect !== "allow") {
      log.warn({ ...decisionLog, outcome: `would_${decision.effect}` }, "policy dry run");
    }
  } else if (decision.effect === "deny") {
    log.warn({ ...decisionLog, outcome: "denied", code: "policy_deny" }, "tools/call");
    return denied("policy_deny", decision.reason, callId, rule);
  } else if (decision.effect === "require_approval") {
    // FR6: ask a human, bound to this exact call (ADR 0014). Anything that fails here
    // denies; only an approved, unused, unexpired approval for these exact arguments
    // lets the call through.
    let outcome;
    try {
      const approval = await ctx.store.approvals.openOrAttach({
        sessionId,
        agentId: ctx.agentId,
        tool: name,
        args: callArgs,
        bindingHash: hashCanonical({ session: sessionId, tool: name, args: callArgs }),
        ruleId: decision.ruleId,
        reason: decision.reason,
        policyVersion: decision.policyVersion,
        sessionSummary: view.session,
        ttlSeconds: ctx.approvals.ttlSeconds,
        maxPendingPerSession: ctx.approvals.maxPendingPerSession,
      });
      outcome = await holdForDecision(
        ctx.store.approvals,
        approval,
        ctx.approvals.holdSeconds * 1000,
        signal,
      );
      if (outcome.kind === "approved") {
        if (!(await ctx.store.agents.isActive(ctx.agentId))) {
          log.warn({ ...decisionLog, outcome: "denied", code: "agent_revoked" }, "tools/call");
          await auditResult("agent_revoked", { approvalId: approval.id });
          return denied("agent_revoked", "the agent was revoked while waiting", callId, rule);
        }
        if (!(await ctx.store.approvals.consume(approval.id))) {
          log.warn({ ...decisionLog, outcome: "denied", code: "approval_consumed" }, "tools/call");
          await auditResult("approval_consumed", { approvalId: approval.id });
          return denied("approval_consumed", "this approval was already used", callId, {
            ...rule,
            approvalId: approval.id,
          });
        }
      }
    } catch (err) {
      if (err instanceof ApprovalLimitError) {
        log.warn({ ...decisionLog, outcome: "denied", code: "approval_limit" }, "tools/call");
        await auditResult("approval_limit");
        return denied("approval_limit", err.message, callId, rule);
      }
      log.error(
        { ...decisionLog, err, outcome: "denied", code: "approval_unavailable" },
        "tools/call",
      );
      await auditResult("approval_unavailable");
      return denied("approval_unavailable", "the approval service is unavailable", callId, rule);
    }

    const details = { ...rule, approvalId: outcome.approval.id };
    if (outcome.kind === "consumed") {
      log.warn(
        {
          ...decisionLog,
          outcome: "denied",
          code: "approval_consumed",
          approvalId: details.approvalId,
        },
        "tools/call",
      );
      await auditResult("approval_consumed", { approvalId: details.approvalId });
      return denied("approval_consumed", "this approval was already used", callId, details);
    }
    if (outcome.kind === "pending") {
      log.info({ ...decisionLog, outcome: "held", approvalId: details.approvalId }, "tools/call");
      await auditResult("approval_pending", { approvalId: details.approvalId });
      return denied(
        "approval_pending",
        `${decision.reason} Waiting for a human (approval ${details.approvalId}); retry the same call to continue.`,
        callId,
        details,
      );
    }
    if (outcome.kind === "denied" || outcome.kind === "expired") {
      const code = outcome.kind === "denied" ? "approval_denied" : "approval_expired";
      log.warn(
        { ...decisionLog, outcome: "denied", code, approvalId: details.approvalId },
        "tools/call",
      );
      await auditResult(code, { approvalId: details.approvalId });
      const note = outcome.approval.decisionNote;
      return denied(
        code,
        outcome.kind === "denied"
          ? `a human denied this call${note ? `: ${note}` : ""}`
          : "the approval request expired",
        callId,
        details,
      );
    }
    // Approved and consumed: it now counts and taints like an allowed call.
    ctx.tracker.commitApproved(facts);
    log.info({ ...decisionLog, outcome: "approved", approvalId: details.approvalId }, "approval");
  }

  // The call has happened once it is forwarded: a failed result record is logged (in
  // audit()) but does not change what the agent gets back.
  try {
    const result = await ctx.pool.call(tool, args);
    const outcome = result.isError === true ? "tool_error" : "ok";
    // allow_with_redaction: mask the result before the agent sees it. Error results too,
    // since their text can carry the same data. Dry-run enforces nothing, so no masking.
    const redaction =
      decision.mode === "enforce" && decision.redact !== undefined
        ? redactResult(result, decision.redact)
        : undefined;
    const redacted = redaction === undefined ? {} : { redacted: redaction.count };
    log.info({ ...decisionLog, outcome, ...redacted, latencyMs: elapsed(started) }, "tools/call");
    await auditResult(outcome, redacted);
    return redaction?.result ?? result;
  } catch (err) {
    if (err instanceof McpError && !LOCAL_ERRORS.has(err.code)) {
      // Upstream protocol error: pass its code and message through unchanged.
      log.info(
        { outcome: "upstream_mcp_error", code: err.code, latencyMs: elapsed(started) },
        "tools/call",
      );
      ctx.metrics.upstreamError(tool.upstream, "mcp_error");
      await auditResult("upstream_mcp_error");
      throw err;
    }
    // Anything else (crashed upstream, broken pipe, timeout) is internal. Log the detail, return a
    // generic error so internals don't leak to the agent.
    log.error(
      { outcome: "upstream_failure", err, latencyMs: elapsed(started) },
      "tools/call failed",
    );
    ctx.metrics.upstreamError(tool.upstream, "failure");
    await auditResult("upstream_failure");
    const message =
      err instanceof UpstreamUnavailableError
        ? `Upstream for tool ${name} is unavailable`
        : `Tool ${name} failed in the gateway (callId ${callId})`;
    throw new McpError(ErrorCode.InternalError, message);
  }
}

const MAX_TOOL_NAME = 128;

/** Errors the SDK raises on our side of the connection (the upstream died or went silent),
 * not answers from the upstream. They are failures, not errors to pass through. */
const LOCAL_ERRORS: ReadonlySet<number> = new Set([
  ErrorCode.ConnectionClosed,
  ErrorCode.RequestTimeout,
]);

function elapsed(started: number): number {
  return Math.round((performance.now() - started) * 1000) / 1000;
}

/** Amount spent by this call: 0 if the tool does not spend, null if the amount is invalid. */
function spendOf(spendArg: string | undefined, args: Record<string, unknown>): number | null {
  if (spendArg === undefined) return 0;
  const value = args[spendArg];
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}
