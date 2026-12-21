-- Up Migration

-- Agents are the principals that call tools through the firewall. Ids are stable, human-
-- readable slugs because policies reference them ("agent: support-bot").
CREATE TABLE agents (
  id           text        PRIMARY KEY CHECK (id ~ '^[a-z][a-z0-9-]{0,62}$'),
  display_name text        NOT NULL CHECK (length(display_name) BETWEEN 1 AND 200),
  created_at   timestamptz NOT NULL DEFAULT now(),
  revoked_at   timestamptz
);

-- Bearer tokens, stored only as SHA-256 hashes. A separate table allows rotation: issue a
-- new token, then revoke the old one, without touching the agent.
CREATE TABLE agent_tokens (
  token_hash   text        PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  agent_id     text        NOT NULL REFERENCES agents (id),
  -- First characters of the token, so an operator can tell tokens apart without the secret.
  token_prefix text        NOT NULL CHECK (length(token_prefix) BETWEEN 4 AND 16),
  created_at   timestamptz NOT NULL DEFAULT now(),
  revoked_at   timestamptz
);
CREATE INDEX agent_tokens_agent_id_idx ON agent_tokens (agent_id);

-- One row per MCP session. The MCP session id is the firewall session id, and it is bound
-- to the agent that opened it, so no other agent can use it.
CREATE TABLE sessions (
  id          uuid        PRIMARY KEY,
  agent_id    text        NOT NULL REFERENCES agents (id),
  client_info jsonb,
  created_at  timestamptz NOT NULL DEFAULT now(),
  closed_at   timestamptz,
  revoked_at  timestamptz
);
CREATE INDEX sessions_agent_id_created_at_idx ON sessions (agent_id, created_at DESC);

-- Every distinct definition ever seen for a tool (FR7, rug-pull defence). A tool is callable
-- only while the definition its upstream currently advertises has status 'approved'. A
-- changed description or schema is a new row that starts as 'pending'.
CREATE TABLE tool_definitions (
  tool_name       text        NOT NULL CHECK (length(tool_name) BETWEEN 3 AND 200),
  definition_hash text        NOT NULL CHECK (definition_hash ~ '^[0-9a-f]{64}$'),
  definition      jsonb       NOT NULL,
  status          text        NOT NULL DEFAULT 'pending'
                              CHECK (status IN ('pending', 'approved', 'rejected')),
  -- Heuristic warnings shown to the reviewer, e.g. 'injection_phrase', 'hidden_unicode'.
  flags           text[]      NOT NULL DEFAULT '{}',
  first_seen_at   timestamptz NOT NULL DEFAULT now(),
  decided_at      timestamptz,
  decided_by      text,
  PRIMARY KEY (tool_name, definition_hash),
  CONSTRAINT tool_definitions_decision_consistent CHECK (
    (status = 'pending' AND decided_at IS NULL AND decided_by IS NULL)
    OR (status <> 'pending' AND decided_at IS NOT NULL AND decided_by IS NOT NULL)
  )
);
CREATE INDEX tool_definitions_pending_idx ON tool_definitions (first_seen_at)
  WHERE status = 'pending';

-- Down Migration

DROP TABLE tool_definitions;
DROP TABLE sessions;
DROP TABLE agent_tokens;
DROP TABLE agents;
