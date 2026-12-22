import type { CapabilityLabel } from "@seki/shared";

const WINDOW_MS = 60_000;
/** How long a label stays on the agent after one of its sessions used it. Opening a new
 * session must not wash off taint: the model's context carries over, so taint does too. */
export const AGENT_TAINT_WINDOW_MS = 30 * 60_000;

interface Counters {
  /** Calls let through (allowed, or forwarded in dry-run). */
  callCount: number;
  spend: number;
  /** Timestamps of every call ATTEMPT in the last minute, denied ones included: a looping
   * agent hammering blocked calls is runaway too. */
  attempts: number[];
}

interface SessionCounters extends Counters {
  agentId: string;
  usedLabels: Set<CapabilityLabel>;
}

interface AgentCounters extends Counters {
  /** When each label was last let through, in any of the agent's sessions. */
  labelSeen: Map<CapabilityLabel, number>;
}

export interface CallFacts {
  sessionId: string;
  agentId: string;
  labels: readonly CapabilityLabel[];
  /** Money this call would spend (0 for tools without a spend argument). */
  spend: number;
  now: number;
}

export interface StateView {
  session: Record<string, unknown>;
  agentState: Record<string, unknown>;
}

export interface SessionSnapshot {
  usedLabels: CapabilityLabel[];
  privateDataSeen: boolean;
  untrustedContentSeen: boolean;
  callCount: number;
  spend: number;
  callsLastMinute: number;
}

const newCounters = (): Counters => ({ callCount: 0, spend: 0, attempts: [] });

/**
 * In-memory session and agent state for session-aware policy (FR4 trifecta, FR8 budgets
 * and rate limits). One gateway instance owns it (ADR 0003).
 *
 * The gateway calls `view` and then `record` for each call with NO `await` in between, so
 * on Node's single thread "check then update" is atomic. A second call in the same session
 * always sees the first one's effects, even if both are in flight upstream at once.
 */
export class SessionTracker {
  private readonly sessions = new Map<string, SessionCounters>();
  private readonly agents = new Map<string, AgentCounters>();

  /** What the policy sees for this call. Counters INCLUDE this call (projected), so
   * `call_count gt 50` denies exactly the 51st call. */
  view(call: CallFacts): StateView {
    const s = this.session(call);
    const a = this.agent(call.agentId);
    const labels = [...s.usedLabels].sort();
    // The current session's labels always count, so agent.* never sees less than session.*.
    const agentLabels = new Set(s.usedLabels);
    for (const [label, at] of a.labelSeen) {
      if (at > call.now - AGENT_TAINT_WINDOW_MS) agentLabels.add(label);
    }
    return {
      session: {
        used_labels: labels,
        private_data_seen: s.usedLabels.has("reads_private"),
        untrusted_content_seen: s.usedLabels.has("ingests_untrusted"),
        call_count: s.callCount + 1,
        spend: s.spend + call.spend,
        calls_last_minute: recent(s.attempts, call.now) + 1,
      },
      agentState: {
        used_labels: [...agentLabels].sort(),
        private_data_seen: agentLabels.has("reads_private"),
        untrusted_content_seen: agentLabels.has("ingests_untrusted"),
        call_count: a.callCount + 1,
        spend: a.spend + call.spend,
        calls_last_minute: recent(a.attempts, call.now) + 1,
      },
    };
  }

  /**
   * Record the outcome. Taint is recorded when the call is let through, BEFORE the
   * upstream answers: waiting for the response would let a parallel send slip past the
   * trifecta guard while the private read is still in flight.
   */
  record(call: CallFacts, letThrough: boolean): void {
    const s = this.session(call);
    const a = this.agent(call.agentId);
    for (const c of [s, a]) {
      prune(c.attempts, call.now);
      c.attempts.push(call.now);
      if (letThrough) {
        c.callCount += 1;
        c.spend += call.spend;
      }
    }
    if (letThrough) this.taint(s, a, call);
  }

  private taint(s: SessionCounters, a: AgentCounters, call: CallFacts): void {
    for (const l of call.labels) {
      s.usedLabels.add(l);
      a.labelSeen.set(l, call.now);
    }
  }

  /**
   * A call held for approval was approved and is about to run. Its attempt was already
   * counted when it was held; now it counts, spends and taints like an allowed call.
   */
  commitApproved(call: CallFacts): void {
    const s = this.session(call);
    const a = this.agent(call.agentId);
    for (const c of [s, a]) {
      c.callCount += 1;
      c.spend += call.spend;
    }
    this.taint(s, a, call);
  }

  /** A session's state as operators see it: what it has done so far, nothing projected. */
  snapshot(sessionId: string, now: number): SessionSnapshot {
    const s = this.sessions.get(sessionId);
    if (s === undefined) {
      return {
        usedLabels: [],
        privateDataSeen: false,
        untrustedContentSeen: false,
        callCount: 0,
        spend: 0,
        callsLastMinute: 0,
      };
    }
    return {
      usedLabels: [...s.usedLabels].sort(),
      privateDataSeen: s.usedLabels.has("reads_private"),
      untrustedContentSeen: s.usedLabels.has("ingests_untrusted"),
      callCount: s.callCount,
      spend: s.spend,
      callsLastMinute: recent(s.attempts, now),
    };
  }

  /** Forget a closed session. Agent counters persist for the life of the process. */
  drop(sessionId: string): void {
    this.sessions.delete(sessionId);
  }

  private session(call: CallFacts): SessionCounters {
    let s = this.sessions.get(call.sessionId);
    if (s === undefined) {
      s = { ...newCounters(), agentId: call.agentId, usedLabels: new Set() };
      this.sessions.set(call.sessionId, s);
    }
    return s;
  }

  private agent(agentId: string): AgentCounters {
    let a = this.agents.get(agentId);
    if (a === undefined) {
      a = { ...newCounters(), labelSeen: new Map() };
      this.agents.set(agentId, a);
    }
    return a;
  }
}

function recent(timestamps: number[], now: number): number {
  prune(timestamps, now);
  return timestamps.length;
}

/** Drop timestamps older than the window (they are appended in order). */
function prune(timestamps: number[], now: number): void {
  let i = 0;
  while (i < timestamps.length && (timestamps[i] ?? now) <= now - WINDOW_MS) i++;
  if (i > 0) timestamps.splice(0, i);
}
