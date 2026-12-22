import { describe, expect, it } from "vitest";
import { stderrLines } from "./upstreams.js";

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
