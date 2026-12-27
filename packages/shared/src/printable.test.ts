import { describe, expect, it } from "vitest";
import { printableJson } from "./printable.js";

describe("printableJson", () => {
  it("shows invisible and text-reordering characters as escapes", () => {
    const hidden = "\u202e\u2066\u200b\u00ad\u009b\u007f\ufeff\u2028\u{e0041}";
    const shown = printableJson({ to: `a${hidden}b` });
    expect(shown).toBe(
      String.raw`{
  "to": "a\u202e\u2066\u200b\u00ad\u009b\u007f\ufeff\u2028\udb40\udc41b"
}`,
    );
    expect(JSON.parse(shown)).toEqual({ to: `a${hidden}b` });
  });

  it("leaves ordinary text in any script alone", () => {
    const value = { a: "Zoë, 関, مرحبا, 👍", b: [1, null, "line\nbreak"] };
    expect(printableJson(value)).toBe(JSON.stringify(value, null, 2));
  });
});
