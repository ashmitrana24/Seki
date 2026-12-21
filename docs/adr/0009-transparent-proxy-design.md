# ADR 0009: Transparent proxy design

- Status: accepted
- Date: 2026-12-21

## Context

FR1: connect to N upstream MCP servers, merge their tools under namespaced names, forward `tools/list` and `tools/call`, and preserve MCP semantics and error shapes. The agent must not be able to tell the gateway from a direct connection, except where policy intervenes.

## Decision

- **Namespacing:** `<upstream>__<tool>`. Upstream names are restricted to `[a-z0-9-]`, so they can never contain `_`. Splitting at the first `__` is therefore unambiguous, even for tool names that contain `__`.
- **One MCP `Server` per agent session**, created on `initialize` (the SDK's stateful streamable-HTTP pattern). The low-level `Server` is used instead of `McpServer` because a proxy needs raw `tools/list`/`tools/call` handlers. The SDK keeps `Server` for exactly these "advanced use cases".
- **Raw forwarding:** calls go upstream with `client.request("tools/call")`, not `client.callTool()`, so the gateway adds no client-side output-schema validation. Results pass through byte-for-byte equivalent.
- **Error mapping:**
  - unknown or malformed tool name: `InvalidParams` (what the SDK's own servers return)
  - upstream `McpError`: passed through unchanged
  - any other failure (crashed upstream, broken pipe): a generic `InternalError` carrying a `callId`, with details only in the logs (no internals leak to the agent)
- **Startup order:** all upstreams must connect before the HTTP listener opens (fail closed). `/healthz` is liveness. `/readyz` returns 503 unless every upstream is up.
- **Host-header validation** on `/mcp` (DNS-rebinding protection) runs as a Fastify hook. The SDK deprecated its in-transport option in favour of external middleware.
- **Logging:** one structured line per `tools/call` with `callId`, `sessionId`, tool, argument **key names only**, outcome and latency. Argument values can contain private data, so they are never logged.

## Verification

An integration test spawns the real mock servers and runs the same calls (including invalid arguments and tool errors) both directly and through the gateway, then asserts the outcomes are deep-equal.

## Consequences

- Policy, approvals and audit (later phases) slot in between "resolve tool" and "forward" in a single handler.
- Session state is in memory per gateway instance (see ADR 0003).
- Not yet handled: upstream reconnection after a crash (the gateway reports not-ready and returns errors), `listChanged` notifications from upstreams, and resources/prompts proxying (out of scope: the firewall governs tool calls).

## Interview answer (30 seconds)

"I proved transparency with a differential test: the same calls go directly to the upstream and through the gateway, and the results must be identical, errors included. Namespacing is unambiguous by construction. Internal failures become a generic error with a correlation ID, so nothing about the gateway's internals leaks to a possibly compromised agent."
