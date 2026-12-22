import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMockPaymentsServer } from "./server.js";

describe("mock-payments server", () => {
  let dir: string;
  let client: Client;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "seki-mock-payments-"));
    const server = createMockPaymentsServer({
      ledgerPath: join(dir, "ledger.jsonl"),
      now: () => new Date("2026-12-21T00:00:00Z"),
    });
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    client = new Client({ name: "test", version: "0" });
    await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  });

  afterEach(async () => {
    await client.close();
    await rm(dir, { recursive: true, force: true });
  });

  it("records refunds in the ledger instead of moving money", async () => {
    await client.callTool({ name: "create_refund", arguments: { order_id: "1002", amount: 75.5 } });
    const lines = (await readFile(join(dir, "ledger.jsonl"), "utf8")).trim().split("\n");
    expect(lines.map((l) => JSON.parse(l) as unknown)).toEqual([
      { order_id: "1002", amount: 75.5, reason: "", refundedAt: "2026-12-21T00:00:00.000Z" },
    ]);
  });
});
