# ADR 0001: TypeScript on Node.js

- Status: accepted
- Date: 2026-12-21

## Context

The firewall is an MCP proxy. It must act as an MCP **server** towards the agent and as an MCP **client** towards every upstream tool server, over stdio and streamable HTTP, while preserving MCP semantics and error shapes (FR1). The project is built solo, so SDK maturity matters more than raw performance.

## Decision

TypeScript (strict mode) on Node.js 24 LTS (engines `>=22.12`), using the official `@modelcontextprotocol/sdk`.

## Alternatives considered

- **Go**: a natural fit for a gateway with a strong infra signal, but the official Go MCP SDK is younger and has fewer proxy examples. More glue code for no product gain at demo scale.
- **Python**: mature SDK (FastMCP) and fast to prototype, but async proxying is fiddlier and it reads less like backend systems work.
- **Java/Spring Boot**: an official SDK exists, but it brings the most boilerplate and the slowest iteration.

## Consequences

- The TypeScript SDK is the MCP reference implementation, so new protocol features land there first.
- Single-threaded event loop: policy evaluation must stay cheap and synchronous (target p95 < 20 ms, NFR). Heavy work must not block it.
- Strict compiler flags (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`) catch whole bug classes at compile time.
- TS 6.0 is pinned, not 7.x (native port), because `typescript-eslint` supports `<6.1`. Revisit when it adds TS 7 support.

## Interview answer (30 seconds)

"A proxy needs both MCP client and server on both transports. The TypeScript SDK is the reference implementation, so it had the most complete coverage of exactly that. Policy evaluation is a pure, synchronous function, so the event loop isn't a bottleneck. I measured the overhead instead of assuming it."
