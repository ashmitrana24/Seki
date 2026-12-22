# ADR 0018: Security review fixes: linear masking, agent-wide taint, admission control

- Status: accepted
- Date: 2026-12-22

## Context

Before the repo goes public, a security review of the backend found two high-severity issues, four medium ones and five low ones. No critical issues, no cross-agent access and no path that forwards a call without a recorded decision.

- **H1:** two secret-masking patterns backtracked quadratically. Masking runs on agent arguments before a call is judged, so 1 MB of `KEYKEY…` in any argument stalled the event loop, and with it every agent, for minutes.
- **H2:** the trifecta guard read `session.*` only. A prompt-injected agent could read private and untrusted data in one session, open another with the same token, and send freely.
- **M1–M4:** one agent could fill every session slot or flood the shared database and audit lock. `/metrics` and `/readyz` skipped the Host check. Approval requests stored raw arguments.

## Decision

**Masking and redaction patterns must run in linear time.**

- `NAME=value` and PEM blocks are scanned by hand. The secret-word check runs on the captured name, and the PEM scan stops at the first BEGIN with no END.
- The email pattern only starts matching at the start of a run of local-part characters.
- Tests mask 1 MB adversarial inputs under a time bound.

**Arguments are capped before anything walks them:** `limits.maxArgumentBytes` (256 KiB) and `limits.maxArgumentDepth` (32). The depth check is iterative. Agent-chosen tool names are cut to 128 characters in logs and audit rows.

**Taint follows the agent.**

- The tracker records when each capability label was last let through, per agent.
- `agent.used_labels`, `agent.private_data_seen` and `agent.untrusted_content_seen` cover every session of the agent in the last 30 minutes, plus the current session. So `agent.*` is never weaker than `session.*`.
- The shipped trifecta rules use `agent.*`.

**Per-agent admission control runs before policy, audit or upstream:**

- a token bucket (`limits.ratePerSecond`, `limits.burst`);
- an in-flight cap (`limits.maxInFlightPerAgent`), because approval holds keep requests open;
- refusals are 429 and leave no audit rows.

**Sessions per agent are capped** (`server.maxSessionsPerAgent`).

- MCP clients rarely end sessions explicitly, so at the cap the agent's least recently used idle session is closed. The request is refused only if every session is busy.
- Slots are reserved synchronously, so concurrent initializes cannot overshoot `maxSessions`.

**Pending approvals per session are capped** (`approvals.maxPendingPerSession`). The overflow is denied with `approval_limit`.

**Other fixes:**

- The Host check covers every route. `SEKI_METRICS_TOKEN`, when set, guards `/metrics`.
- Approval rows keep a masked copy of the arguments; the binding hash covers the raw call.
- Upstream stderr is masked per line.
- `seki tools revoke` withdraws approval. The gateway re-reads review statuses every `registry.statusRefreshSeconds` (5 s), so operator decisions reach live calls without the agent's next `tools/list`.
- The shipped config has trust-on-first-use off.
- pnpm refuses versions less than a day old. The Postgres image is pinned by digest.

## Consequences

- Benign friction rises slightly: after an agent reads the demo inbox, a new session within 30 minutes still needs approval for external email. That is the point of the fix.
- Agent-wide counters and taint live in process memory. A gateway restart clears them; persisting them is future work if budgets must survive restarts.
- Defaults (20 requests/s, burst 40, 16 in flight, 20 sessions, 20 pending approvals) suit interactive agents. Batch agents may need higher limits.
- The 30-minute taint window is a constant, not configuration, until someone needs otherwise.
