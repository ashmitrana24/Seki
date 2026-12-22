import { maskSecrets } from "@seki/shared";

export type RedactPattern = "email" | "secret";

export interface RedactSpec {
  patterns: readonly RedactPattern[];
  /** Field paths, already split: `customer.email` -> ["customer", "email"]. */
  fields: readonly (readonly string[])[];
}

/** The parts of an MCP tool result that can carry data back to the agent. */
export interface ToolResultLike {
  content?: unknown;
  structuredContent?: unknown;
}

// The lookbehind makes a match start only where a run of local-part characters starts.
// Without it, a long run with no "@" is rescanned from every position (quadratic).
const EMAIL =
  /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;

/**
 * Redact a tool result before the agent sees it (`allow_with_redaction`). Pure: returns a
 * new result and how many values were masked; the values themselves are never returned.
 *
 * - `fields` replaces the value at each path. A path walks into every element of an array,
 *   so `rows.email` covers each row. Paths apply to `structuredContent` and to any text
 *   block that is JSON, because MCP servers send structured results as JSON text too: a
 *   field masked in one place must not leak through the other.
 * - `patterns` masks matching substrings in every string, anywhere in the result.
 */
export function redactResult<T extends ToolResultLike>(
  result: T,
  spec: RedactSpec,
): { result: T; count: number } {
  let count = 0;

  const maskString = (s: string): string => {
    let out = s;
    if (spec.patterns.includes("secret")) {
      const masked = maskSecrets(out);
      out = masked.value;
      count += masked.count;
    }
    if (spec.patterns.includes("email")) {
      out = out.replace(EMAIL, () => {
        count += 1;
        return "[REDACTED:email]";
      });
    }
    return out;
  };

  const maskField = (value: unknown, path: readonly string[]): unknown => {
    if (Array.isArray(value)) return value.map((v) => maskField(v, path));
    const [head, ...rest] = path;
    if (head === undefined || value === null || typeof value !== "object") return value;
    if (!Object.hasOwn(value, head)) return value;
    const record = value as Record<string, unknown>;
    if (rest.length === 0) {
      count += 1;
      return { ...record, [head]: "[REDACTED:field]" };
    }
    return { ...record, [head]: maskField(record[head], rest) };
  };

  const maskStrings = (value: unknown): unknown => {
    if (typeof value === "string") return maskString(value);
    if (Array.isArray(value)) return value.map(maskStrings);
    if (value !== null && typeof value === "object") {
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, maskStrings(v)]));
    }
    return value;
  };

  const redactData = (value: unknown): unknown =>
    maskStrings(spec.fields.reduce<unknown>((v, path) => maskField(v, path), value));

  const redactText = (text: string): string => {
    if (spec.fields.length > 0) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        return maskString(text); // not JSON: patterns only
      }
      if (parsed !== null && typeof parsed === "object") {
        return JSON.stringify(redactData(parsed), null, 2);
      }
    }
    return maskString(text);
  };

  const out: T = { ...result };
  if (Array.isArray(result.content)) {
    out.content = result.content.map((block: unknown) =>
      block !== null &&
      typeof block === "object" &&
      (block as { type?: unknown }).type === "text" &&
      typeof (block as { text?: unknown }).text === "string"
        ? { ...block, text: redactText((block as { text: string }).text) }
        : // Other blocks (embedded resources, images): patterns over every string.
          maskStrings(block),
    );
  }
  if (result.structuredContent !== undefined) {
    out.structuredContent = redactData(result.structuredContent);
  }
  return { result: out, count };
}
