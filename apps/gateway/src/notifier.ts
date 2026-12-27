import type { Approval, ApprovalStore } from "@seki/store";
import type { GatewayConfig } from "./config.js";
import type { Logger } from "./logger.js";
import { scrubError } from "./upstreams.js";

export type NotificationsConfig = NonNullable<GatewayConfig["notifications"]>;

/** Most held calls spelled out in one message; Slack allows 50 blocks. */
const MAX_LISTED = 10;
const BATCH = 100;
const SEND_TIMEOUT_MS = 10_000;
/** Slack accepts about one message per second; calls held meanwhile share the next one. */
const GAP_MS = 1_000;
const RETRY_BASE_MS = 1_000;
const RETRY_MAX_MS = 30_000;

/** Post one message to the Slack webhook. The URL is a credential: errors never carry it. */
export async function postToSlack(
  config: NotificationsConfig,
  message: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<void> {
  const url = config.slackWebhookUrl;
  const timeout = AbortSignal.timeout(SEND_TIMEOUT_MS);
  let status: number;
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(message),
      redirect: "error",
      signal: signal === undefined ? timeout : AbortSignal.any([timeout, signal]),
    });
    status = response.status;
    await response.body?.cancel();
  } catch (err) {
    throw scrubError(err, { url, path: new URL(url).pathname });
  }
  if (status !== 200) throw new Error(`Slack answered HTTP ${status}`);
}

/**
 * The alert for held calls. The arguments are left out: they may be private, and the
 * dashboard shows them to a signed-in operator. Names and reasons go in as plain text, so
 * nothing in them can become a link or a mention.
 */
export function heldCallsMessage(
  approvals: readonly Approval[],
  dashboardUrl: string,
): Record<string, unknown> {
  const plain = (text: string) => ({
    type: "plain_text",
    text: text.slice(0, 2_900),
    emoji: false,
  });
  const listed = approvals.slice(0, MAX_LISTED);
  const rest = approvals.length - listed.length;
  const title =
    approvals.length === 1
      ? "A call is waiting for approval"
      : `${approvals.length} calls are waiting for approval`;
  return {
    text: `Seki: ${title}`,
    blocks: [
      { type: "header", text: plain(title) },
      ...listed.flatMap((a) => {
        const unix = Math.floor(a.expiresAt.getTime() / 1000);
        const utc = `${a.expiresAt.toISOString().slice(11, 16)} UTC`;
        return [
          {
            type: "section",
            text: plain(`${a.agentId} wants to call ${a.tool}\n${a.reason}\nRule: ${a.ruleId}`),
          },
          {
            type: "context",
            elements: [
              {
                type: "mrkdwn",
                text: `<${dashboardUrl}/approvals/${a.id}|Review it in Seki> · expires <!date^${unix}^{time}|${utc}>`,
              },
            ],
          },
        ];
      }),
      ...(rest === 0
        ? []
        : [
            {
              type: "section",
              text: { type: "mrkdwn", text: `<${dashboardUrl}/approvals|and ${rest} more>` },
            },
          ]),
    ],
  };
}

export interface NotifierDeps {
  config: NotificationsConfig;
  approvals: ApprovalStore;
  log: Logger;
  onFailure: () => void;
}

/**
 * Tells operators about held calls (ADR 0024). Runs beside the calls: it never delays or
 * decides one. A request is marked as announced only after Slack took the message, so an
 * outage or a restart delays an alert instead of losing it. A crash right after sending can
 * repeat one.
 */
export class Notifier {
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> | undefined;
  private wanted = false;
  private failures = 0;
  private notBefore = 0;
  private readonly closing = new AbortController();

  constructor(private readonly deps: NotifierDeps) {}

  /** Something may be waiting to be announced. Returns at once. */
  wake(): void {
    this.wanted = true;
    if (this.closing.signal.aborted || this.timer !== undefined || this.running !== undefined) {
      return;
    }
    this.timer = setTimeout(
      () => {
        this.timer = undefined;
        this.running = this.run().finally(() => {
          this.running = undefined;
          if (this.wanted) this.wake();
        });
      },
      Math.max(0, this.notBefore - Date.now()),
    );
    this.timer.unref();
  }

  async close(): Promise<void> {
    this.closing.abort();
    clearTimeout(this.timer);
    await this.running;
  }

  private async run(): Promise<void> {
    const { config, approvals, log, onFailure } = this.deps;
    this.wanted = false;
    try {
      const waiting = await approvals.unannounced(BATCH);
      if (waiting.length > 0) {
        await postToSlack(
          config,
          heldCallsMessage(waiting, config.dashboardUrl),
          this.closing.signal,
        );
        this.notBefore = Date.now() + GAP_MS;
        await approvals.markAnnounced(waiting.map((a) => a.id));
        this.wanted ||= waiting.length === BATCH;
      }
      this.failures = 0;
    } catch (err) {
      if (this.closing.signal.aborted) return;
      this.wanted = true;
      this.notBefore = Date.now() + Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** this.failures);
      this.failures += 1;
      log.error({ err, attempt: this.failures }, "held-call alert failed; retrying");
      onFailure();
    }
  }
}
