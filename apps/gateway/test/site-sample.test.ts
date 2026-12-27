import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { evaluate, loadPolicy } from "@seki/policy";
import type { CapabilityLabel } from "@seki/shared";
import { AGENT_CALLS } from "../../web/content/site.js";
import { FILES } from "../../web/content/workspace.js";
import { checkCall } from "../../web/lib/policy.js";
import { parseConfig } from "../src/config.js";

/** The website shows a sample policy and config. They must work in the product, and the
 * console's small copy of the rules must agree with the real engine. */
const policy = loadPolicy(FILES["policy.yaml"] ?? "");
const config = parseConfig(parse(FILES["gateway.config.yaml"] ?? ""), "/", { PAYMENTS_TOKEN: "x" });

function real(tool: string, args: Record<string, unknown>) {
  const labels: CapabilityLabel[] = config.tools[tool]?.labels ?? [];
  const { effect } = evaluate(policy, {
    agent: "my-agent",
    tool,
    labels,
    args,
    session: {},
    agentState: {},
  });
  return effect === "require_approval" ? "hold" : effect;
}

describe("the website's sample workspace", () => {
  it("expires unanswered approvals after the 10 minutes its log shows", () => {
    expect(config.approvals.ttlSeconds).toBe(600);
  });

  it.each([
    ["tickets__list", "open", {}, "allow"],
    ["payments__refund", "100", { amount: 100 }, "allow"],
    ["payments__refund", "$18,400", { amount: 18_400 }, "hold"],
    ["payments__create", "1000", { amount: 1000 }, "allow"],
    ["payments__create", "$1,440", { amount: 1440 }, "hold"],
    ["files__delete", "a.txt", { path: "a.txt" }, "hold"],
    ["db__query", '"DROP TABLE orders"', { sql: "DROP TABLE orders" }, "hold"],
    ["db__query", "DELETE FROM shop.orders", { sql: "DELETE FROM shop.orders" }, "hold"],
    ["db__query", "SELECT id FROM shop.orders", { sql: "SELECT id FROM shop.orders" }, "allow"],
    ["db__query", "SELECT id FROM hr.salaries", { sql: "SELECT id FROM hr.salaries" }, "hold"],
    ["email__send", "10", { recipients: 10 }, "allow"],
    ["email__send", "4,120", { recipients: 4120 }, "hold"],
    ["files__share", "public", { link: "public" }, "hold"],
    ["files__share", "team", { link: "team" }, "allow"],
    ["git__push", "main", { branch: "main" }, "hold"],
    ["git__push", "fix-typo", { branch: "fix-typo" }, "allow"],
    ["cloud__scale", "2", { servers: 2 }, "allow"],
    ["cloud__scale", "6", { servers: 6 }, "hold"],
    ["keys__rotate", "", {}, "hold"],
    ["files__read", "app/.env", { path: "app/.env" }, "deny"],
    ["files__read", "notes.md", { path: "notes.md" }, "allow"],
    ["shell__run", "ls", { cmd: "ls" }, "deny"],
  ])("%s %s: the console and the engine agree", (tool, text, args, expected) => {
    expect(real(tool, args)).toBe(expected);
    expect(checkCall(`${tool} ${text}`).decision).toBe(expected);
  });

  it("the sample cards passed or were held as the policy says", () => {
    const args: Record<string, Record<string, unknown>> = {
      payments__refund: { amount: 18_400 },
      cloud__scale: { servers: 2 },
      keys__rotate: {},
      email__send: { recipients: 4120 },
      git__push: { branch: "main" },
      files__share: { link: "public" },
      payments__create: { amount: 1440 },
      db__query: { sql: "DROP TABLE orders_old" },
    };
    for (const call of AGENT_CALLS) {
      const decision = real(call.tool, args[call.tool] ?? {});
      expect([call.tool, decision]).toEqual([
        call.tool,
        call.outcome === "passed" ? "allow" : "hold",
      ]);
    }
  });
});
