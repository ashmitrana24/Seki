import { describe, expect, it } from "vitest";
import { AgentLimiter } from "./agent-limiter.js";

describe("AgentLimiter", () => {
  it("allows a burst, then refills at the configured rate", () => {
    let now = 0;
    const l = new AgentLimiter({ ratePerSecond: 2, burst: 3, maxInFlightPerAgent: 100 }, () => now);
    const admit = () => {
      const a = l.admit("a1");
      if (a.ok) a.release();
      return a.ok;
    };
    expect([admit(), admit(), admit(), admit()]).toEqual([true, true, true, false]);
    now = 500; // half a second: one token back
    expect([admit(), admit()]).toEqual([true, false]);
  });

  it("caps concurrent requests until one is released, and release is idempotent", () => {
    const l = new AgentLimiter({ ratePerSecond: 1000, burst: 1000, maxInFlightPerAgent: 2 });
    const first = l.admit("a1");
    const second = l.admit("a1");
    expect(l.admit("a1")).toMatchObject({ ok: false, reason: "too many concurrent requests" });
    if (!first.ok || !second.ok) throw new Error("expected admission");
    first.release();
    first.release();
    expect(l.admit("a1").ok).toBe(true);
    expect(l.admit("a1").ok).toBe(false);
  });

  it("keeps agents independent", () => {
    const l = new AgentLimiter({ ratePerSecond: 1, burst: 1, maxInFlightPerAgent: 10 }, () => 0);
    expect(l.admit("a1").ok).toBe(true);
    expect(l.admit("a1").ok).toBe(false);
    expect(l.admit("a2").ok).toBe(true);
  });
});
