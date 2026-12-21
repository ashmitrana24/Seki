import { describe, expect, it } from "vitest";
import * as fc from "fast-check";
import { canonicalJson, CanonicalJsonError } from "./canonical-json.js";
import { hashCanonical, sha256Hex } from "./hash.js";

describe("canonicalJson", () => {
  it("sorts object keys recursively and drops whitespace", () => {
    expect(canonicalJson({ b: 1, a: { d: [3, { z: 1, y: 2 }], c: "x" } })).toBe(
      '{"a":{"c":"x","d":[3,{"y":2,"z":1}]},"b":1}',
    );
  });

  it("gives the same output regardless of key insertion order", () => {
    expect(canonicalJson({ to: "a@x.test", body: "hi" })).toBe(
      canonicalJson({ body: "hi", to: "a@x.test" }),
    );
  });

  it("preserves array order (order is meaningful)", () => {
    expect(canonicalJson([2, 1])).not.toBe(canonicalJson([1, 2]));
  });

  it("encodes -0 as 0 and keeps number formatting", () => {
    expect(canonicalJson({ n: -0, f: 1.5, e: 1e21 })).toBe('{"e":1e+21,"f":1.5,"n":0}');
  });

  it("omits undefined object properties", () => {
    expect(canonicalJson({ a: 1, b: undefined })).toBe('{"a":1}');
  });

  it("escapes strings exactly like JSON", () => {
    expect(canonicalJson({ s: 'quote" \n \u2028 é' })).toBe(
      JSON.stringify({ s: 'quote" \n \u2028 é' }),
    );
  });

  it.each([
    ["NaN", { n: NaN }],
    ["Infinity", { n: Infinity }],
    ["bigint", { n: 1n }],
    ["function", { f: () => 1 }],
    ["Date", { d: new Date(0) }],
    ["Map", { m: new Map() }],
    ["undefined in array", [1, undefined]],
    ["top-level undefined", undefined],
  ])("rejects %s", (_label, value) => {
    expect(() => canonicalJson(value)).toThrow(CanonicalJsonError);
  });

  it("rejects cycles but allows shared (non-cyclic) references", () => {
    const shared = { x: 1 };
    expect(canonicalJson({ a: shared, b: shared })).toBe('{"a":{"x":1},"b":{"x":1}}');

    const cyclic: Record<string, unknown> = {};
    cyclic["self"] = cyclic;
    expect(() => canonicalJson(cyclic)).toThrow(/cycle/);
  });

  it("reports the path of the offending value", () => {
    expect(() => canonicalJson({ args: { amount: NaN } })).toThrow(/\$\.args\.amount/);
  });

  it("accepts null-prototype objects", () => {
    const o = Object.create(null) as Record<string, unknown>;
    o["k"] = "v";
    expect(canonicalJson(o)).toBe('{"k":"v"}');
  });

  // Property: the canonical form is valid JSON that round-trips to an equal value,
  // and re-canonicalising the parsed value is a fixed point. This is what makes
  // hashes stable across process restarts and across the wire.
  it("is a fixed point under parse/serialise round-trips", async () => {
    await fc.assert(
      fc.property(fc.jsonValue(), (value) => {
        const once = canonicalJson(value);
        const twice = canonicalJson(JSON.parse(once));
        expect(twice).toBe(once);
      }),
    );
  });
});

describe("hashing", () => {
  it("sha256Hex matches a known vector", () => {
    expect(sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  it("hashCanonical is insensitive to key order but sensitive to values", () => {
    const a = hashCanonical({ tool: "email__send_email", args: { to: "a@x.test", body: "hi" } });
    const b = hashCanonical({ args: { body: "hi", to: "a@x.test" }, tool: "email__send_email" });
    const c = hashCanonical({ tool: "email__send_email", args: { to: "a@y.test", body: "hi" } });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });
});
