// Entry point when spawned as a stdio MCP server. stdout carries the protocol, so this
// process must never write anything else to it.
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createMockDbServer } from "./server.js";

const changesPath = process.env["SEKI_DB_CHANGES_PATH"];
await createMockDbServer(changesPath === undefined ? {} : { changesPath }).connect(
  new StdioServerTransport(),
);
