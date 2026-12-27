-- Up Migration

-- When operators were told about this request (ADR 0024). Requests already waiting when this
-- runs count as announced, so an upgrade does not send old alerts.
ALTER TABLE approvals ADD COLUMN notified_at timestamptz;
UPDATE approvals SET notified_at = now() WHERE status = 'pending';

-- Down Migration

ALTER TABLE approvals DROP COLUMN notified_at;
