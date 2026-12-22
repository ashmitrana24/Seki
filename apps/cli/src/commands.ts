import { evaluate, type CompiledPolicy, type EvalInput } from "@seki/policy";
import type {
  Approval,
  ApprovalStatus,
  Store,
  ToolDefinitionRecord,
  ToolStatus,
} from "@seki/store";

/** Output sink, injectable so commands are testable without capturing stdout. */
export interface Io {
  out: (line?: string) => void;
}

export class CliError extends Error {
  override readonly name = "CliError";
}

const short = (hash: string) => hash.slice(0, 12);

// Every change an operator makes is audited in the same transaction as the change itself:
// both happen, or neither does.

export async function agentsCreate(
  store: Store,
  io: Io,
  id: string,
  name: string | undefined,
  actor: string,
) {
  const issued = await store.transaction(async (tx) => {
    const token = await tx.agents.create(id, name ?? id);
    await tx.audit.append({
      kind: "admin",
      action: "agent.create",
      actor,
      agentId: id,
      tokenPrefix: token.tokenPrefix,
    });
    return token;
  });
  io.out(`Created agent '${issued.agentId}'.`);
  io.out("");
  io.out("Bearer token (shown ONCE, store it securely):");
  io.out(`  ${issued.token}`);
}

export async function agentsToken(store: Store, io: Io, id: string, actor: string) {
  const issued = await store.transaction(async (tx) => {
    const token = await tx.agents.issueToken(id);
    await tx.audit.append({
      kind: "admin",
      action: "agent.token",
      actor,
      agentId: id,
      tokenPrefix: token.tokenPrefix,
    });
    return token;
  });
  io.out(`New token for '${id}' (shown ONCE):`);
  io.out(`  ${issued.token}`);
}

export async function agentsTokens(store: Store, io: Io, id: string) {
  if ((await store.agents.get(id)) === null) throw new CliError(`agent '${id}' not found`);
  for (const t of await store.agents.listTokens(id)) {
    const state = t.revokedAt === null ? "active" : `revoked ${t.revokedAt.toISOString()}`;
    io.out(`${t.tokenPrefix.padEnd(16)} created ${t.createdAt.toISOString()}  ${state}`);
  }
}

export async function agentsRevokeToken(
  store: Store,
  io: Io,
  id: string,
  prefix: string,
  actor: string,
) {
  await store.transaction(async (tx) => {
    const result = await tx.agents.revokeToken(id, prefix);
    if (result === "not_found") {
      throw new CliError(
        `no active token of '${id}' starts with '${prefix}' (see: seki agents tokens ${id})`,
      );
    }
    if (result === "ambiguous") {
      throw new CliError(
        `several active tokens of '${id}' share the prefix '${prefix}'; revoke the agent instead`,
      );
    }
    await tx.audit.append({
      kind: "admin",
      action: "agent.token_revoke",
      actor,
      agentId: id,
      tokenPrefix: prefix,
    });
  });
  io.out(`Revoked token ${prefix} of '${id}'. It stops working on its next request.`);
}

export async function agentsList(store: Store, io: Io) {
  const agents = await store.agents.list();
  if (agents.length === 0) {
    io.out("No agents. Create one with: seki agents create <id>");
    return;
  }
  for (const a of agents) {
    const state = a.revokedAt === null ? "active" : `revoked ${a.revokedAt.toISOString()}`;
    io.out(`${a.id.padEnd(24)} ${state.padEnd(34)} ${a.displayName}`);
  }
}

export async function agentsRevoke(store: Store, io: Io, id: string, actor: string) {
  await store.transaction(async (tx) => {
    if (!(await tx.agents.revoke(id))) throw new CliError(`agent '${id}' not found`);
    await tx.audit.append({ kind: "admin", action: "agent.revoke", actor, agentId: id });
  });
  io.out(`Revoked agent '${id}'. Its tokens stop working on their next request.`);
  io.out("Its open approval requests have expired.");
}

export async function operatorsCreate(
  store: Store,
  io: Io,
  id: string,
  name: string | undefined,
  actor: string,
) {
  const issued = await store.transaction(async (tx) => {
    const token = await tx.operators.create(id, name ?? id);
    await tx.audit.append({
      kind: "admin",
      action: "operator.create",
      actor,
      operatorId: id,
      tokenPrefix: token.tokenPrefix,
    });
    return token;
  });
  io.out(`Created operator '${issued.operatorId}'.`);
  io.out("");
  io.out("Dashboard sign-in token (shown ONCE, store it securely):");
  io.out(`  ${issued.token}`);
}

export async function operatorsList(store: Store, io: Io) {
  const operators = await store.operators.list();
  if (operators.length === 0) {
    io.out("No operators. Create one with: seki operators create <id>");
    return;
  }
  for (const o of operators) {
    const state = o.revokedAt === null ? "active" : `revoked ${o.revokedAt.toISOString()}`;
    io.out(`${o.id.padEnd(24)} ${o.tokenPrefix.padEnd(14)} ${state.padEnd(34)} ${o.displayName}`);
  }
}

export async function operatorsRevoke(store: Store, io: Io, id: string, actor: string) {
  await store.transaction(async (tx) => {
    if (!(await tx.operators.revoke(id))) throw new CliError(`operator '${id}' not found`);
    await tx.audit.append({ kind: "admin", action: "operator.revoke", actor, operatorId: id });
  });
  io.out(`Revoked operator '${id}'. Its token and dashboard sessions stop working at once.`);
}

export async function toolsList(store: Store, io: Io, status?: string) {
  if (status !== undefined && !["pending", "approved", "rejected"].includes(status)) {
    throw new CliError("--status must be pending, approved or rejected");
  }
  const rows = await store.tools.list(status === undefined ? {} : { status: status as ToolStatus });
  if (rows.length === 0) {
    io.out(status === undefined ? "No tools seen yet." : `No ${status} tool definitions.`);
    return;
  }
  for (const r of rows) {
    const flags = r.flags.length > 0 ? `  FLAGS: ${r.flags.join(", ")}` : "";
    io.out(`${r.toolName.padEnd(32)} ${short(r.definitionHash)}  ${r.status.padEnd(8)}${flags}`);
  }
}

export async function toolsShow(store: Store, io: Io, name: string) {
  const rows = await store.tools.list({ toolName: name });
  if (rows.length === 0) throw new CliError(`no definitions recorded for '${name}'`);
  for (const r of rows) printDefinition(io, r);
}

function printDefinition(io: Io, r: ToolDefinitionRecord) {
  io.out(`== ${r.toolName} @ ${short(r.definitionHash)} [${r.status}]`);
  io.out(`   first seen ${r.firstSeenAt.toISOString()}`);
  if (r.decidedAt !== null) {
    io.out(`   decided ${r.decidedAt.toISOString()} by ${r.decidedBy ?? "?"}`);
  }
  if (r.flags.length > 0) io.out(`   FLAGS: ${r.flags.join(", ")}  <- review the text carefully`);
  for (const line of JSON.stringify(r.definition, null, 2).split("\n")) io.out(`   ${line}`);
  io.out("");
}

/**
 * Approve or reject a pending definition. With several pending definitions for one tool the
 * reviewer must name the hash, so they cannot approve text they have not seen.
 */
export async function toolsDecide(
  store: Store,
  io: Io,
  decision: "approved" | "rejected",
  name: string,
  hashPrefix: string | undefined,
  decidedBy: string,
) {
  const pending = await store.tools.list({ toolName: name, status: "pending" });
  const matches =
    hashPrefix === undefined
      ? pending
      : pending.filter((p) => p.definitionHash.startsWith(hashPrefix));
  const [target, ...others] = matches;
  if (target === undefined) {
    throw new CliError(
      `no pending definition for '${name}'${hashPrefix ? ` matching ${hashPrefix}` : ""}`,
    );
  }
  if (others.length > 0) {
    throw new CliError(
      `'${name}' has ${matches.length} pending definitions; pass --hash with one of: ${matches
        .map((m) => short(m.definitionHash))
        .join(", ")}`,
    );
  }
  if (target.flags.length > 0) {
    io.out(`Warning: this definition was flagged: ${target.flags.join(", ")}`);
  }
  const record = await store.transaction(async (tx) => {
    const decided = await tx.tools.decide(name, target.definitionHash, decision, decidedBy);
    await tx.audit.append({
      kind: "admin",
      action: decision === "approved" ? "tool.approve" : "tool.reject",
      actor: decidedBy,
      tool: name,
      definitionHash: decided.definitionHash,
    });
    return decided;
  });
  io.out(
    `${decision === "approved" ? "Approved" : "Rejected"} ${name} @ ${short(record.definitionHash)}.`,
  );
  io.out("The gateway applies this within a few seconds.");
}

/** Withdraw approval from a tool. Calls to it are denied (tool_rejected) within seconds. */
export async function toolsRevoke(store: Store, io: Io, name: string, decidedBy: string) {
  const revoked = await store.transaction(async (tx) => {
    const records = await tx.tools.revoke(name, decidedBy);
    for (const r of records) {
      await tx.audit.append({
        kind: "admin",
        action: "tool.revoke",
        actor: decidedBy,
        tool: name,
        definitionHash: r.definitionHash,
      });
    }
    return records;
  });
  io.out(`Revoked ${name} @ ${revoked.map((r) => short(r.definitionHash)).join(", ")}.`);
  io.out("The gateway applies this within a few seconds.");
}

const APPROVAL_STATUSES = ["pending", "approved", "denied", "expired", "consumed"];

export async function approvalsList(store: Store, io: Io, status = "pending") {
  if (!APPROVAL_STATUSES.includes(status)) {
    throw new CliError(`--status must be one of ${APPROVAL_STATUSES.join(", ")}`);
  }
  const rows = await store.approvals.list({ status: status as ApprovalStatus });
  if (rows.length === 0) {
    io.out(`No ${status} approvals.`);
    return;
  }
  for (const a of rows) {
    io.out(
      `${a.id.slice(0, 8)}  ${a.createdAt.toISOString()}  ${a.agentId.padEnd(16)} ${a.tool.padEnd(24)} ${a.ruleId}`,
    );
  }
}

/** Resolve an id or a unique prefix of one, so approvers can type the short form. */
async function resolveApproval(store: Store, idOrPrefix: string): Promise<Approval> {
  const matches = await store.approvals.findByPrefix(idOrPrefix.toLowerCase());
  const [only, ...more] = matches;
  if (only === undefined) throw new CliError(`no approval matching '${idOrPrefix}'`);
  if (more.length > 0) {
    throw new CliError(`'${idOrPrefix}' matches ${matches.length} approvals; type more of the id`);
  }
  return only;
}

/** Everything the approver needs to judge the call: exact arguments, rule and session state. */
export async function approvalsShow(store: Store, io: Io, idOrPrefix: string) {
  const a = await resolveApproval(store, idOrPrefix);
  io.out(`Approval ${a.id} [${a.status}]`);
  io.out(`  agent      ${a.agentId}`);
  io.out(`  session    ${a.sessionId}`);
  io.out(`  tool       ${a.tool}`);
  io.out(`  rule       ${a.ruleId} (policy ${a.policyVersion})`);
  io.out(`  why        ${a.reason}`);
  io.out(`  asked      ${a.createdAt.toISOString()}, expires ${a.expiresAt.toISOString()}`);
  if (a.decidedAt !== null) {
    io.out(
      `  decided    ${a.decidedAt.toISOString()} by ${a.decidedBy ?? "?"}${a.decisionNote ? ` (${a.decisionNote})` : ""}`,
    );
  }
  io.out("  arguments (exactly as the agent sent them):");
  for (const line of JSON.stringify(a.args, null, 2).split("\n")) io.out(`    ${line}`);
  io.out("  session so far:");
  for (const line of JSON.stringify(a.sessionSummary, null, 2).split("\n")) io.out(`    ${line}`);
}

export async function approvalsDecide(
  store: Store,
  io: Io,
  decision: "approved" | "denied",
  idOrPrefix: string,
  decidedBy: string,
  note?: string,
) {
  const a = await resolveApproval(store, idOrPrefix);
  const done = await store.transaction(async (tx) => {
    const decided = await tx.approvals.decide(a.id, decision, decidedBy, note);
    await tx.audit.append({
      kind: "approval",
      action: decision,
      actor: decidedBy,
      approvalId: decided.id,
      sessionId: decided.sessionId,
      agentId: decided.agentId,
      tool: decided.tool,
      ...(note === undefined ? {} : { note }),
    });
    return decided;
  });
  io.out(
    `${decision === "approved" ? "Approved" : "Denied"} ${done.tool} for ${done.agentId} (${done.id.slice(0, 8)}).`,
  );
  io.out(
    decision === "approved"
      ? "It runs once: when the held call resumes, or on the agent's next identical retry."
      : "The agent's identical retries are refused until the request expires.",
  );
}

export async function sessionsList(store: Store, io: Io, agentId?: string) {
  const sessions = await store.sessions.list(agentId === undefined ? {} : { agentId });
  if (sessions.length === 0) {
    io.out("No sessions.");
    return;
  }
  for (const s of sessions) {
    const state = s.revokedAt !== null ? "revoked" : s.closedAt !== null ? "closed" : "open";
    io.out(`${s.id}  ${s.agentId.padEnd(24)} ${s.createdAt.toISOString()}  ${state}`);
  }
}

export async function sessionsRevoke(store: Store, io: Io, id: string, actor: string) {
  await store.transaction(async (tx) => {
    if (!(await tx.sessions.revoke(id))) throw new CliError(`session '${id}' not found`);
    await tx.audit.append({ kind: "admin", action: "session.revoke", actor, sessionId: id });
  });
  io.out(`Revoked session ${id}. The gateway cuts it off on its next request.`);
  io.out("Its open approval requests have expired.");
}

export async function auditVerify(store: Store, io: Io) {
  const check = await store.audit.verify();
  if (!check.ok) {
    throw new CliError(
      `audit chain BROKEN at seq ${check.seq}: ${check.reason} (${check.count} events verified before it)`,
    );
  }
  io.out(`Audit chain intact: ${check.count} events.`);
  io.out(`Head hash: ${check.head}`);
  io.out("Keep this hash outside the database: the chain alone cannot show that the newest");
  io.out("events were deleted (ADR 0015).");
}

/**
 * JSON Lines, one event per line. `event` is the stored body byte for byte, so the export
 * can be verified offline: hash = sha256(prevHash + canonical JSON of event).
 */
export async function auditExport(store: Store, io: Io, sessionId?: string) {
  for await (const e of store.audit.events(sessionId === undefined ? {} : { sessionId })) {
    io.out(`{"seq":${e.seq},"prevHash":"${e.prevHash}","hash":"${e.hash}","event":${e.body}}`);
  }
}

interface DecisionBody {
  kind: string;
  callId: string;
  tool: string;
  effect: string;
  ruleId?: string;
  input?: EvalInput;
  masked?: number;
}

/**
 * Counterfactual: what would this policy have decided for each call of a recorded session?
 * Each decision record holds the exact input the policy saw, session state included, so no
 * state has to be rebuilt.
 */
export async function replay(store: Store, io: Io, sessionId: string, policy: CompiledPolicy) {
  let replayed = 0;
  let changed = 0;
  let skipped = 0;
  let masked = false;
  for await (const e of store.audit.events({ sessionId })) {
    const body = JSON.parse(e.body) as DecisionBody;
    if (body.kind !== "decision") continue;
    if (body.input === undefined) {
      skipped += 1; // stopped by the registry or argument checks, before any policy ran
      continue;
    }
    const next = evaluate(policy, body.input);
    const differs = next.effect !== body.effect || next.ruleId !== body.ruleId;
    replayed += 1;
    if (differs) changed += 1;
    if (body.masked) masked = true;
    const marks = [differs ? "CHANGED" : "", body.masked ? "masked-args" : ""].filter(Boolean);
    io.out(
      `${body.callId.slice(0, 8)}  ${body.tool.padEnd(24)} ${`${body.effect} (${body.ruleId ?? "-"})`.padEnd(40)} -> ${`${next.effect} (${next.ruleId})`.padEnd(40)} ${marks.join(" ")}`.trimEnd(),
    );
  }
  if (replayed === 0 && skipped === 0)
    throw new CliError(`no decisions recorded for session ${sessionId}`);
  io.out("");
  io.out(
    `${replayed} decisions replayed against policy ${policy.version}: ${changed} would change.`,
  );
  if (skipped > 0) io.out(`${skipped} calls were stopped before the policy ran; not replayed.`);
  if (masked) {
    io.out(
      "masked-args: secrets in the arguments were masked in the log; rules on them may differ.",
    );
  }
}
