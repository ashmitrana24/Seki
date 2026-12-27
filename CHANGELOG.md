# Changelog

Versions follow [semantic versioning](https://semver.org). Before 1.0, a minor version may change the config, the policy format or the database schema; such changes are listed here.

## 0.1.0 (2026-12-27)

First release.

- **Gateway:** authenticates agents, pins tool definitions, validates arguments, applies a deny-by-default policy and records every decision before it takes effect.
- **Upstreams:** local MCP servers over stdio, remote ones over streamable HTTP.
- **Policies:** YAML rules on arguments, capability labels, session history, rates and spend, with human approval, result redaction and a SQL check. `dry_run` mode logs without enforcing.
- **Operators:** a dashboard and the `seki` CLI for approvals, tool review, the kill switch, and audit verification, export and replay.
- **Deployment:** container images for amd64 and arm64, a Compose setup and a [getting-started guide](docs/getting-started.md).
