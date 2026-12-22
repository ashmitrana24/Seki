-- Up Migration
-- Counting a session's open approval requests (the per-session cap) must not scan the table.
CREATE INDEX approvals_pending_session_idx ON approvals (session_id) WHERE status = 'pending';

-- Down Migration
DROP INDEX approvals_pending_session_idx;
