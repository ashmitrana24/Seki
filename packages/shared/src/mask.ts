/**
 * Mask secrets inside plain JSON before it is persisted (the audit log) or shown.
 * Conservative and deliberately simple: values under secret-sounding keys, and substrings
 * that look like well-known credential formats. It is a seatbelt for the audit log, not a
 * data-loss-prevention system.
 */

const SECRET_KEY =
  /^(password|passwd|secret|token|api[-_]?key|access[-_]?key|private[-_]?key|authorization|cookie)$/i;

// Every pattern here must run in linear time: masking runs on agent-controlled input
// before a call is judged, so a slow pattern would stall the whole gateway (ReDoS).
const PATTERNS: readonly [string, RegExp][] = [
  ["stripe_key", /\b[sr]k_(live|test)_[A-Za-z0-9_]{8,}\b/g],
  ["aws_access_key", /\bAKIA[0-9A-Z]{16}\b/g],
  ["github_token", /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g],
  // Agent tokens (seki_ + 43) and operator tokens (seki_op_ + 43).
  ["seki_token", /\bseki_(?:op_)?[A-Za-z0-9_-]{43}\b/g],
  ["bearer", /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/g],
];

/** `NAME=` at a word boundary. The secret-word check runs on the captured name instead of
 * inside the pattern, which would make the pattern backtrack quadratically. */
const ASSIGNMENT = /\b([A-Z][A-Z0-9_]*)=/g;
const SECRET_NAME = /SECRET|TOKEN|PASSWORD|KEY/;
const KEY_BEGIN = /-----BEGIN [A-Z ]*PRIVATE KEY-----/g;
const KEY_END = /-----END [A-Z ]*PRIVATE KEY-----/g;

/** SECRET_NAME=value, up to the next whitespace. The name stays so records remain readable. */
function maskAssignments(s: string, onMask: () => void): string {
  let out = "";
  let last = 0;
  ASSIGNMENT.lastIndex = 0;
  for (let m = ASSIGNMENT.exec(s); m !== null; m = ASSIGNMENT.exec(s)) {
    const name = m[1] ?? "";
    const start = ASSIGNMENT.lastIndex;
    let end = start;
    while (end < s.length && !/\s/.test(s.charAt(end))) end++;
    if (!SECRET_NAME.test(name) || end === start) continue;
    onMask();
    out += `${s.slice(last, m.index)}${name}=[REDACTED:secret_assignment]`;
    last = end;
    ASSIGNMENT.lastIndex = end;
  }
  return out + s.slice(last);
}

/** PEM private key blocks, BEGIN to the nearest END. Once a BEGIN has no END after it, no
 * later BEGIN can have one either, so the scan stops instead of rescanning the rest. */
function maskPrivateKeys(s: string, onMask: () => void): string {
  let out = "";
  let last = 0;
  KEY_BEGIN.lastIndex = 0;
  for (let m = KEY_BEGIN.exec(s); m !== null; m = KEY_BEGIN.exec(s)) {
    KEY_END.lastIndex = KEY_BEGIN.lastIndex;
    const end = KEY_END.exec(s);
    if (end === null) break;
    onMask();
    out += `${s.slice(last, m.index)}[REDACTED:private_key]`;
    last = KEY_END.lastIndex;
    KEY_BEGIN.lastIndex = last;
  }
  return out + s.slice(last);
}

export interface Masked<T> {
  value: T;
  /** How many values were masked. */
  count: number;
}

export function maskSecrets<T>(input: T): Masked<T> {
  let count = 0;

  const onMask = () => {
    count += 1;
  };
  const maskString = (s: string): string => {
    // NAME=value first: it swallows the whole value, so the format patterns below never
    // count the same secret twice.
    let out = maskPrivateKeys(maskAssignments(s, onMask), onMask);
    for (const [kind, re] of PATTERNS) {
      out = out.replace(re, () => {
        onMask();
        return `[REDACTED:${kind}]`;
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
