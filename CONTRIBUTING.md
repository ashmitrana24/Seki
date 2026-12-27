# Contributing

Found a vulnerability? Report it privately: see [SECURITY.md](SECURITY.md).

## Run from source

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

The development database and an installation from [getting started](docs/getting-started.md) share the Compose project name `seki`. To run both on one machine, set `COMPOSE_PROJECT_NAME` to another name for the installation. Otherwise they share one database volume, and `down -v` in either deletes it.

The demo servers are simulated:

- Mailbox and filesystem: fixtures.
- "Sent" email: appended to `.data/outbox.jsonl`.
- Refunds: appended to `.data/ledger.jsonl`.
- Database: in memory, rebuilt on each start.

## Changes

- `pnpm check` must pass: strict TypeScript, ESLint, Prettier, and unit and integration tests. The integration tests need Docker.
- Every bug fix starts with a failing test.
- Significant decisions get an ADR in [docs/adr](docs/adr/README.md).
- New attack ideas go into `redteam/scenarios` as YAML. If one gets through, keep it and add a `known_gap` explaining why. Don't weaken the scenario.
- Dependencies are pinned to exact versions, and only allow-listed packages may run install scripts.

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
