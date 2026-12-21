import type { Store, ToolDefinitionRecord, ToolStatus } from "@aaf/store";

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
