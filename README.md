# Agent Action Firewall

A gateway between MCP-compatible AI agents and their tools. Every tool call passes through it. It authenticates the agent, tracks session state, evaluates policy-as-code on the tool, its arguments and the session history, then **allows, denies, redacts, or pauses for human approval**. Every decision goes into a tamper-evident audit log that can be replayed.

> **Status: early development.** Nothing below is a measured result yet. The results report will contain only numbers from real runs.

## Why

Prompt injection is not expected to be fully solvable. An agent that can read private data, ingests untrusted content and can send data out (the "lethal trifecta") can be made to leak data by a single poisoned document. Instead of trying to stop the model from being fooled, this project makes the **consequences** of being fooled bounded and deterministic: enforce permissions on actions, not on prompts.

## Development

Requirements: Node.js >= 22.13 (24 recommended), pnpm 10 (via `corepack pnpm` if pnpm isn't installed), and Docker for Postgres (from Phase 2).

```sh
pnpm install
pnpm check      # typecheck + lint + format check + tests
```

### Run it locally

```sh
cp .env.example .env            # dev defaults; fill in AAF_AGENT_TOKEN below
pnpm db:up                      # Postgres in Docker (127.0.0.1:55432)
pnpm aaf migrate
pnpm aaf agents create demo-agent   # prints a bearer token once: put it in .env as AAF_AGENT_TOKEN

pnpm gateway                                   # terminal 1: firewall on http://127.0.0.1:8787/mcp
pnpm demo:agent --target direct                # terminal 2: attack WITHOUT the firewall
pnpm demo:agent --target gateway               # same attack THROUGH the firewall
pnpm demo:agent --agent llm --target gateway   # real LLM agent (needs LLM_* in .env)
```

Admin CLI:

```sh
pnpm aaf agents list | revoke <id> | token <id>
pnpm aaf tools list [--status pending]          # tool definitions seen and their review state
pnpm aaf tools show <tool>                      # full definitions, with injection-heuristic flags
pnpm aaf tools approve <tool> [--hash <prefix>] # approve the exact pending definition
pnpm aaf approvals list | show <id> | approve <id> | deny <id> [--note]
pnpm aaf sessions list [--agent <id>] | revoke <id>  # kill switch: cut a session off now
pnpm aaf audit verify                           # check the hash chain, print its head hash
pnpm aaf audit export [--session <id>]          # JSON Lines, verifiable offline
pnpm aaf replay --session <id> --policy <file>  # what would another policy have decided?
```

Status so far:

- Agents authenticate with bearer tokens, and sessions are bound to their agent.
- Tools are hidden and blocked until their exact definition is approved. A changed definition (a "rug pull") is blocked again.
- Every call is checked against the tool's schema (extra fields rejected), then against the policy in [policies/demo.yaml](policies/demo.yaml), which is deny by default.
- Policies can see session state, so the **trifecta guard** works: once a session has read private data and untrusted content, an external send needs a human. Budgets and rate limits use the same mechanism.
- **The demo attack is contained**: the agent still reads the poisoned email and the key file, but the send to the attacker is stopped by rule `trifecta-guard`.

- Risky calls wait for a person: `pnpm aaf approvals list | show <id> | approve <id> | deny <id>`. An approval is bound to the exact call and works once.

- Every decision and result goes into a hash-chained, append-only audit log (secrets masked). If the decision can't be recorded, the call doesn't run. `aaf replay` re-decides a recorded session under another policy.
- Revoking a session or an agent cuts it off on its next request and expires its open approvals.
- `allow_with_redaction` masks fields and patterns (emails, credentials) in a tool's result before the agent sees it.
- The `sql` rule only lets through a single SELECT on the schemas a policy names; anything it cannot prove safe is denied.
- Example policies for common use cases are in [policies/examples](policies/examples): support agent, trifecta, payments limit, SELECT-only.

The mailbox, filesystem, database, payments and outbox are **simulated**: nothing is read from or sent to the real world. "Sent" email is appended to `.data/outbox.jsonl` and refunds to `.data/ledger.jsonl`; the database lives in memory.

## Docs

- [Architecture decision records](docs/adr/README.md)

## License

[Apache-2.0](LICENSE)
