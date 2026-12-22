import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import {
  CallToolResultSchema,
  type CallToolResult,
  type Tool,
} from "@modelcontextprotocol/sdk/types.js";
import { maskSecrets } from "@seki/shared";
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

/** Reconnect backoff: 0.5 s doubling to 30 s, each delay jittered down by up to half. */
const RETRY_BASE_MS = 500;
const RETRY_MAX_MS = 30_000;
/** Longest partial stderr line held back while waiting for its newline. */
const MAX_STDERR_LINE = 16 * 1024;

/**
 * Turn raw stderr chunks into masked lines. Masking whole lines, not chunks, catches a
 * secret split across two chunks. A partial line longer than MAX_STDERR_LINE is emitted
 * as is, so a process that never prints a newline cannot grow the buffer without bound.
 */
export function stderrLines(emit: (line: string) => void) {
  let pending = "";
  const flush = (text: string) => {
    const line = text.trimEnd();
    if (line !== "") emit(maskSecrets(line).value);
  };
  return {
    write(chunk: string): void {
      const lines = (pending + chunk).split("\n");
      pending = lines.pop() ?? "";
      lines.forEach(flush);
      if (pending.length > MAX_STDERR_LINE) {
        flush(pending);
        pending = "";
      }
    },
    end(): void {
      flush(pending);
      pending = "";
    },
  };
}

/** Runs after a reconnected upstream has listed its tools and before it serves calls. Gets
 * that upstream's tools, which `UpstreamPool.listTools` does not include until it is up. */
export type ReconnectHook = (tools: ProxiedTool[]) => Promise<void>;

class Upstream {
  status: UpstreamStatus = "connecting";
  tools: ProxiedTool[] = [];
  private client: Client | undefined;
  private closed = false;
  private failures = 0;
  private retryTimer: NodeJS.Timeout | undefined;

  constructor(
    readonly config: UpstreamConfig,
    private readonly log: Logger,
    private readonly onReconnect: ReconnectHook,
  ) {}

  /** First connection at startup. Throws instead of retrying: the gateway fails closed. */
  async connect(): Promise<void> {
    await this.open();
    this.status = "up";
    this.log.info(
      { upstream: this.config.name, tools: this.tools.map((t) => t.name) },
      "upstream connected",
    );
  }

  /** Start a fresh client and child process and read its tools. Leaves `status` alone. */
  private async open(): Promise<void> {
    const client = new Client({ name: "seki-gateway", version: "0.1.0" });
    this.client = client;
    const transport = new StdioClientTransport({
      command: this.config.command,
      args: this.config.args,
      env: this.config.env,
      ...(this.config.cwd === undefined ? {} : { cwd: this.config.cwd }),
      stderr: "pipe",
    });
    // Upstreams are third-party code and may print credentials; mask them before logging.
    const stderr = stderrLines((line) => {
      this.log.warn({ upstream: this.config.name, stderr: line });
    });
    transport.stderr?.on("data", (chunk: Buffer) => {
      stderr.write(chunk.toString("utf8"));
    });
    transport.stderr?.on("end", () => {
      stderr.end();
    });
    client.onclose = () => {
      this.lost(client);
    };
    await client.connect(transport);
    await this.refreshTools();
  }

  /** The connection closed (crash, broken pipe, or `fail`). Stop serving and retry. */
  private lost(client: Client): void {
    if (client !== this.client || this.closed) return;
    if (this.status === "up") {
      this.log.error({ upstream: this.config.name }, "upstream connection closed");
    }
    this.status = "down";
    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    if (this.retryTimer !== undefined || this.closed) return;
    const ceiling = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** this.failures);
    const delay = ceiling * (0.5 + Math.random() / 2);
    this.failures += 1;
    this.retryTimer = setTimeout(() => void this.reconnect(), delay);
    this.retryTimer.unref();
  }

  /**
   * One reconnect attempt. The upstream serves calls again only after the hook (registry
   * sync) has seen its current tool list, so a server that comes back with changed
   * definitions is caught before any call reaches it. Any failure retries later.
   */
  private async reconnect(): Promise<void> {
    this.retryTimer = undefined;
    if (this.closed) return;
    try {
      await this.open();
      await this.onReconnect(this.tools);
      // close() may have run during the awaits above; it already closed this client.
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
      if (this.closed) return;
      this.status = "up";
      this.failures = 0;
      this.log.info(
        { upstream: this.config.name, tools: this.tools.map((t) => t.name) },
        "upstream reconnected",
      );
    } catch (err) {
      this.log.warn(
        { upstream: this.config.name, err, attempt: this.failures },
        "upstream reconnect failed",
      );
      await this.fail();
    }
  }

  /** Drop the current connection and retry with backoff. */
  async fail(): Promise<void> {
    this.status = "down";
    const client = this.client;
    await client?.close().catch(() => undefined);
    this.scheduleReconnect();
  }

  async refreshTools(): Promise<void> {
    const tools: Tool[] = [];
    let cursor: string | undefined;
    do {
      const page = await this.connected().listTools(cursor === undefined ? {} : { cursor });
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

  private connected(): Client {
    if (this.client === undefined) throw new UpstreamUnavailableError(this.config.name);
    return this.client;
  }

  /**
   * Forward a call verbatim. Uses the raw request instead of `client.callTool` so the
   * gateway does not add client-side output validation: the agent should see exactly what
   * the upstream returned. Upstream `McpError`s propagate unchanged.
   */
  async call(tool: string, args: Record<string, unknown> | undefined): Promise<CallToolResult> {
    return this.connected().request(
      {
        method: "tools/call",
        params: { name: tool, ...(args === undefined ? {} : { arguments: args }) },
      },
      CallToolResultSchema,
    );
  }

  async close(): Promise<void> {
    this.closed = true;
    this.status = "down";
    clearTimeout(this.retryTimer);
    await this.client?.close();
  }
}

/** Owns one MCP client per configured upstream and the merged, namespaced tool list. */
export class UpstreamPool {
  private readonly upstreams = new Map<string, Upstream>();
  /** Set by the gateway: re-sync the registry when an upstream comes back. */
  onReconnect: ReconnectHook = () => Promise.resolve();

  constructor(
    configs: readonly UpstreamConfig[],
    private readonly log: Logger,
  ) {
    for (const c of configs) {
      this.upstreams.set(c.name, new Upstream(c, log, (tools) => this.onReconnect(tools)));
    }
  }

  /** Connect to every upstream. Fails if any upstream cannot start (fail closed). */
  async start(): Promise<void> {
    await Promise.all([...this.upstreams.values()].map((u) => u.connect()));
  }

  /**
   * Re-read every live upstream's tool list. Called before answering an agent's tools/list,
   * so a changed definition (rug pull) is noticed before the agent ever sees it. A failing
   * upstream is dropped and reconnected instead of failing the whole list.
   */
  async refreshTools(): Promise<void> {
    await Promise.all(
      [...this.upstreams.values()]
        .filter((u) => u.status === "up")
        .map(async (u) => {
          try {
            await u.refreshTools();
          } catch (err) {
            this.log.error({ upstream: u.config.name, err }, "tool refresh failed");
            await u.fail();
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
