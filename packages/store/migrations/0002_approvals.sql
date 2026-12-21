-- Up Migration

-- Human approvals for calls a policy marks require_approval (FR6). An approval is bound to
-- one exact call: binding_hash = sha256(canonical {session, tool, args}). It can be used
-- once, and it expires.
CREATE TABLE approvals (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id      uuid        NOT NULL REFERENCES sessions (id),
  agent_id        text        NOT NULL REFERENCES agents (id),
  tool            text        NOT NULL,
  args            jsonb       NOT NULL,
  binding_hash    text        NOT NULL CHECK (binding_hash ~ '^[0-9a-f]{64}$'),
  rule_id         text        NOT NULL,
  reason          text        NOT NULL,
  policy_version  text        NOT NULL,
  -- What the approver needs to judge the call: the session's state when it was asked.
  session_summary jsonb       NOT NULL,
  status          text        NOT NULL DEFAULT 'pending'
                              CHECK (status IN ('pending', 'approved', 'denied', 'expired', 'consumed')),
  created_at      timestamptz NOT NULL DEFAULT now(),
  expires_at      timestamptz NOT NULL,
  decided_at      timestamptz,
  decided_by      text,
  decision_note   text,
  consumed_at     timestamptz,
  CONSTRAINT approvals_lifecycle CHECK (
    (status = 'pending' AND decided_at IS NULL AND consumed_at IS NULL)
    OR (status IN ('approved', 'denied') AND decided_at IS NOT NULL AND decided_by IS NOT NULL AND consumed_at IS NULL)
    OR (status = 'consumed' AND decided_at IS NOT NULL AND consumed_at IS NOT NULL)
    OR (status = 'expired' AND consumed_at IS NULL)
  )
);

-- At most one open request per exact call: an identical retry attaches instead of asking
-- the human again (idempotent).
CREATE UNIQUE INDEX approvals_one_pending_per_call ON approvals (binding_hash)
  WHERE status = 'pending';
CREATE INDEX approvals_binding_idx ON approvals (binding_hash, created_at DESC);
CREATE INDEX approvals_pending_idx ON approvals (created_at) WHERE status = 'pending';

-- Down Migration

DROP TABLE approvals;
