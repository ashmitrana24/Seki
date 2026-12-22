export {
  createPool,
  migrate,
  ping,
  MIGRATIONS_DIR,
  type Pool,
  type PoolClient,
  type PoolOptions,
  type Queryable,
} from "./db.js";
export {
  AgentStore,
  AgentStoreError,
  AGENT_ID,
  hashToken,
  type Agent,
  type IssuedToken,
} from "./agents.js";
export {
  OperatorStore,
  OperatorStoreError,
  OPERATOR_ID,
  type IssuedOperatorToken,
  type Operator,
  type OperatorSession,
} from "./operators.js";
export { SessionStore, type SessionRecord } from "./sessions.js";
export {
  ApprovalLimitError,
  ApprovalStore,
  ApprovalStoreError,
  type Approval,
  type ApprovalRequest,
  type ApprovalStatus,
} from "./approvals.js";
export {
  AUDIT_CHANNEL,
  AuditReader,
  AuditWriter,
  GENESIS_HASH,
  type AuditEvent,
  type AuditKind,
  type AuditRecord,
  type ChainCheck,
} from "./audit.js";
export {
  ToolStore,
  ToolStoreError,
  type Observation,
  type ToolDefinitionRecord,
  type ToolStatus,
} from "./tools.js";

import type { Pool, Queryable } from "./db.js";
import { AgentStore } from "./agents.js";
import { ApprovalStore } from "./approvals.js";
import { AuditReader, AuditWriter } from "./audit.js";
import { OperatorStore } from "./operators.js";
import { SessionStore } from "./sessions.js";
import { ToolStore } from "./tools.js";

interface Stores<Audit> {
  agents: AgentStore;
  operators: OperatorStore;
  sessions: SessionStore;
  tools: ToolStore;
  approvals: ApprovalStore;
  audit: Audit;
}

/** The stores inside a transaction. Only here can the audit log be appended to. */
export type TxStore = Stores<AuditWriter>;

export interface Store extends Stores<AuditReader> {
  pool: Pool;
  /** Run `fn` in one transaction: all of it commits, or none of it. */
  transaction: <T>(fn: (tx: TxStore) => Promise<T>) => Promise<T>;
}

function stores<Audit>(db: Queryable, audit: Audit): Stores<Audit> {
  return {
    agents: new AgentStore(db),
    operators: new OperatorStore(db),
    sessions: new SessionStore(db),
    tools: new ToolStore(db),
    approvals: new ApprovalStore(db),
    audit,
  };
}

export function createStore(pool: Pool): Store {
  return {
    ...stores(pool, new AuditReader(pool)),
    pool,
    transaction: async (fn) => {
      const client = await pool.connect();
      let broken = false;
      try {
        await client.query("BEGIN");
        const result = await fn(stores(client, new AuditWriter(client)));
        await client.query("COMMIT");
        return result;
      } catch (err) {
        // A client whose ROLLBACK failed is in an unknown state: destroy it, don't reuse it.
        await client.query("ROLLBACK").catch(() => {
          broken = true;
        });
        throw err;
      } finally {
        client.release(broken);
      }
    },
  };
}
