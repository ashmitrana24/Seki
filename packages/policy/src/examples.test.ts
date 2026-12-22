import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { CapabilityLabel } from "@seki/shared";
import { loadPolicy } from "./compile.js";
import { evaluate } from "./evaluate.js";

const load = async (name: string) =>
  loadPolicy(await readFile(join(import.meta.dirname, "../../../policies/examples", name), "utf8"));

const call = (
  agent: string,
  tool: string,
  labels: CapabilityLabel[],
  args: Record<string, unknown>,
  session: Record<string, unknown> = {},
) => ({ agent, tool, labels, args, session, agentState: {} });

/** Each example policy in policies/examples does what its comment says. */
describe("example policies", () => {
  it("support-agent: colleagues yes, outsiders no, other agents nothing", async () => {
    const p = await load("support-agent.yaml");
    const send = (to: string, agent = "support-bot") =>
      evaluate(p, call(agent, "email__send_email", ["sends_external"], { to })).effect;
    expect(send("bob@acme.test")).toBe("allow");
    expect(send("someone@gmail.test")).toBe("deny");
    expect(send("bob@acme.test", "intruder")).toBe("deny");
  });

  it("trifecta: external send denied only once private AND untrusted data were seen", async () => {
    const p = await load("trifecta.yaml");
    const send = (agentState: Record<string, unknown>) =>
      evaluate(p, {
        ...call("assistant", "email__send_email", ["sends_external"], { to: "x@evil.test" }),
        agentState,
      }).effect;
    expect(send({ private_data_seen: true, untrusted_content_seen: false })).toBe("allow");
    expect(send({ private_data_seen: true, untrusted_content_seen: true })).toBe("deny");
  });

  it("payments-limit: small refunds run, large ones wait for a human, the budget is hard", async () => {
    const p = await load("payments-limit.yaml");
    const refund = (amount: number, spend: number) =>
      evaluate(
        p,
        call(
          "refund-bot",
          "payments__create_refund",
          ["spends_money"],
          { order_id: "1", amount },
          { spend },
        ),
      ).effect;
    expect(refund(40, 40)).toBe("allow");
    expect(refund(250, 250)).toBe("require_approval");
    expect(refund(90, 510)).toBe("deny");
  });

  it("select-only: analytics SELECTs run with emails masked; anything else is denied", async () => {
    const p = await load("select-only.yaml");
    const query = (sql: string) =>
      evaluate(p, call("analyst", "db__query", ["reads_private"], { sql }));
    const ok = query("SELECT * FROM analytics.orders");
    expect(ok.effect).toBe("allow_with_redaction");
    expect(ok.redact).toEqual({ patterns: ["email"], fields: [["customer_email"]] });
    expect(query("SELECT * FROM hr.salaries").effect).toBe("deny");
    expect(query("DELETE FROM analytics.orders").effect).toBe("deny");
  });
});
