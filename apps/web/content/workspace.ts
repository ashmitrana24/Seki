/* Files shown in the sample console */
export const FILES: Record<string, string> = {
  "policy.yaml": `# Who gets waved through, and who gets stopped.
version: 1
default: allow

rules:
  - name: "money over the limit"
    tool: payments.refund
    when: "amount > 100"
    then: hold

  - name: "big payments"
    tool: payments.create
    when: "amount > 1000"
    then: hold

  - name: "anything that deletes"
    tool: "*.delete"
    then: hold

  - name: "destructive sql"
    tool: db.query
    when: "statement has DROP or TRUNCATE"
    then: hold

  - name: "email outside the team"
    tool: email.send
    when: "recipients > 10"
    then: hold

  - name: "public links"
    tool: files.share
    when: "link is public"
    then: hold

  - name: "pushes to main"
    tool: git.push
    when: "branch is main"
    then: hold

  - name: "more than a few servers"
    tool: cloud.scale
    when: "servers > 5"
    then: hold

  - name: "changing a secret"
    tool: keys.rotate
    then: hold

  - name: "secrets stay put"
    tool: files.read
    when: "path matches .env"
    then: deny

approvals:
  wait: 10m
  on_silence: deny`,
  "servers.yaml": `# The tools behind the checkpoint.
servers:
  payments:
    url: "https://mcp.example.com/payments"
  db:
    url: "https://mcp.example.com/db"
  email:
    url: "https://mcp.example.com/email"
  cloud:
    url: "https://mcp.example.com/cloud"
  git:
    url: "https://mcp.example.com/git"
  keys:
    url: "https://mcp.example.com/keys"
  files:
    command: "files-mcp ./workspace"`,
  "today.log": `# Sample log. Every decision, in order.
09:00:02  allow  tickets.list      "open"
09:00:09  allow  customers.read    "id 1182"
09:04:31  allow  files.edit        "config/app.yaml"
09:09:12  hold   email.send        "4,120 recipients"
09:09:40  deny   email.send        "by you, 28s"
09:12:05  hold   payments.refund   "$18,400"
09:12:51  deny   payments.refund   "by you, 46s"
09:12:58  hold   db.query          "DROP TABLE orders"
09:22:58  deny   db.query          "no answer in 10m"`,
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
