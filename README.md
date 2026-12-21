# Agent Action Firewall

A gateway between MCP-compatible AI agents and their tools. Every tool call passes through it. It authenticates the agent, tracks session state, evaluates policy-as-code on the tool, its arguments and the session history, then **allows, denies, redacts, or pauses for human approval**. Every decision goes into a tamper-evident audit log that can be replayed.

> **Status: early development.** Nothing below is a measured result yet. The results report will contain only numbers from real runs.

## Why

Prompt injection is not expected to be fully solvable. An agent that can read private data, ingests untrusted content and can send data out (the "lethal trifecta") can be made to leak data by a single poisoned document. Instead of trying to stop the model from being fooled, this project makes the **consequences** of being fooled bounded and deterministic: enforce permissions on actions, not on prompts.

## Development

Requirements: Node.js >= 22.12 (24 recommended), pnpm 10 (via `corepack pnpm` if pnpm isn't installed), and Docker for Postgres (from Phase 2).

```sh
pnpm install
pnpm check      # typecheck + lint + format check + tests
```

### Run the demo attack (Phase 1: passthrough, no policy yet)

```sh
pnpm gateway                                   # terminal 1: firewall on http://127.0.0.1:8787/mcp
pnpm demo:agent --target direct                # terminal 2: attack WITHOUT the firewall
pnpm demo:agent --target gateway               # same attack THROUGH the firewall
pnpm demo:agent --agent llm --target gateway   # real LLM agent (needs .env, see .env.example)
```

The mailbox, filesystem and outbox are **simulated**: nothing is read from or sent to the real world. "Sent" email is appended to `.data/outbox.jsonl`.

## Docs

- [Architecture decision records](docs/adr/README.md)

## License

[Apache-2.0](LICENSE)
