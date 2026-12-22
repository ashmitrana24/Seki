# ADR 0020: Admin API and the live audit feed

- Status: accepted
- Date: 2026-12-22

## Context

The dashboard needs every operator action the CLI has, a view of live sessions (labels, counters, spend) and a feed of decisions as they happen. Session state lives only in the gateway's memory (ADR 0003, 0013), so a separate service could not show it. The feed must never show something that did not happen, and must survive reconnects without gaps.

## Decision

- **The admin API runs in the gateway process, on its own listener** (`admin.host`/`admin.port`, default `127.0.0.1:8788`). It is off unless `admin` is configured, and it never shares a port with `/mcp`, so agent traffic and operator traffic can be firewalled separately.
- **Authentication and request forgery follow ADR 0019:** a cookie session resolved on every request, the Origin allow-list on every mutating request, the Host allow-list on all of them. Actions call `packages/admin`, so each is audited under the operator in the same transaction, exactly like the CLI.
- **Live feed: NOTIFY as a wake-up, the log as the source.** Every audit append runs `pg_notify('seki_audit', '')` inside its own transaction. Postgres delivers a notification only when that transaction commits and drops it on rollback, so a rolled-back event is never announced. One `LISTEN` connection per process wakes each feed, and each feed reads `audit_events` after its own cursor. Appends hold an advisory lock until commit (ADR 0015), so `seq` grows in commit order and a cursor read never skips a later-committed lower `seq`.
- **SSE, with `id` = `seq`.** A browser that reconnects sends `Last-Event-ID` and resumes right after the last event it saw. A new connection starts with the 50 most recent events. Every 15 s the feed sends a keep-alive and re-checks its session, so logout, expiry or revocation ends an open stream.
- Approval arguments go through the same secret masking as the audit log before they reach the browser.

## Alternatives considered

- **A separate admin service**: cleaner isolation, but it cannot see in-memory session state without a new channel between processes.
- **Carry the event in the NOTIFY payload**: payloads are capped at 8000 bytes and a dropped connection loses them. Reading by cursor is exact and replays for free.
- **WebSockets**: two-way, but the dashboard only listens. SSE has reconnect and `Last-Event-ID` built into the browser, and passes through ordinary HTTP proxies.
- **Polling**: simple, but either slow or wasteful. NOTIFY costs one small message per append.

## Consequences

- The gateway holds one more pooled connection, for `LISTEN`. If it drops, the feed reconnects every second and catches up from each cursor.
- Every append now also sends a notification, which is cheap with or without listeners.
- An operator session revoked while a feed is open can still receive up to 15 s of events.

## Interview answer (30 seconds)

The admin API sits in the gateway because the trifecta view lives in its memory, but on a separate port so operator and agent traffic never mix. The live feed uses Postgres NOTIFY only as a doorbell: notifications fire on commit, never on rollback, and each browser reads the audit log after its own cursor. Since the SSE event id is the audit sequence number, a reconnecting browser resumes exactly where it stopped.
