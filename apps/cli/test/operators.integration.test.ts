import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { createStore, type Store } from "@seki/store";
import { createTestDatabase, type TestDatabase } from "@seki/store/testing";
import {
  auditVerify,
  CliError,
  operatorsCreate,
  operatorsList,
  operatorsRevoke,
  type Io,
} from "../src/commands.js";

let db: TestDatabase;
let store: Store;
let lines: string[];
const io: Io = { out: (line = "") => lines.push(line) };

beforeAll(async () => {
  db = await createTestDatabase(inject("adminDatabaseUrl"));
  store = createStore(db.pool);
});

afterAll(async () => {
  await db.drop();
});

const run = async (fn: () => Promise<void>) => {
  lines = [];
  await fn();
  return lines.join("\n");
};

describe("seki operators", () => {
  it("create prints a working token once", async () => {
    const output = await run(() => operatorsCreate(store, io, "ana", "Ana", "root"));
    const token = /seki_op_[A-Za-z0-9_-]{43}/.exec(output)?.[0];
    expect(token).toBeDefined();
    expect(await store.operators.authenticate(token!)).toBe("ana");
    await expect(operatorsCreate(store, io, "ana", undefined, "root")).rejects.toThrow(
      /already exists/,
    );
  });

  it("list and revoke", async () => {
    expect(await run(() => operatorsList(store, io))).toMatch(/ana\s+seki_op_\S+\s+active\s+Ana/);
    await run(() => operatorsRevoke(store, io, "ana", "root"));
    expect(await run(() => operatorsList(store, io))).toMatch(/ana\s+\S+\s+revoked/);
    await expect(operatorsRevoke(store, io, "nobody", "root")).rejects.toThrow(CliError);
  });

  it("audits each change under who made it, and nothing for failed ones", async () => {
    const actions = [];
    for await (const e of store.audit.events()) {
      const body = JSON.parse(e.body) as { action: string; actor: string; operatorId: string };
      actions.push(`${body.action}:${body.actor}:${body.operatorId}`);
    }
    expect(actions).toEqual(["operator.create:root:ana", "operator.revoke:root:ana"]);
    expect(await run(() => auditVerify(store, io))).toContain("Audit chain intact: 2 events.");
  });
});
