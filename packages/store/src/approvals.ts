import { maskSecrets } from "@seki/shared";
import type { Queryable } from "./db.js";

export type ApprovalStatus = "pending" | "approved" | "denied" | "expired" | "consumed";

export interface Approval {
  id: string;
  sessionId: string;
  agentId: string;
  tool: string;
  args: unknown;
  bindingHash: string;
  ruleId: string;
  reason: string;
  policyVersion: string;
  sessionSummary: unknown;
  status: ApprovalStatus;
  createdAt: Date;
  expiresAt: Date;
  decidedAt: Date | null;
  decidedBy: string | null;
  decisionNote: string | null;
  consumedAt: Date | null;
}

export interface ApprovalRequest {
  sessionId: string;
  agentId: string;
  tool: string;
  args: unknown;
  bindingHash: string;
  ruleId: string;
  reason: string;
  policyVersion: string;
  sessionSummary: unknown;
  ttlSeconds: number;
  /** Cap on open requests in the session; a new request past it throws ApprovalLimitError. */
  maxPendingPerSession?: number;
}

/** The session already has as many open requests as it may. */
export class ApprovalLimitError extends Error {
  override readonly name = "ApprovalLimitError";
}

export class ApprovalStoreError extends Error {
  override readonly name = "ApprovalStoreError";
}

const COLUMNS = `id, session_id, agent_id, tool, args, binding_hash, rule_id, reason, policy_version,
  session_summary, status, created_at, expires_at, decided_at, decided_by, decision_note, consumed_at`;

interface Row {
  id: string;
  session_id: string;
  agent_id: string;
  tool: string;
  args: unknown;
  binding_hash: string;
  rule_id: string;
  reason: string;
  policy_version: string;
  session_summary: unknown;
  status: ApprovalStatus;
  created_at: Date;
  expires_at: Date;
  decided_at: Date | null;
  decided_by: string | null;
  decision_note: string | null;
  consumed_at: Date | null;
}

export class ApprovalStore {
  constructor(private readonly db: Queryable) {}

  /**
   * The approval governing this exact call. In order:
   * 1. expire anything for this call past its deadline;
   * 2. reuse the live one (pending, approved-but-unused, or a still-valid denial), so an
   *    identical retry neither asks the human twice nor escapes a denial;
   * 3. otherwise open a new pending request. Concurrent identical calls race on the partial
   *    unique index; the loser reads the winner's row.
   */
  async openOrAttach(req: ApprovalRequest): Promise<Approval> {
    await this.db.query(
      `UPDATE approvals SET status = 'expired'
        WHERE binding_hash = $1 AND status IN ('pending', 'approved', 'denied') AND expires_at <= now()`,
      [req.bindingHash],
    );
    const live = await this.liveFor(req.bindingHash);
    if (live) return live;

    // Only new requests are capped; an identical retry above attaches to its own. Concurrent
    // calls can overshoot by a few, which is fine for a flood guard.
    if (req.maxPendingPerSession !== undefined) {
      const open = await this.db.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM approvals
          WHERE session_id = $1 AND status = 'pending' AND expires_at > now()`,
        [req.sessionId],
      );
      if ((open.rows[0]?.n ?? 0) >= req.maxPendingPerSession) {
        throw new ApprovalLimitError(
          `this session already has ${req.maxPendingPerSession} calls waiting for a human`,
        );
      }
    }

    await this.db.query(
      `INSERT INTO approvals (session_id, agent_id, tool, args, binding_hash, rule_id, reason,
                              policy_version, session_summary, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now() + make_interval(secs => $10))
       ON CONFLICT (binding_hash) WHERE status = 'pending' DO NOTHING`,
      [
        req.sessionId,
        req.agentId,
        req.tool,
        // What a human reviews: masked like the audit log, so a secret pasted into a held
        // call is not kept in plaintext. The binding hash covers the raw arguments.
        JSON.stringify(maskSecrets(req.args).value),
        req.bindingHash,
        req.ruleId,
        req.reason,
        req.policyVersion,
        JSON.stringify(req.sessionSummary),
        req.ttlSeconds,
      ],
    );
    const created = await this.liveFor(req.bindingHash);
    if (!created) throw new ApprovalStoreError("approval request could not be recorded");
    return created;
  }

  private async liveFor(bindingHash: string): Promise<Approval | null> {
    const result = await this.db.query<Row>(
      `SELECT ${COLUMNS} FROM approvals
        WHERE binding_hash = $1 AND status IN ('pending', 'approved', 'denied') AND expires_at > now()
        ORDER BY created_at DESC LIMIT 1`,
      [bindingHash],
    );
    const row = result.rows[0];
    return row ? toApproval(row) : null;
  }

  async get(id: string): Promise<Approval | null> {
    const result = await this.db.query<Row>(`SELECT ${COLUMNS} FROM approvals WHERE id = $1`, [id]);
    const row = result.rows[0];
    return row ? toApproval(row) : null;
  }

  /** Approvals whose id starts with the prefix (for the CLI). */
  async findByPrefix(prefix: string): Promise<Approval[]> {
    if (!/^[0-9a-f-]{1,36}$/.test(prefix)) return [];
    const result = await this.db.query<Row>(
      `SELECT ${COLUMNS} FROM approvals WHERE id::text LIKE $1 ORDER BY created_at LIMIT 10`,
      [`${prefix}%`],
    );
    return result.rows.map(toApproval);
  }

  async list(filter: { status?: ApprovalStatus } = {}): Promise<Approval[]> {
    const result = await this.db.query<Row>(
      `SELECT ${COLUMNS} FROM approvals WHERE ($1::text IS NULL OR status = $1)
        ORDER BY created_at DESC LIMIT 200`,
      [filter.status ?? null],
    );
    return result.rows.map(toApproval);
  }

  /** Requests still waiting for a human (pending and not past their deadline). */
  async countPending(): Promise<number> {
    const result = await this.db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM approvals WHERE status = 'pending' AND expires_at > now()`,
    );
    return result.rows[0]?.n ?? 0;
  }

  /** Open requests operators have not been told about yet, oldest first. */
  async unannounced(limit: number): Promise<Approval[]> {
    const result = await this.db.query<Row>(
      `SELECT ${COLUMNS} FROM approvals
        WHERE status = 'pending' AND expires_at > now() AND notified_at IS NULL
        ORDER BY created_at LIMIT $1`,
      [limit],
    );
    return result.rows.map(toApproval);
  }

  async markAnnounced(ids: readonly string[]): Promise<void> {
    await this.db.query("UPDATE approvals SET notified_at = now() WHERE id = ANY($1::uuid[])", [
      ids,
    ]);
  }

  /** A human decides. Only a pending, unexpired request can be decided. */
  async decide(
    id: string,
    decision: "approved" | "denied",
    decidedBy: string,
    note?: string,
  ): Promise<Approval> {
    const result = await this.db.query<Row>(
      `UPDATE approvals
          SET status = $2, decided_at = now(), decided_by = $3, decision_note = $4
        WHERE id = $1 AND status = 'pending' AND expires_at > now()
        RETURNING ${COLUMNS}`,
      [id, decision, decidedBy, note ?? null],
    );
    const row = result.rows[0];
    if (!row) throw new ApprovalStoreError(`approval ${id} is not pending (or has expired)`);
    return toApproval(row);
  }

  /**
   * Use an approval. Atomic and single-use: of any number of concurrent identical calls,
   * exactly one gets `true`.
   */
  async consume(id: string): Promise<boolean> {
    const result = await this.db.query(
      `UPDATE approvals SET status = 'consumed', consumed_at = now()
        WHERE id = $1 AND status = 'approved' AND expires_at > now()`,
      [id],
    );
    return result.rowCount === 1;
  }
}

function toApproval(r: Row): Approval {
  return {
    id: r.id,
    sessionId: r.session_id,
    agentId: r.agent_id,
    tool: r.tool,
    args: r.args,
    bindingHash: r.binding_hash,
    ruleId: r.rule_id,
    reason: r.reason,
    policyVersion: r.policy_version,
    sessionSummary: r.session_summary,
    status: r.status,
    createdAt: r.created_at,
    expiresAt: r.expires_at,
    decidedAt: r.decided_at,
    decidedBy: r.decided_by,
    decisionNote: r.decision_note,
    consumedAt: r.consumed_at,
  };
}
