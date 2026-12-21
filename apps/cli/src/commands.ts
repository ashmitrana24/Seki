import type { Approval, ApprovalStatus, Store, ToolDefinitionRecord, ToolStatus } from "@aaf/store";

/** Output sink, injectable so commands are testable without capturing stdout. */
export interface Io {
  out: (line?: string) => void;
}

export class CliError extends Error {
  override readonly name = "CliError";
}

const short = (hash: string) => hash.slice(0, 12);

export async function agentsCreate(store: Store, io: Io, id: string, name?: string) {
  const issued = await store.agents.create(id, name ?? id);
  io.out(`Created agent '${issued.agentId}'.`);
  io.out("");
  io.out("Bearer token (shown ONCE, store it securely):");
  io.out(`  ${issued.token}`);
}

export async function agentsToken(store: Store, io: Io, id: string) {
  const issued = await store.agents.issueToken(id);
  io.out(`New token for '${id}' (shown ONCE):`);
  io.out(`  ${issued.token}`);
}

export async function agentsList(store: Store, io: Io) {
  const agents = await store.agents.list();
  if (agents.length === 0) {
    io.out("No agents. Create one with: aaf agents create <id>");
    return;
  }
  for (const a of agents) {
    const state = a.revokedAt === null ? "active" : `revoked ${a.revokedAt.toISOString()}`;
    io.out(`${a.id.padEnd(24)} ${state.padEnd(34)} ${a.displayName}`);
  }
}

export async function agentsRevoke(store: Store, io: Io, id: string) {
  if (!(await store.agents.revoke(id))) throw new CliError(`agent '${id}' not found`);
  io.out(`Revoked agent '${id}'. Its tokens stop working on their next request.`);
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
  const record = await store.tools.decide(name, target.definitionHash, decision, decidedBy);
  io.out(
    `${decision === "approved" ? "Approved" : "Rejected"} ${name} @ ${short(record.definitionHash)}.`,
  );
  io.out("The gateway applies this on the agent's next tools/list.");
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
  const done = await store.approvals.decide(a.id, decision, decidedBy, note);
  io.out(
    `${decision === "approved" ? "Approved" : "Denied"} ${done.tool} for ${done.agentId} (${done.id.slice(0, 8)}).`,
  );
  io.out(
    decision === "approved"
      ? "It runs once: when the held call resumes, or on the agent's next identical retry."
      : "The agent's identical retries are refused until the request expires.",
  );
}
