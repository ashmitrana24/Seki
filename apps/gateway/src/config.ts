import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { parse as parseYaml } from "yaml";
import { z } from "zod";

/**
 * Upstream names become the namespace prefix of every tool (`<upstream>__<tool>`). They are
 * restricted to lowercase letters, digits and single hyphens so the `__` separator is
 * unambiguous: an upstream name can never contain `_`.
 */
export const UPSTREAM_NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

const upstreamSchema = z
  .object({
    name: z
      .string()
      .max(32)
      .regex(UPSTREAM_NAME, "must be lowercase letters/digits, optionally separated by '-'"),
    transport: z.literal("stdio").default("stdio"),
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

/**
 * Capability labels (FR3). Policies refer to labels, not tool names, so one rule such as
 * "no external send after reading private data" covers every tool that can do it.
 */
export const CAPABILITY_LABELS = [
  "reads_private",
  "ingests_untrusted",
  "sends_external",
  "destructive",
  "spends_money",
] as const;
export type CapabilityLabel = (typeof CAPABILITY_LABELS)[number];

const toolConfigSchema = z
  .object({
    labels: z.array(z.enum(CAPABILITY_LABELS)).refine((l) => new Set(l).size === l.length, {
      error: "duplicate label",
    }),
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
      })
      .strict()
      .prefault({}),
    /** Labels per namespaced tool. Unlisted tools get every label (treated as high risk). */
    tools: z.record(z.string(), toolConfigSchema).default({}),
  })
  .strict();

export type GatewayConfig = z.infer<typeof configSchema>;
export type UpstreamConfig = z.infer<typeof upstreamSchema>;

export class ConfigError extends Error {
  override readonly name = "ConfigError";
}

/** Validate an already-parsed config object. `baseDir` resolves relative `cwd` values. */
export function parseConfig(raw: unknown, baseDir: string): GatewayConfig {
  const result = configSchema.safeParse(raw);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `  - ${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("\n");
    throw new ConfigError(`Invalid gateway config:\n${details}`);
  }
  const config = result.data;
  for (const u of config.upstreams) {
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
