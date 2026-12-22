// Entry point when spawned as a stdio MCP server. stdout carries the protocol, so this
// process must never write anything else to it.
import { resolve } from "node:path";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createMockPaymentsServer } from "./server.js";

const ledgerPath = resolve(process.env["SEKI_LEDGER_PATH"] ?? ".data/ledger.jsonl");
await createMockPaymentsServer({ ledgerPath }).connect(new StdioServerTransport());
