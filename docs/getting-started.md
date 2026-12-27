# Getting started

This guide runs Seki with your own MCP servers, from the published images. To watch a simulated attack first, use the [one-command demo](../README.md#one-command-demo).

You need Docker with Compose 2.24 or later. Commands are for a POSIX shell.

## 1. Install

```sh
curl -fsSLO https://github.com/ashmitrana24/Seki/releases/download/v0.1.0/seki-deploy.tar.gz
tar -xzf seki-deploy.tar.gz && cd seki
cp .env.example .env
openssl rand -hex 24        # put the output in .env as POSTGRES_PASSWORD
docker compose up -d --wait gateway dashboard
```

This starts Postgres, applies the migrations, then starts the gateway on `127.0.0.1:8787` and the dashboard on `127.0.0.1:3001`. Neither can be reached from another machine.

| File                         | What it holds                                                                                                      |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `.env`                       | Seki version and database password                                                                                 |
| `config/gateway.config.yaml` | Upstream servers, tool labels, limits                                                                              |
| `config/policy.yaml`         | The rules. It starts in `dry_run`: everything is logged, nothing is enforced                                       |
| `upstreams.env`              | Create it when an upstream or Slack needs a credential, one `NAME=value` per line. Keep it out of git, like `.env` |

The starter config connects to one real server, Microsoft's public documentation search, so you can try every step before adding your own.

## 2. Create an agent and an operator

```sh
docker compose exec gateway seki agents create my-agent       # the token your agent uses
docker compose exec gateway seki operators create your-name   # your dashboard sign-in token
```

Each token is shown once. The agent's name must match the one under `agents` in `policy.yaml`.

## 3. Review the tools

An agent can see a tool only after you approve its exact definition. Open <http://localhost:3001>, sign in and use the **Tools** page, or:

```sh
docker compose exec gateway seki tools list --status pending
docker compose exec gateway seki tools show learn__microsoft_docs_search
docker compose exec -e SEKI_OPERATOR=your-name gateway seki tools approve learn__microsoft_docs_search
```

Read the description before you approve it: the model will read it too, and a malicious one can steer your agent. If the server changes the definition later, the tool is blocked until you review it again.

`SEKI_OPERATOR` is the name recorded in the audit log.

## 4. Connect your agent

Point any MCP client that supports streamable HTTP at `http://127.0.0.1:8787/mcp`, with the agent's token as a bearer token. In Claude Code:

```sh
claude mcp add --transport http seki http://127.0.0.1:8787/mcp --header "Authorization: Bearer <agent token>"
```

Then remove the client's direct connections to the servers behind Seki. **Seki only controls calls that go through it.**

## 5. Add your own servers

In `config/gateway.config.yaml`:

1. Add the server under `upstreams`. It can be remote (`transport: http`) or a command that the gateway starts inside its container.
2. Label its tools under `tools`. The labels are what the rules act on, so this step matters most. A tool you do not label is treated as high risk.
3. Add its tools to your agent in `policy.yaml`, for example `tools: ["learn__*", "crm__*"]`.
4. Restart, then review the new tools as in step 3:

```sh
docker compose up -d gateway && docker compose restart gateway
```

A local server that needs files from your machine also needs them mounted into the `gateway` container, under `volumes` in `compose.yaml`. If the gateway does not come back, `docker compose logs gateway` says why.

## 6. Turn on enforcement

While the policy is in `dry_run`, use your agent as usual and watch the dashboard's feed. It shows what each call's decision would have been. Adjust labels and rules until only the calls you want to stop would be stopped.

Then set `mode: enforce` in `config/policy.yaml` and run `docker compose restart gateway`.

From now on, a call that needs approval waits up to 25 seconds for you on the **Approvals** page. After that the agent is told to retry. A request that nobody answers expires after 10 minutes, and the call does not run.

### Get alerts in Slack

Without alerts, someone has to watch the dashboard. To get a message in Slack when a call is held:

1. In Slack, create an [incoming webhook](https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks) for the channel. Its URL is a credential.
2. Put it in `upstreams.env`, next to `compose.yaml`: `SLACK_WEBHOOK_URL=https://hooks.slack.com/services/...`
3. In `config/gateway.config.yaml`, uncomment the `notifications` section. Set `dashboardUrl` to the address you open the dashboard at.
4. Restart, and send a test message:

```sh
docker compose up -d --wait gateway && docker compose restart gateway
docker compose exec gateway seki notify test
```

The alert names the agent, the tool and the rule, and links to the call in the dashboard. It leaves out the arguments, because they may be private.

## Serving it over HTTPS

To reach Seki from other machines, put a TLS reverse proxy in front of it. Never publish the ports directly: tokens would cross the network unencrypted. With Caddy on the same host:

```text
seki.example.com {
  reverse_proxy 127.0.0.1:8787
}
seki-dashboard.example.com {
  reverse_proxy 127.0.0.1:3001
}
```

In `config/gateway.config.yaml`:

- add `seki.example.com` to `server.allowedHosts`;
- set `admin.allowedOrigins` to `["https://seki-dashboard.example.com"]`;
- set `admin.secureCookie: true`.

In `.env`, set `SEKI_METRICS_TOKEN` to a random value. Without it, anyone who can reach the gateway can read `/metrics`, which names your tools.

Then run `docker compose up -d gateway && docker compose restart gateway`. Limit the dashboard to your own network or VPN if you can. Do not publish port 8788.

## Backup, restore and upgrade

The database holds agents, tool reviews, approvals and the audit log:

```sh
docker compose exec -T postgres pg_dump -U seki -Fc seki > seki.dump
```

Back up `config/`, `.env` and `upstreams.env` too. To restore into a new installation:

```sh
docker compose up -d --wait postgres
docker compose exec -T postgres pg_restore -U seki -d seki --clean --if-exists < seki.dump
docker compose up -d --wait gateway dashboard
docker compose exec gateway seki audit verify
```

To upgrade, read the [changelog](../CHANGELOG.md), make a backup, set the new `SEKI_VERSION` in `.env`, and run:

```sh
docker compose pull && docker compose up -d --wait gateway dashboard
```

Migrations run before the new gateway starts. They only go forward: to go back a version, restore the backup.

## Next

- [Writing policies](policies.md)
- [Runbook](runbook.md): metrics, alerts, incidents, revoking access. Where it says `pnpm seki …`, use `docker compose exec gateway seki …`.
- [Limitations](../README.md#limitations) and [known gaps](threat-model.md#known-gaps)
