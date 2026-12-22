-- Up Migration

-- Operators are the humans who run the firewall from the dashboard. They are separate from
-- agents (ADR 0019): an operator token never authenticates an agent, and the other way round.
-- One token per operator; to rotate, revoke the operator and create a new one.
CREATE TABLE operators (
  id           text        PRIMARY KEY CHECK (id ~ '^[a-z][a-z0-9-]{0,62}$'),
  display_name text        NOT NULL CHECK (length(display_name) BETWEEN 1 AND 200),
  -- SHA-256 of the token; the token itself is shown once and never stored.
  token_hash   text        NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  token_prefix text        NOT NULL CHECK (length(token_prefix) BETWEEN 4 AND 16),
  created_at   timestamptz NOT NULL DEFAULT now(),
  revoked_at   timestamptz
);

-- Dashboard sessions, opened by swapping an operator token for a cookie. Only the hash of the
-- cookie value is stored. Server-side rows, so logout and operator revocation take effect at once.
CREATE TABLE operator_sessions (
  id_hash     text        PRIMARY KEY CHECK (id_hash ~ '^[0-9a-f]{64}$'),
  operator_id text        NOT NULL REFERENCES operators (id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  revoked_at  timestamptz,
  CHECK (expires_at > created_at)
);
CREATE INDEX operator_sessions_operator_id_idx ON operator_sessions (operator_id);

-- Down Migration

DROP TABLE operator_sessions;
DROP TABLE operators;
