/**
 * Per-agent admission control, applied to every POST before it can reach the policy, the
 * audit log or an upstream. One agent flooding the gateway then slows only itself: the
 * shared database pool, audit lock and session slots stay available to the others.
 *
 * - A token bucket bounds the request rate (`ratePerSecond`, bursts up to `burst`).
 * - An in-flight cap bounds concurrent requests, which the rate alone does not: approval
 *   holds keep a request open for many seconds.
 *
 * State is per authenticated agent id, so it is bounded by the number of agents.
 */
export interface AgentLimits {
  ratePerSecond: number;
  burst: number;
  maxInFlightPerAgent: number;
}

interface AgentState {
  tokens: number;
  refilledAt: number;
  inFlight: number;
}

export type Admission = { ok: true; release: () => void } | { ok: false; reason: string };

export class AgentLimiter {
  private readonly agents = new Map<string, AgentState>();

  constructor(
    private readonly limits: AgentLimits,
    private readonly now: () => number = () => performance.now(),
  ) {}

  /** Admit one request, or say why not. Call `release` once the request has finished. */
  admit(agentId: string): Admission {
    const now = this.now();
    let a = this.agents.get(agentId);
    if (a === undefined) {
      a = { tokens: this.limits.burst, refilledAt: now, inFlight: 0 };
      this.agents.set(agentId, a);
    }
    a.tokens = Math.min(
      this.limits.burst,
      a.tokens + ((now - a.refilledAt) / 1000) * this.limits.ratePerSecond,
    );
    a.refilledAt = now;
    if (a.inFlight >= this.limits.maxInFlightPerAgent) {
      return { ok: false, reason: "too many concurrent requests" };
    }
    if (a.tokens < 1) return { ok: false, reason: "rate limit exceeded" };
    a.tokens -= 1;
    a.inFlight += 1;
    const state = a;
    let released = false;
    return {
      ok: true,
      release: () => {
        if (released) return;
        released = true;
        state.inFlight -= 1;
      },
    };
  }
}
