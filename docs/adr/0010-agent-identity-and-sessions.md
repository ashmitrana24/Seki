# ADR 0010: Agent identity, bearer tokens and session binding

- Status: accepted
- Date: 2026-12-21

## Context

Every tool call must be attributable to an agent identity with scoped credentials (brief §6). Policies match on the agent (Phase 3), the kill switch revokes agents (FR10), and the brief requires no IDOR on session endpoints.

## Decision

- **Agents** are rows with a stable slug id (`support-bot`), the name policies reference.
- **Tokens** are `seki_` + 32 random bytes (base64url), shown once at creation. Only their SHA-256 hash is stored, in a separate `agent_tokens` table, which allows rotation (issue new, revoke old).
- **Authentication runs on every HTTP request**, not only `initialize`. The token is looked up by hash in one indexed query that also checks that neither the token nor the agent is revoked. A revoked agent is cut off on its next request, even mid-session.
- **The database being unreachable means 503**, never "let it through" (fail closed).
- **Sessions:** the MCP session id is persisted in `sessions` together with the agent that opened it. The insert happens inside the SDK's awaited `onsessioninitialized` hook, so if it fails, `initialize` fails. A request whose session belongs to another agent gets exactly the same 404 as a nonexistent session, so session ids cannot be probed across agents.
- Logs carry `agentId` and `sessionId` on every call. Tokens are never logged (verified in the smoke test).

## Alternatives considered

- **OAuth 2.1 (the MCP authorization spec)**: the right answer for a multi-tenant SaaS, but it needs an authorization server and token introspection. Static bearer tokens for agent workloads are the honest scope for a single-tenant gateway. The `WWW-Authenticate` header and the 401 semantics already follow the spec's shape, which leaves the door open.
- **Comparing tokens in application code with `timingSafeEqual`**: unnecessary, because lookup is by the hash of the secret, so response timing reveals nothing usable about the secret.
- **Caching authentication results**: would make revocation eventual. Not cached for now (one indexed query, well under 1 ms locally). If it ever needs caching, invalidate with LISTEN/NOTIFY (ADR 0003).

## Consequences

- One extra DB round-trip per HTTP request. It goes into the Phase 8 latency report.
- The agent id becomes a policy input in Phase 3.

## Interview answer (30 seconds)

"Tokens are random, shown once, and stored only as hashes. I authenticate every request, so revoking an agent cuts it off immediately, even mid-session, and there's a test for exactly that. Sessions are bound to the agent that opened them, and a foreign session looks identical to a missing one, so there's no IDOR and no existence oracle."
