import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import {
  CallToolResultSchema,
  ErrorCode,
  McpError,
  type CallToolResult,
  type Tool,
} from "@modelcontextprotocol/sdk/types.js";
import { maskSecrets } from "@seki/shared";
import type { HttpUpstreamConfig, StdioUpstreamConfig, UpstreamConfig } from "./config.js";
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

/** Most pages of tools read from one upstream, so a list that never ends cannot run forever. */
const MAX_TOOL_PAGES = 100;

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

/** Longest wait for a ping reply before a remote upstream counts as down. */
const PING_TIMEOUT_MS = 5_000;
/** Longest wait, on shutdown, for a remote upstream to end our session. */
const TERMINATE_TIMEOUT_MS = 2_000;

/**
 * Transport to a remote upstream. Two changes to plain fetch:
 * - No redirect is followed, so the configured headers only ever reach the configured URL.
 * - The body of an error response is dropped. The SDK would copy all of it into the error
 *   message, and from there it would reach the log.
 */
export function httpTransport(config: HttpUpstreamConfig): StreamableHTTPClientTransport {
  return new StreamableHTTPClientTransport(new URL(config.url), {
    requestInit: { headers: config.headers },
    fetch: async (url, init) => {
      const response = await fetch(url, { ...init, redirect: "error" });
      if (response.ok) return response;
      await response.body?.cancel();
      return new Response(null, { status: response.status, headers: response.headers });
    },
  });
}

/** Errors from a remote upstream, safe to log: header values are cut out of the message. The
 * original is not kept as `cause`, because the logger would print it. */
export function scrubError(err: unknown, headers: Readonly<Record<string, string>>): Error {
  const { message, cause } = err instanceof Error ? err : new Error(String(err));
  let text = cause instanceof Error ? `${message}: ${cause.message}` : message;
  const status = (err as { code?: unknown } | null)?.code;
  if (typeof status === "number") text = `${text} (HTTP ${status})`;
  // Word by word, so the token in "Bearer <token>" is caught on its own too. Longest first,
  // so a word contained in another cannot leave part of it behind.
  const secrets = Object.values(headers)
    .flatMap((v) => v.split(/\s+/))
    .filter((word) => word.length >= 8)
    .sort((a, b) => b.length - a.length);
  for (const secret of secrets) text = text.replaceAll(secret, "[REDACTED:header]");
  return new Error(maskSecrets(text).value);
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
  private healthTimer: NodeJS.Timeout | undefined;
  private checking = false;
  private http: StreamableHTTPClientTransport | undefined;

  constructor(
    readonly config: UpstreamConfig,
    private readonly log: Logger,
    private readonly onReconnect: ReconnectHook,
  ) {}

  /** First connection at startup. Throws instead of retrying: the gateway fails closed. */
  async connect(): Promise<void> {
    await this.open();
    this.status = "up";
    if (this.config.transport === "http") {
      this.healthTimer = setInterval(
        () => void this.checkHealth(),
        this.config.healthCheckSeconds * 1000,
      );
      this.healthTimer.unref();
    }
    this.log.info(
      { upstream: this.config.name, tools: this.tools.map((t) => t.name) },
      "upstream connected",
    );
  }

  /** Start a fresh client (and child process, for stdio) and read its tools. Leaves
   * `status` alone. */
  private async open(): Promise<void> {
    const client = new Client({ name: "seki-gateway", version: "0.1.0" });
    this.client = client;
    client.onclose = () => {
      this.lost(client);
    };
    if (this.config.transport === "http") {
      // Nothing closes when a remote server goes away: failed requests and broken streams
      // are only reported here. Without the check, a call cut off mid-stream would hang
      // until it timed out.
      client.onerror = () => {
        if (client === this.client) void this.checkHealth();
      };
      this.http = httpTransport(this.config);
      await this.scrubbed(client.connect(this.http));
    } else {
      await client.connect(this.stdioTransport(this.config));
    }
    await this.refreshTools();
  }

  private stdioTransport(config: StdioUpstreamConfig): StdioClientTransport {
    const transport = new StdioClientTransport({
      command: config.command,
      args: config.args,
      env: config.env,
      ...(config.cwd === undefined ? {} : { cwd: config.cwd }),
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
    return transport;
  }

  /** Make a remote upstream's errors safe to log. Protocol errors are answers: unchanged. */
  private async scrubbed<T>(request: Promise<T>): Promise<T> {
    try {
      return await request;
    } catch (err) {
      if (this.config.transport !== "http" || err instanceof McpError) throw err;
      throw scrubError(err, this.config.headers);
    }
  }

  /**
   * Ping a remote upstream and drop the connection if it does not answer. One failed request
   * is not enough to drop it: an agent can provoke a 4xx or 5xx with its arguments, and
   * reconnecting would cut off every other agent's calls in flight.
   */
  private async checkHealth(): Promise<void> {
    if (this.status !== "up" || this.checking || this.closed) return;
    this.checking = true;
    const client = this.connected();
    try {
      await this.scrubbed(client.ping({ timeout: PING_TIMEOUT_MS }));
    } catch (err) {
      // Any answer from the server, even "method not found", shows that it is there.
      if (err instanceof McpError && !LOCAL_ERRORS.has(err.code)) return;
      // close() may have run during the ping.
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
      if (client !== this.client || this.closed) return;
      this.log.error({ upstream: this.config.name, err }, "upstream health check failed");
      await this.fail();
    } finally {
      this.checking = false;
    }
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
    let pages = 0;
    do {
      if (++pages > MAX_TOOL_PAGES) {
        throw new Error(`the tool list has more than ${MAX_TOOL_PAGES} pages`);
      }
      const page = await this.scrubbed(
        this.connected().listTools(cursor === undefined ? {} : { cursor }),
      );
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
   * the upstream returned. Upstream `McpError`s propagate unchanged. A failed call is never
   * repeated here: it may have run.
   */
  async call(tool: string, args: Record<string, unknown> | undefined): Promise<CallToolResult> {
    return this.scrubbed(
      this.connected().request(
        {
          method: "tools/call",
          params: { name: tool, ...(args === undefined ? {} : { arguments: args }) },
        },
        CallToolResultSchema,
      ),
    );
  }

  async close(): Promise<void> {
    this.closed = true;
    clearTimeout(this.retryTimer);
    clearInterval(this.healthTimer);
    if (this.status === "up" && this.http !== undefined) {
      // Best effort: tell the remote server that our session is over.
      await Promise.race([
        this.http.terminateSession().catch(() => undefined),
        new Promise((resolve) => setTimeout(resolve, TERMINATE_TIMEOUT_MS).unref()),
      ]);
    }
    this.status = "down";
    await this.client?.close();
  }
}

/** Errors the SDK raises on our side of the connection (the upstream died or went silent),
 * not answers from the upstream. */
export const LOCAL_ERRORS: ReadonlySet<number> = new Set([
  ErrorCode.ConnectionClosed,
  ErrorCode.RequestTimeout,
]);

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
