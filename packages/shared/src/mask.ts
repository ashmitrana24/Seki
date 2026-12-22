/**
 * Mask secrets inside plain JSON before it is persisted (the audit log) or shown.
 * Conservative and deliberately simple: values under secret-sounding keys, and substrings
 * that look like well-known credential formats. It is a seatbelt for the audit log, not a
 * data-loss-prevention system.
 */

const SECRET_KEY =
  /^(password|passwd|secret|token|api[-_]?key|access[-_]?key|private[-_]?key|authorization|cookie)$/i;

// NAME=value first: it swallows the whole value, so the format patterns below never
// count the same secret twice.
const PATTERNS: readonly [string, RegExp][] = [
  ["secret_assignment", /\b([A-Z][A-Z0-9_]*(SECRET|TOKEN|PASSWORD|KEY)[A-Z0-9_]*)=\S+/g],
  ["private_key", /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g],
  ["stripe_key", /\b[sr]k_(live|test)_[A-Za-z0-9_]{8,}\b/g],
  ["aws_access_key", /\bAKIA[0-9A-Z]{16}\b/g],
  ["github_token", /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g],
  ["seki_token", /\bseki_[A-Za-z0-9_-]{43}\b/g],
  ["bearer", /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/g],
];

export interface Masked<T> {
  value: T;
  /** How many values were masked. */
  count: number;
}

export function maskSecrets<T>(input: T): Masked<T> {
  let count = 0;

  const maskString = (s: string): string => {
    let out = s;
    for (const [kind, re] of PATTERNS) {
      out = out.replace(re, (match: string, name?: string) => {
        count += 1;
        // Keep the variable name in NAME=value so the record stays readable.
        return kind === "secret_assignment" && name
          ? `${name}=[REDACTED:${kind}]`
          : `[REDACTED:${kind}]`;
      });
    }
    return out;
  };

  const walk = (v: unknown): unknown => {
    if (typeof v === "string") return maskString(v);
    if (Array.isArray(v)) return v.map(walk);
    if (v !== null && typeof v === "object") {
      const out: Record<string, unknown> = {};
      for (const [k, val] of Object.entries(v)) {
        if (SECRET_KEY.test(k) && val !== null && val !== undefined && val !== "") {
          count += 1;
          out[k] = "[REDACTED:field]";
        } else {
          out[k] = walk(val);
        }
      }
      return out;
    }
    return v;
  };

  return { value: walk(input) as T, count };
}
