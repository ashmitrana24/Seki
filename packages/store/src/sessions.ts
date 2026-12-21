import type { Queryable } from "./db.js";

export interface SessionRecord {
  id: string;
  agentId: string;
  createdAt: Date;
  closedAt: Date | null;
  revokedAt: Date | null;
}

export class SessionStore {
  constructor(private readonly db: Queryable) {}

  async create(id: string, agentId: string, clientInfo: unknown): Promise<void> {
    await this.db.query("INSERT INTO sessions (id, agent_id, client_info) VALUES ($1, $2, $3)", [
      id,
      agentId,
      clientInfo === undefined ? null : JSON.stringify(clientInfo),
    ]);
  }

  async close(id: string): Promise<void> {
    await this.db.query(
      "UPDATE sessions SET closed_at = COALESCE(closed_at, now()) WHERE id = $1",
      [id],
    );
  }

  async get(id: string): Promise<SessionRecord | null> {
    const result = await this.db.query<Row>(`SELECT ${COLUMNS} FROM sessions WHERE id = $1`, [id]);
    const row = result.rows[0];
    return row === undefined ? null : toRecord(row);
  }

  /** Most recent first. */
  async list(filter: { agentId?: string } = {}): Promise<SessionRecord[]> {
    const result = await this.db.query<Row>(
      `SELECT ${COLUMNS} FROM sessions WHERE ($1::text IS NULL OR agent_id = $1)
        ORDER BY created_at DESC LIMIT 200`,
      [filter.agentId ?? null],
    );
    return result.rows.map(toRecord);
  }

  /** Checked on every request of a live session. An unknown session counts as revoked. */
  async isRevoked(id: string): Promise<boolean> {
    const result = await this.db.query<{ revoked: boolean }>(
      "SELECT revoked_at IS NOT NULL AS revoked FROM sessions WHERE id = $1",
      [id],
    );
    return result.rows[0]?.revoked ?? true;
  }

  /**
   * Kill switch for one session (FR10): the gateway cuts it off on its next request, and
   * its open approvals expire. Idempotent. False if there is no such session.
   */
  async revoke(id: string): Promise<boolean> {
    if (!UUID.test(id)) return false;
    const result = await this.db.query<{ found: boolean }>(
      `WITH session AS (
         UPDATE sessions SET revoked_at = COALESCE(revoked_at, now()) WHERE id = $1 RETURNING id
       ), expired AS (
         UPDATE approvals SET status = 'expired'
          WHERE session_id IN (SELECT id FROM session) AND status IN ('pending', 'approved')
       )
       SELECT EXISTS (SELECT 1 FROM session) AS found`,
      [id],
    );
    return result.rows[0]?.found === true;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COLUMNS = "id, agent_id, created_at, closed_at, revoked_at";

interface Row {
  id: string;
  agent_id: string;
  created_at: Date;
  closed_at: Date | null;
  revoked_at: Date | null;
}

function toRecord(row: Row): SessionRecord {
  return {
    id: row.id,
    agentId: row.agent_id,
    createdAt: row.created_at,
    closedAt: row.closed_at,
    revokedAt: row.revoked_at,
  };
}
