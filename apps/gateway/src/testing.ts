import { resolve } from "node:path";
import { compilePolicy, type CompiledPolicy } from "@seki/policy";
import { createStore, type Store } from "@seki/store";
import { createTestDatabase, type TestDatabase } from "@seki/store/testing";
import { parseConfig, type GatewayConfig } from "./config.js";
import { startGateway, type Gateway } from "./gateway.js";
import { createLogger, type Logger } from "./logger.js";

export const REPO_ROOT = resolve(import.meta.dirname, "../../..");

export interface TestGatewayOptions {
  adminDatabaseUrl: string;
  /** Where the mock email server appends "sent" mail. */
  outboxPath: string;
  trustOnFirstUse?: boolean;
  /** Default 5 s; tests of operator decisions use a short interval. */
  statusRefreshSeconds?: number;
  tools?: GatewayConfig["tools"];
  /** Extra upstreams (raw config objects), e.g. test fixture servers. */
  extraUpstreams?: unknown[];
  /** Default: allow everything, so a test sees plain proxying. */
  policy?: CompiledPolicy;
  /** Default: a 0.5 s hold, so tests that wait for a human stay fast. */
  approvals?: { holdSeconds?: number; ttlSeconds?: number; maxPendingPerSession?: number };
  /** Id of the agent whose token is returned. Default `test-agent`. */
  agentId?: string;
  /** Extra `server` settings, e.g. a short sessionIdleSeconds. */
  server?: Record<string, unknown>;
  /** Clock for idle-session tracking. */
  now?: () => number;
  /** Bearer token required on /metrics. */
  metricsToken?: string;
  /** `limits` settings. Default: per-agent rate limits high enough for benchmarks. */
  limits?: Record<string, unknown>;
  /** `admin` settings; the admin API is off without them. Port 0 picks a free port. */
  admin?: Record<string, unknown>;
  notifications?: Record<string, unknown>;
  /** Default: no logs. */
  log?: Logger;
}

const ALLOW_ALL = compilePolicy({ version: 1, rules: [{ id: "allow-all", effect: "allow" }] });

export interface TestGateway {
  gateway: Gateway;
  config: GatewayConfig;
  db: TestDatabase;
  store: Store;
  /** Bearer token of the test agent. */
  token: string;
  url: string;
  close: () => Promise<void>;
}

/** Config object for the two mock upstreams, spawned from the repo root. */
export function mockUpstreams(outboxPath: string): unknown[] {
  return [
    {
      name: "email",
      command: "node",
      args: ["--import", "tsx", "servers/mock-email/src/main.ts"],
      env: { SEKI_OUTBOX_PATH: outboxPath },
    },
    { name: "files", command: "node", args: ["--import", "tsx", "servers/mock-files/src/main.ts"] },
  ];
}

/** A real gateway on a free port, backed by a fresh migrated database, plus one agent. */
export async function startTestGateway(options: TestGatewayOptions): Promise<TestGateway> {
  const db = await createTestDatabase(options.adminDatabaseUrl);
  const store = createStore(db.pool);
  try {
    const { token } = await store.agents.create(options.agentId ?? "test-agent", "Test agent");
    const config = parseConfig(
      {
        server: { port: 0, ...options.server },
        // Only main.ts reads this path; tests pass the compiled policy directly.
        policy: "policies/demo.yaml",
        registry: {
          trustOnFirstUse: options.trustOnFirstUse ?? true,
          ...(options.statusRefreshSeconds === undefined
            ? {}
            : { statusRefreshSeconds: options.statusRefreshSeconds }),
        },
        approvals: { holdSeconds: 0.5, ttlSeconds: 60, ...options.approvals },
        limits: {
          ratePerSecond: 10_000,
          burst: 10_000,
          maxInFlightPerAgent: 1000,
          ...options.limits,
        },
        tools: options.tools ?? {},
        ...(options.admin === undefined ? {} : { admin: { port: 0, ...options.admin } }),
        ...(options.notifications === undefined ? {} : { notifications: options.notifications }),
        upstreams: [...mockUpstreams(options.outboxPath), ...(options.extraUpstreams ?? [])],
      },
      REPO_ROOT,
    );
    const gateway = await startGateway(config, {
      store,
      policy: options.policy ?? ALLOW_ALL,
      log: options.log ?? createLogger({ level: "silent" }),
      metricsToken: options.metricsToken,
      ...(options.now === undefined ? {} : { now: options.now }),
    });
    return {
      gateway,
      config,
      db,
      store,
      token,
      url: `${gateway.url}/mcp`,
      close: async () => {
        await gateway.close();
        await db.drop();
      },
    };
  } catch (err) {
    await db.drop();
    throw err;
  }
}
