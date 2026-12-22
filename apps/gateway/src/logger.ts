import { pino, type Logger, type LoggerOptions } from "pino";

export type { Logger };

/**
 * Structured JSON logs. Secrets must never be logged: credentials are redacted by path,
 * and tool arguments are logged only as key names (values may contain private data).
 */
export function createLogger(options: LoggerOptions = {}): Logger {
  return pino({
    level: process.env["LOG_LEVEL"] ?? "info",
    base: { service: "seki-gateway" },
    redact: {
      paths: ["req.headers.authorization", "req.headers.cookie", "*.token", "*.apiKey"],
      censor: "[REDACTED]",
    },
    ...options,
  });
}
