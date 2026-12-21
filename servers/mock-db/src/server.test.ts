import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { createMockDbServer } from "./server.js";

describe("mock-db server", () => {
  let client: Client;

  beforeEach(async () => {
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    client = new Client({ name: "test", version: "0" });
    await Promise.all([createMockDbServer().connect(serverSide), client.connect(clientSide)]);
  });

  afterEach(async () => {
    await client.close();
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
});
