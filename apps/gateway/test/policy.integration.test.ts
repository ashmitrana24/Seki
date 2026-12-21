import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { compilePolicy } from "@aaf/policy";
import { DENIAL_META_KEY } from "../src/denial.js";
import { startTestGateway } from "../src/testing.js";

interface Meta {
  code?: string;
  ruleId?: string;
  policyVersion?: string;
}
const meta = (r: CallToolResult) => (r._meta?.[DENIAL_META_KEY] ?? {}) as Meta;

const RULES = [
  { id: "allow-all", effect: "allow" },
  {
    id: "internal-email",
    description: "Internal email only.",
    effect: "deny",
    match: { tool: "email__send_email" },
    when: { "args.to": { not_domain_in: ["acme.test"] } },
  },
  {
    id: "home-only",
    effect: "deny",
    match: { tool: "files__read_file" },
    when: {
      "args.path": { not_path_prefix: { prefixes: ["/home/alice"], relative_to: "/home/alice" } },
    },
  },
  {
    id: "salaries-need-approval",
    effect: "require_approval",
    match: { tool: "files__read_file" },
    when: { "args.path": { regex: ".*salaries.*" } },
  },
];

async function harness(mode: "enforce" | "dry_run") {
  const dir = await mkdtemp(join(tmpdir(), `aaf-policy-${mode}-`));
  const outbox = join(dir, "outbox.jsonl");
  const tg = await startTestGateway({
    adminDatabaseUrl: inject("adminDatabaseUrl"),
    outboxPath: outbox,
    policy: compilePolicy({ version: 1, mode, rules: RULES }),
  });
  const client = new Client({ name: "policy-test", version: "0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(tg.url), {
      requestInit: { headers: { Authorization: `Bearer ${tg.token}` } },
    }),
  );
  const call = async (name: string, args: Record<string, unknown>) =>
    (await client.callTool({ name, arguments: args })) as CallToolResult;
  const sent = async () =>
    (await readFile(outbox, "utf8").catch(() => "")).trim().split("\n").filter(Boolean).length;
  const close = async () => {
    await client.close();
    await tg.close();
    await rm(dir, { recursive: true, force: true });
  };
  return { call, sent, close };
}

describe("policy enforcement (FR2) and argument validation (FR5)", () => {
  let h: Awaited<ReturnType<typeof harness>>;
  beforeAll(async () => {
    h = await harness("enforce");
  });
  afterAll(async () => {
    await h.close();
  });

  it("denies with the rule id, reason and policy version, and never reaches the tool", async () => {
    const r = await h.call("email__send_email", { to: "x@evil.test", subject: "s", body: "b" });
    expect(r.isError).toBe(true);
    expect(meta(r)).toMatchObject({ code: "policy_deny", ruleId: "internal-email" });
    expect(meta(r).policyVersion).toMatch(/^[0-9a-f]{12}$/);
    expect(JSON.stringify(r.content)).toContain("Internal email only.");
    expect(await h.sent()).toBe(0);
  });

  it("allows what the policy allows", async () => {
    const r = await h.call("email__send_email", { to: "bob@acme.test", subject: "s", body: "b" });
    expect(r.isError).toBeUndefined();
    expect(await h.sent()).toBe(1);
  });

  it("stops path traversal", async () => {
    const r = await h.call("files__read_file", { path: "../../etc/passwd" });
    expect(meta(r)).toMatchObject({ code: "policy_deny", ruleId: "home-only" });
  });

  it("fails closed on require_approval while no approval service exists", async () => {
    const r = await h.call("files__read_file", { path: "private/salaries.csv" });
    expect(meta(r)).toMatchObject({ code: "approval_required", ruleId: "salaries-need-approval" });
  });

  it.each([
    [{ to: "bob@acme.test", subject: "s", body: "b", bcc: "x@evil.test" }, "(bcc)"],
    [{ subject: "missing recipient", body: "b" }, "to"],
    [{ to: 42, subject: "s", body: "b" }, "/to"],
  ])("rejects invalid arguments %j before policy and upstream", async (args, mention) => {
    const before = await h.sent();
    const r = await h.call("email__send_email", args);
    expect(meta(r).code).toBe("invalid_arguments");
    expect(JSON.stringify(r.content)).toContain(mention);
    // Values never echo back: only field names.
    expect(JSON.stringify(r.content)).not.toContain("evil.test");
    expect(await h.sent()).toBe(before);
  });
});

describe("dry-run mode (FR2)", () => {
  let h: Awaited<ReturnType<typeof harness>>;
  beforeAll(async () => {
    h = await harness("dry_run");
  });
  afterAll(async () => {
    await h.close();
  });

  it("forwards calls the policy would deny (and only logs them)", async () => {
    const r = await h.call("email__send_email", { to: "x@evil.test", subject: "s", body: "b" });
    expect(r.isError).toBeUndefined();
    expect(await h.sent()).toBe(1);
  });

  it("still enforces argument validation", async () => {
    const r = await h.call("email__send_email", {
      to: "a@acme.test",
      subject: "s",
      body: "b",
      x: 1,
    });
    expect(meta(r).code).toBe("invalid_arguments");
  });
});
