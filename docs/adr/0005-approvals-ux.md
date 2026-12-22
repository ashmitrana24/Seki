# ADR 0005: Approvals via CLI first, minimal web page later

- Status: accepted
- Date: 2026-12-21

## Context

Risky calls pause for a human (FR6). The approver needs the tool, exact arguments, a session summary and the rule that triggered the pause. Timeouts deny.

## Decision

Build the `seki approvals list|show|approve|deny` CLI first. Add a minimal server-rendered approval page in the hardening phase. A full frontend (landing page with animations, plus a web approval and audit UI) comes in a later phase (see the plan).

Mechanics: the paused `tools/call` is held open until the approval resolves or times out (default 120 s, then deny). An approval is bound to `sha256(session, tool, canonical args)` and consumed exactly once via an atomic `UPDATE ... RETURNING`.

## Alternatives considered

- **Web UI from the start**: a better demo, but it spends frontend time before the security core exists.

## Consequences

- The core flow is testable from the terminal and in CI.
- Approval endpoints need authorisation checks (no IDOR) once the web page exists.

## Interview answer (30 seconds)

"Approval is a security primitive first and a UI second. The important properties are single-use, bound to the exact arguments and deny-on-timeout. Those live in the backend, so the CLI and the web page are just two clients of the same API."
