# ADR 0002: Custom YAML policy language with our own evaluator

- Status: accepted
- Date: 2026-12-21

## Context

Policies must match on agent, tool, argument values (allowlists, regex, numeric limits, path prefixes, recipient domains) and **session state** (which capabilities were used, whether untrusted content entered). Decisions must be deterministic and explainable (which rule fired), and recorded sessions must be replayable under a new policy (FR2, FR4, FR9).

## Decision

Policies are YAML files, validated at load time with `zod` (errors carry the file path and field), then compiled into typed rule objects. Evaluation lives in `packages/policy` as a **pure function**: no I/O, no clock reads (time is passed in as input).

Semantics are order-independent: collect every matching rule, then pick the winner by effect precedence `deny > require_approval > allow_with_redaction > allow`. If no rule allows, the default is deny. The result names the winning rule and lists all matched rules.

## Alternatives considered

- **OPA/Rego**: industry standard and very expressive, but needs a sidecar or WASM. Rego's learning curve is steep, and it makes the latency budget harder to hit.
- **Cedar**: fast and formally analysable, with a WASM binding. Session history would have to be flattened into context attributes, and explanations come back as policy IDs, not our domain terms. Worth revisiting as a pluggable backend.

## Consequences

- Full control over determinism and the explanation format. Replay is trivial: feed recorded inputs to the same pure function.
- We own correctness, so the evaluator needs heavy unit tests plus property tests (determinism, deny-by-default).
- The language is deliberately small. Every new operator is a reviewed addition, not arbitrary code.

## Interview answer (30 seconds)

"The hard part of this domain is session state, the lethal trifecta. That doesn't map cleanly onto request-scoped engines like Cedar. A small pure evaluator gave me deterministic decisions, explanations in domain terms and free replay. Order-independent precedence means a rule's position in the file can't silently change behaviour."
