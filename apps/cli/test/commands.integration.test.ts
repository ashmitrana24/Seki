import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { createStore, type Store } from "@aaf/store";
import { createTestDatabase, type TestDatabase } from "@aaf/store/testing";
import {
  agentsCreate,
  agentsList,
  agentsRevoke,
  CliError,
  toolsDecide,
  toolsList,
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

describe("aaf agents", () => {
  it("create prints a working token once", async () => {
    const output = await run(() => agentsCreate(store, io, "cli-agent", "CLI agent"));
    const token = /aaf_[A-Za-z0-9_-]{43}/.exec(output)?.[0];
    expect(token).toBeDefined();
    expect(await store.agents.authenticate(token!)).toBe("cli-agent");
  });

  it("list and revoke", async () => {
    expect(await run(() => agentsList(store, io))).toContain("cli-agent");
    await run(() => agentsRevoke(store, io, "cli-agent"));
    expect(await run(() => agentsList(store, io))).toMatch(/cli-agent\s+revoked/);
    await expect(agentsRevoke(store, io, "nobody")).rejects.toThrow(CliError);
  });
});

describe("aaf tools approve", () => {
  const observe = (hashChar: string, flags: string[] = []) =>
    store.tools.observe(
      {
        toolName: "email__send_email",
        definitionHash: hashChar.repeat(64),
        definition: { v: hashChar },
        flags,
      },
      false,
    );

  it("approves the single pending definition", async () => {
    await observe("a");
    const output = await run(() =>
      toolsDecide(store, io, "approved", "email__send_email", undefined, "alice"),
    );
    expect(output).toContain("Approved email__send_email @ aaaaaaaaaaaa");
  });

  it("refuses to guess when several definitions are pending", async () => {
    await observe("b", ["pseudo_tag"]);
    await observe("c");
    await expect(
      toolsDecide(store, io, "approved", "email__send_email", undefined, "alice"),
    ).rejects.toThrow(/2 pending definitions.*bbbbbbbbbbbb.*cccccccccccc/);
  });

  it("decides by hash prefix and warns about flags", async () => {
    const output = await run(() =>
      toolsDecide(store, io, "rejected", "email__send_email", "bbbb", "alice"),
    );
    expect(output).toContain("Warning: this definition was flagged: pseudo_tag");
    expect(output).toContain("Rejected");
    expect(await run(() => toolsList(store, io, "pending"))).toContain("cccccccccccc");
  });

  it("validates --status", async () => {
    await expect(toolsList(store, io, "maybe")).rejects.toThrow(/--status/);
  });
});
