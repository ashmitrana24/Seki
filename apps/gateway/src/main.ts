import { loadConfigFile } from "./config.js";
import { startGateway } from "./gateway.js";
import { createLogger } from "./logger.js";

const log = createLogger();
const configPath = process.env["AAF_CONFIG"] ?? "gateway.config.yaml";

try {
  const config = await loadConfigFile(configPath);
  const gateway = await startGateway(config, log);
  log.info({ url: `${gateway.url}/mcp`, configPath }, "gateway listening");

  const shutdown = (signal: string) => {
    log.info({ signal }, "shutting down");
    gateway.close().then(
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
  process.exit(1);
}
