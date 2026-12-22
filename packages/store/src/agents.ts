import { randomBytes } from "node:crypto";
import { sha256Hex } from "@seki/shared";
import type { Queryable } from "./db.js";

export const AGENT_ID = /^[a-z][a-z0-9-]{0,62}$/;
const TOKEN_PREFIX = "seki_";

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

/** A token as operators see it: never the secret, only its first characters. */
export interface TokenInfo {
  tokenPrefix: string;
  createdAt: Date;
  revokedAt: Date | null;
}

export type RevokeTokenResult = "revoked" | "not_found" | "ambiguous";

export class AgentStoreError extends Error {
  override readonly name = "AgentStoreError";
}

/** 32 random bytes -> 43 base64url chars. Not guessable, safe in headers. */
function newToken(agentId: string): IssuedToken {
  const token = `${TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  return { agentId, token, tokenPrefix: token.slice(0, 10) };
}

export function hashToken(token: string): string {
  return sha256Hex(token);
}

export class AgentStore {
  constructor(private readonly db: Queryable) {}

  /** Create an agent and issue its first token. */
  async create(id: string, displayName: string): Promise<IssuedToken> {
    if (!AGENT_ID.test(id)) {
      throw new AgentStoreError(
        `invalid agent id '${id}': use lowercase letters, digits and '-', starting with a letter`,
      );
    }
    // One statement, so it is atomic on its own and also composes inside a transaction.
    const token = newToken(id);
    const inserted = await this.db.query(
      `WITH agent AS (
         INSERT INTO agents (id, display_name) VALUES ($1, $2)
         ON CONFLICT (id) DO NOTHING RETURNING id
       )
       INSERT INTO agent_tokens (token_hash, agent_id, token_prefix)
       SELECT $3, id, $4 FROM agent`,
      [id, displayName, hashToken(token.token), token.tokenPrefix],
    );
    if (inserted.rowCount === 0) throw new AgentStoreError(`agent '${id}' already exists`);
    return token;
  }

  /** Issue an additional token (rotation: issue new, then `revokeToken` the old one). */
  async issueToken(agentId: string): Promise<IssuedToken> {
    const agent = await this.get(agentId);
    if (agent === null) throw new AgentStoreError(`agent '${agentId}' not found`);
    if (agent.revokedAt !== null) throw new AgentStoreError(`agent '${agentId}' is revoked`);
    return this.insertToken(agentId);
  }

  private async insertToken(agentId: string): Promise<IssuedToken> {
    const issued = newToken(agentId);
    await this.db.query(
      "INSERT INTO agent_tokens (token_hash, agent_id, token_prefix) VALUES ($1, $2, $3)",
      [hashToken(issued.token), agentId, issued.tokenPrefix],
    );
    return issued;
  }

  /**
   * Resolve a bearer token to an agent id. Returns null for unknown, malformed or revoked
   * tokens and for revoked agents; the caller does not learn which. Lookup is by hash, so
   * no comparison on the secret itself happens in application code.
   */
  async authenticate(token: string): Promise<string | null> {
    if (!token.startsWith(TOKEN_PREFIX) || token.length > 200) return null;
    const result = await this.db.query<{ agent_id: string }>(
      `SELECT t.agent_id
         FROM agent_tokens t
         JOIN agents a ON a.id = t.agent_id
        WHERE t.token_hash = $1 AND t.revoked_at IS NULL AND a.revoked_at IS NULL`,
      [hashToken(token)],
    );
    return result.rows[0]?.agent_id ?? null;
  }

  async get(id: string): Promise<Agent | null> {
    const result = await this.db.query<AgentRow>(
      "SELECT id, display_name, created_at, revoked_at FROM agents WHERE id = $1",
      [id],
    );
    const row = result.rows[0];
    return row === undefined ? null : toAgent(row);
  }

  async list(): Promise<Agent[]> {
    const result = await this.db.query<AgentRow>(
      "SELECT id, display_name, created_at, revoked_at FROM agents ORDER BY id",
    );
    return result.rows.map(toAgent);
  }

  /** An agent's tokens, oldest first. */
  async listTokens(agentId: string): Promise<TokenInfo[]> {
    const result = await this.db.query<{
      token_prefix: string;
      created_at: Date;
      revoked_at: Date | null;
    }>(
      `SELECT token_prefix, created_at, revoked_at FROM agent_tokens
        WHERE agent_id = $1 ORDER BY created_at, token_hash`,
      [agentId],
    );
    return result.rows.map((r) => ({
      tokenPrefix: r.token_prefix,
      createdAt: r.created_at,
      revokedAt: r.revoked_at,
    }));
  }

  /**
   * Revoke one active token of an agent, named by its prefix; it stops working on its next
   * request. Prefixes are not unique, so if several active tokens share it, nothing is
   * revoked ("ambiguous"): rotate by revoking the whole agent instead.
   */
  async revokeToken(agentId: string, tokenPrefix: string): Promise<RevokeTokenResult> {
    const result = await this.db.query<{ matched: number }>(
      `WITH matches AS (
         SELECT token_hash FROM agent_tokens
          WHERE agent_id = $1 AND token_prefix = $2 AND revoked_at IS NULL
          FOR UPDATE
       ), revoked AS (
         UPDATE agent_tokens SET revoked_at = now()
          WHERE token_hash IN (SELECT token_hash FROM matches)
            AND (SELECT count(*) FROM matches) = 1
       )
       SELECT count(*)::int AS matched FROM matches`,
      [agentId, tokenPrefix],
    );
    const matched = result.rows[0]?.matched ?? 0;
    return matched === 0 ? "not_found" : matched === 1 ? "revoked" : "ambiguous";
  }

  /** True if the agent exists and is not revoked (re-checked before running an approved call). */
  async isActive(id: string): Promise<boolean> {
    const result = await this.db.query(
      "SELECT 1 FROM agents WHERE id = $1 AND revoked_at IS NULL",
      [id],
    );
    return result.rowCount === 1;
  }

  /**
   * Revoke an agent: all its tokens stop working on the next request, and its open
   * approvals (pending, or approved but unused) expire. Idempotent.
   */
  async revoke(id: string): Promise<boolean> {
    const result = await this.db.query<{ found: boolean }>(
      `WITH agent AS (
         UPDATE agents SET revoked_at = COALESCE(revoked_at, now()) WHERE id = $1 RETURNING id
       ), expired AS (
         UPDATE approvals SET status = 'expired'
          WHERE agent_id IN (SELECT id FROM agent) AND status IN ('pending', 'approved')
       )
       SELECT EXISTS (SELECT 1 FROM agent) AS found`,
      [id],
    );
    return result.rows[0]?.found === true;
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
