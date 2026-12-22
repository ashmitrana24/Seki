import { describe, expect, it } from "vitest";
import type { Approval, ApprovalStore } from "@seki/store";
import { holdForDecision } from "./approval-flow.js";

const approval = (status: Approval["status"]): Approval => ({
  id: "a1",
  sessionId: "s",
  agentId: "agent",
  tool: "t",
  args: {},
  bindingHash: "0".repeat(64),
  ruleId: "r",
  reason: "r",
  policyVersion: "v",
  sessionSummary: {},
  status,
  createdAt: new Date(),
  expiresAt: new Date(Date.now() + 60_000),
  decidedAt: status === "pending" ? null : new Date(),
  decidedBy: status === "pending" ? null : "alice",
  decisionNote: null,
  consumedAt: status === "consumed" ? new Date() : null,
});

/** A store whose row changes to `next` on the first poll. */
const storeThatTurns = (next: Approval["status"]) =>
  ({ get: () => Promise.resolve(approval(next)) }) as unknown as ApprovalStore;

describe("holdForDecision", () => {
  it("reports an approval another identical call already used as consumed, not expired", async () => {
    const outcome = await holdForDecision(
      storeThatTurns("consumed"),
      approval("pending"),
      2_000,
      new AbortController().signal,
    );
    expect(outcome.kind).toBe("consumed");
  });

  it("still reports a real expiry as expired", async () => {
    const outcome = await holdForDecision(
      storeThatTurns("expired"),
      approval("pending"),
      2_000,
      new AbortController().signal,
    );
    expect(outcome.kind).toBe("expired");
  });
});
