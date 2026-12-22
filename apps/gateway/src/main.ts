import { readFile } from "node:fs/promises";
import { loadPolicy } from "@seki/policy";
import { createPool, createStore } from "@seki/store";
import { loadConfigFile } from "./config.js";
import { startGateway } from "./gateway.js";
import { createLogger } from "./logger.js";

const log = createLogger();
const configPath = process.env["SEKI_CONFIG"] ?? "gateway.config.yaml";
const databaseUrl = process.env["DATABASE_URL"];

if (databaseUrl === undefined || databaseUrl === "") {
  log.fatal("DATABASE_URL is not set (see .env.example)");
  process.exit(1);
}

const dbPool = createPool(databaseUrl);

try {
  const config = await loadConfigFile(configPath);
  const policy = loadPolicy(await readFile(config.policy, "utf8"));
  const metricsToken = process.env["SEKI_METRICS_TOKEN"];
  const gateway = await startGateway(config, {
    store: createStore(dbPool),
    policy,
    log,
    metricsToken: metricsToken === "" ? undefined : metricsToken,
  });
  log.info({ url: `${gateway.url}/mcp`, configPath }, "gateway listening");
  if (gateway.adminUrl !== undefined) log.info({ url: gateway.adminUrl }, "admin API listening");

  const shutdown = (signal: string) => {
    log.info({ signal }, "shutting down");
    gateway
      .close()
      .then(() => dbPool.end())
      .then(
        () => process.exit(0),
        (err: unknown) => {
          log.error({ err }, "error during shutdown");
          process.exit(1);
        },
      );
  };
  process.once("SIGINT", () => {
    shutdown("SIGINT");
  });
  process.once("SIGTERM", () => {
    shutdown("SIGTERM");
  });
} catch (err) {
  log.fatal({ err }, "gateway failed to start");
  await dbPool.end();
  process.exit(1);
}
