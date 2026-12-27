import { describe, expect, it } from "vitest";
import { scrubError, stderrLines } from "./upstreams.js";

describe("stderrLines", () => {
  it("masks a secret split across two chunks", () => {
    const lines: string[] = [];
    const s = stderrLines((l) => lines.push(l));
    s.write("loaded config API_KEY=abc");
    s.write("123 ok\nnext line\npartial");
    s.end();
    expect(lines).toEqual([
      "loaded config API_KEY=[REDACTED:secret_assignment] ok",
      "next line",
      "partial",
    ]);
  });

  it("flushes a partial line that grows too long without a newline", () => {
    const lines: string[] = [];
    const s = stderrLines((l) => lines.push(l));
    s.write("x".repeat(20 * 1024));
    expect(lines).toHaveLength(1);
  });
});

describe("scrubError", () => {
  const headers = { Authorization: "Bearer abcdefgh", "X-Key": "abcdefghijkl" };

  it("cuts header values out of the message and its cause, and drops the cause", () => {
    const err = new Error("sent abcdefghijkl", { cause: new Error("with abcdefgh") });
    const scrubbed = scrubError(err, headers);
    expect(scrubbed.message).toBe("sent [REDACTED:header]: with [REDACTED:header]");
    expect(scrubbed.cause).toBeUndefined();
  });

  it("accepts anything that was thrown", () => {
    expect(scrubError("boom", headers).message).toBe("boom");
    expect(scrubError(null, headers).message).toBe("null");
  });
});
