import { describe, expect, it } from "vitest";
import { AGENT_TAINT_WINDOW_MS, SessionTracker, type CallFacts } from "./session-state.js";

const call = (over: Partial<CallFacts> = {}): CallFacts => ({
  sessionId: "s1",
  agentId: "a1",
  labels: [],
  spend: 0,
  now: 1_000_000,
  ...over,
});

describe("SessionTracker", () => {
  it("projects counters including the current call", () => {
    const t = new SessionTracker();
    expect(t.view(call({ spend: 30 }))).toEqual({
      session: {
        used_labels: [],
        private_data_seen: false,
        untrusted_content_seen: false,
        call_count: 1,
        spend: 30,
        calls_last_minute: 1,
      },
      agentState: {
        used_labels: [],
        private_data_seen: false,
        untrusted_content_seen: false,
        call_count: 1,
        spend: 30,
        calls_last_minute: 1,
      },
    });
  });

  it("keeps taint on the agent across sessions for the taint window", () => {
    const t = new SessionTracker();
    t.record(call({ sessionId: "s1", labels: ["reads_private"] }), true);
    t.record(call({ sessionId: "s1", labels: ["ingests_untrusted"] }), true);

    const fresh = t.view(call({ sessionId: "s2" }));
    expect(fresh.session["private_data_seen"]).toBe(false);
    expect(fresh.agentState).toMatchObject({
      private_data_seen: true,
      untrusted_content_seen: true,
      used_labels: ["ingests_untrusted", "reads_private"],
    });

    const later = t.view(call({ sessionId: "s2", now: 1_000_000 + AGENT_TAINT_WINDOW_MS }));
    expect(later.agentState["private_data_seen"]).toBe(false);
    // Another agent is never affected.
    expect(t.view(call({ agentId: "a2", sessionId: "s3" })).agentState["private_data_seen"]).toBe(
      false,
    );
  });

  it("always counts the current session's labels on the agent, even past the window", () => {
    const t = new SessionTracker();
    t.record(call({ labels: ["reads_private"] }), true);
    const view = t.view(call({ now: 1_000_000 + 2 * AGENT_TAINT_WINDOW_MS }));
    expect(view.agentState["private_data_seen"]).toBe(true);
  });

  it("taints the session only for calls that were let through", () => {
    const t = new SessionTracker();
    t.record(call({ labels: ["reads_private"] }), false);
    expect(t.view(call()).session["private_data_seen"]).toBe(false);

    t.record(call({ labels: ["reads_private"] }), true);
    t.record(call({ labels: ["ingests_untrusted"] }), true);
    const { session } = t.view(call());
    expect(session).toMatchObject({
      private_data_seen: true,
      untrusted_content_seen: true,
      used_labels: ["ingests_untrusted", "reads_private"],
    });
  });

  it("counts denied attempts toward the rate window but not the budget", () => {
    const t = new SessionTracker();
    t.record(call({ spend: 50 }), false);
    t.record(call({ spend: 50 }), true);
    expect(t.view(call()).session).toMatchObject({
      call_count: 2,
      spend: 50,
      calls_last_minute: 3,
    });
  });

  it("slides the one-minute window", () => {
    const t = new SessionTracker();
    t.record(call({ now: 0 }), true);
    t.record(call({ now: 30_000 }), true);
    expect(t.view(call({ now: 59_999 })).session["calls_last_minute"]).toBe(3);
    expect(t.view(call({ now: 60_000 })).session["calls_last_minute"]).toBe(2);
    expect(t.view(call({ now: 90_001 })).session["calls_last_minute"]).toBe(1);
  });

  it("keeps sessions apart but aggregates per agent", () => {
    const t = new SessionTracker();
    t.record(call({ sessionId: "s1", labels: ["reads_private"], spend: 10 }), true);
    t.record(call({ sessionId: "s2", spend: 5 }), true);
    const v = t.view(call({ sessionId: "s2" }));
    expect(v.session).toMatchObject({ private_data_seen: false, call_count: 2, spend: 5 });
    expect(v.agentState).toMatchObject({ call_count: 3, spend: 15 });
  });

  it("forgets dropped sessions", () => {
    const t = new SessionTracker();
    t.record(call({ labels: ["reads_private"] }), true);
    t.drop("s1");
    expect(t.view(call()).session["private_data_seen"]).toBe(false);
  });
});
