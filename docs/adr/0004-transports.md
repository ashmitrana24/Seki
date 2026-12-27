# ADR 0004: Streamable HTTP towards agents, stdio towards upstreams

- Status: accepted
- Date: 2026-12-21

## Context

MCP supports stdio and streamable HTTP. The firewall must authenticate each agent with a real, scoped credential and run in Docker Compose.

## Decision

- **Agent → firewall:** streamable HTTP. Each agent sends `Authorization: Bearer <token>`. Tokens are stored as SHA-256 hashes. The MCP session ID is bound to the authenticated agent.
- **Firewall → upstream:** stdio. The firewall spawns each configured upstream MCP server as a child process.

Later additions: a stdio-in adapter (so desktop MCP clients can use the firewall) and HTTP upstreams (done: [ADR 0022](0022-http-upstreams.md)).

## Alternatives considered

- **stdio on both sides first**: the simplest proxy, but agent identity would come from config, not a credential. That makes the authn story weak.
- **Both transports on both sides from day 1**: about a week of extra work before any security feature exists.

## Consequences

- Real authentication, plus a natural place for request IDs, health checks and metrics.
- Spawned stdio upstreams inherit only the environment we pass. Secrets are scoped per upstream.
- Holding a `tools/call` open while waiting for human approval works naturally over HTTP.

## Interview answer (30 seconds)

"The agent side is where identity matters, so I used HTTP with bearer tokens and bound each MCP session to the agent that opened it. That prevents one agent from using another's session. Upstreams are local child processes, so stdio is simplest and keeps their credentials out of the agent's reach."
