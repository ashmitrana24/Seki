import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import {
  CallToolResultSchema,
  type CallToolResult,
  type Tool,
} from "@modelcontextprotocol/sdk/types.js";
import type { UpstreamConfig } from "./config.js";
import type { Logger } from "./logger.js";
import { namespacedName } from "./names.js";

export type UpstreamStatus = "connecting" | "up" | "down";

/** A tool as the agent sees it (namespaced), plus where it really lives. */
export interface ProxiedTool {
  /** Namespaced name exposed to the agent, e.g. `email__send_email`. */
  name: string;
  upstream: string;
  /** Name on the upstream server, e.g. `send_email`. */
  upstreamName: string;
  /** Definition as advertised by the upstream, with `name` rewritten. */
  definition: Tool;
}

/** MCP tool names allowed through. Anything else is skipped with a warning. */
const TOOL_NAME = /^[A-Za-z0-9_.-]{1,64}$/;

class Upstream {
  status: UpstreamStatus = "connecting";
  tools: ProxiedTool[] = [];
  private readonly client = new Client({ name: "aaf-gateway", version: "0.1.0" });

  constructor(
    readonly config: UpstreamConfig,
    private readonly log: Logger,
  ) {}

  async connect(): Promise<void> {
    const transport = new StdioClientTransport({
      command: this.config.command,
      args: this.config.args,
      env: this.config.env,
      ...(this.config.cwd === undefined ? {} : { cwd: this.config.cwd }),
      stderr: "pipe",
    });
    transport.stderr?.on("data", (chunk: Buffer) => {
      this.log.warn({ upstream: this.config.name, stderr: chunk.toString("utf8").trimEnd() });
    });
    this.client.onclose = () => {
      if (this.status !== "down") {
        this.status = "down";
        this.log.error({ upstream: this.config.name }, "upstream connection closed");
      }
    };
    await this.client.connect(transport);
    await this.refreshTools();
    this.status = "up";
    this.log.info(
      { upstream: this.config.name, tools: this.tools.map((t) => t.name) },
      "upstream connected",
    );
  }

  async refreshTools(): Promise<void> {
    const tools: Tool[] = [];
    let cursor: string | undefined;
    do {
      const page = await this.client.listTools(cursor === undefined ? {} : { cursor });
      tools.push(...page.tools);
      cursor = page.nextCursor;
    } while (cursor !== undefined);

    this.tools = tools.flatMap((tool) => {
      if (!TOOL_NAME.test(tool.name)) {
        this.log.warn(
          { upstream: this.config.name, tool: tool.name },
          "skipping invalid tool name",
        );
        return [];
      }
      const name = namespacedName(this.config.name, tool.name);
      return [
        {
          name,
          upstream: this.config.name,
          upstreamName: tool.name,
          definition: { ...tool, name },
        },
      ];
    });
  }

  /**
   * Forward a call verbatim. Uses the raw request instead of `client.callTool` so the
   * gateway does not add client-side output validation: the agent should see exactly what
   * the upstream returned. Upstream `McpError`s propagate unchanged.
   */
  async call(tool: string, args: Record<string, unknown> | undefined): Promise<CallToolResult> {
    return this.client.request(
      {
        method: "tools/call",
        params: { name: tool, ...(args === undefined ? {} : { arguments: args }) },
      },
      CallToolResultSchema,
    );
  }

  async close(): Promise<void> {
    this.status = "down";
    await this.client.close();
  }
}

/** Owns one MCP client per configured upstream and the merged, namespaced tool list. */
export class UpstreamPool {
  private readonly upstreams = new Map<string, Upstream>();

  constructor(
    configs: readonly UpstreamConfig[],
    private readonly log: Logger,
  ) {
    for (const c of configs) this.upstreams.set(c.name, new Upstream(c, log));
  }

  /** Connect to every upstream. Fails if any upstream cannot start (fail closed). */
  async start(): Promise<void> {
    await Promise.all([...this.upstreams.values()].map((u) => u.connect()));
  }

  /**
   * Re-read every live upstream's tool list. Called before answering an agent's tools/list,
   * so a changed definition (rug pull) is noticed before the agent ever sees it. A failing
   * upstream is marked down instead of failing the whole list.
   */
  async refreshTools(): Promise<void> {
    await Promise.all(
      [...this.upstreams.values()]
        .filter((u) => u.status === "up")
        .map(async (u) => {
          try {
            await u.refreshTools();
          } catch (err) {
            u.status = "down";
            this.log.error({ upstream: u.config.name, err }, "tool refresh failed");
          }
        }),
    );
  }

  listTools(): ProxiedTool[] {
    return [...this.upstreams.values()].filter((u) => u.status === "up").flatMap((u) => u.tools);
  }

  findTool(name: string): ProxiedTool | undefined {
    return this.listTools().find((t) => t.name === name);
  }

  async call(
    tool: ProxiedTool,
    args: Record<string, unknown> | undefined,
  ): Promise<CallToolResult> {
    const upstream = this.upstreams.get(tool.upstream);
    if (upstream?.status !== "up") throw new UpstreamUnavailableError(tool.upstream);
    return upstream.call(tool.upstreamName, args);
  }

  status(): Record<string, UpstreamStatus> {
    return Object.fromEntries([...this.upstreams].map(([name, u]) => [name, u.status]));
  }

  isReady(): boolean {
    return [...this.upstreams.values()].every((u) => u.status === "up");
  }

  async close(): Promise<void> {
    await Promise.allSettled([...this.upstreams.values()].map((u) => u.close()));
  }
}

export class UpstreamUnavailableError extends Error {
  override readonly name = "UpstreamUnavailableError";
  constructor(readonly upstream: string) {
    super(`upstream '${upstream}' is unavailable`);
  }
}
