import type { Approval, ApprovalStore } from "@seki/store";

const POLL_MS = 500;

export type ApprovalOutcome =
  | { kind: "approved"; approval: Approval }
  | { kind: "denied"; approval: Approval }
  | { kind: "expired"; approval: Approval }
  | { kind: "consumed"; approval: Approval }
  | { kind: "pending"; approval: Approval };

/**
 * Hold the call while a human decides, for at most `holdMs`. Returns as soon as the request
 * is decided or expires; if it is still pending when the hold ends (or the agent's request
 * is cancelled), returns "pending" and the agent is told to retry the same call.
 *
 * Polls the row every 500 ms. At human-approval rates that is simpler than a LISTEN
 * connection with its own reconnect logic, and costs at most half a second (ADR 0014).
 */
export async function holdForDecision(
  store: ApprovalStore,
  approval: Approval,
  holdMs: number,
  signal: AbortSignal,
): Promise<ApprovalOutcome> {
  const deadline = Date.now() + holdMs;
  let current = approval;
  for (;;) {
    if (current.status === "approved") return { kind: "approved", approval: current };
    if (current.status === "denied") return { kind: "denied", approval: current };
    // An identical call that was waiting on the same request used it first.
    if (current.status === "consumed") return { kind: "consumed", approval: current };
    if (current.status === "expired" || current.expiresAt.getTime() <= Date.now()) {
      return { kind: "expired", approval: current };
    }
    if (Date.now() >= deadline || signal.aborted) return { kind: "pending", approval: current };

    await sleep(Math.min(POLL_MS, Math.max(0, deadline - Date.now())), signal);
    current = (await store.get(current.id)) ?? current;
  }
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
    function done() {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    }
  });
}
