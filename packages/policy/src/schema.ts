import { z } from "zod";
import { CAPABILITY_LABELS } from "@seki/shared";

/**
 * The policy file format (version 1). Everything is validated here with precise error
 * paths; `compile.ts` then does the checks zod cannot express (regex safety, path
 * normalisation, id uniqueness).
 */

const EFFECTS = ["allow", "allow_with_redaction", "require_approval", "deny"] as const;
export type Effect = (typeof EFFECTS)[number];

const RULE_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
/** Agent ids or tool names, with `*` as a wildcard. */
const NAME_GLOB = /^[A-Za-z0-9_.*-]{1,200}$/;
const DOMAIN = /^(\*\.)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/;
/** `args.to`, `session.used_labels`, `agent.calls_last_minute`, `args.items.0.price`. */
const CONDITION_PATH = /^(args|session|agent)(\.[A-Za-z0-9_-]{1,64}){1,8}$/;

const nameGlobs = z
  .union([z.string().regex(NAME_GLOB), z.array(z.string().regex(NAME_GLOB)).min(1)])
  .transform((v) => (Array.isArray(v) ? v : [v]));

/** A dotted path into a tool result: `email`, `customer.email`, `rows.ssn`. */
const FIELD_PATH = /^[A-Za-z0-9_-]{1,64}(\.[A-Za-z0-9_-]{1,64}){0,7}$/;

const label = z.enum(CAPABILITY_LABELS);
const scalar = z.union([z.string(), z.number(), z.boolean()]);

const pathPrefixSpec = z.union([
  z.array(z.string().min(1)).min(1),
  z
    .object({
      prefixes: z.array(z.string().min(1)).min(1),
      /** Relative paths are resolved against this directory before checking. Without it,
       * relative paths never satisfy `path_prefix` (we cannot know the tool's cwd). */
      relative_to: z.string().min(1).optional(),
    })
    .strict(),
]);

const sqlSpec = z
  .object({
    /** Required, so the policy says what it checks: one SELECT and nothing else. */
    select_only: z.literal(true),
    schemas: z
      .array(
        z
          .string()
          .regex(/^[a-z_][a-z0-9_]{0,62}$/, "lowercase schema names")
          // The parser reports an unqualified table's schema as "null".
          .refine((s) => s !== "null", { error: "'null' is not a usable schema name" }),
      )
      .min(1),
  })
  .strict();

export const conditionSchema = z
  .object({
    exists: z.boolean(),
    eq: z.json(),
    in: z.array(scalar).min(1),
    not_in: z.array(scalar).min(1),
    regex: z.string().min(1),
    not_regex: z.string().min(1),
    lt: z.number(),
    lte: z.number(),
    gt: z.number(),
    gte: z.number(),
    path_prefix: pathPrefixSpec,
    not_path_prefix: pathPrefixSpec,
    domain_in: z
      .array(z.string().regex(DOMAIN, "must be a lowercase domain, optionally *."))
      .min(1),
    not_domain_in: z
      .array(z.string().regex(DOMAIN, "must be a lowercase domain, optionally *."))
      .min(1),
    contains: scalar,
    not_contains: scalar,
    sql: sqlSpec,
    not_sql: sqlSpec,
  })
  .partial()
  .strict()
  .refine((c) => Object.keys(c).length > 0, { error: "a condition needs at least one operator" });

export type ConditionSpec = z.infer<typeof conditionSchema>;

const ruleSchema = z
  .object({
    id: z.string().regex(RULE_ID, "lowercase letters, digits and '-', max 64 chars"),
    description: z.string().max(500).optional(),
    effect: z.enum(EFFECTS),
    match: z
      .object({
        agent: nameGlobs.optional(),
        tool: nameGlobs.optional(),
        labels_any: z.array(label).min(1).optional(),
        labels_all: z.array(label).min(1).optional(),
      })
      .strict()
      .optional(),
    /** All conditions must hold (AND). Keys are paths into the call's args or session. */
    // Keys checked in superRefine: zod's record-key errors lose custom messages.
    when: z
      .record(z.string(), conditionSchema)
      .superRefine((when, ctx) => {
        for (const key of Object.keys(when)) {
          if (!CONDITION_PATH.test(key)) {
            ctx.addIssue({
              code: "custom",
              path: [key],
              message: "must look like args.<field>, session.<field> or agent.<field>",
            });
          }
        }
      })
      .optional(),
    /** What `allow_with_redaction` masks in the tool's result before the agent sees it. */
    redact: z
      .object({
        patterns: z
          .array(z.enum(["email", "secret"]))
          .min(1)
          .optional(),
        fields: z.array(z.string().regex(FIELD_PATH, "a dotted field path")).min(1).optional(),
      })
      .strict()
      .refine((r) => r.patterns !== undefined || r.fields !== undefined, {
        error: "redact needs patterns or fields",
      })
      .optional(),
  })
  .strict()
  // An allow_with_redaction rule that says nothing to redact would silently allow.
  .refine((r) => (r.effect === "allow_with_redaction") === (r.redact !== undefined), {
    error: "redact is required with effect allow_with_redaction, and only allowed with it",
    path: ["redact"],
  });

export const policySchema = z
  .object({
    version: z.literal(1),
    /** `dry_run` evaluates and logs every decision but enforces none (FR2). */
    mode: z.enum(["enforce", "dry_run"]).default("enforce"),
    /** Shorthand: which tools each agent may call. Compiles to one allow rule per agent. */
    agents: z
      .record(
        z.string().regex(/^[a-z][a-z0-9-]{0,62}$/, "agent ids are lowercase slugs"),
        z.object({ tools: z.array(z.string().regex(NAME_GLOB)).min(1) }).strict(),
      )
      .default({}),
    rules: z.array(ruleSchema).default([]),
  })
  .strict();

export type PolicySpec = z.infer<typeof policySchema>;
