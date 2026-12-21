# ADR 0013: Session state, trifecta guard, budgets and rate limits

- Status: accepted
- Date: 2026-12-21

## Context

FR4: block or escalate when a session combines private-data access, untrusted-content ingestion and an external-send capability (the "lethal trifecta"). FR8: per-agent and per-session call counts, spend limits and rate limits. Both need state that outlives a single call.

## Decision

**State is policy input, not special code.** The gateway's `SessionTracker` feeds a snapshot into the pure evaluator:

| Path                                                           | Meaning                                                                      |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `session.private_data_seen` / `session.untrusted_content_seen` | a `reads_private` / `ingests_untrusted` call was let through in this session |
| `session.used_labels`                                          | every label used so far                                                      |
| `session.call_count`, `session.spend`                          | calls let through, and money spent, **including this call**                  |
| `session.calls_last_minute`                                    | call **attempts** in a sliding 60 s window, including this one               |
| `agent.call_count`, `agent.spend`, `agent.calls_last_minute`   | the same, across all of the agent's sessions                                 |

The trifecta guard is therefore an ordinary, reviewable rule:

```yaml
- id: trifecta-guard
  effect: require_approval
  match: { labels_any: [sends_external] }
  when:
    session.private_data_seen: { eq: true }
    session.untrusted_content_seen: { eq: true }
    args.to: { not_domain_in: [acme.test] }
```

**Details that matter:**

- **Projected counters:** counters include the call being judged, so `call_count gt 50` denies exactly the 51st call, and a spend limit compares against total spend _after_ this call.
- **Atomic check-and-update:** the snapshot, the evaluation and the state update run with no `await` between them. On Node's single thread, a second call in the same session always sees the first one's effect.
- **Taint on admission:** a session is tainted when the call is _let through_, not when the upstream answers. Otherwise "read private file" and "send externally" sent in parallel could both pass on the same clean snapshot.
- **What counts toward what:** denied calls don't taint, count or spend, but they do count toward the rate window. An agent hammering blocked calls is runaway too.
- **Spend amounts:** spend comes from the argument named by `spend_arg` in the tool config. A missing or non-numeric amount is rejected with `invalid_arguments`, because a NaN would make every `spend gt X` rule silently false.

## Alternatives considered

- **Hard-coded trifecta logic in the gateway**: less flexible, invisible to policy review, and not replayable from the audit log.
- **Fine-grained taint tracking** (which bytes came from where): far more precise, but needs data-flow analysis through the model, which a gateway cannot see. Session-level taint is coarse but sound for the "any private + any untrusted" pattern.
- **Durable counters in Postgres**: needed for multiple gateway instances or per-day budgets. Deferred (ADR 0003). The audit log (Phase 6) will give durable totals.

## Consequences and limitations

- Session taint is coarse. After reading the inbox (untrusted) and any private file, every external send in that session is escalated, including legitimate ones. The Phase 8 false-positive rate will measure this.
- State is in memory. A restart clears taint and counters, and agent counters are "since the process started". Both are documented, and the audit log makes them durable later.
- A closed session's state is dropped; agent counters remain.

## Interview answer (30 seconds)

"The trifecta guard is just a rule over session facts, so it's reviewable and replayable like any other rule. The interesting engineering is concurrency. I taint the session when a call is admitted, not when it returns, and the check-and-update has no await in it. That way a private read and an external send fired in parallel can't both slip through on the same clean snapshot."
