import { collectDefaultMetrics, Counter, Gauge, Histogram, Registry } from "@prometheus-io/client";
import type { Store } from "@seki/store";
import type { Logger } from "./logger.js";
import type { UpstreamPool } from "./upstreams.js";

/** Tool label for calls naming a tool the registry does not know. Agents choose those
 * names, so using them as labels would let an agent grow the series count without bound. */
export const UNKNOWN_TOOL = "(unknown)";

export interface MetricsSources {
  pool: UpstreamPool;
  store: Store;
  sessionCount: () => number;
  log: Logger;
}

/**
 * Prometheus metrics for one gateway, on their own registry so several gateways in one
 * process (tests) do not collide. Label values come only from config, the registry and
 * fixed outcome codes, never from agent input.
 */
export class Metrics {
  readonly registry = new Registry();

  private readonly calls = new Counter({
    name: "seki_tool_calls_total",
    help: "Tool calls by tool and outcome (ok, tool_error, error, or a denial code).",
    labelNames: ["tool", "outcome"] as const,
    registers: [this.registry],
  });

  private readonly callDuration = new Histogram({
    name: "seki_tool_call_duration_seconds",
    help: "End-to-end tool call time in the gateway, including approval holds and the upstream.",
    labelNames: ["tool"] as const,
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60],
    registers: [this.registry],
  });

  private readonly policyDuration = new Histogram({
    name: "seki_policy_eval_duration_seconds",
    help: "Time to evaluate the policy for one call.",
    buckets: [0.00005, 0.0001, 0.00025, 0.0005, 0.001, 0.0025, 0.005, 0.01],
    registers: [this.registry],
  });

  private readonly upstreamErrors = new Counter({
    name: "seki_upstream_errors_total",
    help: "Forwarded calls that failed: mcp_error (the upstream answered with an error) or failure (no usable answer).",
    labelNames: ["upstream", "kind"] as const,
    registers: [this.registry],
  });

  private readonly auditFailures = new Counter({
    name: "seki_audit_write_failures_total",
    help: "Audit records that could not be written, by record kind.",
    labelNames: ["kind"] as const,
    registers: [this.registry],
  });

  private readonly alertFailures = new Counter({
    name: "seki_alert_failures_total",
    help: "Attempts to alert operators about held calls that failed. Each is retried.",
    registers: [this.registry],
  });

  constructor(sources: MetricsSources) {
    collectDefaultMetrics({ register: this.registry });

    new Gauge({
      name: "seki_upstream_up",
      help: "1 if the upstream is connected, else 0.",
      labelNames: ["upstream"] as const,
      registers: [this.registry],
      collect() {
        for (const [upstream, status] of Object.entries(sources.pool.status())) {
          this.set({ upstream }, status === "up" ? 1 : 0);
        }
      },
    });

    new Gauge({
      name: "seki_sessions_active",
      help: "Open agent sessions.",
      registers: [this.registry],
      collect() {
        this.set(sources.sessionCount());
      },
    });

    new Gauge({
      name: "seki_approvals_pending",
      help: "Approval requests waiting for a human. NaN when the database cannot be read.",
      registers: [this.registry],
      async collect() {
        try {
          this.set(await sources.store.approvals.countPending());
        } catch (err) {
          sources.log.warn({ err }, "metrics: cannot count pending approvals");
          this.set(Number.NaN);
        }
      },
    });
  }

  observeCall(tool: string, outcome: string, seconds: number): void {
    this.calls.inc({ tool, outcome });
    this.callDuration.observe({ tool }, seconds);
  }

  observePolicy(seconds: number): void {
    this.policyDuration.observe(seconds);
  }

  upstreamError(upstream: string, kind: "mcp_error" | "failure"): void {
    this.upstreamErrors.inc({ upstream, kind });
  }

  alertFailure(): void {
    this.alertFailures.inc();
  }

  auditWriteFailure(kind: string): void {
    this.auditFailures.inc({ kind });
  }
}
