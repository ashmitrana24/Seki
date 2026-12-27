/**
 * Files shown in the sample console. policy.yaml and gateway.config.yaml are valid Seki files:
 * apps/gateway/test/site-sample.test.ts loads them into the real engine.
 */
export const FILES: Record<string, string> = {
  "policy.yaml": `# Anything not allowed here is denied.
version: 1

agents:
  my-agent:
    tools: ["tickets__*", "customers__*", "files__*", "payments__*", "db__*",
            "email__*", "cloud__*", "git__*", "keys__*"]

rules:
  - id: refunds-over-the-limit
    effect: require_approval
    match: { tool: payments__refund }
    when: { args.amount: { gt: 100 } }

  - id: big-payments
    effect: require_approval
    match: { tool: payments__create }
    when: { args.amount: { gt: 1000 } }

  - id: anything-destructive
    effect: require_approval
    match: { labels_any: [destructive] }

  - id: sql-that-is-not-a-plain-read
    effect: require_approval
    match: { tool: db__query }
    when: { args.sql: { not_sql: { select_only: true, schemas: [shop] } } }

  - id: email-to-many-people
    effect: require_approval
    match: { tool: email__send }
    when: { args.recipients: { gt: 10 } }

  - id: public-links
    effect: require_approval
    match: { tool: files__share }
    when: { args.link: { eq: "public" } }

  - id: pushes-to-main
    effect: require_approval
    match: { tool: git__push }
    when: { args.branch: { eq: "main" } }

  - id: more-than-a-few-servers
    effect: require_approval
    match: { tool: cloud__scale }
    when: { args.servers: { gt: 5 } }

  - id: changing-a-secret
    effect: require_approval
    match: { tool: keys__rotate }

  - id: secrets-stay-put
    effect: deny
    match: { tool: files__read }
    when: { args.path: { regex: ".*[.]env.*" } }`,
  "gateway.config.yaml": `# The tools behind the checkpoint.
policy: policy.yaml

approvals:
  ttlSeconds: 600 # no answer in 10 minutes means no

upstreams:
  - name: payments
    transport: http
    url: "https://mcp.example.com/payments"
    headers: { Authorization: "Bearer \${PAYMENTS_TOKEN}" }
  - name: db
    transport: http
    url: "https://mcp.example.com/db"
  - name: email
    transport: http
    url: "https://mcp.example.com/email"
  - name: files
    command: files-mcp
    args: ["./workspace"]

# What each tool can do. Rules can use these labels.
tools:
  payments__refund: { labels: [spends_money], spend_arg: amount }
  db__query: { labels: [reads_private] }
  email__send: { labels: [sends_external] }
  files__read: { labels: [reads_private] }
  files__delete: { labels: [destructive] }`,
  "today.log": `# Sample log. Every decision, in order.
09:00:02  allow  tickets__list      "open"
09:00:09  allow  customers__read    "id 1182"
09:04:31  allow  files__edit        "config/app.yaml"
09:09:12  hold   email__send        "4,120 recipients"
09:09:40  deny   email__send        "by you, 28s"
09:12:05  hold   payments__refund   "$18,400"
09:12:51  deny   payments__refund   "by you, 46s"
09:12:58  hold   db__query          "DROP TABLE orders"
09:22:58  deny   db__query          "no answer in 10m"`,
  "readme.md": `# Seki
A checkpoint between AI agents and the tools they use.

## How it works
1. Your agent calls a tool.
2. Seki reads the call and checks it against policy.yaml.
3. Safe calls go through. Suspicious ones are held.
4. You approve or deny. Then it runs, or it doesn't.

## Try it below
Type "demo" in the terminal.`,
};
