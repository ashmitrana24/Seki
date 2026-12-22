import type { Approval, Store, ToolDefinitionRecord } from "@seki/store";

/**
 * The operator actions that both the CLI and the admin API offer. Each runs the change and
 * its audit record in one transaction: both happen, or neither does. They return data and
 * never print, so each caller presents the result its own way.
 */

/** A request the operator can fix: nothing matched, or more than one thing did. */
export class AdminError extends Error {
  override readonly name = "AdminError";
  constructor(
    readonly code: "not_found" | "ambiguous",
    message: string,
  ) {
    super(message);
  }
}

const short = (hash: string) => hash.slice(0, 12);

/** Resolve an id or a unique prefix of one, so approvers can type the short form. */
export async function findApproval(store: Store, idOrPrefix: string): Promise<Approval> {
  const matches = await store.approvals.findByPrefix(idOrPrefix.toLowerCase());
  const [only, ...more] = matches;
  if (only === undefined) throw new AdminError("not_found", `no approval matching '${idOrPrefix}'`);
  if (more.length > 0) {
    throw new AdminError(
      "ambiguous",
      `'${idOrPrefix}' matches ${matches.length} approvals; type more of the id`,
    );
  }
  return only;
}

export async function decideApproval(
  store: Store,
  input: { idOrPrefix: string; decision: "approved" | "denied"; note?: string | undefined },
  actor: string,
): Promise<Approval> {
  const { decision, note } = input;
  const a = await findApproval(store, input.idOrPrefix);
  return store.transaction(async (tx) => {
    const decided = await tx.approvals.decide(a.id, decision, actor, note);
    await tx.audit.append({
      kind: "approval",
      action: decision,
      actor,
      approvalId: decided.id,
      sessionId: decided.sessionId,
      agentId: decided.agentId,
      tool: decided.tool,
      ...(note === undefined ? {} : { note }),
    });
    return decided;
  });
}

/** Kill switch for one session: cut off on its next request, its open approvals expire. */
export async function revokeSession(store: Store, id: string, actor: string): Promise<void> {
  await store.transaction(async (tx) => {
    if (!(await tx.sessions.revoke(id))) {
      throw new AdminError("not_found", `session '${id}' not found`);
    }
    await tx.audit.append({ kind: "admin", action: "session.revoke", actor, sessionId: id });
  });
}

/** Kill switch for an agent: every token stops working, its open approvals expire. */
export async function revokeAgent(store: Store, id: string, actor: string): Promise<void> {
  await store.transaction(async (tx) => {
    if (!(await tx.agents.revoke(id))) throw new AdminError("not_found", `agent '${id}' not found`);
    await tx.audit.append({ kind: "admin", action: "agent.revoke", actor, agentId: id });
  });
}

/**
 * Approve or reject a pending definition. With several pending definitions for one tool the
 * reviewer must name the hash, so they cannot approve text they have not seen.
 */
export async function decideTool(
  store: Store,
  input: { name: string; decision: "approved" | "rejected"; hashPrefix?: string | undefined },
  actor: string,
): Promise<ToolDefinitionRecord> {
  const { name, decision, hashPrefix } = input;
  const pending = await store.tools.list({ toolName: name, status: "pending" });
  const matches =
    hashPrefix === undefined
      ? pending
      : pending.filter((p) => p.definitionHash.startsWith(hashPrefix));
  const [target, ...others] = matches;
  if (target === undefined) {
    throw new AdminError(
      "not_found",
      `no pending definition for '${name}'${hashPrefix ? ` matching ${hashPrefix}` : ""}`,
    );
  }
  if (others.length > 0) {
    throw new AdminError(
      "ambiguous",
      `'${name}' has ${matches.length} pending definitions; name one by its hash prefix: ${matches
        .map((m) => short(m.definitionHash))
        .join(", ")}`,
    );
  }
  return store.transaction(async (tx) => {
    const decided = await tx.tools.decide(name, target.definitionHash, decision, actor);
    await tx.audit.append({
      kind: "admin",
      action: decision === "approved" ? "tool.approve" : "tool.reject",
      actor,
      tool: name,
      definitionHash: decided.definitionHash,
    });
    return decided;
  });
}

/** Withdraw approval from a tool. Calls to it are denied (tool_rejected) within seconds. */
export async function revokeTool(
  store: Store,
  name: string,
  actor: string,
): Promise<ToolDefinitionRecord[]> {
  return store.transaction(async (tx) => {
    const records = await tx.tools.revoke(name, actor);
    for (const r of records) {
      await tx.audit.append({
        kind: "admin",
        action: "tool.revoke",
        actor,
        tool: name,
        definitionHash: r.definitionHash,
      });
    }
    return records;
  });
}
