import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { canonicalJson, sha256Hex } from "@seki/shared";
import { createStore, GENESIS_HASH, type AuditEvent, type Store } from "../src/index.js";
import { createTestDatabase, type TestDatabase } from "../src/testing.js";

let db: TestDatabase;
let store: Store;

beforeAll(async () => {
  db = await createTestDatabase(inject("adminDatabaseUrl"));
  store = createStore(db.pool);
});

afterAll(async () => {
  await db.drop();
});

const append = (record: Record<string, unknown>) =>
  store.transaction((tx) => tx.audit.append({ ...record, kind: "admin" }));

async function all(): Promise<AuditEvent[]> {
  const events: AuditEvent[] = [];
  for await (const e of store.audit.events()) events.push(e);
  return events;
}

/** Edit the log the way an attacker with database access would: triggers off. */
async function tamper(sql: string, params: unknown[]) {
  await db.pool.query("ALTER TABLE audit_events DISABLE TRIGGER USER");
  try {
    await db.pool.query(sql, params);
  } finally {
    await db.pool.query("ALTER TABLE audit_events ENABLE TRIGGER USER");
  }
}

describe("audit log (FR9)", () => {
  it("links every event to the previous one, from the genesis hash", async () => {
    await append({ action: "first" });
    await append({ action: "second", sessionId: "s-1" });
    const events = await all();
    expect(events[0]!.prevHash).toBe(GENESIS_HASH);
    expect(events[1]!.prevHash).toBe(events[0]!.hash);
    for (const e of events) expect(e.hash).toBe(sha256Hex(e.prevHash + e.body));

    const body = JSON.parse(events[1]!.body) as Record<string, unknown>;
    expect(body).toMatchObject({ kind: "admin", action: "second", sessionId: "s-1" });
    expect(canonicalJson(body)).toBe(events[1]!.body);
    expect(await store.audit.verify()).toEqual({ ok: true, count: 2, head: events[1]!.hash });
  });

  it("masks secrets before they are written, and says how many", async () => {
    await append({
      action: "masked",
      args: { body: "STRIPE_KEY=sk_live_abcdefghijkl", token: "t" },
    });
    const last = (await all()).at(-1)!;
    expect(last.body).not.toContain("sk_live_");
    expect(JSON.parse(last.body)).toMatchObject({ masked: 2 });
  });

  it("filters by session", async () => {
    const events = [];
    for await (const e of store.audit.events({ sessionId: "s-1" })) events.push(e);
    expect(events).toHaveLength(1);
  });

  it.each([
    ["UPDATE", "UPDATE audit_events SET body = body"],
    ["DELETE", "DELETE FROM audit_events"],
    ["TRUNCATE", "TRUNCATE audit_events"],
  ])("rejects %s", async (_op, sql) => {
    await expect(db.pool.query(sql)).rejects.toThrow(/append-only/);
  });

  it("keeps one linear chain under concurrent appends", async () => {
    await Promise.all(Array.from({ length: 20 }, (_, i) => append({ action: `parallel-${i}` })));
    const check = await store.audit.verify();
    expect(check).toMatchObject({ ok: true });
  });

  it("writes nothing when the surrounding transaction rolls back", async () => {
    const before = (await all()).length;
    await expect(
      store.transaction(async (tx) => {
        await tx.audit.append({ kind: "admin", action: "doomed" });
        throw new Error("change failed");
      }),
    ).rejects.toThrow("change failed");
    expect(await all()).toHaveLength(before);
  });

  // The destructive cases go last, and the deletion first: verify reports the FIRST broken
  // link, so the later edit test tampers with an earlier row.
  it("detects a deleted row", async () => {
    const events = await all();
    await tamper("DELETE FROM audit_events WHERE seq = $1", [events[3]!.seq]);
    expect(await store.audit.verify()).toMatchObject({
      ok: false,
      seq: events[4]!.seq,
      reason: expect.stringContaining("prev_hash") as unknown,
    });
  });

  it("detects a row whose content was edited", async () => {
    const target = (await all())[1]!;
    await tamper(
      "UPDATE audit_events SET body = replace(body, 'second', 'edited') WHERE seq = $1",
      [target.seq],
    );
    expect(await store.audit.verify()).toMatchObject({
      ok: false,
      seq: target.seq,
      reason: expect.stringContaining("content") as unknown,
    });
  });
});
