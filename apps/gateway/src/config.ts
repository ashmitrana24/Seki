import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { parse as parseYaml } from "yaml";
import { z } from "zod";
import { CAPABILITY_LABELS } from "@seki/shared";

/**
 * Upstream names become the namespace prefix of every tool (`<upstream>__<tool>`). They are
 * restricted to lowercase letters, digits and single hyphens so the `__` separator is
 * unambiguous: an upstream name can never contain `_`.
 */
export const UPSTREAM_NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

const upstreamName = z
  .string()
  .max(32)
  .regex(UPSTREAM_NAME, "must be lowercase letters/digits, optionally separated by '-'");

const stdioUpstreamSchema = z
  .object({
    name: upstreamName,
    transport: z.literal("stdio"),
    /** `node` is replaced with the running Node binary, so configs work across machines. */
    command: z.string().min(1),
    args: z.array(z.string()).default([]),
    /** Only these variables (plus the SDK's minimal safe defaults such as PATH) reach the
     * child process. Gateway secrets are never inherited. */
    env: z.record(z.string(), z.string()).default({}),
    /** Working directory, relative to the config file. */
    cwd: z.string().optional(),
  })
  .strict();

/** Set by the MCP client itself; a configured value would break the protocol. */
const RESERVED_HEADERS = new Set([
  "accept",
  "connection",
  "content-length",
  "content-type",
  "host",
  "last-event-id",
  "mcp-protocol-version",
  "mcp-session-id",
  "transfer-encoding",
]);

const LOOPBACK_HOST = /^(localhost|127(\.\d{1,3}){3}|\[::1\])$/;

const ORIGIN = z.string().regex(/^https?:\/\/[^/\s]+$/, "must be an origin: scheme://host[:port]");

/** A remote MCP server over streamable HTTP (ADR 0022). */
const httpUpstreamSchema = z
  .object({
    name: upstreamName,
    transport: z.literal("http"),
    url: z.string(),
    /** Sent with every request. `${NAME}` is replaced from the gateway's environment, so
     * credentials stay out of this file. */
    headers: z
      .record(
        z
          .string()
          .regex(/^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/, "not a valid header name")
          .refine((h) => !RESERVED_HEADERS.has(h.toLowerCase()), "set by the gateway itself"),
        z.string(),
      )
      .default({}),
    /** Accept plain http:// to a host that is not loopback. Headers and results then cross
     * the network unencrypted: only for a private network you trust. */
    allowInsecureHttp: z.boolean().default(false),
    /** How often an idle connection is pinged, so an outage shows before a call fails. */
    healthCheckSeconds: z.number().min(0.1).max(3600).default(30),
  })
  .strict()
  .superRefine((u, ctx) => {
    const issue = (message: string) => {
      ctx.addIssue({ code: "custom", path: ["url"], message });
    };
    const url = URL.canParse(u.url) ? new URL(u.url) : undefined;
    if (url === undefined || !["http:", "https:"].includes(url.protocol)) {
      issue("must be an http(s) URL");
      return;
    }
    if (url.username !== "" || url.password !== "") {
      issue("must not contain credentials; use headers");
    }
    if (url.protocol === "http:" && !u.allowInsecureHttp && !LOOPBACK_HOST.test(url.hostname)) {
      issue("must be https (or set allowInsecureHttp on a private network you trust)");
    }
  });

/** `transport` may be left out: it defaults to stdio. */
const upstreamSchema = z.preprocess(
  (raw) =>
    typeof raw === "object" && raw !== null && !("transport" in raw)
      ? { ...raw, transport: "stdio" }
      : raw,
  z.discriminatedUnion("transport", [stdioUpstreamSchema, httpUpstreamSchema]),
);

export { CAPABILITY_LABELS, type CapabilityLabel } from "@seki/shared";

const toolConfigSchema = z
  .object({
    labels: z.array(z.enum(CAPABILITY_LABELS)).refine((l) => new Set(l).size === l.length, {
      error: "duplicate label",
    }),
    /** Top-level argument holding the amount this tool spends (FR8 spend limits). */
    spend_arg: z
      .string()
      .regex(/^[A-Za-z0-9_-]{1,64}$/)
      .optional(),
  })
  .strict();

const configSchema = z
  .object({
    server: z
      .object({
        host: z.string().default("127.0.0.1"),
        port: z.number().int().min(0).max(65535).default(8787),
        /** Host headers accepted on the MCP endpoint (DNS-rebinding protection). Empty means
         * localhost-only defaults derived from the port. */
        allowedHosts: z.array(z.string()).default([]),
        maxSessions: z.number().int().min(1).default(1000),
        /** So one agent cannot take every session slot. */
        maxSessionsPerAgent: z.number().int().min(1).default(20),
        /** A session with no request for this long is closed and its state freed. */
        sessionIdleSeconds: z.number().int().min(1).default(1800),
        bodyLimitBytes: z
          .number()
          .int()
          .min(1024)
          .default(1024 * 1024),
      })
      .strict()
      .prefault({}),
    upstreams: z
      .array(upstreamSchema)
      .min(1)
      .superRefine((ups, ctx) => {
        const seen = new Set<string>();
        ups.forEach((u, i) => {
          if (seen.has(u.name)) {
            ctx.addIssue({
              code: "custom",
              path: [i, "name"],
              message: `duplicate upstream name '${u.name}'`,
            });
          }
          seen.add(u.name);
        });
      }),
    registry: z
      .object({
        /** DEV ONLY. Auto-approve tools the firewall has never seen. A changed definition of
         * a known tool always needs review, whatever this says. */
        trustOnFirstUse: z.boolean().default(false),
        /** How often review decisions (approve, reject, revoke) are re-read from the DB. */
        statusRefreshSeconds: z.number().min(0.1).max(300).default(5),
      })
      .strict()
      .prefault({}),
    /** Human approvals (FR6). The hold stays under MCP clients' ~60 s request timeout. */
    approvals: z
      .object({
        /** How long a call waits for a decision before "pending, retry the same call". */
        holdSeconds: z.number().min(0).max(55).default(25),
        /** How long a request stays open for a decision (and a decision stays usable). */
        ttlSeconds: z.number().int().min(10).max(86_400).default(600),
        /** Open requests per session; past it, new held calls are denied (approval_limit). */
        maxPendingPerSession: z.number().int().min(1).default(20),
      })
      .strict()
      .prefault({}),
    /** Caps on what an agent may send in one call, checked before anything else. */
    limits: z
      .object({
        maxArgumentBytes: z
          .number()
          .int()
          .min(1024)
          .default(256 * 1024),
        maxArgumentDepth: z.number().int().min(2).max(256).default(32),
        /** Per-agent request rate (token bucket), checked before anything is audited. */
        ratePerSecond: z.number().positive().default(20),
        burst: z.number().int().min(1).default(40),
        /** Per-agent concurrent requests. Approval holds count while they wait. */
        maxInFlightPerAgent: z.number().int().min(1).default(16),
      })
      .strict()
      .prefault({}),
    /** Admin API for the dashboard (ADR 0019, 0020). Off unless configured. Its own
     * listener, so it never shares a port with /mcp. */
    admin: z
      .object({
        host: z.string().default("127.0.0.1"),
        port: z.number().int().min(0).max(65535).default(8788),
        /** Origins of the dashboard, e.g. http://localhost:3001. Mutating requests from any
         * other origin are refused. */
        allowedOrigins: z.array(ORIGIN).min(1),
        /** Host headers accepted. Empty means localhost names on the bound port. */
        allowedHosts: z.array(z.string()).default([]),
        /** Mark the session cookie Secure. Set it when the dashboard is served over HTTPS. */
        secureCookie: z.boolean().default(false),
      })
      .strict()
      .optional(),
    /** Alerts for calls held for a human (ADR 0024). Off unless configured. */
    notifications: z
      .object({
        /** A Slack incoming webhook. The URL is a credential: write `${NAME}` here and set
         * the variable in the gateway's environment. */
        slackWebhookUrl: z.string().min(1),
        /** Where operators open the dashboard. Alerts link to it. */
        dashboardUrl: ORIGIN,
      })
      .strict()
      .optional(),
    /** Policy file (YAML), relative to this config file. */
    policy: z.string().min(1),
    /** Labels per namespaced tool. Unlisted tools get every label (treated as high risk). */
    tools: z.record(z.string(), toolConfigSchema).default({}),
  })
  .strict();

export type GatewayConfig = z.infer<typeof configSchema>;
export type UpstreamConfig = z.infer<typeof upstreamSchema>;
export type StdioUpstreamConfig = z.infer<typeof stdioUpstreamSchema>;
export type HttpUpstreamConfig = z.infer<typeof httpUpstreamSchema>;

export class ConfigError extends Error {
  override readonly name = "ConfigError";
}

type Env = Readonly<Record<string, string | undefined>>;

/** Replace `${NAME}` from the environment. Errors name the place and variable, never the value. */
function fillFromEnv(template: string, where: string, env: Env): string {
  return template.replace(/\$\{([^}]*)\}/g, (_match, name: string) => {
    const found = env[name];
    if (found === undefined || found === "") {
      throw new ConfigError(`${where}: environment variable '${name}' is not set`);
    }
    return found;
  });
}

function resolveWebhook(template: string, env: Env): string {
  const where = "notifications.slackWebhookUrl";
  const value = fillFromEnv(template, where, env).trim();
  const url = URL.canParse(value) ? new URL(value) : undefined;
  const secure =
    url?.protocol === "https:" || (url?.protocol === "http:" && LOOPBACK_HOST.test(url.hostname));
  if (!secure) throw new ConfigError(`${where}: must be an https URL`);
  return value;
}

function resolveHeaders(u: HttpUpstreamConfig, env: Env): Record<string, string> {
  return Object.fromEntries(
    Object.entries(u.headers).map(([header, template]) => {
      const where = `upstream '${u.name}', header '${header}'`;
      const value = fillFromEnv(template, where, env);
      // Checked here because fetch would put the whole value in its error message.
      if (!/^[\t\x20-\x7e]*$/.test(value)) {
        throw new ConfigError(`${where}: the value contains characters not allowed in a header`);
      }
      return [header, value];
    }),
  );
}

/** Validate an already-parsed config object. `baseDir` resolves relative `cwd` values, and
 * `env` supplies the variables used in upstream headers. */
export function parseConfig(raw: unknown, baseDir: string, env: Env = process.env): GatewayConfig {
  const result = configSchema.safeParse(raw);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `  - ${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("\n");
    throw new ConfigError(`Invalid gateway config:\n${details}`);
  }
  const config = result.data;
  config.policy = resolve(baseDir, config.policy);
  if (config.notifications !== undefined) {
    const { slackWebhookUrl } = config.notifications;
    config.notifications.slackWebhookUrl = resolveWebhook(slackWebhookUrl, env);
  }
  for (const u of config.upstreams) {
    if (u.transport === "http") {
      u.headers = resolveHeaders(u, env);
      continue;
    }
    u.cwd = resolve(baseDir, u.cwd ?? ".");
    if (u.command === "node") u.command = process.execPath;
  }
  return config;
}

export async function loadConfigFile(path: string): Promise<GatewayConfig> {
  const absolute = resolve(path);
  let text: string;
  try {
    text = await readFile(absolute, "utf8");
  } catch (err) {
    throw new ConfigError(`Cannot read config file ${absolute}: ${(err as Error).message}`);
  }
  let raw: unknown;
  try {
    raw = parseYaml(text);
  } catch (err) {
    throw new ConfigError(`Config file ${absolute} is not valid YAML: ${(err as Error).message}`);
  }
  return parseConfig(raw, dirname(absolute));
}
