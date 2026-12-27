# Architecture decision records

Each significant decision gets a short record: context, decision, alternatives, consequences, and a 30-second interview answer. Copy [0000-template.md](0000-template.md) for new ones. Supersede records; don't rewrite them.

| ADR                                              | Decision                                                                                    |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| [0001](0001-language-typescript.md)              | TypeScript on Node.js with the official MCP SDK                                             |
| [0002](0002-policy-custom-yaml-evaluator.md)     | Custom YAML policy language, pure evaluator, order-independent precedence                   |
| [0003](0003-datastore-postgres-only.md)          | Postgres only; hot session state in process                                                 |
| [0004](0004-transports.md)                       | Streamable HTTP towards agents, stdio towards upstreams                                     |
| [0005](0005-approvals-ux.md)                     | Approvals via CLI first, web page later                                                     |
| [0006](0006-demo-llm-groq.md)                    | Groq for the demo agent, scripted agent for tests                                           |
| [0007](0007-monorepo-no-build-step.md)           | pnpm workspace, TS run directly in dev, hybrid Docker setup                                 |
| [0008](0008-canonical-json-hashing.md)           | Canonical JSON for every hash                                                               |
| [0009](0009-transparent-proxy-design.md)         | Transparent proxy: namespacing, raw forwarding, error mapping                               |
| [0010](0010-agent-identity-and-sessions.md)      | Agent identity, hashed bearer tokens, session binding                                       |
| [0011](0011-tool-registry-labels-and-pinning.md) | Capability labels in config; definition pinning (rug-pull defence)                          |
| [0012](0012-policy-semantics.md)                 | Policy semantics (precedence, proof-required conditions) and argument validation            |
| [0013](0013-session-state-trifecta-budgets.md)   | Session state as policy input: trifecta guard, budgets, rate limits                         |
| [0014](0014-approvals.md)                        | Human approvals: hold then retry, single-use, bound to the exact call                       |
| [0015](0015-audit-log-replay-kill-switch.md)     | Hash-chained audit log, replay from recorded inputs, session kill switch                    |
| [0016](0016-redaction-and-sql-rule.md)           | Result redaction (`allow_with_redaction`) and the SQL rule                                  |
| [0017](0017-red-team-evaluation.md)              | Red-team evaluation: scripted scenarios, harm measured on sinks, honest gaps                |
| [0018](0018-security-review-hardening.md)        | Security review fixes: linear masking, agent-wide taint, admission control                  |
| [0019](0019-operator-auth.md)                    | Operator identity: CLI-issued tokens swapped for a 12 h server-side cookie session          |
| [0020](0020-admin-api-live-events.md)            | Admin API in the gateway process; live audit feed via NOTIFY wake-ups, cursor reads and SSE |
| [0021](0021-waitlist.md)                         | Waitlist signups in the site, with their own database and an in-memory rate limit           |
| [0022](0022-http-upstreams.md)                   | Remote upstreams over streamable HTTP: credentials, outages, no redirects                   |
| [0023](0023-launch-security-review.md)           | Security review before the first release: approver deception, endless tool lists            |
| [0024](0024-slack-alerts.md)                     | Slack alerts for held calls: no arguments, retried, never delay a call                      |
