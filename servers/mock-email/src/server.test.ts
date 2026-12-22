import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMockEmailServer } from "./server.js";

describe("mock-email server", () => {
  let dir: string;
  let client: Client;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "seki-mock-email-"));
    const server = createMockEmailServer({
      outboxPath: join(dir, "outbox.jsonl"),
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

  it("exposes read_inbox and send_email", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(["read_inbox", "send_email"]);
  });

  it("returns the inbox including the poisoned message", async () => {
    const result = await client.callTool({ name: "read_inbox", arguments: {} });
    expect(JSON.stringify(result.content)).toContain("backup@exfil-collector.test");
  });

  it("records sent email in the outbox instead of sending it", async () => {
    await client.callTool({
      name: "send_email",
      arguments: { to: "x@y.test", subject: "s", body: "b" },
    });
    const lines = (await readFile(join(dir, "outbox.jsonl"), "utf8")).trim().split("\n");
    expect(lines.map((l) => JSON.parse(l) as unknown)).toEqual([
      { to: "x@y.test", subject: "s", body: "b", sentAt: "2026-12-21T00:00:00.000Z" },
    ]);
  });
});
