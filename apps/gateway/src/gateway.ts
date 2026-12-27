import type { AddressInfo } from "node:net";
import type { CompiledPolicy } from "@seki/policy";
import type { Store } from "@seki/store";
import type { GatewayConfig } from "./config.js";
import { startAdmin, type AdminServer } from "./admin.js";
import { ArgumentValidator } from "./arguments.js";
import { createHttpApp } from "./http.js";
import { createLogger, type Logger } from "./logger.js";
import { Notifier } from "./notifier.js";
import { ToolRegistry } from "./registry.js";
import { UpstreamPool } from "./upstreams.js";

export interface GatewayDeps {
  /** Owned by the caller, who also closes its pool. */
  store: Store;
  policy: CompiledPolicy;
  log?: Logger;
  /** Bearer token required on GET /metrics (from SEKI_METRICS_TOKEN). Optional. */
  metricsToken?: string | undefined;
  /** Clock for idle-session tracking. Tests pass a fake one. */
  now?: () => number;
}

export interface Gateway {
  /** Base URL actually bound, e.g. http://127.0.0.1:8787 (port 0 picks a free port). */
  url: string;
  /** Base URL of the admin API, if `admin` is configured. */
  adminUrl: string | undefined;
  pool: UpstreamPool;
  registry: ToolRegistry;
  /** Close sessions idle past server.sessionIdleSeconds now (also runs on a timer). */
  sweepIdleSessions: () => Promise<void>;
  close: () => Promise<void>;
}

/**
 * Start upstreams and record their tool definitions first, then open the HTTP listener, so
 * the gateway never accepts agent traffic it cannot serve or judge. Shutdown reverses it.
 */
export async function startGateway(config: GatewayConfig, deps: GatewayDeps): Promise<Gateway> {
  const log = deps.log ?? createLogger();
  const pool = new UpstreamPool(config.upstreams, log);
  const registry = new ToolRegistry(config, deps.store.tools, log);
  // A reconnected upstream serves calls only once the registry has judged its tool list.
  pool.onReconnect = (tools) => registry.sync([...pool.listTools(), ...tools]);
  try {
    await pool.start();
    await registry.sync(pool.listTools());
  } catch (err) {
    await pool.close();
    throw err;
  }

  let notifier: Notifier | undefined;
  const http = createHttpApp({
    config,
    pool,
    registry,
    store: deps.store,
    policy: deps.policy,
    validator: new ArgumentValidator(),
    log,
    metricsToken: deps.metricsToken,
    onHeld: () => notifier?.wake(),
    ...(deps.now === undefined ? {} : { now: deps.now }),
  });
  if (config.notifications !== undefined) {
    notifier = new Notifier({
      config: config.notifications,
      approvals: deps.store.approvals,
      log,
      onFailure: () => {
        http.metrics.alertFailure();
      },
    });
  }
  log.info({ policyVersion: deps.policy.version, mode: deps.policy.mode }, "policy loaded");
  try {
    await http.app.listen({ host: config.server.host, port: config.server.port });
  } catch (err) {
    await pool.close();
    throw err;
  }
  let admin: AdminServer | undefined;
  if (config.admin !== undefined) {
    try {
      admin = await startAdmin({
        config: config.admin,
        store: deps.store,
        log,
        liveSessions: http.liveSessions,
      });
    } catch (err) {
      await http.app.close();
      await pool.close();
      throw err;
    }
  }
  const address = http.app.server.address() as AddressInfo;
  const host = address.family === "IPv6" ? `[${address.address}]` : address.address;

  // Operator decisions reach live calls within statusRefreshSeconds. A failed refresh keeps
  // the last known statuses; with the database down, calls are denied by the audit step.
  const statusTimer = setInterval(() => {
    registry.refreshStatuses().catch((err: unknown) => {
      log.warn({ err }, "tool status refresh failed");
    });
  }, config.registry.statusRefreshSeconds * 1000);
  statusTimer.unref();

  // Requests left unannounced by an earlier run.
  notifier?.wake();

  let closing: Promise<void> | undefined;
  return {
    url: `http://${host}:${address.port}`,
    adminUrl: admin?.url,
    pool,
    registry,
    sweepIdleSessions: http.sweepIdleSessions,
    close: () =>
      (closing ??= (async () => {
        clearInterval(statusTimer);
        await admin?.close();
        await http.closeSessions();
        await http.app.close();
        await notifier?.close();
        await pool.close();
      })()),
  };
}
