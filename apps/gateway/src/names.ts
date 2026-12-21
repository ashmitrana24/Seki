import { UPSTREAM_NAME } from "./config.js";

export const SEPARATOR = "__";

/** `email` + `send_email` -> `email__send_email` */
export function namespacedName(upstream: string, tool: string): string {
  return `${upstream}${SEPARATOR}${tool}`;
}

/**
 * Split at the FIRST `__`. Upstream names cannot contain `_`, so the first separator is
 * always the boundary, even when the tool name itself contains `__`.
 * Returns null for anything that is not a well-formed namespaced name.
 */
export function splitNamespacedName(name: string): { upstream: string; tool: string } | null {
  const idx = name.indexOf(SEPARATOR);
  if (idx <= 0) return null;
  const upstream = name.slice(0, idx);
  const tool = name.slice(idx + SEPARATOR.length);
  if (!UPSTREAM_NAME.test(upstream) || tool.length === 0) return null;
  return { upstream, tool };
}
