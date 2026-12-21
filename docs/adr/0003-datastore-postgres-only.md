# ADR 0003: Postgres only; hot session state in process

- Status: accepted
- Date: 2026-12-21

## Context

We need durable storage for the audit log (append-only, hash-chained), approvals (single-use, idempotent), tool pins, agents and sessions. We also need fast per-call reads of session state and rate-limit counters.

## Decision

Postgres is the only datastore. A single gateway instance keeps hot session state and rate-limit counters in memory. Durable facts (audit, approvals, pins, revocations) live in Postgres. Migrations are raw SQL via `node-pg-migrate`, with no ORM.

## Alternatives considered

- **Postgres + Redis**: needed only with several gateway instances. Redis is one more dependency that must also fail closed, and demo scale doesn't need it.
- **SQLite**: simplest to run, but a weaker backend signal, and concurrent appends to the hash chain need extra care.

## Consequences

- Fewer moving parts; fail-closed behaviour is easy to reason about (one dependency).
- Postgres gives us transactions, advisory locks (to serialise audit-chain appends) and row-level atomic `UPDATE ... RETURNING` for single-use approvals.
- **Limitation:** in-memory session state is lost on restart and not shared between instances. Scale-out path: move session state and counters to Redis, or to Postgres with `SELECT ... FOR UPDATE`. Documented here, not built.

## Interview answer (30 seconds)

"I needed transactions and atomic single-use updates for approvals, plus serialised appends for the hash chain. Postgres does all three. Redis would only help with more than one instance, and every extra dependency is another thing that has to fail closed."
