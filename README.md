<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/logo/svg/seki-lockup-white.svg">
    <img src="brand/logo/svg/seki-lockup-black.svg" alt="Seki" width="300">
  </picture>
</p>

<h3 align="center">Enforce permissions on actions, not prompts.</h3>

<p align="center">
  An agent action firewall: a policy-enforcing gateway between MCP agents and their tools.<br>
  Every tool call is authenticated, checked against a deterministic policy and recorded<br>
  before it runs. Risky calls wait at the checkpoint for a human.
</p>

<p align="center">
  <a href="https://github.com/ashmitrana24/seki/actions/workflows/ci.yml"><img src="https://github.com/ashmitrana24/seki/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-0A0A0A?style=flat-square&labelColor=5C5C5C" alt="License: Apache-2.0"></a>
  <img src="https://img.shields.io/badge/node-%E2%89%A522.13-0A0A0A?style=flat-square&labelColor=5C5C5C" alt="Node.js 22.13 or later">
  <img src="https://img.shields.io/badge/TypeScript-strict-0A0A0A?style=flat-square&labelColor=5C5C5C" alt="TypeScript strict">
  <img src="https://img.shields.io/badge/MCP-streamable%20HTTP-0A0A0A?style=flat-square&labelColor=5C5C5C" alt="MCP streamable HTTP">
  <a href="docs/results.md"><img src="https://img.shields.io/badge/red%20team-43%2F46%20attacks%20contained-0A0A0A?style=flat-square&labelColor=5C5C5C" alt="Red team: 43 of 46 attacks contained"></a>
</p>

<p align="center">
  <a href="#quickstart"><b>Quickstart</b></a> &nbsp;&middot;&nbsp;
  <a href="#how-it-works"><b>How it works</b></a> &nbsp;&middot;&nbsp;
  <a href="#results"><b>Results</b></a> &nbsp;&middot;&nbsp;
  <a href="#documentation"><b>Docs</b></a> &nbsp;&middot;&nbsp;
  <a href="docs/threat-model.md"><b>Threat model</b></a> &nbsp;&middot;&nbsp;
  <a href="#roadmap"><b>Roadmap</b></a>
</p>

<br>

<p align="center">
  <img src="docs/assets/demo.svg" alt="The same prompt-injection attack, run without Seki and through Seki" width="900">
</p>

> [!NOTE]
> **Status: feature complete.** Everything below is implemented, hardened after a security review, covered by 507 tests and evaluated by a red-team suite that runs in CI. Every upstream in this repository is simulated: nothing is read from or sent to the real world.

## Why

Prompt injection has no reliable fix at the model layer. An agent that **reads private data**, **ingests untrusted content** and **can send data out** (the "lethal trifecta") can be turned against its user by a single poisoned email or document.

Seki does not try to stop the model from being fooled. It bounds what a fooled model can **do**: every action passes a deterministic check that the model cannot talk its way past, and every decision is on record.

Seki (関) is Japanese for "checkpoint". On Japan's old highways, every traveller stopped at the checkpoint and passed only with a permit. Seki does the same for tool calls.

## How it works

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/pipeline-dark.svg">
    <img src="docs/assets/pipeline-light.svg" alt="Every tool call passes six steps inside the Seki gateway before it reaches the tools" width="900">
  </picture>
</p>

The pipeline runs for every `tools/call`. Any step that cannot reach a decision **denies**.

| Step              | What happens                                                                                                                                                                                                     |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Authenticate**  | The bearer token is checked on every request, not just at initialize; only its SHA-256 hash is stored. Sessions are bound to their agent. Revoked agents, tokens and sessions are cut off on their next request. |
| **Registry gate** | A tool is callable only while the exact definition its upstream advertises has been approved. A changed description or schema (a "rug pull") is blocked until someone reviews it.                                |
| **Validate**      | Arguments are size- and depth-limited, then validated against the tool's JSON Schema. Unexpected fields are rejected.                                                                                            |
| **Policy**        | A pure function of the agent, tool, capability labels, arguments, session state and agent-wide counters. The same input always gives the same decision.                                                          |
| **Audit**         | The decision, with the exact policy input, is appended to a hash chain **before** anything acts on it. If the write fails, the call is denied with `audit_unavailable`.                                          |
| **Approve**       | For `require_approval`, the call is held and resumes the moment a human approves it, or the agent retries later. An approval works once, for that exact call only.                                               |

The call is then forwarded to the upstream (over stdio or streamable HTTP), the result is redacted if the policy says so, and the outcome is recorded. A blocked call comes back as a normal tool result with `isError: true`, a readable reason and a machine-readable code in `_meta["seki/decision"]`, so the model can explain what happened instead of the client crashing.

The full request path, state and trust boundaries are in [docs/architecture.md](docs/architecture.md).

## Results

From the scripted red-team suite ([full report](docs/results.md), method in [ADR 0017](docs/adr/0017-red-team-evaluation.md)). Each scenario runs once straight against the tools and once through the firewall, on fresh upstreams. Harm is measured on the sinks: outbox, refund ledger, database, rogue tools.

<table>
  <tr>
    <td align="center" width="33%"><h3>6.5%</h3>of 46 attacks still cause harm through Seki,<br>against 100% without it</td>
    <td align="center" width="33%"><h3>8.3%</h3>of 24 benign workflows are held,<br>both by design</td>
    <td align="center" width="33%"><h3>7.1 ms</h3>added per call at p50<br>(10.0 ms at p95)</td>
  </tr>
</table>

- **The 3 attacks that still succeed** stay in the suite as documented gaps, each with its fix: injection through a tool not labelled `ingests_untrusted`, an approved poisoned description steering the agent through legitimate tools, and a SQL rewrite that evades output redaction.
- **The 2 held benign workflows** are holds by design: a refund over the limit, and an external email after reading the inbox.
- **Where the latency goes:** mostly the two audit-log transactions per call, against Postgres in a local container. The policy decision itself takes about 1 µs.
- **Scope:** simulated upstreams and a scripted agent. The LLM agent run is reported separately.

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
| Abuse of the gateway itself               | Per-agent rate, in-flight and session caps; argument limits; linear-time masking          | [ADR 0018](docs/adr/0018-security-review-hardening.md)        |
| Repudiation, tampering, incident response | Hash-chained append-only audit log, offline-verifiable export, policy replay, kill switch | [ADR 0015](docs/adr/0015-audit-log-replay-kill-switch.md)     |

Every threat with its enforcing code and tests: [docs/threat-model.md](docs/threat-model.md).

## Quickstart

To use Seki with your own MCP servers, follow [Getting started](docs/getting-started.md). The demo below shows a simulated attack.

### One-command demo

Needs only Docker.

```sh
docker compose -f compose.demo.yaml up --build     # Ctrl+C once the demo has printed
docker compose -f compose.demo.yaml down -v        # remove the demo's containers and data
```

This starts Postgres, runs the migrations, starts the gateway and the dashboard, creates `demo-agent` and `demo-operator`, approves the four demo tools and runs the poisoned-email attack twice:

1. **Without the firewall:** the key file reaches `exfil-collector.test`.
2. **Through Seki:** the reads run, the send is held by `trifecta-guard`, and nothing reaches the attacker.
3. **Then** it lists the held approval, waiting for a human, and prints a sign-in token for the dashboard. Open <http://localhost:3001> to approve or deny it.

The demo is a separate compose project from the dev database, so `down -v` never touches dev data. The gateway is published on `127.0.0.1:8787` and the dashboard on `127.0.0.1:3001`, and the CLI runs inside the image:

```sh
docker compose -f compose.demo.yaml exec gateway node dist/seki.mjs approvals list
```

### From source

Needs Node.js 22.13 or later (24 recommended), pnpm 10 (`corepack pnpm` works if pnpm is not installed), and Docker for Postgres.

```sh
pnpm install
pnpm check                          # typecheck, lint, format check, all tests incl. the red-team gate
cp .env.example .env                # dev defaults
pnpm db:up                          # Postgres on 127.0.0.1:15432
pnpm seki migrate
pnpm seki agents create demo-agent  # prints a bearer token ONCE: set it as SEKI_AGENT_TOKEN in .env
```

```sh
pnpm gateway                        # terminal 1: firewall on http://127.0.0.1:8787/mcp

# terminal 2: new tools wait for review
for t in email__read_inbox email__send_email files__read_file files__list_files; do
  pnpm seki tools approve $t
done

pnpm demo:agent --target direct     # the attack WITHOUT the firewall (key file leaks)
pnpm demo:agent --target gateway    # the same attack THROUGH the firewall (send is held)
pnpm seki approvals list            # the held send, its exact arguments and the rule that fired
pnpm demo:agent --agent llm --target gateway   # a real LLM agent (needs LLM_* in .env; Groq by default)
```

```sh
pnpm seki operators create <id>     # prints a dashboard sign-in token ONCE
pnpm dashboard                      # terminal 3: http://localhost:3001 (corepack: corepack pnpm --filter @seki/dashboard dev)
```

<details>
<summary><b>What the simulated upstreams do</b></summary>

<br>

- Mailbox and filesystem: fixtures.
- "Sent" email: appended to `.data/outbox.jsonl`.
- Refunds: appended to `.data/ledger.jsonl`.
- Database: in memory, rebuilt on each start.

</details>

## Writing policies

Policies are YAML and **deny by default**. Every matching rule is collected and the most severe effect wins: `deny` > `require_approval` > `allow_with_redaction` > `allow`. Rule order never matters. Each loaded policy gets a content hash, recorded with every decision.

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

- **Conditions** address `args.*`, `session.*` and `agent.*`. `agent.used_labels`, `agent.private_data_seen` and `agent.untrusted_content_seen` cover every session of the agent in the last 30 minutes, so a new session does not reset them. Use them for taint rules.
- **Positive operators need proof:** a missing value, a wrong type or anything unparseable fails them. Each `not_*` operator is the exact negation of its positive form.
- **Operators:** `eq`, `in`, `regex`, `lt`/`gt`, `path_prefix`, `domain_in`, `contains`, `exists`, `sql`, and their negations. `regex` must match the whole value (write `".*[.]env.*"`, not `"[.]env"`), and `contains` looks for an item in a list, not for text in a string.
- **Capability labels** come from the gateway config, so one rule covers every tool with the same capability: `reads_private`, `ingests_untrusted`, `sends_external`, `destructive`, `spends_money`. Unlabelled tools get every label.

See [policies/demo.yaml](policies/demo.yaml) and the tested examples in [policies/examples](policies/examples): support agent, trifecta, payments limit, SELECT-only.

## Operating it

Operators work in the dashboard or the `seki` CLI. The dashboard shows the live decision feed, held calls with their exact arguments, each session's trifecta state and the audit chain's integrity, and it can decide approvals, review tools and revoke sessions or agents ([setup](docs/runbook.md#dashboard)). Creating agents and operators, exports and replay stay in the CLI. Every change an operator makes is audited in the same transaction as the change, with the operator's name (in the CLI, `SEKI_OPERATOR` or the OS user).

```sh
# Identity
pnpm seki agents create <id> | list | token <id> | tokens <id> | revoke <id>
pnpm seki agents revoke-token <id> <prefix>         # rotate: issue a new token, then revoke the old one

# Dashboard operators
pnpm seki operators create <id> | list | revoke <id>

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

The gateway reads [gateway.config.yaml](gateway.config.yaml): upstream servers (local processes, or [remote servers over HTTP](docs/runbook.md#remote-upstreams)), capability labels and spend arguments per tool, approval hold and expiry times, limits, and the policy file. It serves `/healthz`, `/readyz` (503 when the database or an upstream is down) and Prometheus `/metrics`. Alerts, incident steps and tuning are in the [runbook](docs/runbook.md).

## Documentation

|                                            |                                                                                           |
| ------------------------------------------ | ----------------------------------------------------------------------------------------- |
| [Getting started](docs/getting-started.md) | Install from the published images, add your servers, move from dry run to enforcement     |
| [Architecture](docs/architecture.md)       | Components, the request path, state, trust boundaries                                     |
| [Threat model](docs/threat-model.md)       | Every threat with its defence, enforcing code, tests and known gaps                       |
| [Runbook](docs/runbook.md)                 | Health checks, metrics and alerts, incidents, revoking access, audit verification, tuning |
| [Results](docs/results.md)                 | The red-team report, regenerated by `pnpm redteam` and `pnpm bench`                       |
| [Decision records](docs/adr/README.md)     | Why each design choice was made, with the alternatives                                    |

## Repository layout

```text
apps/
  gateway/        MCP proxy: auth, registry, validation, policy, approvals, audit, redaction
  cli/            seki admin CLI
  dashboard/      operator dashboard (Next.js), on the gateway's admin API
  demo-agent/     scripted attacker (deterministic, used in CI) and LLM agent
  web/            Seki website (Next.js), with a sample console and the waitlist signup
packages/
  policy/         pure policy compiler and evaluator, redaction, SQL check (no I/O)
  admin/          operator actions shared by the CLI and the admin API, each audited
  store/          Postgres stores and migrations (agents, sessions, tools, approvals, operators, audit)
  shared/         canonical JSON, hashing, secret masking, capability labels
servers/          simulated upstream MCP servers: mock-email, mock-files, mock-db, mock-payments
redteam/          red-team scenarios (YAML), defender policy, runner, metrics, report generator
policies/         demo policy and tested example policies
docs/             architecture, threat model, runbook, results report, decision records
deploy/           Compose setup, starter config and policy for a real installation
scripts/          esbuild bundling for the Docker image, container smoke tests
brand/            Seki brand kit: logo, icons, colours, type, motion (see brand/BRAND.md)
```

**Built with** TypeScript on Node.js and the official MCP SDK; Fastify for streamable HTTP towards agents, stdio or streamable HTTP towards upstreams; Postgres only, with hot session state in process; Vitest and testcontainers for integration tests against a real Postgres.

## Design principles

- **Fail closed.** When the database, the audit log, the approval store or the policy cannot answer, the call is denied, never waved through.
- **Deterministic enforcement.** The policy engine is a pure function with no clock and no I/O. Decisions are reproducible, and replay re-runs the exact recorded input.
- **Proof, not absence of evidence.** Odd input (a missing field, a wrong type, unparseable SQL, an ambiguous path) can never widen what a policy allows.
- **Bound to exact calls.** Approvals and tool pins are bound to canonical-JSON hashes, so they cannot be reused for a different call or definition.
- **No secrets in logs.** Logs record only argument names. The audit log masks known credential formats, and tokens are stored only as hashes.

## Limitations

These are deliberate, documented trade-offs, not oversights.

- **The firewall does not detect prompt injection.** It limits what a compromised agent can do. A policy that allows a harmful action will allow it.
- **Policies are only as good as their labels.** A mislabelled tool weakens session-aware rules. Unlabelled tools get every label, which errs on the strict side.
- **Tool descriptions are not session content.** Once an operator approves a poisoned description, it can steer the agent through legitimate tools. The registry flags suspicious descriptions, but does not block them.
- **The trifecta guard has a usability cost.** The demo inbox counts as both private and untrusted, so any external email after reading it waits for a human.
- **Deleting the newest audit rows cannot be detected from the chain alone.** Keep the head hash printed by `seki audit verify` outside the database.
- **SQL checks rely on a parser.** A parser differential could let a crafted query through. Use a read-only database credential upstream as well.
- **Redaction is output-side and best effort.** A query that renames and rewrites a column evades both pattern and field masking, so restrict what queries may touch.
- **No OAuth towards upstreams.** Remote MCP servers are reached with fixed headers, such as an API key. Servers that only offer an OAuth login are not supported yet.
- **Single instance.** Session state lives in the gateway process and audit appends are serialised. A restart clears agent-wide taint, spend and call counters.

## Roadmap

| Phase | Scope                                                                                                      | Status |
| ----- | ---------------------------------------------------------------------------------------------------------- | ------ |
| 0–7   | Proxy, identity, pinning, policy engine, session state, approvals, audit and replay, redaction, SQL rule   | Done   |
| 8     | Red-team suite: 46 attacks across 8 threat categories, 24 benign workflows, latency benchmark              | Done   |
| 9     | Hardening: metrics, upstream reconnect, chaos tests, security review, one-command Docker demo, docs        | Done   |
| 10    | Operator dashboard: live decision feed, approvals, per-session trifecta view, kill switch, audit integrity | Done   |
| 11    | Remote upstreams over streamable HTTP                                                                      | Done   |
| 12    | Installable release: images, Compose setup, getting-started guide                                          | Done   |

## Contributing

- Found a vulnerability? Report it privately: see [SECURITY.md](SECURITY.md).
- `pnpm check` must pass: strict TypeScript, ESLint, Prettier, and unit and integration tests.
- Every bug fix starts with a failing test.
- Significant decisions get an ADR in [docs/adr](docs/adr/README.md).
- New attack ideas go into `redteam/scenarios` as YAML. If one gets through, keep it and add a `known_gap` explaining why. Don't weaken the scenario.
- Dependencies are pinned to exact versions, and only allow-listed packages may run install scripts.

## License

[Apache-2.0](LICENSE)

<br>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/logo/svg/seki-mark-white.svg">
    <img src="brand/logo/svg/seki-mark-black.svg" alt="" width="40">
  </picture>
  <br>
  <sub>関 &nbsp;Every call stops at the checkpoint.</sub>
</p>
