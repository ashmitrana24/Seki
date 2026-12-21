/**
 * Canonical JSON serialisation.
 *
 * Same logical value -> same bytes, always. This is the foundation for every hash in the
 * system: tool-definition pins (FR7), approval binding to exact arguments (FR6), and the
 * audit hash chain (FR9). If two equal values could serialise differently, an attacker
 * could change arguments without changing the approval hash, or a verifier could reject a
 * valid chain.
 *
 * Rules (a strict subset of RFC 8785 / JCS, enough for JSON-RPC payloads):
 * - Object keys sorted by UTF-16 code units (JS default string sort, as in RFC 8785).
 * - No whitespace.
 * - Strings and finite numbers encoded with JSON.stringify (ES number formatting = JCS).
 * - Object properties whose value is `undefined` are omitted (same as JSON on the wire).
 * - Anything that is not plain JSON is rejected loudly: NaN/Infinity, bigint, functions,
 *   symbols, class instances (Date, Map, ...), top-level/array `undefined`, cycles.
 *   Failing closed beats silently hashing something ambiguous.
 */

export class CanonicalJsonError extends Error {
  override readonly name = "CanonicalJsonError";
  constructor(
    message: string,
    readonly path: string,
  ) {
    super(`${message} at ${path}`);
  }
}

const MAX_DEPTH = 256;

export function canonicalJson(value: unknown): string {
  return serialise(value, "$", 0, new Set());
}

function serialise(value: unknown, path: string, depth: number, seen: Set<object>): string {
  if (depth > MAX_DEPTH) {
    throw new CanonicalJsonError(`nesting deeper than ${MAX_DEPTH}`, path);
  }
  if (value === null) return "null";

  switch (typeof value) {
    case "string":
      return JSON.stringify(value);
    case "boolean":
      return value ? "true" : "false";
    case "number":
      if (!Number.isFinite(value)) {
        throw new CanonicalJsonError(`non-finite number ${String(value)}`, path);
      }
      // JSON.stringify(-0) === "0", which is what JCS requires.
      return JSON.stringify(value);
    case "object":
      break;
    default:
      throw new CanonicalJsonError(`unsupported type ${typeof value}`, path);
  }

  const obj = value;
  if (seen.has(obj)) throw new CanonicalJsonError("cycle detected", path);
  seen.add(obj);
  try {
    if (Array.isArray(obj)) {
      const parts = obj.map((item: unknown, i) => {
        if (item === undefined) {
          throw new CanonicalJsonError("undefined array element", `${path}[${i}]`);
        }
        return serialise(item, `${path}[${i}]`, depth + 1, seen);
      });
      return `[${parts.join(",")}]`;
    }

    const proto: unknown = Object.getPrototypeOf(obj);
    if (proto !== Object.prototype && proto !== null) {
      throw new CanonicalJsonError("non-plain object", path);
    }

    const record = obj as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    const parts: string[] = [];
    for (const key of keys) {
      const v = record[key];
      if (v === undefined) continue;
      parts.push(`${JSON.stringify(key)}:${serialise(v, `${path}.${key}`, depth + 1, seen)}`);
    }
    return `{${parts.join(",")}}`;
  } finally {
    seen.delete(obj);
  }
}
