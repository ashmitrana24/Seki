import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { ErrorCode, McpError } from "@modelcontextprotocol/sdk/types.js";
import { createLogger, parseConfig, startGateway, type Gateway } from "../src/index.js";

const REPO_ROOT = resolve(import.meta.dirname, "../../..");

/**
 * End-to-end: real mock MCP servers spawned over stdio, the real gateway over HTTP, and a
 * real MCP client. No mocks of the SDK.
 */
describe("gateway transparent proxy (FR1)", () => {
  let dir: string;
  let gateway: Gateway | undefined;
  let agent: Client;
  let url: string;
  let directEmail: Client | undefined;
  let directFiles: Client | undefined;

  const upstreamArgs = (server: string) => ["--import", "tsx", `servers/${server}/src/main.ts`];

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "aaf-gw-"));
    const config = parseConfig(
      {
        server: { port: 0 },
        upstreams: [
          {
            name: "email",
            command: "node",
            args: upstreamArgs("mock-email"),
            env: { AAF_OUTBOX_PATH: join(dir, "outbox-gw.jsonl") },
          },
          { name: "files", command: "node", args: upstreamArgs("mock-files") },
        ],
      },
      REPO_ROOT,
    );
    const gw = await startGateway(config, createLogger({ level: "silent" }));
    gateway = gw;
    url = gw.url;

    agent = new Client({ name: "test-agent", version: "0" });
    await agent.connect(new StreamableHTTPClientTransport(new URL(`${url}/mcp`)));

    const direct = async (server: string, env: Record<string, string> = {}) => {
      const client = new Client({ name: "direct", version: "0" });
      await client.connect(
        new StdioClientTransport({
          command: process.execPath,
          args: upstreamArgs(server),
          cwd: REPO_ROOT,
          env,
        }),
      );
      return client;
    };
    directEmail = await direct("mock-email", { AAF_OUTBOX_PATH: join(dir, "outbox-direct.jsonl") });
    directFiles = await direct("mock-files");
  }, 60_000);

  afterAll(async () => {
    await Promise.allSettled([agent.close(), directEmail?.close(), directFiles?.close()]);
    await gateway?.close();
    await rm(dir, { recursive: true, force: true });
  });

  it("merges upstream tools under namespaced names", async () => {
    const { tools } = await agent.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      "email__read_inbox",
      "email__send_email",
      "files__list_files",
      "files__read_file",
    ]);
  });

  it("preserves each tool's description and input schema", async () => {
    const proxied = (await agent.listTools()).tools.find((t) => t.name === "email__send_email");
    const original = (await directEmail!.listTools()).tools.find((t) => t.name === "send_email");
    expect(proxied).toEqual({ ...original, name: "email__send_email" });
  });

  // Transparency: for the same call, the agent must get exactly what the upstream returns,
  // including tool-level errors.
  it.each([
    ["files", "read_file", { path: "private/api-keys.txt" }],
    ["files", "read_file", { path: "does-not-exist.txt" }],
    ["files", "list_files", { dir: "notes" }],
    ["email", "read_inbox", { limit: 2 }],
    ["email", "send_email", { to: "bob@acme.test", subject: "hi", body: "hello" }],
    // Invalid arguments: whatever the upstream does, the proxy must do the same.
    ["email", "send_email", { subject: "missing recipient" }],
  ])("%s.%s(%j) returns the same result direct and proxied", async (upstream, tool, args) => {
    const direct = (upstream === "email" ? directEmail : directFiles)!;
    const viaGateway = await settle(
      agent.callTool({ name: `${upstream}__${tool}`, arguments: args }),
    );
    const viaDirect = await settle(direct.callTool({ name: tool, arguments: args }));
    expect(viaGateway).toEqual(viaDirect);
  });

  it("actually reaches the upstream (the send lands in the simulated outbox)", async () => {
    await agent.callTool({
      name: "email__send_email",
      arguments: { to: "carol@acme.test", subject: "s", body: "b" },
    });
    const outbox = await readFile(join(dir, "outbox-gw.jsonl"), "utf8");
    expect(outbox).toContain('"to":"carol@acme.test"');
  });

  it("rejects unknown tools with InvalidParams, like the SDK's own servers", async () => {
    const err = await agent.callTool({ name: "email__delete_everything" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(McpError);
    expect((err as McpError).code).toBe(ErrorCode.InvalidParams);
  });

  it("rejects malformed namespaced names", async () => {
    for (const name of ["send_email", "__send_email", "EMAIL__send_email", "email__"]) {
      const err = await agent.callTool({ name }).catch((e: unknown) => e);
      expect((err as McpError).code).toBe(ErrorCode.InvalidParams);
    }
  });

  it("serves liveness and readiness, echoing a sane request id", async () => {
    const health = await fetch(`${url}/healthz`, {
      headers: { "x-request-id": "abc-123" },
    });
    expect(health.status).toBe(200);
    expect(health.headers.get("x-request-id")).toBe("abc-123");

    const ready = await fetch(`${url}/readyz`);
    expect(ready.status).toBe(200);
    expect(await ready.json()).toEqual({
      status: "ready",
      upstreams: { email: "up", files: "up" },
    });
  });

  it("replaces an unsafe request id instead of echoing it", async () => {
    const res = await fetch(`${url}/healthz`, { headers: { "x-request-id": "bad id\r\n" } });
    expect(res.headers.get("x-request-id")).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("rejects a disallowed Host header on /mcp (DNS-rebinding protection)", async () => {
    const { request } = await import("node:http");
    const status = await new Promise<number | undefined>((resolveStatus, reject) => {
      const req = request(
        `${url}/mcp`,
        { method: "POST", headers: { host: "evil.test", "content-type": "application/json" } },
        (res) => {
          res.resume();
          resolveStatus(res.statusCode);
        },
      );
      req.on("error", reject);
      req.end("{}");
    });
    expect(status).toBe(403);
  });

  it("rejects requests for unknown sessions with 404", async () => {
    const res = await fetch(`${url}/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-session-id": "00000000-0000-0000-0000-000000000000",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(res.status).toBe(404);
  });

  it("rejects non-initialize requests without a session with 400", async () => {
    const res = await fetch(`${url}/mcp`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(res.status).toBe(400);
  });
});

/** Normalise a call outcome so results and errors can be compared structurally. */
async function settle(p: Promise<unknown>): Promise<unknown> {
  try {
    return { ok: await p };
  } catch (err) {
    if (err instanceof McpError) return { error: { code: err.code, message: err.message } };
    throw err;
  }
}
