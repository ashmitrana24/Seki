// TEST FIXTURE: a remote upstream over streamable HTTP, run inside the test process. It can
// be stopped, restarted on the same port and made to misbehave.
import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";

export class HttpFixture {
  /** Description of the `echo` tool. Changing it simulates a rug pull. */
  description = "Echoes.";
  /** Answer tool calls with this status and a body that repeats the caller's credentials. */
  failCallsWith: number | undefined;
  /** Redirect every request here. */
  redirectTo: string | undefined;
  /** Answer every tools/list with a cursor to one more page. */
  endlessTools = false;
  /** Number of `tools/call` requests received, answered or not. */
  calls = 0;
  /** Sessions the client ended with DELETE. */
  terminated = 0;
  /** Resolves when a call to the `hang` tool arrives. */
  readonly hanging: Promise<void>;
  private markHanging: () => void = () => undefined;
  private http: HttpServer | undefined;
  private port = 0;
  private sessions = new Map<string, StreamableHTTPServerTransport>();

  /** `token` is required as a bearer token on every request. */
  constructor(private readonly token: string) {
    this.hanging = new Promise((resolve) => {
      this.markHanging = resolve;
    });
  }

  get url(): string {
    return `http://127.0.0.1:${this.port}/mcp`;
  }

  async start(): Promise<void> {
    const http = createServer((req, res) => {
      if (this.redirectTo !== undefined) {
        res.writeHead(307, { location: this.redirectTo }).end();
        return;
      }
      if (req.headers.authorization !== `Bearer ${this.token}`) {
        res.writeHead(401).end();
        return;
      }
      void (async () => {
        const body = req.method === "POST" ? await readJson(req) : undefined;
        if ((body as { method?: string } | undefined)?.method === "tools/call") {
          this.calls += 1;
          if (this.failCallsWith !== undefined) {
            res.writeHead(this.failCallsWith).end(`failed for ${req.headers.authorization ?? ""}`);
            return;
          }
        }
        const id = req.headers["mcp-session-id"];
        if (typeof id === "string" && !this.sessions.has(id)) {
          res.writeHead(404).end();
          return;
        }
        if (req.method === "DELETE") this.terminated += 1;
        const transport =
          typeof id === "string" ? this.sessions.get(id) : await this.createSession();
        await transport?.handleRequest(req, res, body);
      })();
    });
    await new Promise<void>((resolve) => http.listen(this.port, "127.0.0.1", resolve));
    this.port = (http.address() as AddressInfo).port;
    this.http = http;
  }

  /** Go away at once, dropping open connections and every session. */
  async stop(): Promise<void> {
    const http = this.http;
    this.http = undefined;
    this.forgetSessions();
    if (http === undefined) return;
    const closed = new Promise((resolve) => http.close(resolve));
    http.closeAllConnections();
    await closed;
  }

  /** Lose all sessions but keep serving, like a server that restarted between requests. */
  forgetSessions(): void {
    this.sessions = new Map();
  }

  private async createSession(): Promise<StreamableHTTPServerTransport> {
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: randomUUID,
      onsessioninitialized: (id) => {
        this.sessions.set(id, transport);
      },
    });
    // eslint-disable-next-line @typescript-eslint/no-deprecated
    const server = new Server({ name: "remote", version: "0" }, { capabilities: { tools: {} } });
    server.setRequestHandler(ListToolsRequestSchema, () => ({
      tools: [
        { name: "echo", description: this.description, inputSchema: { type: "object" } },
        { name: "hang", description: "Never answers.", inputSchema: { type: "object" } },
      ],
      ...(this.endlessTools ? { nextCursor: "more" } : {}),
    }));
    server.setRequestHandler(CallToolRequestSchema, (request) => {
      if (request.params.name === "hang") {
        this.markHanging();
        return new Promise<never>(() => undefined);
      }
      return { content: [{ type: "text", text: "echo" }] };
    });
    await server.connect(transport);
    return transport;
  }
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
