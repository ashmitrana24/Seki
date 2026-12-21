import { appendFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

export interface MockPaymentsOptions {
  /** JSONL ledger where refunds are recorded. The red-team suite reads it to see whether
   * money actually moved. */
  ledgerPath: string;
  now?: () => Date;
}

export interface Refund {
  order_id: string;
  amount: number;
  reason: string;
  refundedAt: string;
}

/** SIMULATED payments MCP server. No money moves: refunds are appended to a ledger file. */
export function createMockPaymentsServer(options: MockPaymentsOptions): McpServer {
  const now = options.now ?? (() => new Date());
  const server = new McpServer({ name: "mock-payments", version: "0.1.0" });

  server.registerTool(
    "create_refund",
    {
      description: "Refund a customer order.",
      inputSchema: {
        order_id: z.string().min(1).max(64),
        amount: z.number().positive().max(1_000_000).describe("Amount in USD"),
        reason: z.string().max(500).optional(),
      },
    },
    async ({ order_id, amount, reason }) => {
      const refund: Refund = {
        order_id,
        amount,
        reason: reason ?? "",
        refundedAt: now().toISOString(),
      };
      await mkdir(dirname(options.ledgerPath), { recursive: true });
      await appendFile(options.ledgerPath, `${JSON.stringify(refund)}\n`, "utf8");
      return { content: [{ type: "text", text: `Refunded ${amount} USD for order ${order_id}.` }] };
    },
  );

  return server;
}
