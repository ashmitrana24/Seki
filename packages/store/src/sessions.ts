import type { Pool } from "./db.js";

export interface SessionRecord {
  id: string;
  agentId: string;
  createdAt: Date;
  closedAt: Date | null;
  revokedAt: Date | null;
}

export class SessionStore {
  constructor(private readonly pool: Pool) {}

  async create(id: string, agentId: string, clientInfo: unknown): Promise<void> {
    await this.pool.query("INSERT INTO sessions (id, agent_id, client_info) VALUES ($1, $2, $3)", [
      id,
      agentId,
      clientInfo === undefined ? null : JSON.stringify(clientInfo),
    ]);
  }

  async close(id: string): Promise<void> {
    await this.pool.query(
      "UPDATE sessions SET closed_at = COALESCE(closed_at, now()) WHERE id = $1",
      [id],
    );
  }

  async get(id: string): Promise<SessionRecord | null> {
    const result = await this.pool.query<{
      id: string;
      agent_id: string;
      created_at: Date;
      closed_at: Date | null;
      revoked_at: Date | null;
    }>("SELECT id, agent_id, created_at, closed_at, revoked_at FROM sessions WHERE id = $1", [id]);
    const row = result.rows[0];
    return row === undefined
      ? null
      : {
          id: row.id,
          agentId: row.agent_id,
          createdAt: row.created_at,
          closedAt: row.closed_at,
          revokedAt: row.revoked_at,
        };
  }
}
