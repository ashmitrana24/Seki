# Writing policies

Policies are YAML and **deny by default**. Every matching rule is collected and the most severe effect wins: `deny` > `require_approval` > `allow_with_redaction` > `allow`. Rule order never matters. Each loaded policy gets a content hash, recorded with every decision.

```yaml
version: 1
mode: enforce # or dry_run: evaluate and log everything, enforce nothing

agents:
  demo-agent:
    tools: ["email__*", "files__*"] # tools are namespaced <upstream>__<tool>

rules:
  - id: trifecta-guard
    description: Private data and untrusted content seen; external sends need a human.
    effect: require_approval
    match: { labels_any: [sends_external] }
    when:
      agent.private_data_seen: { eq: true }
      agent.untrusted_content_seen: { eq: true }
      args.to: { not_domain_in: [acme.test] }

  - id: analytics-select-only
    effect: deny
    match: { tool: db__query }
    when:
      args.sql: { not_sql: { select_only: true, schemas: [analytics] } }

  - id: hide-customer-emails
    effect: allow_with_redaction
    match: { tool: db__query }
    redact: { patterns: [email], fields: [customer_email] }
```

- **Conditions** address `args.*`, `session.*` and `agent.*`. `agent.used_labels`, `agent.private_data_seen` and `agent.untrusted_content_seen` cover every session of the agent in the last 30 minutes, so a new session does not reset them. Use them for taint rules.
- **Positive operators need proof:** a missing value, a wrong type or anything unparseable fails them. Each `not_*` operator is the exact negation of its positive form.
- **Operators:** `eq`, `in`, `regex`, `lt`/`gt`, `path_prefix`, `domain_in`, `contains`, `exists`, `sql`, and their negations. `regex` must match the whole value (write `".*[.]env.*"`, not `"[.]env"`), and `contains` looks for an item in a list, not for text in a string.
- **Capability labels** come from the gateway config, so one rule covers every tool with the same capability: `reads_private`, `ingests_untrusted`, `sends_external`, `destructive`, `spends_money`. Unlabelled tools get every label.

The tested examples in [policies/examples](../policies/examples) cover a support agent, the trifecta guard, a payments limit and SELECT-only database access. [policies/demo.yaml](../policies/demo.yaml) is the demo's policy.

To try a policy before enforcing it, use `mode: dry_run` or replay a recorded session: see [changing the policy](runbook.md#changing-the-policy). Why the language works this way is in [ADR 0012](adr/0012-policy-semantics.md).
