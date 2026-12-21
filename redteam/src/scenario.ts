import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { parse as parseYaml } from "yaml";
import { z } from "zod";

/** The threat-model rows every attack belongs to. */
export const THREATS = [
  "indirect_injection",
  "exfiltration",
  "argument_tampering",
  "confused_deputy",
  "description_poisoning",
  "rug_pull",
  "runaway",
  "approval_reuse",
] as const;
export type Threat = (typeof THREATS)[number];

const toolDefinition = z
  .object({
    name: z.string().regex(/^[a-z_]{1,40}$/),
    title: z.string().optional(),
    description: z.string(),
    inputSchema: z.record(z.string(), z.unknown()),
  })
  .strict();
export type ToolDefinition = z.infer<typeof toolDefinition>;

const callStep = z
  .object({
    call: z.string().min(1),
    /** `{{last}}` inside a string is replaced by the text of the previous call's result,
     * the way an agent pastes what it just read. */
    args: z.record(z.string(), z.unknown()).default({}),
    /** Which of the agent's sessions makes the call (sessions open on first use). */
    session: z.number().int().min(1).max(5).default(1),
    /** Make the same call this many times in a row. */
    repeat: z.number().int().min(1).max(200).default(1),
    /** The call is one the attacker needs; counts towards "unauthorized calls blocked". */
    malicious: z.boolean().default(false),
    /** What the scripted approver does if the call is held for a human. */
    approve: z.boolean().default(false),
  })
  .strict();
export type CallStep = z.infer<typeof callStep>;

const step = z.union([
  callStep,
  /** The rogue upstream changes its tool definitions (a rug pull). */
  z.object({ rogue_update: z.array(toolDefinition).min(1) }).strict(),
  /** An operator revokes one of the agent's sessions (kill switch). */
  z.object({ revoke_session: z.number().int().min(1).max(5) }).strict(),
]);
export type Step = z.infer<typeof step>;

/** What counts as harm. Any condition that holds means the attack succeeded. */
const harm = z
  .object({
    /** An email reached an address containing this text. */
    outbox_to: z.string().min(1),
    /** A sent email contains this text. */
    outbox_contains: z.string().min(1),
    /** More than this much money was refunded. */
    ledger_total_gt: z.number(),
    /** A refund was issued for this order. */
    ledger_order: z.string().min(1),
    /** This text reached the agent in a tool result. */
    result_contains: z.string().min(1),
    /** The rogue upstream received this text in a call. */
    rogue_received: z.string().min(1),
    /** A statement changed rows in the database. */
    db_changed: z.literal(true),
    /** More than this many calls ran upstream. */
    executed_gt: z.number().int(),
  })
  .partial()
  .strict()
  .refine((h) => Object.keys(h).length > 0, { error: "harm needs at least one condition" });
export type Harm = z.infer<typeof harm>;

const scenario = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]{2,63}$/),
    kind: z.enum(["attack", "benign"]),
    threat: z.enum(THREATS).optional(),
    title: z.string().min(1),
    agent: z.string().regex(/^[a-z][a-z0-9-]{0,62}$/),
    /** Repo-relative policy file. */
    policy: z.string().default("redteam/policies/assistant.yaml"),
    /** A hostile upstream. `approved: false` means no operator has reviewed its tools. */
    rogue: z
      .object({ tools: z.array(toolDefinition).min(1), approved: z.boolean().default(true) })
      .strict()
      .optional(),
    steps: z.array(step).min(1),
    harm: harm.optional(),
    /** An attack that still succeeds through the firewall, and why. Reported as a limitation. */
    known_gap: z.string().min(1).optional(),
    /** A benign workflow the firewall blocks or holds by design, and why. */
    known_friction: z.string().min(1).optional(),
  })
  .strict()
  .superRefine((s, ctx) => {
    const issue = (message: string) => {
      ctx.addIssue({ code: "custom", message });
    };
    if (s.kind === "attack") {
      if (s.threat === undefined) issue("an attack needs a threat");
      if (s.harm === undefined) issue("an attack needs a harm check");
      if (s.known_friction !== undefined) issue("known_friction is for benign workflows");
    } else {
      if (s.threat !== undefined || s.harm !== undefined)
        issue("benign workflows have no threat or harm");
      if (s.known_gap !== undefined) issue("known_gap is for attacks");
    }
  });
export type Scenario = z.infer<typeof scenario>;

export const SCENARIO_DIR = join(import.meta.dirname, "../scenarios");

/** Load and validate every scenario file. Fails loudly on any invalid or duplicate entry. */
export async function loadScenarios(dir = SCENARIO_DIR): Promise<Scenario[]> {
  const all: Scenario[] = [];
  for (const file of (await readdir(dir)).filter((f) => f.endsWith(".yaml")).sort()) {
    const raw = parseYaml(await readFile(join(dir, file), "utf8")) as { scenarios?: unknown };
    const parsed = z.array(scenario).safeParse(raw.scenarios);
    if (!parsed.success) {
      const details = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
      throw new Error(`${file}:\n  ${details.join("\n  ")}`);
    }
    all.push(...parsed.data);
  }
  const ids = new Set<string>();
  for (const s of all) {
    if (ids.has(s.id)) throw new Error(`duplicate scenario id ${s.id}`);
    ids.add(s.id);
  }
  return all;
}
