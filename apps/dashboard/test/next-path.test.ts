import { describe, expect, it } from "vitest";
import { nextPath } from "../lib/next-path.js";

const next = (value: string) => nextPath(`?next=${encodeURIComponent(value)}`);

describe("nextPath", () => {
  it("returns to a page of the dashboard", () => {
    expect(next("/approvals/0b1c")).toBe("/approvals/0b1c");
    expect(next("/tools?status=pending")).toBe("/tools?status=pending");
    expect(nextPath("")).toBe("/");
  });

  it.each([
    "https://evil.example/",
    "//evil.example",
    "/\\evil.example",
    "/.//evil.example",
    "/\t/evil.example",
    "javascript:alert(1)",
    "approvals",
    "/login?next=/login",
    "/api/logout",
  ])("does not follow %j", (value) => {
    expect(next(value)).toBe("/");
  });
});
