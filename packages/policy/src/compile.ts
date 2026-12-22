import { posix } from "node:path";
import { parse as parseYaml } from "yaml";
import { hashCanonical, type CapabilityLabel } from "@seki/shared";
import type { RedactSpec } from "./redact.js";
import { policySchema, type ConditionSpec, type Effect, type PolicySpec } from "./schema.js";
import type { CompiledSql } from "./sql.js";

export class PolicyError extends Error {
  override readonly name = "PolicyError";
  constructor(readonly issues: string[]) {
    super(`Invalid policy:\n${issues.map((i) => `  - ${i}`).join("\n")}`);
  }
}

export interface CompiledPathPrefix {
  prefixes: string[];
  relativeTo: string | undefined;
}

/** A condition with everything pre-compiled, so evaluation does no parsing. */
export interface CompiledCondition {
  path: string[];
  root: "args" | "session" | "agent";
  exists?: boolean;
  eq?: string; // canonical JSON of the expected value
  in?: ReadonlySet<string | number | boolean>;
  notIn?: ReadonlySet<string | number | boolean>;
  regex?: RegExp;
  notRegex?: RegExp;
  lt?: number;
  lte?: number;
  gt?: number;
  gte?: number;
  pathPrefix?: CompiledPathPrefix;
  notPathPrefix?: CompiledPathPrefix;
  domainIn?: readonly string[];
  notDomainIn?: readonly string[];
  contains?: string | number | boolean;
  notContains?: string | number | boolean;
  sql?: CompiledSql;
  notSql?: CompiledSql;
}

export interface CompiledRule {
  id: string;
  description: string | undefined;
  effect: Effect;
  agents: RegExp[] | undefined;
  tools: RegExp[] | undefined;
  labelsAny: readonly CapabilityLabel[] | undefined;
  labelsAll: readonly CapabilityLabel[] | undefined;
  conditions: CompiledCondition[];
  redact: RedactSpec | undefined;
}

export interface CompiledPolicy {
  /** Short content hash of the parsed document. Recorded with every decision, so a decision
   * can always be traced to the exact policy that produced it. */
  version: string;
  mode: "enforce" | "dry_run";
  rules: readonly CompiledRule[];
}

const MAX_REGEX_LENGTH = 256;

/**
 * Patterns are written by the operator, but matched against values the (possibly hijacked)
 * agent controls. JS regexes backtrack, so a pattern like `(a+)+$` could be made to take
 * seconds. Reject the usual catastrophic shapes at load time, cap input length at eval time.
 */
function compileRegex(pattern: string, where: string, issues: string[]): RegExp | undefined {
  if (pattern.length > MAX_REGEX_LENGTH) {
    issues.push(`${where}: regex longer than ${MAX_REGEX_LENGTH} characters`);
    return undefined;
  }
  if (/\\[1-9]|\\k</.test(pattern)) {
    issues.push(`${where}: backreferences are not allowed`);
    return undefined;
  }
  // A quantified group whose body is itself quantified: (a+)+, (a*)*, (\w+){2,}
  if (/\((?:[^()\\]|\\.)*[*+}](?:[^()\\]|\\.)*\)\s*[*+{]/.test(pattern)) {
    issues.push(`${where}: nested quantifiers can be catastrophically slow; simplify the pattern`);
    return undefined;
  }
  try {
    // Full-match: an unanchored allowlist pattern is a classic bypass.
    return new RegExp(`^(?:${pattern})$`, "u");
  } catch (err) {
    issues.push(`${where}: invalid regex: ${(err as Error).message}`);
    return undefined;
  }
}

function globToRegExp(glob: string): RegExp {
  const escaped = glob.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replaceAll("*", ".*");
  return new RegExp(`^${escaped}$`);
}

function compilePathPrefix(
  spec: NonNullable<ConditionSpec["path_prefix"]>,
  where: string,
  issues: string[],
): CompiledPathPrefix {
  const raw = Array.isArray(spec) ? { prefixes: spec, relative_to: undefined } : spec;
  const absolute = (p: string, field: string) => {
    if (!p.startsWith("/")) issues.push(`${where}.${field}: '${p}' must be an absolute path`);
    // Normalise and drop any trailing slash, so "/home/alice/" and "/home/alice" agree.
    return posix.normalize(p).replace(/(.)\/+$/, "$1");
  };
  return {
    prefixes: raw.prefixes.map((p) => absolute(p, "prefixes")),
    relativeTo:
      raw.relative_to === undefined ? undefined : absolute(raw.relative_to, "relative_to"),
  };
}

function compileCondition(
  path: string,
  spec: ConditionSpec,
  where: string,
  issues: string[],
): CompiledCondition {
  const [root, ...segments] = path.split(".");
  for (const seg of segments) {
    if (["__proto__", "prototype", "constructor"].includes(seg)) {
      issues.push(`${where}: path segment '${seg}' is not allowed`);
    }
  }
  const c: CompiledCondition = { root: root as CompiledCondition["root"], path: segments };
  if (spec.exists !== undefined) c.exists = spec.exists;
  if (spec.eq !== undefined) c.eq = hashCanonical(spec.eq);
  if (spec.in !== undefined) c.in = new Set(spec.in);
  if (spec.not_in !== undefined) c.notIn = new Set(spec.not_in);
  if (spec.regex !== undefined) {
    const re = compileRegex(spec.regex, `${where}.regex`, issues);
    if (re) c.regex = re;
  }
  if (spec.not_regex !== undefined) {
    const re = compileRegex(spec.not_regex, `${where}.not_regex`, issues);
    if (re) c.notRegex = re;
  }
  if (spec.lt !== undefined) c.lt = spec.lt;
  if (spec.lte !== undefined) c.lte = spec.lte;
  if (spec.gt !== undefined) c.gt = spec.gt;
  if (spec.gte !== undefined) c.gte = spec.gte;
  if (spec.path_prefix !== undefined) {
    c.pathPrefix = compilePathPrefix(spec.path_prefix, `${where}.path_prefix`, issues);
  }
  if (spec.not_path_prefix !== undefined) {
    c.notPathPrefix = compilePathPrefix(spec.not_path_prefix, `${where}.not_path_prefix`, issues);
  }
  if (spec.domain_in !== undefined) c.domainIn = spec.domain_in;
  if (spec.not_domain_in !== undefined) c.notDomainIn = spec.not_domain_in;
  if (spec.contains !== undefined) c.contains = spec.contains;
  if (spec.not_contains !== undefined) c.notContains = spec.not_contains;
  if (spec.sql !== undefined) c.sql = { schemas: new Set(spec.sql.schemas) };
  if (spec.not_sql !== undefined) c.notSql = { schemas: new Set(spec.not_sql.schemas) };
  return c;
}

/** Validate and compile a parsed policy document. Throws PolicyError listing every problem. */
export function compilePolicy(raw: unknown): CompiledPolicy {
  const parsed = policySchema.safeParse(raw);
  if (!parsed.success) {
    throw new PolicyError(
      parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`),
    );
  }
  const spec: PolicySpec = parsed.data;
  const issues: string[] = [];
  const rules: CompiledRule[] = [];

  // Agent shorthand -> one allow rule per agent. ':' cannot appear in user rule ids, so
  // these ids can never collide with them.
  for (const [agent, { tools }] of Object.entries(spec.agents)) {
    rules.push({
      id: `agent-tools:${agent}`,
      description: `agent ${agent} may call ${tools.join(", ")}`,
      effect: "allow",
      agents: [globToRegExp(agent)],
      tools: tools.map(globToRegExp),
      labelsAny: undefined,
      labelsAll: undefined,
      conditions: [],
      redact: undefined,
    });
  }

  const seen = new Set<string>();
  spec.rules.forEach((rule, i) => {
    const where = `rules[${i}] (${rule.id})`;
    if (seen.has(rule.id)) issues.push(`${where}: duplicate rule id`);
    seen.add(rule.id);
    rules.push({
      id: rule.id,
      description: rule.description,
      effect: rule.effect,
      agents: rule.match?.agent?.map(globToRegExp),
      tools: rule.match?.tool?.map(globToRegExp),
      labelsAny: rule.match?.labels_any,
      labelsAll: rule.match?.labels_all,
      conditions: Object.entries(rule.when ?? {}).map(([path, cond]) =>
        compileCondition(path, cond, `${where}.when.${path}`, issues),
      ),
      redact:
        rule.redact === undefined
          ? undefined
          : {
              patterns: rule.redact.patterns ?? [],
              fields: (rule.redact.fields ?? []).map((f) => f.split(".")),
            },
    });
  });

  if (issues.length > 0) throw new PolicyError(issues);
  return { version: hashCanonical(spec).slice(0, 12), mode: spec.mode, rules };
}

/** Parse YAML text and compile it. */
export function loadPolicy(yamlText: string): CompiledPolicy {
  let raw: unknown;
  try {
    raw = parseYaml(yamlText);
  } catch (err) {
    throw new PolicyError([`not valid YAML: ${(err as Error).message}`]);
  }
  return compilePolicy(raw);
}
