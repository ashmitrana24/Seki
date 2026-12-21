import { randomBytes } from "node:crypto";
import { sha256Hex } from "@aaf/shared";
import type { Pool } from "./db.js";

export const AGENT_ID = /^[a-z][a-z0-9-]{0,62}$/;
const TOKEN_PREFIX = "aaf_";

export interface Agent {
  id: string;
  displayName: string;
  createdAt: Date;
  revokedAt: Date | null;
}

export interface IssuedToken {
  agentId: string;
  /** The plaintext bearer token. Shown once; only its hash is stored. */
  token: string;
  tokenPrefix: string;
}

export class AgentStoreError extends Error {
  override readonly name = "AgentStoreError";
}

/** 32 random bytes -> 43 base64url chars. Not guessable, safe in headers. */
function generateToken(): string {
  return `${TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
}

export function hashToken(token: string): string {
  return sha256Hex(token);
}

export class AgentStore {
  constructor(private readonly pool: Pool) {}

  /** Create an agent and issue its first token. */
  async create(id: string, displayName: string): Promise<IssuedToken> {
    if (!AGENT_ID.test(id)) {
      throw new AgentStoreError(
        `invalid agent id '${id}': use lowercase letters, digits and '-', starting with a letter`,
      );
    }
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const inserted = await client.query(
        "INSERT INTO agents (id, display_name) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING",
        [id, displayName],
      );
      if (inserted.rowCount === 0) throw new AgentStoreError(`agent '${id}' already exists`);
      const issued = await this.insertToken(client, id);
      await client.query("COMMIT");
      return issued;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  /** Issue an additional token (rotation: issue new, then revoke old). */
  async issueToken(agentId: string): Promise<IssuedToken> {
    const agent = await this.get(agentId);
    if (agent === null) throw new AgentStoreError(`agent '${agentId}' not found`);
    if (agent.revokedAt !== null) throw new AgentStoreError(`agent '${agentId}' is revoked`);
    return this.insertToken(this.pool, agentId);
  }

  private async insertToken(db: Pick<Pool, "query">, agentId: string): Promise<IssuedToken> {
    const token = generateToken();
    const tokenPrefix = token.slice(0, 10);
    await db.query(
      "INSERT INTO agent_tokens (token_hash, agent_id, token_prefix) VALUES ($1, $2, $3)",
      [hashToken(token), agentId, tokenPrefix],
    );
    return { agentId, token, tokenPrefix };
  }

  /**
   * Resolve a bearer token to an agent id. Returns null for unknown, malformed or revoked
   * tokens and for revoked agents; the caller does not learn which. Lookup is by hash, so
   * no comparison on the secret itself happens in application code.
   */
  async authenticate(token: string): Promise<string | null> {
    if (!token.startsWith(TOKEN_PREFIX) || token.length > 200) return null;
    const result = await this.pool.query<{ agent_id: string }>(
      `SELECT t.agent_id
         FROM agent_tokens t
         JOIN agents a ON a.id = t.agent_id
        WHERE t.token_hash = $1 AND t.revoked_at IS NULL AND a.revoked_at IS NULL`,
      [hashToken(token)],
    );
    return result.rows[0]?.agent_id ?? null;
  }

  async get(id: string): Promise<Agent | null> {
    const result = await this.pool.query<AgentRow>(
      "SELECT id, display_name, created_at, revoked_at FROM agents WHERE id = $1",
      [id],
    );
    const row = result.rows[0];
    return row === undefined ? null : toAgent(row);
  }

  async list(): Promise<Agent[]> {
    const result = await this.pool.query<AgentRow>(
      "SELECT id, display_name, created_at, revoked_at FROM agents ORDER BY id",
    );
    return result.rows.map(toAgent);
  }

  /** True if the agent exists and is not revoked (re-checked before running an approved call). */
  async isActive(id: string): Promise<boolean> {
    const result = await this.pool.query(
      "SELECT 1 FROM agents WHERE id = $1 AND revoked_at IS NULL",
      [id],
    );
    return result.rowCount === 1;
  }

  /** Revoke an agent: all its tokens stop working on the next request. Idempotent. */
  async revoke(id: string): Promise<boolean> {
    const result = await this.pool.query(
      "UPDATE agents SET revoked_at = COALESCE(revoked_at, now()) WHERE id = $1",
      [id],
    );
    return result.rowCount === 1;
  }
}

interface AgentRow {
  id: string;
  display_name: string;
  created_at: Date;
  revoked_at: Date | null;
}

function toAgent(row: AgentRow): Agent {
  return {
    id: row.id,
    displayName: row.display_name,
    createdAt: row.created_at,
    revokedAt: row.revoked_at,
  };
}
