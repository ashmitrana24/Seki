import { posix } from "node:path";
import { canonicalJson, CanonicalJsonError, sha256Hex, type CapabilityLabel } from "@seki/shared";
import type {
  CompiledCondition,
  CompiledPathPrefix,
  CompiledPolicy,
  CompiledRule,
} from "./compile.js";
import type { RedactSpec } from "./redact.js";
import type { Effect } from "./schema.js";
import { sqlAllowed } from "./sql.js";

/** Everything a decision may depend on. No clock, no I/O: same input, same decision. */
export interface EvalInput {
  agent: string;
  tool: string;
  labels: readonly CapabilityLabel[];
  args: Readonly<Record<string, unknown>>;
  /** Session state snapshot, counting this call (filled in by the gateway's tracker). */
  session: Readonly<Record<string, unknown>>;
  /** Per-agent counters across the agent's sessions, counting this call. */
  agentState: Readonly<Record<string, unknown>>;
}

export interface Decision {
  effect: Effect;
  /** The rule that decided, or `default-deny`. */
  ruleId: string;
  reason: string;
  /** Every rule that matched, for the explanation and the audit log. */
  matched: { id: string; effect: Effect }[];
  policyVersion: string;
  mode: "enforce" | "dry_run";
  /** Set when any matched rule is `allow_with_redaction`: what to mask in the result if
   * the call runs (all such rules combined, so the strictest masking applies). */
  redact?: RedactSpec;
}

const SEVERITY: Record<Effect, number> = {
  allow: 0,
  allow_with_redaction: 1,
  require_approval: 2,
  deny: 3,
};

/** Values longer than this never satisfy a regex (bounds backtracking cost). */
const MAX_REGEX_INPUT = 10_000;

/**
 * Evaluate a call against a policy.
 *
 * Order-independent: every matching rule is collected and the most severe effect wins
 * (deny > require_approval > allow_with_redaction > allow); ties go to the smallest rule
 * id. If no rule matches, the call is denied.
 */
export function evaluate(policy: CompiledPolicy, input: EvalInput): Decision {
  const matched = policy.rules.filter((rule) => ruleMatches(rule, input));
  const base = { policyVersion: policy.version, mode: policy.mode };

  if (matched.length === 0) {
    return {
      ...base,
      effect: "deny",
      ruleId: "default-deny",
      reason: "no rule allows this call (deny by default)",
      matched: [],
    };
  }

  const winner = matched.reduce((best, r) =>
    SEVERITY[r.effect] > SEVERITY[best.effect] ||
    (SEVERITY[r.effect] === SEVERITY[best.effect] && r.id < best.id)
      ? r
      : best,
  );
  const redacting = matched.flatMap((r) => (r.redact ? [r.redact] : []));
  return {
    ...base,
    ...(redacting.length > 0
      ? {
          redact: {
            patterns: [...new Set(redacting.flatMap((r) => r.patterns))],
            fields: redacting.flatMap((r) => r.fields),
          },
        }
      : {}),
    effect: winner.effect,
    ruleId: winner.id,
    reason: winner.description ?? `rule ${winner.id} (${winner.effect})`,
    matched: matched
      .map((r) => ({ id: r.id, effect: r.effect }))
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
  };
}

function ruleMatches(rule: CompiledRule, input: EvalInput): boolean {
  if (rule.agents && !rule.agents.some((re) => re.test(input.agent))) return false;
  if (rule.tools && !rule.tools.some((re) => re.test(input.tool))) return false;
  if (rule.labelsAny && !rule.labelsAny.some((l) => input.labels.includes(l))) return false;
  if (rule.labelsAll && !rule.labelsAll.every((l) => input.labels.includes(l))) return false;
  return rule.conditions.every((c) => conditionHolds(c, input));
}

interface Resolved {
  found: boolean;
  value: unknown;
}

/** Walk a path through plain data, own properties only (no prototype tricks). */
function resolve(c: CompiledCondition, input: EvalInput): Resolved {
  let current: unknown =
    c.root === "args" ? input.args : c.root === "session" ? input.session : input.agentState;
  for (const seg of c.path) {
    if (Array.isArray(current) && /^\d+$/.test(seg)) {
      const i = Number(seg);
      if (i >= current.length) return { found: false, value: undefined };
      current = current[i];
    } else if (current !== null && typeof current === "object" && Object.hasOwn(current, seg)) {
      current = (current as Record<string, unknown>)[seg];
    } else {
      return { found: false, value: undefined };
    }
  }
  return { found: current !== undefined, value: current };
}

/**
 * Semantics, chosen so that odd input can never WIDEN what a policy allows:
 * - A positive operator needs proof. A missing value, a wrong type or an empty array
 *   fails it. For an array value, EVERY element must satisfy it ("all recipients in the
 *   allowed domains").
 * - Each `not_*` operator is exactly the negation of its positive form. So a deny rule like
 *   `not_domain_in` fires when ANY recipient is outside, or when `to` is missing.
 * - Several operators in one condition are ANDed.
 */
function conditionHolds(c: CompiledCondition, input: EvalInput): boolean {
  const { found, value } = resolve(c, input);
  const { exists, eq, in: inSet, notIn, regex, notRegex, lt, lte, gt, gte } = c;
  const { pathPrefix, notPathPrefix, domainIn, notDomainIn, contains, notContains } = c;
  const { sql, notSql } = c;
  const checks: boolean[] = [];

  if (exists !== undefined) checks.push(found === exists);
  if (eq !== undefined) checks.push(found && sameJson(value, eq));
  if (inSet) checks.push(forAll(value, (v) => isScalar(v) && inSet.has(v)));
  if (notIn) checks.push(!forAll(value, (v) => isScalar(v) && notIn.has(v)));
  if (regex) checks.push(forAll(value, (v) => regexMatch(regex, v)));
  if (notRegex) checks.push(!forAll(value, (v) => regexMatch(notRegex, v)));
  if (lt !== undefined) checks.push(forAll(value, (v) => isNum(v) && v < lt));
  if (lte !== undefined) checks.push(forAll(value, (v) => isNum(v) && v <= lte));
  if (gt !== undefined) checks.push(forAll(value, (v) => isNum(v) && v > gt));
  if (gte !== undefined) checks.push(forAll(value, (v) => isNum(v) && v >= gte));
  if (pathPrefix) checks.push(forAll(value, (v) => underPrefix(pathPrefix, v)));
  if (notPathPrefix) checks.push(!forAll(value, (v) => underPrefix(notPathPrefix, v)));
  if (domainIn) checks.push(forAll(value, (v) => inDomains(domainIn, v)));
  if (notDomainIn) checks.push(!forAll(value, (v) => inDomains(notDomainIn, v)));
  if (contains !== undefined) checks.push(Array.isArray(value) && value.includes(contains));
  if (notContains !== undefined) {
    checks.push(!(Array.isArray(value) && value.includes(notContains)));
  }
  if (sql) checks.push(forAll(value, (v) => sqlAllowed(sql, v)));
  if (notSql) checks.push(!forAll(value, (v) => sqlAllowed(notSql, v)));
  return checks.every(Boolean);
}

/** True iff the value (or every element of a non-empty array) satisfies the predicate. */
function forAll(value: unknown, pred: (v: unknown) => boolean): boolean {
  if (value === undefined) return false;
  if (Array.isArray(value)) return value.length > 0 && value.every(pred);
  return pred(value);
}

function sameJson(value: unknown, expectedHash: string): boolean {
  try {
    return sha256Hex(canonicalJson(value)) === expectedHash;
  } catch (err) {
    if (err instanceof CanonicalJsonError) return false;
    throw err;
  }
}

const isScalar = (v: unknown): v is string | number | boolean =>
  typeof v === "string" || typeof v === "number" || typeof v === "boolean";
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function regexMatch(re: RegExp, v: unknown): boolean {
  return typeof v === "string" && v.length <= MAX_REGEX_INPUT && re.test(v);
}

/**
 * Normalise first (so `/home/alice/../../etc/passwd` becomes `/etc/passwd`), then require
 * the result to equal a prefix or sit below it at a `/` boundary (`/home/alice2` is not under
 * `/home/alice`). Relative paths count only if the policy says what they are relative to.
 */
export function underPrefix(spec: CompiledPathPrefix, v: unknown): boolean {
  if (typeof v !== "string" || v.length === 0 || v.length > 4096 || v.includes("\0")) {
    return false;
  }
  const slashed = v.replaceAll("\\", "/");
  let absolute: string;
  if (slashed.startsWith("/")) absolute = posix.normalize(slashed);
  else if (spec.relativeTo !== undefined) absolute = posix.join(spec.relativeTo, slashed);
  else return false;
  absolute = absolute.replace(/(.)\/+$/, "$1");
  return spec.prefixes.some(
    (p) => absolute === p || absolute.startsWith(p === "/" ? "/" : `${p}/`),
  );
}

/**
 * Extract the domain of an address like `bob@acme.test` or `Bob <bob@acme.test>` and test it
 * against the list (`acme.test` exact, `*.acme.test` any subdomain). Anything that does not
 * parse as exactly one address fails, so it cannot satisfy an allowlist.
 */
export function inDomains(domains: readonly string[], v: unknown): boolean {
  if (typeof v !== "string" || v.length > 320) return false;
  const angle = /^[^<>]*<([^<>]+)>\s*$/.exec(v.trim());
  const address = (angle?.[1] ?? v).trim();
  const host = /^[^\s@,;<>]+@([A-Za-z0-9.-]+)$/.exec(address)?.[1];
  if (host === undefined) return false;
  const domain = host.toLowerCase().replace(/\.$/, "");
  return domains.some((d) =>
    d.startsWith("*.") ? domain.endsWith(d.slice(1)) && domain.length > d.length - 1 : domain === d,
  );
}
