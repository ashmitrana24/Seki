export { createPool, migrate, ping, MIGRATIONS_DIR, type Pool, type PoolOptions } from "./db.js";
export {
  AgentStore,
  AgentStoreError,
  AGENT_ID,
  hashToken,
  type Agent,
  type IssuedToken,
} from "./agents.js";
export { SessionStore, type SessionRecord } from "./sessions.js";
export {
  ApprovalStore,
  ApprovalStoreError,
  type Approval,
  type ApprovalRequest,
  type ApprovalStatus,
} from "./approvals.js";
export {
  ToolStore,
  ToolStoreError,
  type Observation,
  type ToolDefinitionRecord,
  type ToolStatus,
} from "./tools.js";

import type { Pool } from "./db.js";
import { AgentStore } from "./agents.js";
import { ApprovalStore } from "./approvals.js";
import { SessionStore } from "./sessions.js";
import { ToolStore } from "./tools.js";

export interface Store {
  pool: Pool;
  agents: AgentStore;
  sessions: SessionStore;
  tools: ToolStore;
  approvals: ApprovalStore;
}

export function createStore(pool: Pool): Store {
  return {
    pool,
    agents: new AgentStore(pool),
    sessions: new SessionStore(pool),
    tools: new ToolStore(pool),
    approvals: new ApprovalStore(pool),
  };
}
