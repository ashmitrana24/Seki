import type { AddressInfo } from "node:net";
import type { GatewayConfig } from "./config.js";
import { createHttpApp } from "./http.js";
import { createLogger, type Logger } from "./logger.js";
import { UpstreamPool } from "./upstreams.js";

export interface Gateway {
  /** Base URL actually bound, e.g. http://127.0.0.1:8787 (port 0 picks a free port). */
  url: string;
  pool: UpstreamPool;
  close: () => Promise<void>;
}

/**
 * Start upstreams first, then the HTTP listener, so the gateway never accepts agent
 * traffic it cannot serve. Shutdown reverses the order.
 */
export async function startGateway(
  config: GatewayConfig,
  log: Logger = createLogger(),
): Promise<Gateway> {
  const pool = new UpstreamPool(config.upstreams, log);
  try {
    await pool.start();
  } catch (err) {
    await pool.close();
    throw err;
  }

  const http = createHttpApp(config, pool, log);
  try {
    await http.app.listen({ host: config.server.host, port: config.server.port });
  } catch (err) {
    await pool.close();
    throw err;
  }
  const address = http.app.server.address() as AddressInfo;
  const host = address.family === "IPv6" ? `[${address.address}]` : address.address;

  let closing: Promise<void> | undefined;
  return {
    url: `http://${host}:${address.port}`,
    pool,
    close: () =>
      (closing ??= (async () => {
        await http.closeSessions();
        await http.app.close();
        await pool.close();
      })()),
  };
}
