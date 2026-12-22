import type { Queryable } from "./db.js";

export type ToolStatus = "pending" | "approved" | "rejected";

export interface ToolDefinitionRecord {
  toolName: string;
  definitionHash: string;
  definition: unknown;
  status: ToolStatus;
  flags: string[];
  firstSeenAt: Date;
  decidedAt: Date | null;
  decidedBy: string | null;
}

export interface Observation {
  toolName: string;
  definitionHash: string;
  definition: unknown;
  flags: string[];
}

export class ToolStoreError extends Error {
  override readonly name = "ToolStoreError";
}

interface Row {
  tool_name: string;
  definition_hash: string;
  definition: unknown;
  status: ToolStatus;
  flags: string[];
  first_seen_at: Date;
  decided_at: Date | null;
  decided_by: string | null;
}

const COLUMNS =
  "tool_name, definition_hash, definition, status, flags, first_seen_at, decided_at, decided_by";

export class ToolStore {
  constructor(private readonly db: Queryable) {}

  /**
   * Record that an upstream currently advertises this definition and return its status.
   *
   * Trust-on-first-use (dev convenience) auto-approves a definition only when the tool name
   * has NEVER been seen before. A changed definition of a known tool is always 'pending':
   * that is the rug-pull defence, and no flag turns it off.
   */
  async observe(obs: Observation, trustOnFirstUse: boolean): Promise<ToolStatus> {
    const result = await this.db.query<{ status: ToolStatus }>(
      `WITH known AS (
         SELECT EXISTS (SELECT 1 FROM tool_definitions WHERE tool_name = $1) AS seen
       ), ins AS (
         INSERT INTO tool_definitions
           (tool_name, definition_hash, definition, flags, status, decided_at, decided_by)
         SELECT $1, $2, $3, $4,
                CASE WHEN $5 AND NOT known.seen THEN 'approved' ELSE 'pending' END,
                CASE WHEN $5 AND NOT known.seen THEN now() END,
                CASE WHEN $5 AND NOT known.seen THEN 'trust-on-first-use' END
           FROM known
         ON CONFLICT (tool_name, definition_hash) DO NOTHING
         RETURNING status
       )
       SELECT status FROM ins
       UNION ALL
       SELECT status FROM tool_definitions WHERE tool_name = $1 AND definition_hash = $2
       LIMIT 1`,
      [
        obs.toolName,
        obs.definitionHash,
        JSON.stringify(obs.definition),
        obs.flags,
        trustOnFirstUse,
      ],
    );
    const status = result.rows[0]?.status;
    if (status === undefined) throw new ToolStoreError(`failed to record ${obs.toolName}`);
    return status;
  }

  async list(
    filter: { status?: ToolStatus; toolName?: string } = {},
  ): Promise<ToolDefinitionRecord[]> {
    const result = await this.db.query<Row>(
      `SELECT ${COLUMNS} FROM tool_definitions
        WHERE ($1::text IS NULL OR status = $1) AND ($2::text IS NULL OR tool_name = $2)
        ORDER BY tool_name, first_seen_at`,
      [filter.status ?? null, filter.toolName ?? null],
    );
    return result.rows.map(toRecord);
  }

  /**
   * Approve or reject one definition. Only pending definitions can be decided, so a decision
   * cannot be silently overwritten. Pass the hash: approving "whatever is pending" could
   * approve a definition the reviewer never saw.
   */
  async decide(
    toolName: string,
    definitionHash: string,
    decision: "approved" | "rejected",
    decidedBy: string,
  ): Promise<ToolDefinitionRecord> {
    const result = await this.db.query<Row>(
      `UPDATE tool_definitions
          SET status = $3, decided_at = now(), decided_by = $4
        WHERE tool_name = $1 AND definition_hash = $2 AND status = 'pending'
        RETURNING ${COLUMNS}`,
      [toolName, definitionHash, decision, decidedBy],
    );
    const row = result.rows[0];
    if (row === undefined) {
      throw new ToolStoreError(
        `no pending definition ${definitionHash.slice(0, 12)} for tool '${toolName}'`,
      );
    }
    return toRecord(row);
  }

  /**
   * Withdraw approval from a tool: every approved definition of it becomes rejected. The
   * tool stays blocked until a new definition is reviewed and approved.
   */
  async revoke(toolName: string, decidedBy: string): Promise<ToolDefinitionRecord[]> {
    const result = await this.db.query<Row>(
      `UPDATE tool_definitions
          SET status = 'rejected', decided_at = now(), decided_by = $2
        WHERE tool_name = $1 AND status = 'approved'
        RETURNING ${COLUMNS}`,
      [toolName, decidedBy],
    );
    if (result.rows.length === 0) {
      throw new ToolStoreError(`tool '${toolName}' has no approved definition`);
    }
    return result.rows.map(toRecord);
  }

  /** Current status of each recorded definition of these tools, keyed `name@hash`. */
  async statuses(toolNames: readonly string[]): Promise<Map<string, ToolStatus>> {
    const result = await this.db.query<{ key: string; status: ToolStatus }>(
      `SELECT tool_name || '@' || definition_hash AS key, status
         FROM tool_definitions WHERE tool_name = ANY($1)`,
      [toolNames],
    );
    return new Map(result.rows.map((r) => [r.key, r.status]));
  }
}

function toRecord(row: Row): ToolDefinitionRecord {
  return {
    toolName: row.tool_name,
    definitionHash: row.definition_hash,
    definition: row.definition,
    status: row.status,
    flags: row.flags,
    firstSeenAt: row.first_seen_at,
    decidedAt: row.decided_at,
    decidedBy: row.decided_by,
  };
}
