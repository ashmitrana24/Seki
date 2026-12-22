import { describe, expect, it } from "vitest";
import { ArgumentValidator, checkArgumentLimits, closeObjects } from "./arguments.js";

describe("closeObjects", () => {
  it("closes object nodes recursively, but respects explicit additionalProperties", () => {
    const closed = closeObjects({
      type: "object",
      properties: {
        nested: { type: "object", properties: { a: { type: "string" } } },
        open: { type: "object", properties: {}, additionalProperties: true },
        list: { type: "array", items: { type: "object", properties: { b: {} } } },
      },
    });
    expect(closed).toMatchObject({
      additionalProperties: false,
      properties: {
        nested: { additionalProperties: false },
        open: { additionalProperties: true },
        list: { items: { additionalProperties: false } },
      },
    });
  });

  it("leaves allOf branches open (closing them would reject valid input)", () => {
    const closed = closeObjects({
      allOf: [{ properties: { a: {} } }, { properties: { b: {} } }],
    }) as {
      allOf: Record<string, unknown>[];
    };
    expect(closed.allOf[0]).not.toHaveProperty("additionalProperties");
  });

  it("does not touch literal values", () => {
    const literal = { properties: { x: 1 } };
    expect(closeObjects({ const: literal, enum: [literal] })).toEqual({
      const: literal,
      enum: [literal],
    });
  });
});

describe("ArgumentValidator", () => {
  const schema = {
    $schema: "http://json-schema.org/draft-07/schema#",
    type: "object",
    properties: { to: { type: "string", format: "email" } },
    required: ["to"],
  };

  it("validates and caches per definition hash", () => {
    const v = new ArgumentValidator();
    expect(v.check("h1", schema, { to: "a@b.test" })).toEqual({ ok: true });
    expect(v.check("h1", schema, { to: "not-an-email" })).toMatchObject({ ok: false });
    expect(v.check("h1", schema, {})).toMatchObject({ ok: false });
  });

  it("supports 2020-12 schemas", () => {
    const v = new ArgumentValidator();
    const s2020 = { ...schema, $schema: "https://json-schema.org/draft/2020-12/schema" };
    expect(v.check("h2", s2020, { to: "a@b.test", extra: 1 })).toEqual({
      ok: false,
      error: "arguments must NOT have additional properties (extra)",
    });
  });

  it("does not mutate or coerce arguments", () => {
    const v = new ArgumentValidator();
    const s = { type: "object", properties: { n: { type: "number", default: 5 } } };
    const args = { n: "7" };
    expect(v.check("h3", s, args).ok).toBe(false);
    expect(args).toEqual({ n: "7" });
  });

  it("fails closed when the schema cannot be compiled", () => {
    const result = new ArgumentValidator().check("h4", { type: "no-such-type" }, {});
    expect(result.ok).toBe(false);
    expect(!result.ok && result.error).toContain("tool input schema is invalid");
  });
});

describe("checkArgumentLimits", () => {
  const limits = { maxArgumentBytes: 1024, maxArgumentDepth: 8 };
  const nested = (depth: number): unknown => {
    let v: unknown = "leaf";
    for (let i = 0; i < depth; i++) v = { v };
    return v;
  };

  it("accepts arguments within both limits", () => {
    expect(checkArgumentLimits({ a: nested(6), b: [1, 2] }, limits)).toEqual({ ok: true });
    expect(checkArgumentLimits(undefined, limits)).toEqual({ ok: true });
  });

  it("rejects nesting past the depth limit, even far too deep to recurse", () => {
    expect(checkArgumentLimits({ a: nested(8) }, limits)).toMatchObject({ ok: false });
    expect(checkArgumentLimits(nested(500_000), limits)).toMatchObject({
      ok: false,
      error: "arguments are nested deeper than 8",
    });
  });

  it("rejects arguments past the size limit, counted in UTF-8 bytes", () => {
    expect(checkArgumentLimits({ s: "x".repeat(1100) }, limits)).toMatchObject({ ok: false });
    expect(checkArgumentLimits({ s: "é".repeat(600) }, limits)).toMatchObject({ ok: false });
  });
});
