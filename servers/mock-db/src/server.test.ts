import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { createMockDbServer } from "./server.js";

describe("mock-db server", () => {
  let client: Client;
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "seki-mock-db-"));
    const server = createMockDbServer({ changesPath: join(dir, "changes.jsonl") });
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    client = new Client({ name: "test", version: "0" });
    await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  });

  afterEach(async () => {
    await client.close();
    await rm(dir, { recursive: true, force: true });
  });

  const query = async (sql: string) =>
    (await client.callTool({ name: "query", arguments: { sql } })) as CallToolResult;
  const text = (r: CallToolResult) => (r.content[0] as { text: string }).text;

  it("answers from both schemas (the firewall, not the database, keeps hr out)", async () => {
    expect(JSON.parse(text(await query("SELECT id FROM analytics.orders")))).toHaveLength(3);
    expect(text(await query("SELECT salary FROM hr.salaries"))).toContain("98000");
  });

  it("reports SQL errors as tool errors", async () => {
    const r = await query("SELEKT 1");
    expect(r.isError).toBe(true);
    expect(text(r)).toContain("SQL error");
  });

  it("records statements that changed rows, and only those", async () => {
    await query("SELECT * FROM analytics.orders");
    await query("DELETE FROM analytics.orders WHERE id = 1001");
    const lines = (await readFile(join(dir, "changes.jsonl"), "utf8")).trim().split("\n");
    expect(lines.map((l) => JSON.parse(l) as unknown)).toEqual([
      { sql: "DELETE FROM analytics.orders WHERE id = 1001", changed: 1 },
    ]);
  });
});
