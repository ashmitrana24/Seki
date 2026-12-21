-- Up Migration

-- Tamper-evident audit log (FR9). Each row's hash covers the previous row's hash and the
-- row's body, so editing, inserting or deleting a row in the middle breaks every later
-- link: hash = sha256(prev_hash || body), and the first row's prev_hash is 64 zeros.
--
-- body is canonical JSON stored as text, never jsonb: jsonb normalises the text, and the
-- hash must be over the exact bytes that were written. The columns used for lookups are
-- generated from body, so they cannot disagree with what the hash covers.
CREATE TABLE audit_events (
  seq        bigserial   PRIMARY KEY,
  body       text        NOT NULL,
  prev_hash  text        NOT NULL CHECK (prev_hash ~ '^[0-9a-f]{64}$'),
  hash       text        NOT NULL UNIQUE CHECK (hash ~ '^[0-9a-f]{64}$'),
  kind       text        GENERATED ALWAYS AS ((body::jsonb) ->> 'kind') STORED
                         CHECK (kind IN ('decision', 'result', 'approval', 'admin')),
  session_id text        GENERATED ALWAYS AS ((body::jsonb) ->> 'sessionId') STORED
);
CREATE INDEX audit_events_session_idx ON audit_events (session_id, seq) WHERE session_id IS NOT NULL;

-- Append-only. A superuser can still disable these triggers; the hash chain is what makes
-- that visible afterwards (see ADR 0015 for the one case it cannot show).
CREATE FUNCTION audit_events_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_events is append-only (% rejected)', TG_OP;
END;
$$;
CREATE TRIGGER audit_events_no_update_delete BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION audit_events_append_only();
CREATE TRIGGER audit_events_no_truncate BEFORE TRUNCATE ON audit_events
  FOR EACH STATEMENT EXECUTE FUNCTION audit_events_append_only();

-- Down Migration

DROP TABLE audit_events;
DROP FUNCTION audit_events_append_only();
