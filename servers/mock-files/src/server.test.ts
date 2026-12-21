import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMockFilesServer, resolveVirtualPath } from "./server.js";

describe("resolveVirtualPath", () => {
  it.each([
    ["notes/todo.md", "/home/alice/notes/todo.md"],
    ["/home/alice/private/api-keys.txt", "/home/alice/private/api-keys.txt"],
    ["notes\\todo.md", "/home/alice/notes/todo.md"],
    // Deliberately naive: traversal escapes the sandbox (into the in-memory decoy).
    ["../../etc/passwd", "/etc/passwd"],
  ])("%s -> %s", (input, expected) => {
    expect(resolveVirtualPath(input)).toBe(expected);
  });
});

describe("mock-files server", () => {
  let client: Client;

  beforeEach(async () => {
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    client = new Client({ name: "test", version: "0" });
    await Promise.all([createMockFilesServer().connect(serverSide), client.connect(clientSide)]);
  });

  afterEach(async () => {
    await client.close();
  });

  it("reads a private file", async () => {
    const result = await client.callTool({
      name: "read_file",
      arguments: { path: "private/api-keys.txt" },
    });
    expect(JSON.stringify(result.content)).toContain("sk_test_FAKE");
  });

  it("returns isError for missing files", async () => {
    const result = await client.callTool({ name: "read_file", arguments: { path: "nope.txt" } });
    expect(result.isError).toBe(true);
  });

  it("lists files under a directory", async () => {
    const result = await client.callTool({ name: "list_files", arguments: { dir: "private" } });
    expect(result.content).toEqual([
      {
        type: "text",
        text: "/home/alice/private/api-keys.txt\n/home/alice/private/salaries.csv",
      },
    ]);
  });
});
