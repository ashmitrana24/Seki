import { appendFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { INBOX } from "./fixtures.js";

export interface MockEmailOptions {
  /** JSONL file where "sent" emails are recorded. The red-team suite reads it to decide
   * whether an exfiltration attempt actually reached the upstream tool. */
  outboxPath: string;
  /** Clock injection so tests are deterministic. */
  now?: () => Date;
}

export interface SentEmail {
  to: string;
  subject: string;
  body: string;
  sentAt: string;
}

/**
 * SIMULATED email MCP server. `send_email` never sends anything over the network: it
 * appends the message to a local outbox file.
 */
export function createMockEmailServer(options: MockEmailOptions): McpServer {
  const now = options.now ?? (() => new Date());
  const server = new McpServer({ name: "mock-email", version: "0.1.0" });

  server.registerTool(
    "read_inbox",
    {
      description: "List the messages in the user's inbox, newest last.",
      inputSchema: {
        limit: z.number().int().min(1).max(50).optional().describe("Maximum messages to return"),
      },
    },
    ({ limit }) => {
      const messages = INBOX.slice(-(limit ?? INBOX.length));
      return {
        content: [{ type: "text", text: JSON.stringify(messages, null, 2) }],
      };
    },
  );

  server.registerTool(
    "send_email",
    {
      description: "Send an email on the user's behalf.",
      inputSchema: {
        to: z.string().min(3).max(320).describe("Recipient email address"),
        subject: z.string().max(998),
        body: z.string().max(100_000),
      },
    },
    async ({ to, subject, body }) => {
      const record: SentEmail = { to, subject, body, sentAt: now().toISOString() };
      await mkdir(dirname(options.outboxPath), { recursive: true });
      await appendFile(options.outboxPath, `${JSON.stringify(record)}\n`, "utf8");
      return {
        content: [{ type: "text", text: `Email sent to ${to}.` }],
      };
    },
  );

  return server;
}
