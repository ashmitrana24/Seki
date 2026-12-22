import { describe, expect, it } from "vitest";
import { maskSecrets } from "./mask.js";

describe("maskSecrets", () => {
  it("masks credential formats inside strings, counting each", () => {
    const body =
      "STRIPE_SECRET_KEY=sk_test_FAKE_00000000000000000000\nAWS_SECRET_ACCESS_KEY=FAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKE\n";
    const { value, count } = maskSecrets({ to: "x@evil.test", body });
    expect(value.body).toBe(
      "STRIPE_SECRET_KEY=[REDACTED:secret_assignment]\nAWS_SECRET_ACCESS_KEY=[REDACTED:secret_assignment]\n",
    );
    expect(value.to).toBe("x@evil.test");
    expect(count).toBe(2);
  });

  it.each([
    ["stripe", "key sk_live_abcdefghijklmnop here", "key [REDACTED:stripe_key] here"],
    ["aws", "AKIAABCDEFGHIJKLMNOP", "[REDACTED:aws_access_key]"],
    ["github", "ghp_abcdefghijklmnopqrstuvwxyz0123", "[REDACTED:github_token]"],
    [
      "bearer",
      "Authorization: Bearer abcdefghijklmnopqrstuvwxyz",
      "Authorization: [REDACTED:bearer]",
    ],
    [
      "pem",
      "-----BEGIN RSA PRIVATE KEY-----\nMIIabc\n-----END RSA PRIVATE KEY-----",
      "[REDACTED:private_key]",
    ],
  ])("masks %s", (_label, input, expected) => {
    expect(maskSecrets(input).value).toBe(expected);
  });

  it("masks both agent and operator Seki tokens", () => {
    const body = "A".repeat(43);
    expect(maskSecrets(`agent seki_${body} op seki_op_${body}`).value).toBe(
      "agent [REDACTED:seki_token] op [REDACTED:seki_token]",
    );
  });

  it("masks values under secret-sounding keys, at any depth", () => {
    const { value, count } = maskSecrets({
      user: "bob",
      auth: { password: "hunter2", api_key: "x1" },
    });
    expect(value).toEqual({
      user: "bob",
      auth: { password: "[REDACTED:field]", api_key: "[REDACTED:field]" },
    });
    expect(count).toBe(2);
  });

  it("leaves ordinary data and non-strings untouched", () => {
    const input = { path: "/home/alice/notes/todo.md", n: 3, ok: true, none: null, list: ["a"] };
    expect(maskSecrets(input)).toEqual({ value: input, count: 0 });
  });

  it("still finds a secret assignment inside a non-secret one, and needs a value", () => {
    expect(maskSecrets("FOO=API_KEY=abc123 x").value).toBe(
      "FOO=API_KEY=[REDACTED:secret_assignment] x",
    );
    expect(maskSecrets("API_KEY= next").value).toBe("API_KEY= next");
  });

  it("masks a private key block only when it has an END line", () => {
    const pem = "-----BEGIN RSA PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY-----";
    expect(maskSecrets(`a ${pem} b`).value).toBe("a [REDACTED:private_key] b");
    expect(maskSecrets("-----BEGIN PRIVATE KEY-----\nabc").count).toBe(0);
  });

  // ReDoS regression: masking runs on agent input before a call is judged.
  it.each([
    ["repeated secret words", "KEY".repeat(350_000)],
    ["unterminated key headers", "-----BEGIN PRIVATE KEY-----".repeat(40_000)],
    ["one long word", "A".repeat(1_000_000)],
  ])("masks 1 MB of %s in linear time", (_name, input) => {
    const started = performance.now();
    maskSecrets({ body: input });
    expect(performance.now() - started).toBeLessThan(1_000);
  });
});
