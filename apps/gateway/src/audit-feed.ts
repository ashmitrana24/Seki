import { AUDIT_CHANNEL, type Pool, type PoolClient } from "@seki/store";
import type { Logger } from "./logger.js";

const RECONNECT_MS = 1000;

/**
 * One LISTEN connection for the whole process. A NOTIFY only says "something committed";
 * each subscriber then reads the log after its own cursor, so ordering and gaps are the
 * database's job, not the notification's. After a lost connection it reconnects and wakes
 * everyone, so whatever committed in between is still read.
 */
export class AuditFeed {
  private client: PoolClient | undefined;
  private readonly subscribers = new Set<() => void>();
  private closed = false;
  private retry: NodeJS.Timeout | undefined;

  constructor(
    private readonly pool: Pool,
    private readonly log: Logger,
  ) {}

  async start(): Promise<void> {
    const client = await this.pool.connect();
    client.on("notification", () => {
      this.wakeAll();
    });
    client.on("error", (err) => {
      this.log.warn({ err }, "audit feed connection lost; reconnecting");
      if (this.client === client) this.client = undefined;
      client.release(true);
      this.reconnectLater();
    });
    try {
      await client.query(`LISTEN ${AUDIT_CHANNEL}`);
    } catch (err) {
      client.release(true);
      throw err;
    }
    if (this.closed) {
      client.release(true);
      return;
    }
    this.client = client;
    this.wakeAll();
  }

  /** Call `wake` whenever new events may have committed. Returns the unsubscribe. */
  subscribe(wake: () => void): () => void {
    this.subscribers.add(wake);
    return () => this.subscribers.delete(wake);
  }

  async close(): Promise<void> {
    this.closed = true;
    clearTimeout(this.retry);
    this.subscribers.clear();
    const client = this.client;
    this.client = undefined;
    if (client === undefined) return;
    try {
      await client.query(`UNLISTEN ${AUDIT_CHANNEL}`);
      client.release();
    } catch {
      client.release(true);
    }
  }

  private wakeAll(): void {
    for (const wake of this.subscribers) wake();
  }

  private reconnectLater(): void {
    if (this.closed) return;
    this.retry = setTimeout(() => {
      this.start().catch((err: unknown) => {
        this.log.warn({ err }, "audit feed reconnect failed");
        this.reconnectLater();
      });
    }, RECONNECT_MS);
    this.retry.unref();
  }
}
