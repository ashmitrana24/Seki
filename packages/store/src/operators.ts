import { randomBytes } from "node:crypto";
import { hashToken } from "./agents.js";
import type { Queryable } from "./db.js";

export const OPERATOR_ID = /^[a-z][a-z0-9-]{0,62}$/;
const TOKEN_PREFIX = "seki_op_";
/** How long a dashboard session lasts (ADR 0019). */
const SESSION_HOURS = 12;

export interface Operator {
  id: string;
  displayName: string;
  tokenPrefix: string;
  createdAt: Date;
  revokedAt: Date | null;
}

export interface IssuedOperatorToken {
  operatorId: string;
  /** The plaintext token. Shown once; only its hash is stored. */
  token: string;
  tokenPrefix: string;
}

export interface OperatorSession {
  /** The plaintext cookie value. Only its hash is stored. */
  sessionToken: string;
  expiresAt: Date;
}

export class OperatorStoreError extends Error {
  override readonly name = "OperatorStoreError";
}

export class OperatorStore {
  constructor(private readonly db: Queryable) {}

  /** Create an operator and issue its token. */
  async create(id: string, displayName: string): Promise<IssuedOperatorToken> {
    if (!OPERATOR_ID.test(id)) {
      throw new OperatorStoreError(
        `invalid operator id '${id}': use lowercase letters, digits and '-', starting with a letter`,
      );
    }
    const token = `${TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
    const tokenPrefix = token.slice(0, 12);
    const inserted = await this.db.query(
      `INSERT INTO operators (id, display_name, token_hash, token_prefix)
       VALUES ($1, $2, $3, $4) ON CONFLICT (id) DO NOTHING`,
      [id, displayName, hashToken(token), tokenPrefix],
    );
    if (inserted.rowCount === 0) throw new OperatorStoreError(`operator '${id}' already exists`);
    return { operatorId: id, token, tokenPrefix };
  }

  /** Resolve a token to an active operator's id; null for anything else, without saying why. */
  async authenticate(token: string): Promise<string | null> {
    if (!token.startsWith(TOKEN_PREFIX) || token.length > 200) return null;
    const result = await this.db.query<{ id: string }>(
      "SELECT id FROM operators WHERE token_hash = $1 AND revoked_at IS NULL",
      [hashToken(token)],
    );
    return result.rows[0]?.id ?? null;
  }

  async list(): Promise<Operator[]> {
    const result = await this.db.query<{
      id: string;
      display_name: string;
      token_prefix: string;
      created_at: Date;
      revoked_at: Date | null;
    }>("SELECT id, display_name, token_prefix, created_at, revoked_at FROM operators ORDER BY id");
    return result.rows.map((r) => ({
      id: r.id,
      displayName: r.display_name,
      tokenPrefix: r.token_prefix,
      createdAt: r.created_at,
      revokedAt: r.revoked_at,
    }));
  }

  /** Revoke an operator: its token and every open session stop working at once. Idempotent. */
  async revoke(id: string): Promise<boolean> {
    const result = await this.db.query<{ found: boolean }>(
      `WITH op AS (
         UPDATE operators SET revoked_at = COALESCE(revoked_at, now()) WHERE id = $1 RETURNING id
       ), closed AS (
         UPDATE operator_sessions SET revoked_at = now()
          WHERE operator_id IN (SELECT id FROM op) AND revoked_at IS NULL
       )
       SELECT EXISTS (SELECT 1 FROM op) AS found`,
      [id],
    );
    return result.rows[0]?.found === true;
  }

  /** Open a dashboard session for an active operator. */
  async openSession(operatorId: string): Promise<OperatorSession> {
    const sessionToken = randomBytes(32).toString("base64url");
    const result = await this.db.query<{ expires_at: Date }>(
      `INSERT INTO operator_sessions (id_hash, operator_id, expires_at)
       SELECT $1, id, now() + make_interval(hours => $3) FROM operators
        WHERE id = $2 AND revoked_at IS NULL
       RETURNING expires_at`,
      [hashToken(sessionToken), operatorId, SESSION_HOURS],
    );
    const row = result.rows[0];
    if (row === undefined) {
      throw new OperatorStoreError(`operator '${operatorId}' not found or revoked`);
    }
    return { sessionToken, expiresAt: row.expires_at };
  }

  /** The operator behind a live session; null if expired, closed, revoked or unknown. */
  async resolveSession(sessionToken: string): Promise<string | null> {
    if (sessionToken.length === 0 || sessionToken.length > 200) return null;
    const result = await this.db.query<{ operator_id: string }>(
      `SELECT s.operator_id
         FROM operator_sessions s
         JOIN operators o ON o.id = s.operator_id
        WHERE s.id_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now()
          AND o.revoked_at IS NULL`,
      [hashToken(sessionToken)],
    );
    return result.rows[0]?.operator_id ?? null;
  }

  /** Logout. Idempotent; an unknown session is not an error. */
  async closeSession(sessionToken: string): Promise<void> {
    await this.db.query(
      "UPDATE operator_sessions SET revoked_at = COALESCE(revoked_at, now()) WHERE id_hash = $1",
      [hashToken(sessionToken)],
    );
  }
}
