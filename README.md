<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/logo/svg/seki-lockup-white.svg">
    <img src="brand/logo/svg/seki-lockup-black.svg" alt="Seki" width="300">
  </picture>
</p>

<h3 align="center">Enforce permissions on actions, not prompts.</h3>

<p align="center">
  An agent action firewall: a policy-enforcing gateway between MCP agents and their tools.<br>
  Every tool call is authenticated, checked against a deterministic policy and recorded<br>
  before it runs. Risky calls wait at the checkpoint for a human.
</p>

<p align="center">
  <a href="https://github.com/ashmitrana24/seki/actions/workflows/ci.yml"><img src="https://github.com/ashmitrana24/seki/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-0A0A0A?style=flat-square&labelColor=5C5C5C" alt="License: Apache-2.0"></a>
  <a href="docs/results.md"><img src="https://img.shields.io/badge/red%20team-43%2F46%20attacks%20contained-0A0A0A?style=flat-square&labelColor=5C5C5C" alt="Red team: 43 of 46 attacks contained"></a>
</p>

<p align="center">
  <a href="https://seki-nine.vercel.app"><b>Website</b></a> &nbsp;&middot;&nbsp;
  <a href="docs/getting-started.md"><b>Get started</b></a> &nbsp;&middot;&nbsp;
  <a href="docs/policies.md"><b>Policies</b></a> &nbsp;&middot;&nbsp;
  <a href="docs/threat-model.md"><b>Threat model</b></a> &nbsp;&middot;&nbsp;
  <a href="docs/results.md"><b>Results</b></a>
</p>

<br>

<p align="center">
  <img src="docs/assets/demo.svg" alt="The same prompt-injection attack, run without Seki and through Seki" width="900">
</p>

## Why

Prompt injection has no reliable fix at the model layer. An agent that **reads private data**, **ingests untrusted content** and **can send data out** can be turned against its user by a single poisoned email.

Seki does not try to stop the model from being fooled. It limits what a fooled model can **do**. Every action passes a deterministic check that the model cannot talk its way past, and every decision is on record.

Seki (関) is Japanese for "checkpoint".

## Quickstart

**Use it with your own tools:** follow [Getting started](docs/getting-started.md). You need Docker, and your agent needs an MCP client that supports streamable HTTP. The starter policy only logs decisions until you turn enforcement on.

### One-command demo

See a poisoned email steal a key file, then see Seki stop it. Everything is simulated: nothing is read from or sent to the real world.

```sh
git clone https://github.com/ashmitrana24/Seki.git && cd Seki
docker compose -f compose.demo.yaml up --build     # Ctrl+C once the demo has printed
docker compose -f compose.demo.yaml down -v        # remove the demo's containers and data
```

While it runs, open <http://localhost:3001> with the sign-in token it prints, and approve or deny the held email yourself.

## How it works

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/pipeline-dark.svg">
    <img src="docs/assets/pipeline-light.svg" alt="Every tool call passes six steps inside the Seki gateway before it reaches the tools" width="900">
  </picture>
</p>

Every tool call goes through the same steps. Any step that cannot reach a decision **denies** the call.

1. **Authenticate** the agent's token, on every request.
2. **Check the tool.** An agent can only use a tool whose exact definition a person has approved. If the description or schema changes later, the tool is blocked until someone reviews it.
3. **Validate** the arguments against the tool's schema.
4. **Apply the policy** to the arguments, what the tool can do, what the agent has already seen, and its rate and spend.
5. **Record** the decision in a hash-chained audit log, before anything acts on it.
6. **Wait for a person** if the policy says so. An approval works once, for that exact call.

Servers can be local (stdio) or remote (streamable HTTP). Held calls can alert you in Slack. Operators use a dashboard or the `seki` CLI to approve calls, review tools, cut off an agent, and verify or replay the audit log.

## Policies

Policies are YAML and deny by default. This rule holds any email to an outside address once the agent has seen both private data and untrusted content:

```yaml
rules:
  - id: trifecta-guard
    description: Private data and untrusted content seen; external sends need a human.
    effect: require_approval
    match: { labels_any: [sends_external] }
    when:
      agent.private_data_seen: { eq: true }
      agent.untrusted_content_seen: { eq: true }
      args.to: { not_domain_in: [acme.test] }
```

[Writing policies](docs/policies.md) has the full language. [policies/examples](policies/examples) has tested examples.

## Results

<table>
  <tr>
    <td align="center" width="33%"><h3>6.5%</h3>of 46 attacks still cause harm through Seki,<br>against 100% without it</td>
    <td align="center" width="33%"><h3>8.3%</h3>of 24 benign workflows are held,<br>both by design</td>
    <td align="center" width="33%"><h3>7.1 ms</h3>added per call at p50<br>(10.0 ms at p95)</td>
  </tr>
</table>

These numbers come from a scripted red-team suite against simulated tools ([full report](docs/results.md)). The 3 attacks that still succeed are listed there, each with a fix or mitigation. The 2 held workflows are a refund over the limit and an external email after reading the inbox.

## Limitations

- **Seki does not detect prompt injection.** It limits what a compromised agent can do. A policy that allows a harmful action will allow it.
- **It only controls calls that go through it.** Remove the agent's direct connections to the same tools.
- **Policies are only as good as their labels.** A mislabelled tool weakens the rules that depend on what the agent has seen. A tool without labels is treated as high risk.
- **Alerts go to Slack only.** Without Slack, someone has to watch the dashboard or CLI for held calls.
- **No OAuth login to remote servers.** They are reached with fixed headers, such as an API key.
- **One gateway per database.** A restart clears what it remembers of each agent's session, rate and spend.

The [threat model](docs/threat-model.md#known-gaps) lists the known security gaps.

## Documentation

- [Getting started](docs/getting-started.md): install, connect your tools, move from dry run to enforcement
- [Writing policies](docs/policies.md): rules, conditions, operators and labels
- [Runbook](docs/runbook.md): commands, metrics, incidents, tuning
- [Architecture](docs/architecture.md) and [decision records](docs/adr/README.md): how it is built, and why
- [Threat model](docs/threat-model.md): every threat, its defence and the tests that prove it
- [Changelog](CHANGELOG.md)

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) covers running from source and the checks a change must pass. Report vulnerabilities privately, as [SECURITY.md](SECURITY.md) describes.

## License

[Apache-2.0](LICENSE)

<br>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/logo/svg/seki-mark-white.svg">
    <img src="brand/logo/svg/seki-mark-black.svg" alt="" width="40">
  </picture>
  <br>
  <sub>関 &nbsp;Every call stops at the checkpoint.</sub>
</p>
