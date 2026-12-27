# ADR 0022: Remote upstreams over streamable HTTP

- Status: accepted
- Date: 2026-12-27

## Context

ADR 0004 started with stdio upstreams and left HTTP for later. Many hosted MCP servers are only reachable over HTTP, so they could not sit behind Seki. A remote server differs from a child process in three ways: it needs a credential, its traffic crosses a network, and nothing on our side closes when it goes away.

## Decision

- **`transport: http`** on an upstream, with `url` and `headers`. `transport` defaults to `stdio`, so existing configs keep working.
- **Credentials come from the environment.** `${NAME}` in a header value is replaced at startup. A missing or empty variable stops the gateway, with an error that names the variable and never the value.
- **HTTPS only.** Plain HTTP is accepted for loopback addresses, or with `allowInsecureHttp: true` on a private network the operator trusts.
- **No redirects are followed**, so the headers only ever reach the configured URL.
- **A failed request starts a ping, not a reconnect.** The connection is dropped only if the ping gets no answer. An agent can provoke a 4xx or 5xx with its arguments, and reconnecting would cut off every other agent's calls in flight. Idle connections are pinged every `healthCheckSeconds` (default 30).
- **Reconnecting works as for stdio**: the same backoff, and tool definitions are checked against their pins before the upstream serves calls.
- **Failed calls are never repeated.** The upstream may have run them.
- **Errors are cleaned before they are logged.** Error response bodies are dropped and header values are cut out of messages.

## Alternatives considered

- **OAuth to upstreams**: needed by some hosted servers, but it brings a browser login, token storage and refresh. Static headers cover servers that issue API keys or long-lived tokens. Later.
- **Reconnect on any HTTP error**: simpler, but gives one agent a way to interrupt the others.
- **A bridge process per remote server** (stdio to HTTP): no gateway changes, but one more process that holds the credential, outside Seki's checks.

## Consequences

- Servers that only offer OAuth login are not supported yet.
- All agents share one upstream credential. The upstream sees Seki, not the agent; the audit log records which agent made each call.
- A remote server can change its tools without any outage. As with stdio, the change is noticed at the next `tools/list` or reconnect, not by the ping.

## Interview answer (30 seconds)

"Remote servers need a credential and fail silently, so most of the work is there. Credentials come from the environment, never follow a redirect and are cut out of logged errors. When a request fails I ping the server before dropping the connection, because otherwise one agent could send bad arguments and disconnect everybody. And I never retry a tool call, because it may already have run."
