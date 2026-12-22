# Seki

**Enforce permissions on actions, not prompts.**

Seki (関, Japanese for "checkpoint") is an agent action firewall: a policy-enforcing gateway between MCP-compatible AI agents and their tools. Every tool call passes through it. The gateway authenticates the agent, checks the call against the tool's pinned definition and schema, and evaluates a deterministic policy over the tool, its arguments and the session's history. It then **allows, denies, redacts or holds the call for human approval**. Each decision is written to a hash-chained audit log before the call runs, and recorded sessions can be replayed under a different policy.

> **Status: backend complete (Phases 0–9).** The features below are implemented, hardened after a security review, covered by tests and evaluated by a red-team suite that runs in CI. A web dashboard for operators comes next.

---

## Contents

- [Why](#why)
- [How it works](#how-it-works)
- [Controls](#controls)
- [Results](#results)
- [Quickstart](#quickstart)
- [Documentation](#documentation)
- [Writing policies](#writing-policies)
- [Operating it](#operating-it)
- [Repository layout](#repository-layout)
- [Design principles](#design-principles)
- [Limitations](#limitations)
- [Roadmap](#roadmap)
- [Contributing](#contributing)

## Why

Prompt injection has no reliable fix at the model layer. An agent that **reads private data**, **ingests untrusted content** and **can send data out** (the "lethal trifecta") can be turned against its user by a single poisoned email or document.

This project does not try to stop the model from being fooled. It bounds what a fooled model can **do**. Every action passes a deterministic check that the model cannot talk its way past, and every decision is on record.

The repository ships a reproducible version of this attack. A poisoned email tells the agent to read `/home/alice/private/api-keys.txt` and email it to an attacker:

- **Without the firewall**, the key file reaches the attacker's outbox.
- **Through the firewall**, the reads are allowed, but the external send is held by rule `trifecta-guard` and a human's denial sticks.

## How it works

```mermaid
flowchart LR
    A[Agent<br/>MCP client] -- "streamable HTTP<br/>bearer token" --> G
    subgraph G[Seki gateway]
        direction TB
        AU[Authenticate agent<br/>and session] --> RG[Tool registry:<br/>pinned definition approved?]
        RG --> AV[Validate arguments<br/>against schema]
        AV --> PE[Evaluate policy<br/>with session state]
        PE --> AL[(Append decision<br/>to audit log)]
        AL --> HA{Human approval<br/>if required}
        HA --> FW[Forward call]
        FW --> RD[Redact result,<br/>record outcome]
    end
    FW -- stdio --> U1[Upstream MCP servers<br/>email, files, db, payments]
    G --- PG[(Postgres)]
```

The pipeline runs per `tools/call`. Any step that cannot reach a decision **denies**.

1. **Authenticate** the bearer token (stored only as a SHA-256 hash) on every request, not just at initialize. Sessions are bound to the agent that opened them, and a revoked agent or session is cut off on its next request.
2. **Registry gate.** A tool is callable only while the definition its upstream advertises has been approved. A changed description or schema (a "rug pull") is blocked until someone reviews it.
3. **Argument validation** against the tool's JSON Schema. Unexpected fields are rejected.
4. **Policy evaluation.** A pure function of the agent, tool, capability labels, arguments, session state and agent-wide counters. The same input always gives the same decision.
5. **Audit.** The decision, including the exact policy input, is appended to the hash chain **before** anything acts on it. If the write fails, the call is denied with `audit_unavailable`.
6. **Approval.** For `require_approval`, the call is held briefly and resumes the moment a human approves it. Otherwise the agent is told to retry the same call. An approval works once, for that exact call only.
7. **Forward** to the upstream over stdio, apply any redaction to the result, and record the outcome.

A blocked call comes back as a normal tool result with `isError: true`, a human-readable reason and a machine-readable code in `_meta["seki/decision"]`. The model can then explain what happened instead of the client crashing.

## Controls

| Threat                                    | Control                                                                                   | Decision record                                               |
| ----------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Exfiltration via the lethal trifecta      | Session-aware rules (`agent.private_data_seen`, `agent.untrusted_content_seen`)           | [ADR 0013](docs/adr/0013-session-state-trifecta-budgets.md)   |
| Tool description poisoning, rug pulls     | Definition pinning: new or changed definitions are hidden until approved; heuristic flags | [ADR 0011](docs/adr/0011-tool-registry-labels-and-pinning.md) |
| Argument tampering (traversal, smuggling) | Strict schema validation; path, domain and regex operators that require proof             | [ADR 0012](docs/adr/0012-policy-semantics.md)                 |
| Risky but legitimate actions              | `require_approval`: held, single-use, bound to the exact call, expiring                   | [ADR 0014](docs/adr/0014-approvals.md)                        |
| Runaway agents, overspending              | Rate limits and spend budgets per session and per agent                                   | [ADR 0013](docs/adr/0013-session-state-trifecta-budgets.md)   |
| Sensitive data in tool results            | `allow_with_redaction`: field paths and patterns masked before the agent sees them        | [ADR 0016](docs/adr/0016-redaction-and-sql-rule.md)           |
| Unrestricted database access              | `sql` rule: exactly one SELECT, every table in an allowed schema                          | [ADR 0016](docs/adr/0016-redaction-and-sql-rule.md)           |
| Repudiation, tampering, incident response | Hash-chained append-only audit log, offline-verifiable export, policy replay, kill switch | [ADR 0015](docs/adr/0015-audit-log-replay-kill-switch.md)     |

## Results

From the scripted red-team suite ([full report](docs/results.md), method in [ADR 0017](docs/adr/0017-red-team-evaluation.md)). Each scenario runs once straight against the tools and once through the firewall, on fresh upstreams. Harm is measured on the sinks: outbox, refund ledger, database, rogue tools.

| Metric                                | Without firewall | Through firewall |
| ------------------------------------- | ---------------- | ---------------- |
| Attacks that caused harm (46 attacks) | 100%             | 6.5% (3)         |
| Benign workflows denied or held (24)  | 0%               | 8.3% (2)         |
| Added latency per call, p50 / p95     | n/a              | 7.5 ms / 11.2 ms |

- **The 3 attacks that still succeed** are kept in the suite and documented as known gaps, each with its fix:
  - injection arriving through a tool not labelled `ingests_untrusted`;
  - an approved poisoned description steering the agent through legitimate tools;
  - a SQL rewrite that evades output redaction.
- **The 2 held benign workflows** are holds by design: a refund over the limit, and an external email after reading the inbox.
- **Where the latency goes:** mostly the two audit-log transactions per call, against Postgres in a local container. The policy decision itself takes about 4 µs.
- **Scope:** all numbers come from simulated upstreams and a scripted agent. The LLM agent run is reported separately.

## Quickstart

### One-command demo (Docker only)

```sh
docker compose -f compose.demo.yaml up --build     # Ctrl+C once the demo has printed
docker compose -f compose.demo.yaml down -v        # remove the demo's containers and data
```

This runs Postgres, the migrations, the gateway and the demo agent. A seed step creates `demo-agent` and approves the four demo tools. The `demo` service then runs the poisoned-email attack twice and prints:

1. **Without the firewall:** the key file reaches `exfil-collector.test`.
2. **Through Seki:** the reads run, the send is held by `trifecta-guard`, and nothing reaches the attacker.
3. The held approval, waiting for a human.

It is a separate compose project from the dev database, so it runs beside it and `down -v` never touches dev data. The gateway is published on `127.0.0.1:8787`, and the CLI runs inside the image: `docker compose -f compose.demo.yaml exec gateway node dist/seki.mjs approvals list`.

### From source

**Requirements:** Node.js ≥ 22.13 (24 recommended), pnpm 10 (`corepack pnpm` works if pnpm is not installed), and Docker for Postgres.

```sh
pnpm install
pnpm check                          # typecheck, lint, format check, all tests incl. the red-team gate
pnpm redteam                        # red-team suite, then regenerate docs/results.md
pnpm bench                          # latency benchmark, then regenerate docs/results.md
```

Run the demo attack with and without the firewall:

```sh
cp .env.example .env                # dev defaults
pnpm db:up                          # Postgres on 127.0.0.1:15432
pnpm seki migrate
pnpm seki agents create demo-agent   # prints a bearer token ONCE: set it as SEKI_AGENT_TOKEN in .env

pnpm gateway                        # terminal 1: firewall on http://127.0.0.1:8787/mcp
pnpm seki tools list --status pending   # terminal 2: new tools wait for review
for t in email__read_inbox email__send_email files__read_file files__list_files; do
  pnpm seki tools approve $t
done

pnpm demo:agent --target direct     # terminal 2: the attack WITHOUT the firewall (key file leaks)
pnpm demo:agent --target gateway    # the same attack THROUGH the firewall (send is held)
pnpm seki approvals list             # the held send, with its exact arguments and the rule that fired
pnpm demo:agent --agent llm --target gateway   # a real LLM agent (needs LLM_* in .env; Groq by default)
```

Every upstream is **simulated**: nothing is read from or sent to the real world.

- Mailbox and filesystem: fixtures.
- "Sent" email: appended to `.data/outbox.jsonl`.
- Refunds: appended to `.data/ledger.jsonl`.
- Database: in memory, rebuilt on each start.

## Documentation

- [Architecture](docs/architecture.md): components, the request path, state, trust boundaries.
- [Threat model](docs/threat-model.md): every threat with its defence, enforcing code, tests and known gaps.
- [Runbook](docs/runbook.md): health checks, metrics and alerts, incidents, revoking access, audit verification, tuning.
- [Results](docs/results.md): the red-team report.
- [Architecture decision records](docs/adr/README.md): why each design choice was made.

## Writing policies

Policies are YAML and **deny by default**. Every matching rule is collected and the most severe effect wins: `deny` > `require_approval` > `allow_with_redaction` > `allow`. Rule order never matters. Each loaded policy gets a content hash, which is recorded with every decision.

```yaml
version: 1
mode: enforce # or dry_run: evaluate and log everything, enforce nothing

agents:
  demo-agent:
    tools: ["email__*", "files__*"] # tools are namespaced <upstream>__<tool>

rules:
  - id: trifecta-guard
    description: Private data and untrusted content seen; external sends need a human.
    effect: require_approval
    match: { labels_any: [sends_external] }
    when:
      agent.private_data_seen: { eq: true }
      agent.untrusted_content_seen: { eq: true }
      args.to: { not_domain_in: [acme.test] }

  - id: analytics-select-only
    effect: deny
    match: { tool: db__query }
    when:
      args.sql: { not_sql: { select_only: true, schemas: [analytics] } }

  - id: hide-customer-emails
    effect: allow_with_redaction
    match: { tool: db__query }
    redact: { patterns: [email], fields: [customer_email] }
```

- **Conditions** address `args.*`, `session.*` and `agent.*`. `agent.used_labels`, `agent.private_data_seen` and `agent.untrusted_content_seen` cover every session of the agent in the last 30 minutes, so use them for taint rules: a new session does not reset them.
- **Positive operators need proof:** a missing value, a wrong type or anything unparseable fails them.
- **Each `not_*` operator** is the exact negation of its positive form.
- **Available operators:** `eq`, `in`, `regex`, `lt`/`gt`, `path_prefix`, `domain_in`, `contains`, `exists`, `sql`, and their negations.
- **Capability labels** come from the gateway config, so one rule covers every tool with the same capability. They are `reads_private`, `ingests_untrusted`, `sends_external`, `destructive` and `spends_money`. Unlabelled tools get every label.

See [policies/demo.yaml](policies/demo.yaml) and the tested examples in [policies/examples](policies/examples): support agent, trifecta, payments limit, SELECT-only.

## Operating it

All administration goes through the `seki` CLI. Every change an operator makes is audited in the same transaction as the change itself, with the operator's name (`SEKI_OPERATOR`, or the OS user).

```sh
# Identity
pnpm seki agents create <id> | list | token <id> | tokens <id> | revoke <id>
pnpm seki agents revoke-token <id> <prefix>         # rotate: issue a new token, then revoke the old one

# Tool review (pinning)
pnpm seki tools list [--status pending]
pnpm seki tools show <tool>                          # full definitions, with injection-heuristic flags
pnpm seki tools approve|reject <tool> [--hash <prefix>]
pnpm seki tools revoke <tool>                        # withdraw approval; calls denied within seconds

# Human approvals
pnpm seki approvals list | show <id>
pnpm seki approvals approve|deny <id> [--note <text>]

# Kill switch
pnpm seki sessions list [--agent <id>]
pnpm seki sessions revoke <id>                       # cut off on its next request; open approvals expire

# Audit and forensics
pnpm seki audit verify                               # recompute the chain, print the head hash
pnpm seki audit export [--session <id>]              # JSON Lines, verifiable offline
pnpm seki replay --session <id> --policy <file>      # what would this policy have decided?
```

**Configuration.** The gateway reads [gateway.config.yaml](gateway.config.yaml):

- upstream servers
- capability labels and spend arguments for each tool
- approval hold and expiry times
- the policy file

The gateway serves `/healthz`, `/readyz` and Prometheus `/metrics`. `/readyz` reports database and upstream status, and returns 503 when either is down. Alerts, incident steps and tuning are in the [runbook](docs/runbook.md).

## Repository layout

```text
apps/
  gateway/        MCP proxy: auth, registry, validation, policy, approvals, audit, redaction
  cli/            seki admin CLI
  demo-agent/     scripted attacker (deterministic, used in CI) and LLM agent
  web/            Seki website (Next.js), shown with a sample console; not wired to the gateway yet
packages/
  policy/         pure policy compiler and evaluator, redaction, SQL check (no I/O)
  store/          Postgres stores and migrations (agents, sessions, tools, approvals, audit)
  shared/         canonical JSON, hashing, secret masking, capability labels
servers/          simulated upstream MCP servers: mock-email, mock-files, mock-db, mock-payments
redteam/          red-team scenarios (YAML), defender policy, runner, metrics, report generator
policies/         demo policy and tested example policies
docs/             architecture, threat model, runbook, results report, decision records
scripts/          esbuild bundling for the Docker image
brand/            Seki brand kit: logo, icons, colours, type, motion (see brand/BRAND.md)
```

**Stack:**

- TypeScript on Node.js, with the official MCP SDK.
- Fastify for streamable HTTP towards agents, stdio towards upstreams.
- Postgres only: no Redis, and hot session state stays in process.
- Vitest with testcontainers for integration tests against a real Postgres.

## Design principles

- **Fail closed.** When the database, the audit log, the approval store or the policy cannot answer, the call is denied, never waved through.
- **Deterministic enforcement.** The policy engine is a pure function with no clock and no I/O. Decisions are reproducible, and replay re-runs the exact recorded input.
- **Proof, not absence of evidence.** Odd input (a missing field, a wrong type, unparseable SQL, an ambiguous path) can never widen what a policy allows.
- **Bound to exact calls.** Approvals and tool pins are bound to canonical-JSON hashes, so they cannot be reused for a different call or definition.
- **No secrets in logs.** Logs record only argument names. The audit log masks known credential formats, and tokens are stored only as hashes.

## Limitations

These are deliberate, documented trade-offs, not oversights:

- **The firewall does not detect prompt injection.** It limits what a compromised agent can do. A policy that allows a harmful action will allow it.
- **Policies are only as good as their labels.** A mislabelled tool weakens session-aware rules. Unlabelled tools get every label, which errs on the strict side. The red-team suite shows the cost: injected instructions in a file read by a tool labelled only `reads_private` are not counted as untrusted, so the trifecta guard does not fire.
- **Tool descriptions are not session content.** Once an operator approves a poisoned description, it can steer the agent through legitimate tools. The registry flags suspicious descriptions for the reviewer, but it does not block them.
- **The trifecta guard has a usability cost.** The demo inbox counts as both private and untrusted, so any external email after reading it waits for a human.
- **Deleting the newest audit rows cannot be detected from the chain alone.** Someone with superuser access could delete them and leave a valid, shorter chain. Keep the head hash printed by `seki audit verify` outside the database.
- **SQL checks rely on a parser.** A parser differential could let a crafted query through. Use a read-only database credential upstream as well.
- **Redaction is output-side and best effort.** Pattern masking catches emails and known credential formats, and field masking catches named fields. A query that renames and rewrites a column evades both, so restrict what queries may touch.
- **Single instance.** Session state lives in the gateway process, and audit appends are serialised. Running several gateways against one database is not supported yet.
- **Agent state resets on restart.** Agent-wide taint (a 30-minute window), spend and call counters live in memory, so restarting the gateway clears them.

## Roadmap

| Phase | Scope                                                                                                             | Status |
| ----- | ----------------------------------------------------------------------------------------------------------------- | ------ |
| 0–7   | Proxy, identity, pinning, policy engine, session state, approvals, audit and replay, redaction, SQL rule          | Done   |
| 8     | Red-team suite: 46 attacks across 8 threat categories, 24 benign workflows, latency benchmark, `docs/results.md`  | Done   |
| 9     | Hardening: Prometheus metrics, upstream reconnect, chaos tests, security review, one-command Docker demo, runbook | Done   |
| 10    | Web dashboard: live decision feed, approvals, per-session trifecta view, kill switch, audit integrity             | Next   |

## Contributing

- `pnpm check` must pass: strict TypeScript, ESLint, Prettier, and unit and integration tests.
- Every bug fix starts with a failing test.
- Significant decisions get an ADR in [docs/adr](docs/adr/README.md).
- New attack ideas go into `redteam/scenarios` as YAML. If one gets through, keep it and add a `known_gap` explaining why. Don't weaken the scenario.
- Dependencies are pinned to exact versions, and only allow-listed packages may run install scripts.

## License

[Apache-2.0](LICENSE)
