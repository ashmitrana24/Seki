# ADR 0019: Operator identity and dashboard sessions

- Status: accepted
- Date: 2026-12-22

## Context

Phase 10 adds a web dashboard that can approve held calls, revoke agents and sessions, and review tool definitions. Until now every admin action came from the CLI, which trusts whoever can reach the database and records the OS user name as the actor. A browser needs its own credential, and every action it takes must still be attributable to a named human. The dashboard is single-tenant and self-hosted, like the gateway.

## Decision

- **Operators are their own principals**, separate from agents: an `operators` table, tokens prefixed `seki_op_`, created only from the CLI (`seki operators create|list|revoke`). An operator token is never accepted as an agent token, nor the other way round. Only the SHA-256 hash is stored (as in ADR 0010).
- **One token per operator.** Rotation is revoke and create; operators are few and sign in rarely, so a token table like `agent_tokens` would be unused machinery.
- **Token for cookie.** `POST /admin/login` takes the token once and sets an `HttpOnly`, `SameSite=Strict` cookie (`Secure` when served over TLS) holding 32 random bytes. The session lives **12 hours** in `operator_sessions`, stored by hash. Every admin request resolves the cookie in one query that also checks expiry, logout and operator revocation, so revoking an operator ends all its sessions at once.
- **Origin check** on every mutating request: the `Origin` header must match the dashboard's configured origin. Together with `SameSite=Strict` this closes cross-site request forgery without CSRF tokens.
- **Every admin action is audited under the operator's id**, in the same transaction as the change (the existing CLI guarantee).
- **No roles yet.** Every operator can do everything. Roles come when there is a second kind of operator to tell apart.

## Alternatives considered

- **Reuse agent tokens with an "admin" flag**: mixes machine and human credentials; a leaked agent token would open the dashboard.
- **JWT instead of a session row**: cannot be revoked before it expires without a deny list, which is a session table again.
- **Send the token on every request (no cookie)**: the token would have to live in browser storage, readable by any script on the page. An `HttpOnly` cookie is not.
- **OAuth / SSO**: right for a hosted, multi-tenant product; out of scope for a self-hosted single-tenant gateway. The login route is the one place it would plug in.

## Consequences

- One indexed query per admin request to resolve the session.
- Operators must be created from a machine with database access, which is also the bootstrap path for the first operator.
- Expired and closed session rows accumulate; they are tiny and can be pruned later if it ever matters.

## Interview answer (30 seconds)

Humans and agents get separate credentials, so an agent token can never drive the dashboard. An operator trades a CLI-issued token for an HttpOnly, SameSite=Strict cookie backed by a server-side session row, which means logout and revocation take effect on the next request, unlike a JWT. Mutating requests also check Origin, and every action lands in the hash-chained audit log under the operator's name.
