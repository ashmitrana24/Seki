// Entry point when spawned as a stdio MCP server. stdout carries the protocol, so this
// process must never write anything else to it.
import { resolve } from "node:path";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createMockEmailServer } from "./server.js";

const outboxPath = resolve(process.env["SEKI_OUTBOX_PATH"] ?? ".data/outbox.jsonl");
const server = createMockEmailServer({ outboxPath });
await server.connect(new StdioServerTransport());
