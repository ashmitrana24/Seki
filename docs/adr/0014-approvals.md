# ADR 0014: Human approvals: hold, then "pending, retry"; single-use; bound to the exact call

- Status: accepted
- Date: 2026-12-21

## Context

FR6: risky calls pause for a human. The approver sees the tool, exact arguments, session summary and the rule that fired. Timeouts deny. Approvals are single-use and bound to the exact arguments.

**Constraint:** MCP clients, including the official SDK, abandon a request after about 60 s by default. So a call cannot simply wait minutes for a person.

## Decision

**Flow** (`apps/gateway/src/proxy.ts`, `approval-flow.ts`; store in `packages/store/src/approvals.ts`):

1. **Open or attach.** `require_approval` opens a request bound to the call: `binding_hash = sha256(canonical {session, tool, args})`. A partial unique index (`WHERE status = 'pending'`) means concurrent or retried identical calls attach to one request, so the human is asked once.
2. **Hold.** The call is held for up to `approvals.holdSeconds` (default 25, max 55, under the client timeout).
   - **Approved in time:** the call runs at once.
   - **Denied in time:** it is refused.
   - **No decision:** the agent gets `approval_pending` with the approval id and "retry the same call". The request stays open for `approvals.ttlSeconds` (default 600).
3. **Retry.** An identical retry finds the live request:
   - **still pending:** it waits again
   - **approved:** it runs
   - **denied:** it is refused immediately, so a looping agent cannot spam the approver
4. **Consume.** An approved call runs only if `UPDATE … SET status='consumed' WHERE status='approved' AND expires_at > now()` affects exactly one row. With any number of concurrent identical calls, exactly one runs; the others get `approval_consumed`. The agent is re-checked after the wait: a revoked agent gets `agent_revoked`.
5. **Expire.** Anything past `expires_at` is marked `expired` lazily on the next lookup. The next identical call opens a fresh request. Expired requests cannot be decided or consumed.

**What the approver sees:** `seki approvals show <id>` prints the exact arguments, the rule and reason, the policy version and the session state at the time of the call. The session state comes from the tracker view the policy evaluated, for example "private data seen, untrusted content seen".

**Session accounting:** the held attempt counts toward the rate window when it is held. On approval, `SessionTracker.commitApproved` makes the call count, spend and taint like an allowed call, without counting a second attempt.

**Lifecycle in the database:** a CHECK constraint ties each status to its timestamps (pending → approved | denied → consumed; expired).

## Alternatives considered

- **Hold until decided**: needs either a timeout under about 60 s, which is too little time for a human, or clients configured to wait longer. Rejected.
- **Return "pending" immediately, never hold**: works, but a human watching the queue cannot let the call through in the same round trip. The short hold gives the fast path for free.
- **Postgres `LISTEN/NOTIFY` instead of polling**: notifies instantly, but needs a dedicated connection with its own reconnect logic. At human-approval rates, a 500 ms poll of one row costs nothing that matters. LISTEN is the scale-up path if approvals become frequent.
- **Approval bound to the tool name only**: lets an approved "send to partner" be reused to send something else. Binding to session + tool + canonical arguments closes that, and a test checks it.

## Consequences

- The binding includes the session, so an approval never unlocks the same call in another session.
- The approver sees argument values, including private data an agent is trying to send. That is intended (they cannot judge otherwise). It is why approvals live in the trusted store and are never logged.
- The agent has to retry after `approval_pending`. LLM agents read the instruction in the result. Scripted agents retry explicitly.

## Interview answer (30 seconds)

"MCP clients time out after about a minute, so I hold the call briefly and then return 'pending, retry the same call'. The approval is bound to a hash of the session, tool and canonical arguments, so it can't be reused for a different call. It's consumed with a conditional UPDATE, so even with concurrent retries exactly one call runs. A denial sticks for retries, and everything expires."
