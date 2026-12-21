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
});
