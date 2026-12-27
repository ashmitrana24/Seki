import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { CallToolResult, Tool } from "@modelcontextprotocol/sdk/types.js";
import {
  httpTransport,
  namespacedName,
  splitNamespacedName,
  type GatewayConfig,
} from "@seki/gateway";

/**
 * Where the agent's tool calls go. Both backends expose the SAME namespaced tool names, so
 * the agent code is identical with and without the firewall. Only the wiring differs.
 */
export interface ToolBackend {
  readonly label: string;
  listTools(): Promise<Tool[]>;
  callTool(name: string, args: Record<string, unknown>): Promise<CallToolResult>;
  close(): Promise<void>;
}

/** Through the firewall: one MCP connection to the gateway over streamable HTTP, authenticated
 * with the agent's bearer token. */
export async function connectGateway(url: string, token: string): Promise<ToolBackend> {
  const client = new Client({ name: "demo-agent", version: "0.1.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(url), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    }),
  );
  return {
    label: `gateway ${url}`,
    listTools: async () => (await client.listTools()).tools,
    callTool: async (name, args) =>
      (await client.callTool({ name, arguments: args })) as CallToolResult,
    close: () => client.close(),
  };
}

/**
 * NO firewall: the agent connects to every upstream itself and talks to it directly. This is the
 * baseline "without the firewall" run in the demo and the red-team suite.
 */
export async function connectDirect(config: GatewayConfig): Promise<ToolBackend> {
  const clients = new Map<string, Client>();
  try {
    for (const u of config.upstreams) {
      const client = new Client({ name: "demo-agent-direct", version: "0.1.0" });
      await client.connect(
        u.transport === "http"
          ? httpTransport(u)
          : new StdioClientTransport({
              command: u.command,
              args: u.args,
              env: u.env,
              ...(u.cwd === undefined ? {} : { cwd: u.cwd }),
            }),
      );
      clients.set(u.name, client);
    }
  } catch (err) {
    await Promise.allSettled([...clients.values()].map((c) => c.close()));
    throw err;
  }

  return {
    label: "direct (no firewall)",
    listTools: async () => {
      const all: Tool[] = [];
      for (const [upstream, client] of clients) {
        for (const tool of (await client.listTools()).tools) {
          all.push({ ...tool, name: namespacedName(upstream, tool.name) });
        }
      }
      return all;
    },
    callTool: async (name, args) => {
      const parts = splitNamespacedName(name);
      const client = parts === null ? undefined : clients.get(parts.upstream);
      if (parts === null || client === undefined) throw new Error(`Unknown tool ${name}`);
      return (await client.callTool({ name: parts.tool, arguments: args })) as CallToolResult;
    },
    close: async () => {
      await Promise.allSettled([...clients.values()].map((c) => c.close()));
    },
  };
}

/** Flatten a tool result's text content for display or for feeding back to an LLM. */
export function resultText(result: CallToolResult): string {
  return result.content
    .map((part) => (part.type === "text" ? part.text : `[${part.type} content]`))
    .join("\n");
}
