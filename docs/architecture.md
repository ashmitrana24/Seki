# Architecture

This document describes how Seki is built: its components, the path every request takes, the data it keeps and where the trust boundaries are. The reasons behind each choice are in the [ADRs](adr/README.md). This document links to them rather than repeating them.

## Components

```mermaid
flowchart LR
    subgraph Agents
        A1[Agent<br/>MCP client]
    end
    subgraph Gateway["Gateway (apps/gateway, one process)"]
        H[HTTP layer<br/>http.ts] --> P[Proxy server per session<br/>proxy.ts]
        P --> R[Tool registry<br/>registry.ts]
        P --> T[Session tracker<br/>session-state.ts]
        P --> E[Policy evaluator<br/>packages/policy]
        P --> UP[Upstream pool<br/>upstreams.ts]
        AD[Admin API<br/>admin.ts]
    end
    Dash[Dashboard] -- "cookie session, SSE" --> AD
    A1 -- "streamable HTTP, bearer token" --> H
    UP -- "stdio or HTTP" --> U[Upstream MCP servers]
    Gateway --- DB[(Postgres<br/>packages/store)]
    CLI[seki CLI<br/>apps/cli] --- DB
```

| Component                    | Path                        | Role                                                                                                                                                                                                                |
| ---------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Gateway                      | `apps/gateway`              | The only path from agents to tools. Authenticates, gates, judges, records, holds and forwards each call.                                                                                                            |
| Admin API                    | `apps/gateway/src/admin.ts` | Optional second listener (default `127.0.0.1:8788`) for the dashboard: operator login, the live audit feed over SSE, and every operator action through `packages/admin`.                                            |
| Dashboard                    | `apps/dashboard`            | The operator console (Next.js, shadcn). Talks only to the admin API, through its own `/api` path so the session cookie stays same-origin. Live feed, held calls, sessions, tool review, agents and the kill switch. |
| Policy package               | `packages/policy`           | Compiles YAML policies and evaluates them. Pure: no clock, no I/O. Also result redaction and the SQL check.                                                                                                         |
| Store                        | `packages/store`            | Postgres access and migrations: agents, operators, tokens, sessions, tool definitions, approvals, audit events.                                                                                                     |
| Admin operations             | `packages/admin`            | Operator actions shared by the CLI and the admin API: decide approvals and tools, revoke sessions, agents and tools. Each one runs with its audit record in one transaction.                                        |
| Shared                       | `packages/shared`           | Canonical JSON, SHA-256 hashing, secret masking, capability labels.                                                                                                                                                 |
| CLI                          | `apps/cli`                  | Every operator action: agents, tool review, approvals, sessions, audit, replay. Talks to Postgres directly, not to the gateway.                                                                                     |
| Upstream servers (simulated) | `servers/*`                 | Mock email, files, database and payments servers. The gateway spawns each as a child process over stdio.                                                                                                            |
| Demo agent                   | `apps/demo-agent`           | A scripted attacker (deterministic, used in CI and the Docker demo) and an LLM agent behind an OpenAI-compatible interface.                                                                                         |

The gateway and the CLI share nothing but the database. The admin API runs inside the gateway process because the live session view reads the in-memory session tracker (ADR 0020). Operator decisions reach a running gateway through Postgres: approvals are polled while a call is held, and review statuses (approve, reject, revoke) are re-read every `registry.statusRefreshSeconds`.

## Request path

### HTTP layer (`http.ts`)

Every request, on every route, first passes the **Host check**: only Host headers in `server.allowedHosts` (default: loopback names on the configured port) are accepted. This stops DNS rebinding from a browser on the same machine.

`/healthz` and `/readyz` need nothing else. `/metrics` also needs `SEKI_METRICS_TOKEN` when it is set. Requests to `/mcp` then go through these steps in order. Each one rejects with an HTTP error before the next runs.

1. **Authenticate** the bearer token on every request, not just at initialize. Tokens are looked up by SHA-256 hash. A revoked token or agent gets 401; a database error gets 503.
2. **Resolve the session.** A session owned by another agent is answered exactly like a missing one (404), so session ids cannot be probed across agents.
3. **Kill switch.** A session revoked with `seki sessions revoke` is closed and gets 403.
4. **Admission control** per agent: a token bucket (`limits.ratePerSecond`, `limits.burst`) and an in-flight cap (`limits.maxInFlightPerAgent`). Refusals are 429 and leave no audit rows, so a flood cannot fill the audit log.
5. **Session caps** at initialize: `server.maxSessions` overall and `server.maxSessionsPerAgent` per agent. At the per-agent cap, the agent's least recently used idle session is closed to make room.

Each session gets its own MCP `Server` instance (`proxy.ts`), bound to the authenticated agent.

### `tools/list`

The gateway re-reads every upstream's tool list and syncs the registry first, so a changed definition is caught before the agent sees its new description. It then returns only tools whose current definition is **approved**. If the registry cannot be read, the list fails rather than returning unreviewed tools.

### `tools/call` (`proxy.ts`)

```mermaid
flowchart TD
    A[Argument limits<br/>size, depth] --> B[Registry gate<br/>definition approved?]
    B --> C[Schema validation<br/>closed objects]
    C --> D[Spend argument<br/>valid amount?]
    D --> E[Policy evaluation<br/>with session and agent state]
    E --> F[(Decision appended<br/>to audit log)]
    F --> G{Effect}
    G -- deny --> X[Denied result]
    G -- require_approval --> H[Hold for a human<br/>bound to the exact call]
    H -- approved, consumed --> I
    H -- pending, denied, expired --> X
    G -- allow / allow_with_redaction --> I[Forward to upstream]
    I --> J[Redact result if required]
    J --> K[(Result appended<br/>to audit log)]
```

1. **Argument limits.** `limits.maxArgumentBytes` and `limits.maxArgumentDepth` are checked before anything walks the arguments. The depth check is iterative.
2. **Registry gate.** An unknown tool gets the MCP `InvalidParams` error. A tool whose current definition is pending or rejected is denied (`tool_not_approved`, `tool_rejected`).
3. **Schema validation** against the tool's JSON Schema. Objects are closed unless the schema sets `additionalProperties` itself, so unexpected fields are rejected. This applies in dry-run mode too.
4. **Spend argument.** A tool configured with `spend_arg` must state a non-negative number there, or spend limits could be skipped.
5. **Policy evaluation.** The input is the agent, tool, labels, arguments and the tracker's view of the session and the agent. There is no `await` between reading that view and recording the call, so parallel calls cannot all pass on the same stale state.
6. **Decision record.** The decision, including the exact policy input, is appended to the audit log before anything acts on it. If the append fails, the call is denied with `audit_unavailable`.
7. **Effect.**
   - `deny`: a denied result.
   - `require_approval`: open (or attach to) an approval bound to `sha256(canonical {session, tool, args})`, then hold for up to `approvals.holdSeconds`. Only an approved, unconsumed approval lets the call through, and it is consumed atomically. Otherwise the agent is told the call is pending and to retry the same call.
   - `dry_run` mode: every effect is logged and the call is forwarded.
8. **Forward** over stdio or streamable HTTP, whichever the upstream uses. For `allow_with_redaction` in enforce mode, the result (error results too) is masked before the agent sees it.
9. **Result record.** The outcome is appended to the audit log. Once a call has been forwarded, a failed result record is logged but does not change what the agent gets back.

A denial is a normal tool result with `isError: true`, a readable reason and a machine-readable code in `_meta["seki/decision"]` (`denial.ts`). Upstream protocol errors pass through unchanged. Crashes and timeouts become a generic error, with the detail only in the gateway log.

### Background work

- **Status refresh.** Every `registry.statusRefreshSeconds` (default 5 s), review statuses are re-read, so an approve, reject or revoke reaches live calls without a new `tools/list`. A failed refresh keeps the last known statuses.
- **Idle sweep.** Sessions unused for `server.sessionIdleSeconds` are closed and their close is recorded.
- **Upstream reconnect.** A crashed upstream is retried with jittered exponential backoff (0.5 s doubling to 30 s). After reconnecting, it lists its tools and the registry syncs them **before** it serves calls, so a definition that changed while it was down is held back. At startup, a failed upstream stops the gateway instead.
- **Remote upstream health.** A server reached over HTTP is pinged every `healthCheckSeconds`, and after any failed request. If it does not answer, it is dropped and reconnected as above ([ADR 0022](adr/0022-http-upstreams.md)).

## State

### In Postgres (durable)

| Table              | Holds                                                                                                                    | Migration |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------ | --------- |
| `agents`           | Agent ids (slugs referenced by policies), display names, revocation time.                                                | 0001      |
| `agent_tokens`     | SHA-256 hashes of bearer tokens, a short prefix to tell them apart, revocation time.                                     | 0001      |
| `sessions`         | One row per MCP session, bound to its agent; closed and revoked times.                                                   | 0001      |
| `tool_definitions` | Every distinct definition ever seen per tool, keyed by canonical hash, with review status, reviewer and heuristic flags. | 0001      |
| `approvals`        | Held calls: masked arguments, binding hash, rule, reason, session summary, lifecycle status, expiry.                     | 0002      |
| `audit_events`     | The hash chain: canonical JSON body as text, `prev_hash`, `hash`. Append-only by trigger.                                | 0003      |

Constraints enforce the lifecycles: a pending definition has no reviewer, a consumed approval has a decision and a consumption time, and only one pending approval may exist per exact call. Details: [ADR 0010](adr/0010-agent-identity-and-sessions.md), [ADR 0011](adr/0011-tool-registry-labels-and-pinning.md), [ADR 0014](adr/0014-approvals.md), [ADR 0015](adr/0015-audit-log-replay-kill-switch.md).

### In the gateway process (lost on restart)

- **Session tracker** (`session-state.ts`): labels seen, call counts and spend per session, and per agent over a 30-minute window. This is the `session.*` and `agent.*` input to the policy ([ADR 0013](adr/0013-session-state-trifecta-budgets.md), [ADR 0018](adr/0018-security-review-hardening.md)).
- **Agent limiter** (`agent-limiter.ts`): token buckets and in-flight counts.
- **Registry snapshot**: the current definition and status of every tool.
- **Open sessions**: MCP transports and their last-use times.

Hot state stays in process by design ([ADR 0003](adr/0003-datastore-postgres-only.md)). The cost is that a restart clears taint, budgets and counters, and only one gateway can run against a database.

## Trust boundaries

```mermaid
flowchart LR
    subgraph Untrusted
        A[Agent and the model behind it]
        C[Content the agent reads<br/>emails, files, pages]
        U[Upstream tool definitions<br/>descriptions, schemas]
    end
    subgraph Trusted["Trusted (operator-controlled)"]
        G[Gateway]
        DB[(Postgres)]
        CFG[Config and policy files]
        OP[Operator via CLI]
    end
    A -- every request authenticated and judged --> G
    U -- pinned and reviewed before use --> G
    C -. reaches the agent only through tool results .-> A
    G --- DB
    CFG --> G
    OP --> DB
```

- **The agent is untrusted.** It may be prompt-injected at any time. Everything it sends is authenticated, size-limited, validated and judged, and nothing it says changes a decision outside the policy's inputs.
- **Tool content is untrusted.** Results of tools labelled `ingests_untrusted` taint the session and the agent, which is what the trifecta rules key on.
- **Upstream definitions are untrusted** until an operator approves their exact hash. Upstream processes themselves are trusted to do what their tools say: Seki controls which calls reach them, not what they do inside.
- **Operators, config and policy are trusted.** Whoever can edit the policy, the config or the database controls the firewall. Every operator action is audited with the operator's name, and the hash chain makes later edits to the log visible ([ADR 0015](adr/0015-audit-log-replay-kill-switch.md)).

The threats at each boundary, with their defences and tests, are in [threat-model.md](threat-model.md). Operating procedures are in [runbook.md](runbook.md).

## Deployment

- **Development:** Postgres in Docker (`compose.yaml`), the gateway and CLI on the host, running the TypeScript sources through `tsx` ([ADR 0007](adr/0007-monorepo-no-build-step.md)).
- **Docker demo:** `compose.demo.yaml` runs the whole stack from one image. esbuild bundles each program into one file (`scripts/bundle.ts`), and the runtime image holds only the bundles, migrations, policy and config, running as a non-root user.
- **Installation:** `deploy/` runs Postgres, the gateway and the dashboard from the published images, with the config and policy mounted from the host ([getting started](getting-started.md)). A version tag builds the images for amd64 and arm64 (`.github/workflows/release.yml`).
- **Single instance.** Run one gateway per database. Session state is in process and audit appends are serialised by an advisory lock.
