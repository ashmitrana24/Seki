# ADR 0015: Hash-chained audit log, replay from recorded inputs, session kill switch

- Status: accepted
- Date: 2026-12-21

## Context

FR9: every decision is recorded so that tampering can be detected, and a recorded session can be replayed against a new policy. FR10: an operator can cut off a session or an agent at once.

Constraints:

- Postgres only (ADR 0003).
- One gateway process now, but the CLI writes to the log too.
- Secrets must not end up in the log.

## Decision

**Log** (`packages/store/src/audit.ts`, migration `0003_audit.sql`):

- Table `audit_events(seq, body, prev_hash, hash)`.
- `body` is canonical JSON (ADR 0008), stored as `text`. It is not stored as `jsonb`, because `jsonb` rewrites the text and the hash must cover the exact bytes written.
- `hash = sha256(prev_hash ‖ body)`. The first row's `prev_hash` is 64 zeros.
- `kind` and `session_id` are generated columns computed from `body`, so the columns used for lookups cannot disagree with what the hash covers.
- Triggers reject `UPDATE`, `DELETE` and `TRUNCATE`.

**Appends** happen only inside `Store.transaction`. The type system enforces this: only the transaction's stores expose `audit.append`. Each append:

1. masks secrets (`maskSecrets`) and records how many were masked;
2. takes `pg_advisory_xact_lock`;
3. inserts with the head hash read in that INSERT statement, so it sees any row committed while it waited for the lock.

The SQL computes the hash. `seki audit verify` recomputes every hash in application code, so the two implementations check each other.

**What is recorded:**

- **decision**, for every `tools/call`:
  - calls stopped before the policy runs: code `unknown_tool`, `tool_not_approved`, `tool_rejected` or `invalid_arguments`;
  - otherwise the effect, rule, matched rules, policy version and mode, plus `input`: the exact `EvalInput` the policy saw, including session and agent state.
- **result**, for every call that gets past the decision: the outcome (`ok`, `tool_error`, an upstream failure, or an approval outcome such as `approval_pending`) and its latency.
- **approval**, for a human's decision. It is written in the same transaction as the decision.
- **admin**, for an operator change (agent create, token, revoke; tool approve or reject; session revoke). It is written in the same transaction as the change, so both happen or neither does. Tokens appear only as their prefix.

**Fail closed:** the decision record is written before anything acts on the decision. If that write fails, the call is denied with `audit_unavailable`. A failed result record is logged at error level. The call has already happened, so it is not reversed.

**Replay** (`seki replay --session S --policy F`): re-runs `evaluate()` on each recorded `input` and prints the old and new effect and rule for each call. The input was recorded exactly, so no session state has to be rebuilt. Calls stopped before the policy ran are skipped. Calls whose arguments were masked are flagged, because a rule on a masked argument can replay differently.

**Kill switch:**

- `seki sessions revoke <id>` sets `sessions.revoked_at`. The gateway checks it on every request of a live session. A revoked session gets 403 and its transport is closed, which drops its in-memory state.
- Revoking a session or an agent expires its open approvals: pending ones, and approved ones not yet used. A held call then ends as `approval_expired`. The agent check after approval (ADR 0014) stays as a backstop.

## Alternatives considered

- **Hash in a trigger**: keeps the logic in one place, but then the verifier would only re-run the same code. Rejected: the verifier should be independent.
- **`UNIQUE (prev_hash)` with retry instead of a lock**: also prevents forks. But a conflict inside an admin transaction aborts the whole transaction, and retrying it needs savepoints. Rejected.
- **Columns per field (`decision`, `rule_id`, …) hashed as a record**: easier to query by hand. But two representations of the same data can drift apart, and they need a canonical form per column type. Rejected: one canonical body plus generated lookup columns.
- **Rebuilding session state for replay**: replaying the calls through a fresh tracker would need timestamps, approval outcomes and agent-wide counters to be reproduced. Rejected: recording the input is exact and simpler.
- **Session revoke checked only at initialize**: a compromised session would keep working. Rejected: one indexed lookup per request is cheap.

## Consequences

- **Tail truncation is not detectable from the chain alone.** Deleting the newest rows (with the triggers disabled, as a superuser) leaves a valid shorter chain. `seki audit verify` prints the head hash: record it outside the database (a ticket, a chat message) to detect it. Anchoring the head externally on a schedule is the fix if that matters.
- Edits, insertions and deletions anywhere else are detected, and verify reports the first broken row.
- All appends are serialised, across processes. That is fine at one gateway's call rate. It is the first thing to revisit if several gateways write to one database.
- Each call costs one extra short transaction before forwarding, and one after.
- Masking is a seatbelt, not a DLP system (`packages/shared/src/mask.ts`). The log may still hold private data the agent handled, so treat it as sensitive.

## Interview answer (30 seconds)

"Each audit row stores canonical JSON and hashes it together with the previous row's hash, so editing or deleting a row breaks every later link. Appends take an advisory lock so there's one linear chain. The verifier recomputes the hashes in application code, independently of the SQL that wrote them. If the decision record can't be written, the call doesn't run. Each decision stores the exact input the policy saw, so replaying a session against a new policy is just re-running a pure function. The one thing a chain can't show is someone deleting the newest rows, so verify prints the head hash for you to keep elsewhere."
