import { canonicalJson, maskSecrets, sha256Hex } from "@seki/shared";
import type { Queryable } from "./db.js";

export type AuditKind = "decision" | "result" | "approval" | "admin";

/** One event. Plain JSON only: it is stored as canonical JSON and hashed. */
export interface AuditRecord {
  kind: AuditKind;
  sessionId?: string;
  [field: string]: unknown;
}

export interface AuditEvent {
  seq: string;
  prevHash: string;
  hash: string;
  /** Canonical JSON of the record, with `ts` and, if anything was masked, `masked`. */
  body: string;
}

export type ChainCheck =
  | { ok: true; count: number; head: string }
  | { ok: false; count: number; seq: string; reason: string };

export const GENESIS_HASH = "0".repeat(64);
/** NOTIFY channel announcing committed audit events. */
export const AUDIT_CHANNEL = "seki_audit";

/** Serialises appends across all gateway and CLI processes ("seki_" as an int). */
const APPEND_LOCK = 0x6161665f;
const PAGE = 500;

/** Reading the log. Available on the store and inside transactions. */
export class AuditReader {
  constructor(protected readonly db: Queryable) {}

  /**
   * Events in chain order, read in pages so a large log is never held in memory. `afterSeq`
   * starts after that event (a cursor for live readers).
   */
  async *events(
    filter: { sessionId?: string; afterSeq?: string } = {},
  ): AsyncGenerator<AuditEvent> {
    let after = filter.afterSeq ?? "0";
    for (;;) {
      const result = await this.db.query<{
        seq: string;
        prev_hash: string;
        hash: string;
        body: string;
      }>(
        `SELECT seq, prev_hash, hash, body FROM audit_events
          WHERE seq > $1 AND ($2::text IS NULL OR session_id = $2)
          ORDER BY seq LIMIT ${PAGE}`,
        [after, filter.sessionId ?? null],
      );
      for (const r of result.rows) {
        yield { seq: r.seq, prevHash: r.prev_hash, hash: r.hash, body: r.body };
      }
      const last = result.rows.at(-1);
      if (last === undefined || result.rows.length < PAGE) return;
      after = last.seq;
    }
  }

  /** The cursor after which the newest `count` events lie ("0" if there are fewer). */
  async cursorForLast(count: number): Promise<string> {
    const result = await this.db.query<{ seq: string }>(
      "SELECT seq FROM audit_events ORDER BY seq DESC OFFSET $1 LIMIT 1",
      [count],
    );
    return result.rows[0]?.seq ?? "0";
  }

  /**
   * Walk the whole chain and report the first broken link. Recomputes every hash here, in
   * application code, independently of the SQL that wrote them.
   */
  async verify(): Promise<ChainCheck> {
    let expected = GENESIS_HASH;
    let count = 0;
    for await (const e of this.events()) {
      if (e.prevHash !== expected) {
        return {
          ok: false,
          count,
          seq: e.seq,
          reason: "prev_hash does not match the previous row",
        };
      }
      if (sha256Hex(e.prevHash + e.body) !== e.hash) {
        return { ok: false, count, seq: e.seq, reason: "hash does not match the row's content" };
      }
      expected = e.hash;
      count += 1;
    }
    return { ok: true, count, head: expected };
  }
}

/** Appending. Only inside `Store.transaction`: the advisory lock is held until COMMIT. */
export class AuditWriter extends AuditReader {
  /**
   * Mask secrets, then link the record to the current head. The lock makes "read the head,
   * insert after it" atomic across processes; the INSERT is a new statement, so it sees any
   * row committed while this transaction waited for the lock.
   */
  async append(record: AuditRecord): Promise<void> {
    const { value, count } = maskSecrets(record);
    const body = canonicalJson({
      ...value,
      ts: new Date().toISOString(),
      ...(count > 0 ? { masked: count } : {}),
    });
    await this.db.query("SELECT pg_advisory_xact_lock($1)", [APPEND_LOCK]);
    await this.db.query(
      `INSERT INTO audit_events (body, prev_hash, hash)
       SELECT $1, head.hash, encode(sha256(convert_to(head.hash || $1, 'UTF8')), 'hex')
         FROM (SELECT COALESCE((SELECT hash FROM audit_events ORDER BY seq DESC LIMIT 1), $2) AS hash) head`,
      [body, GENESIS_HASH],
    );
    // Live readers wake on this. Postgres delivers it at COMMIT and drops it on ROLLBACK, so
    // only committed events are announced. Readers then fetch by seq; the payload is empty.
    await this.db.query("SELECT pg_notify($1, '')", [AUDIT_CHANNEL]);
  }
}
