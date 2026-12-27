# Runbook

How to watch, operate and recover a Seki gateway. Commands are written for a source checkout. In an installation from the images, replace `pnpm seki` with `docker compose exec gateway seki`; in the demo, with `docker compose -f compose.demo.yaml exec gateway seki`. Backup and upgrade steps are in [getting started](getting-started.md#backup-restore-and-upgrade). Every operator command is audited with the operator's name (`SEKI_OPERATOR`, or the OS user), so set `SEKI_OPERATOR` to your own name.

How the pieces fit is in [architecture.md](architecture.md); what each defence is for is in [threat-model.md](threat-model.md).

## Commands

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

The dashboard covers approvals, tool review and revoking sessions and agents. Creating agents and operators, exports and replay are only in the CLI.

## Health checks

| Endpoint       | Returns                                                                                                                 | Use it for                            |
| -------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| `GET /healthz` | 200 `{"status":"ok"}` while the process serves HTTP.                                                                    | Liveness: restart if it fails.        |
| `GET /readyz`  | 200 when Postgres answers and every upstream is connected; otherwise 503, with `database` and per-upstream `upstreams`. | Readiness: route traffic only on 200. |

Both endpoints are subject to the Host check, so probe them with an allowed Host header (`127.0.0.1:<port>` by default).

## Metrics and alerts

`GET /metrics` serves Prometheus text format. Set `SEKI_METRICS_TOKEN` to require `Authorization: Bearer <token>`.

| Metric                              | Labels             | Alert when                                                                                                                             |
| ----------------------------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| `seki_audit_write_failures_total`   | `kind`             | **Any increase.** Calls are being denied with `audit_unavailable`. Check the database.                                                 |
| `seki_alert_failures_total`         | none               | A sustained rise. Held calls are not reaching Slack; see [alerts](#alerts-for-held-calls).                                             |
| `seki_upstream_up`                  | `upstream`         | 0 for more than a minute. That upstream's tools fail until it reconnects.                                                              |
| `seki_approvals_pending`            | none               | Above 0 for longer than `approvals.ttlSeconds`, or NaN (the database cannot be read). Someone needs to decide.                         |
| `seki_tool_calls_total`             | `tool`, `outcome`  | A jump in `policy_deny`, `approval_pending` or `tool_not_approved` for one tool: an attack, or a policy or registry change gone wrong. |
| `seki_upstream_errors_total`        | `upstream`, `kind` | A sustained rate of `kind="failure"`: the upstream is crashing or timing out.                                                          |
| `seki_tool_call_duration_seconds`   | `tool`             | p95 rising without approval holds: database or upstream latency. Holds of up to `approvals.holdSeconds` are normal.                    |
| `seki_policy_eval_duration_seconds` | none               | p99 above 1 ms. Evaluation normally takes microseconds; a rise means a very large policy or argument.                                  |
| `seki_sessions_active`              | none               | Near `server.maxSessions`. New sessions will be refused.                                                                               |

Outcome values are `ok`, `tool_error`, `error`, or a denial code from `apps/gateway/src/denial.ts`. Calls to unknown tools are counted under one `tool` label, so agents cannot create label values.

## Logs

The gateway writes one JSON object per line (pino) to stdout. Each `tools/call` line carries `callId`, `agentId`, `sessionId`, `tool`, `argKeys` (argument names only, never values), `decision`, `ruleId`, `outcome` and `latencyMs`. Set `LOG_LEVEL` (default `info`). Pipe through `pnpm exec pino-pretty` to read them by eye.

The `callId` in a log line is the `callId` in the audit log and in the denial an agent receives, so one id links all three.

## Incidents

### Database down

- **Symptoms:** `/readyz` returns 503 with `"database":"down"`; `seki_audit_write_failures_total` rises; agents get `audit_unavailable`, `approval_unavailable` or 503 `Authentication unavailable`.
- **Behaviour:** the gateway fails closed. No call runs without its decision on record. Nothing needs to be done on the gateway side.
- **Recover:** bring Postgres back. The gateway reconnects on its next query, and `/readyz` returns to 200. Agents retry their calls.

### Upstream down

- **Symptoms:** `seki_upstream_up{upstream="…"}` is 0; `/readyz` returns 503; agents get `Upstream for tool … is unavailable`.
- **Behaviour:** the gateway retries with backoff from 0.5 s up to 30 s. When the upstream returns, its tools are re-listed and re-synced before it serves calls. A tool whose definition changed meanwhile is held back as pending.
- **Recover:** fix the upstream (for stdio, its stderr appears in the gateway log, masked; for HTTP, look for `upstream health check failed` and `upstream reconnect failed`). `HTTP 401` or `403` there means the credential was refused: correct the environment variable and restart the gateway. Then check `pnpm seki tools list --status pending` for anything that changed.
- **At startup**, an upstream that cannot start stops the gateway. Fix it and start again.

### Remote upstreams

```yaml
upstreams:
  - name: crm
    transport: http
    url: https://mcp.example.com/mcp
    headers:
      Authorization: "Bearer ${CRM_TOKEN}" # from the gateway's environment
    healthCheckSeconds: 30 # optional, this is the default
```

- The gateway does not start if a variable is missing, or if the URL is plain `http://` to a host that is not loopback. `allowInsecureHttp: true` lifts the second rule: use it only on a private network you trust.
- Redirects are refused. Configure the final URL.
- To rotate a credential, change the variable and restart the gateway.

### Gateway restart

A restart is safe, but it clears in-process state: taint (`agent.*` and `session.*`), spend and call counters, and open sessions. Agents reconnect and start new sessions. Restart to load a changed policy or config, and expect budgets to start again from zero.

### Suspected compromised agent

1. `pnpm seki agents revoke <id>`. Every token of the agent stops working on its next request, mid-session included, and its pending approvals can no longer run.
2. `pnpm seki sessions list --agent <id>` to see what it was doing.
3. `pnpm seki audit export --session <session-id>` for each session, and keep the files.
4. `pnpm seki replay --session <session-id> --policy <stricter.yaml>` to check whether a stricter policy would have stopped it.

## Revoking access

| To stop                   | Command                                       | Takes effect                                                                                                 |
| ------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| An agent (all its tokens) | `pnpm seki agents revoke <id>`                | On its next request.                                                                                         |
| One token                 | `pnpm seki agents revoke-token <id> <prefix>` | On the token's next request. The agent and its other tokens keep working.                                    |
| One session               | `pnpm seki sessions revoke <id>`              | On the session's next request. Its open approvals expire. New sessions still work.                           |
| An operator               | `pnpm seki operators revoke <id>`             | On their next dashboard request; an open live feed closes within 15 s.                                       |
| One tool                  | `pnpm seki tools revoke <tool>`               | Within `registry.statusRefreshSeconds` (default 5 s), for every agent. Re-approve with `seki tools approve`. |

## Dashboard

The dashboard (`pnpm dashboard`, port 3001) covers tool review, approvals, revoking sessions and agents, and audit verification. It needs the `admin` section of the gateway config, and `ADMIN_URL` if the admin API is not on `http://127.0.0.1:8788`.

1. `pnpm seki operators create <id>` prints a sign-in token once. Give each person their own: actions are audited under the operator's id.
2. The token opens a 12-hour session. To replace a lost or leaked token, revoke the operator and create a new one under a new id.

- **Keep the admin port private.** Only the dashboard needs to reach it.
- **Over HTTPS**, set `admin.secureCookie: true` and list the dashboard's address in `admin.allowedOrigins`. A wrong origin shows up as sign-in failing with "Could not reach the gateway" and `admin request from disallowed origin` in the gateway log.
- **`ADMIN_URL` is fixed when the dashboard is built.** Rebuild it to point at another gateway (in Docker, `--build-arg ADMIN_URL=…`).

## Tool review

New and changed tool definitions start pending and are invisible to agents.

```sh
pnpm seki tools list --status pending
pnpm seki tools show <tool>                 # every recorded definition, with FLAGS
pnpm seki tools approve <tool> [--hash <prefix>]
pnpm seki tools reject <tool> [--hash <prefix>]
```

Characters that would hide or reorder text are shown as `\u` escapes, here and in held calls. Read the full description and schema before approving. Treat any `FLAGS` (injection phrases, hidden Unicode) as a reason to reject unless you understand them. An approved description is trusted from then on.

## Approvals

```sh
pnpm seki approvals list                    # pending by default
pnpm seki approvals show <id>               # the exact call, the rule, the session state
pnpm seki approvals approve <id> --note "…"
pnpm seki approvals deny <id> --note "…"
```

An approval covers one exact call, once. If the agent is still holding the call (up to `approvals.holdSeconds`), it runs immediately. Otherwise it runs when the agent retries the same call, until `approvals.ttlSeconds` after the request was opened.

### Alerts for held calls

With a `notifications` section in the gateway config, each held call sends a Slack message that links to it ([setup](getting-started.md#get-alerts-in-slack)). `pnpm seki notify test` sends a test message.

- A failed alert is retried until the request expires, also after a restart. The log line is `held-call alert failed`. HTTP 403, 404 or 410 means Slack no longer accepts the webhook: create a new one, change the variable and restart the gateway.
- Calls held within the same second share a message.
- Alerts never delay or decide a call. If Slack is down, use the dashboard or `pnpm seki approvals list`.

## Audit log

### Verify

```sh
pnpm seki audit verify
```

This recomputes every hash and prints the head hash, or the first broken row. **Record the head hash outside the database** (a ticket, a chat message, another system) on a schedule. The chain alone cannot show that the newest rows were deleted; comparing against an earlier head hash can.

### Export and verify offline

```sh
pnpm -s seki audit export > audit.jsonl
```

Each line is `{"seq":…,"prevHash":"…","hash":"…","event":<body>}`, where `<body>` is the stored canonical JSON byte for byte, and `hash = sha256(prevHash + body)`. A full export can be checked without the database:

```sh
node -e '
const { createHash } = require("node:crypto");
const lines = require("node:fs").readFileSync(process.argv[1], "utf8").split("\n").filter(Boolean);
let prev = "0".repeat(64);
for (const [i, line] of lines.entries()) {
  const { prevHash, hash } = JSON.parse(line);
  const body = line.slice(line.indexOf(",\"event\":") + 9, -1);
  if (prevHash !== prev || createHash("sha256").update(prevHash + body).digest("hex") !== hash)
    throw new Error(`chain broken at line ${i + 1}`);
  prev = hash;
}
console.log(`${lines.length} events intact, head ${prev}`);
' audit.jsonl
```

An export filtered with `--session` contains only that session's events, so its links skip rows from other sessions and it cannot be checked this way.

## Rotating tokens

An agent can hold several tokens at once, so a token can be replaced without downtime:

1. `pnpm seki agents token <id>` issues a new token; the old one keeps working. Give the new one to the agent.
2. `pnpm seki agents tokens <id>` lists the agent's tokens by prefix (the first 10 characters), with when each was created and whether it is revoked.
3. `pnpm seki agents revoke-token <id> <prefix>` revokes the old one. It stops working on its next request; the agent and its other tokens are unaffected.

A leaked token is handled the same way: revoke it by its prefix. Prefixes are not guaranteed unique; if two active tokens of an agent share one, `revoke-token` refuses to guess, and `pnpm seki agents revoke <id>` ends every token of the agent instead.

Tokens are printed once and stored only as hashes. A lost token cannot be recovered; issue a new one.

## Changing the policy

The policy is loaded at startup, and its content hash is recorded with every decision.

1. Try the new policy against real traffic first: `pnpm seki replay --session <id> --policy <new.yaml>` shows what it would have decided for a recorded session.
2. Optionally deploy it with `mode: dry_run`. Everything is evaluated and logged as `would_deny` or `would_require_approval`, and nothing is enforced. Argument validation still applies.
3. Switch to `mode: enforce` and restart the gateway.

## Tuning limits

All limits live in the gateway config ([gateway.config.yaml](../gateway.config.yaml)); defaults come from `apps/gateway/src/config.ts`. The defaults suit interactive agents. Batch agents may need higher rate and in-flight limits.

| Setting                                | Default | Raise it when                                                                                                  |
| -------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------- |
| `limits.ratePerSecond`, `limits.burst` | 20, 40  | Legitimate agents get 429 `Too many requests: rate`.                                                           |
| `limits.maxInFlightPerAgent`           | 16      | Agents run many calls in parallel, or many approval holds at once. Holds count while they wait.                |
| `limits.maxArgumentBytes`              | 256 KiB | A tool legitimately takes large inputs (documents, attachments).                                               |
| `limits.maxArgumentDepth`              | 32      | A tool takes deeply nested structures.                                                                         |
| `server.maxSessions`                   | 1000    | `seki_sessions_active` approaches it under normal load.                                                        |
| `server.maxSessionsPerAgent`           | 20      | One agent legitimately runs many parallel sessions.                                                            |
| `server.sessionIdleSeconds`            | 1800    | Agents keep sessions open across long pauses. Lower it to free memory sooner.                                  |
| `server.bodyLimitBytes`                | 1 MiB   | Raise together with `limits.maxArgumentBytes`.                                                                 |
| `approvals.holdSeconds`                | 25      | Approvers usually answer within a minute. Keep it under the client's request timeout (about 60 s; maximum 55). |
| `approvals.ttlSeconds`                 | 600     | Approvers need longer. A longer TTL also keeps a granted approval usable longer.                               |
| `approvals.maxPendingPerSession`       | 20      | A legitimate session raises many approval requests before anyone decides.                                      |
| `registry.statusRefreshSeconds`        | 5       | Lower it for faster tool revokes; each refresh is one small query.                                             |

The 30-minute window for agent-wide taint is fixed in code ([ADR 0018](adr/0018-security-review-hardening.md)).
