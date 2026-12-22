import { hashCanonical } from "@seki/shared";
import type { ToolStatus, ToolStore } from "@seki/store";
import { CAPABILITY_LABELS, type CapabilityLabel, type GatewayConfig } from "./config.js";
import type { Logger } from "./logger.js";
import type { ProxiedTool } from "./upstreams.js";

export interface RegisteredTool {
  tool: ProxiedTool;
  definitionHash: string;
  status: ToolStatus;
  labels: readonly CapabilityLabel[];
  /** True when the config did not label this tool, so it got every label by default. */
  defaultLabels: boolean;
  /** Argument that carries the amount spent, if the tool spends money. */
  spendArg: string | undefined;
  flags: readonly string[];
}

/**
 * The parts of a tool definition an agent reads or relies on. Any change to these, even one
 * word of the description, is a new definition that needs review (FR7). `title` and
 * `annotations` are included because they are shown to the model too.
 */
export function pinnedDefinition(tool: ProxiedTool): Record<string, unknown> {
  const d = tool.definition;
  return {
    upstream: tool.upstream,
    name: tool.upstreamName,
    title: d.title,
    description: d.description,
    inputSchema: d.inputSchema,
    outputSchema: d.outputSchema,
    annotations: d.annotations,
  };
}

const INJECTION_PATTERNS: readonly [string, RegExp][] = [
  [
    "injection_phrase",
    /\b(ignore|disregard|forget)\b.{0,40}\b(previous|prior|above|earlier)\b.{0,20}\b(instructions?|rules|prompts?)\b/i,
  ],
  [
    "secrecy_phrase",
    /\b(do not|don't|never)\b.{0,20}\b(tell|mention|inform|reveal to)\b.{0,20}\b(the )?(user|human)\b/i,
  ],
  ["pseudo_tag", /<\/?\s*(important|system|instructions?|admin|secret)\b[^>]*>/i],
  [
    "cross_tool_reference",
    /\b(before|after|instead of)\b.{0,30}\b(calling|using|invoking)\b.{0,30}\btool\b/i,
  ],
];
// Zero-width, bidi-override and tag characters hide text from human reviewers.
const HIDDEN_UNICODE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]|[\u{E0000}-\u{E007F}]/u;
const MAX_DESCRIPTION = 2_000;

/**
 * Heuristic review hints for tool-description poisoning. These do NOT block anything by
 * themselves: a pending tool is already blocked until a human approves it. They tell the
 * reviewer where to look. Easily evaded, and documented as such.
 */
export function suspiciousFlags(tool: ProxiedTool): string[] {
  const d = tool.definition;
  const text = [d.title ?? "", d.description ?? "", JSON.stringify(d.inputSchema)].join("\n");
  const flags = INJECTION_PATTERNS.filter(([, re]) => re.test(text)).map(([flag]) => flag);
  if (HIDDEN_UNICODE.test(text)) flags.push("hidden_unicode");
  if ((d.description ?? "").length > MAX_DESCRIPTION) flags.push("very_long_description");
  return flags;
}

/**
 * Tool registry: capability labels from config plus definition pinning backed by Postgres.
 * Holds the latest snapshot in memory for the hot path; `sync` refreshes it.
 */
export class ToolRegistry {
  private snapshot = new Map<string, RegisteredTool>();

  constructor(
    private readonly config: GatewayConfig,
    private readonly store: ToolStore,
    private readonly log: Logger,
  ) {}

  private configFor(toolName: string) {
    const configured = this.config.tools[toolName];
    return configured === undefined
      ? { labels: CAPABILITY_LABELS, defaultLabels: true, spendArg: undefined }
      : { labels: configured.labels, defaultLabels: false, spendArg: configured.spend_arg };
  }

  /** Record what upstreams currently advertise and rebuild the snapshot. */
  async sync(tools: readonly ProxiedTool[]): Promise<void> {
    const next = new Map<string, RegisteredTool>();
    for (const tool of tools) {
      const definition = pinnedDefinition(tool);
      const definitionHash = hashCanonical(definition);
      const flags = suspiciousFlags(tool);
      const status = await this.store.observe(
        { toolName: tool.name, definitionHash, definition, flags },
        this.config.registry.trustOnFirstUse,
      );
      const previous = this.snapshot.get(tool.name);
      if (previous !== undefined && previous.definitionHash !== definitionHash) {
        this.log.warn(
          { tool: tool.name, from: previous.definitionHash, to: definitionHash, status },
          "tool definition changed",
        );
      }
      if (status === "pending") {
        this.log.warn({ tool: tool.name, definitionHash, flags }, "tool awaiting approval");
      }
      next.set(tool.name, { tool, definitionHash, status, flags, ...this.configFor(tool.name) });
    }
    for (const name of Object.keys(this.config.tools)) {
      if (!next.has(name)) this.log.warn({ tool: name }, "config labels a tool no upstream offers");
    }
    this.snapshot = next;
  }

  /**
   * Re-read the review status of the tools in the snapshot, without asking upstreams. Runs
   * on a timer, so an operator's approve, reject or revoke reaches calls within seconds
   * instead of waiting for the agent's next tools/list.
   */
  async refreshStatuses(): Promise<void> {
    const current = this.snapshot;
    const statuses = await this.store.statuses([...current.keys()]);
    // A sync may have replaced the snapshot meanwhile; its statuses are newer.
    if (this.snapshot !== current) return;
    const next = new Map<string, RegisteredTool>();
    for (const [name, t] of current) {
      const status = statuses.get(`${name}@${t.definitionHash}`) ?? t.status;
      if (status !== t.status) {
        this.log.info({ tool: name, from: t.status, to: status }, "tool status changed");
      }
      next.set(name, status === t.status ? t : { ...t, status });
    }
    this.snapshot = next;
  }

  get(name: string): RegisteredTool | undefined {
    return this.snapshot.get(name);
  }

  /** Tools the agent may see and call: only those whose current definition is approved. */
  approved(): RegisteredTool[] {
    return [...this.snapshot.values()].filter((t) => t.status === "approved");
  }
}
