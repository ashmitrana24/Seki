import { describe, expect, it } from "vitest";
import { redactResult, type RedactSpec } from "./redact.js";

const spec = (over: Partial<RedactSpec>): RedactSpec => ({ patterns: [], fields: [], ...over });
const rows = [
  { id: 1, customer_email: "ann@example.test", amount: 40 },
  { id: 2, customer_email: "bo@example.test", amount: 75 },
];

describe("redactResult", () => {
  it("masks a field in structuredContent AND in the JSON text block, across array rows", () => {
    const { result, count } = redactResult(
      {
        content: [{ type: "text", text: JSON.stringify({ rows }) }],
        structuredContent: { rows },
      },
      spec({ fields: [["rows", "customer_email"]] }),
    );
    const text = JSON.stringify(result);
    expect(text).not.toContain("@example.test");
    expect(result.structuredContent).toEqual({
      rows: [
        { id: 1, customer_email: "[REDACTED:field]", amount: 40 },
        { id: 2, customer_email: "[REDACTED:field]", amount: 75 },
      ],
    });
    expect(count).toBe(4);
  });

  it("masks patterns in plain text, in every block, and counts each value", () => {
    const { result, count } = redactResult(
      {
        content: [
          { type: "text", text: "Contact ann@example.test, key sk_live_abcdefghijklmnop" },
          { type: "resource", resource: { uri: "x://1", text: "bo@example.test" } },
        ],
      },
      spec({ patterns: ["email", "secret"] }),
    );
    expect(result.content).toEqual([
      { type: "text", text: "Contact [REDACTED:email], key [REDACTED:stripe_key]" },
      { type: "resource", resource: { uri: "x://1", text: "[REDACTED:email]" } },
    ]);
    expect(count).toBe(3);
  });

  it("leaves the input untouched and unrelated data intact", () => {
    const input = { content: [{ type: "text", text: JSON.stringify(rows) }] };
    const before = JSON.stringify(input);
    const { result, count } = redactResult(input, spec({ fields: [["salary"]] }));
    expect(JSON.stringify(input)).toBe(before);
    expect(JSON.parse((result.content as { text: string }[])[0]!.text)).toEqual(rows);
    expect(count).toBe(0);
  });

  it("ignores inherited properties", () => {
    const { count } = redactResult(
      { structuredContent: Object.create({ secret: "x" }) as object },
      spec({ fields: [["secret"]] }),
    );
    expect(count).toBe(0);
  });

  it("redacts 1 MB of local-part characters with no @ in linear time (ReDoS regression)", () => {
    const text = "a".repeat(1_000_000);
    const started = performance.now();
    const { count } = redactResult(
      { content: [{ type: "text", text }] },
      spec({ patterns: ["email"] }),
    );
    expect(count).toBe(0);
    expect(performance.now() - started).toBeLessThan(1_000);
  });
});
