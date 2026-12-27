/**
 * Indented JSON for a human to judge. Characters that print as nothing, or that reorder the
 * text around them (zero-width, bidi controls, C1 controls), are shown as \u escapes. Raw,
 * they would let an agent make a held call look like a different one to its approver.
 *
 * No Node imports: the dashboard uses this in the browser.
 */
export function printableJson(value: unknown): string {
  return JSON.stringify(value, null, 2).replace(/[^\P{C}\n]|[\p{Zl}\p{Zp}]/gu, (c) =>
    Array.from(
      { length: c.length },
      (_, i) => `\\u${c.charCodeAt(i).toString(16).padStart(4, "0")}`,
    ).join(""),
  );
}
