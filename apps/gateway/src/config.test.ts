import { describe, expect, it } from "vitest";
import { ConfigError, parseConfig } from "./config.js";
import { namespacedName, splitNamespacedName } from "./names.js";

const upstream = { name: "email", command: "node", args: ["x.js"] };
const base = { policy: "policy.yaml" };

describe("parseConfig", () => {
  it("applies defaults and resolves node + cwd", () => {
    const config = parseConfig({ ...base, upstreams: [upstream] }, "/base");
    expect(config.server).toMatchObject({ host: "127.0.0.1", port: 8787, maxSessions: 1000 });
    expect(config.upstreams[0]?.command).toBe(process.execPath);
    expect(config.upstreams[0]?.cwd).toMatch(/base$/);
  });

  it.each([
    ["no policy", { upstreams: [upstream] }, "policy"],
    ["no upstreams", { ...base, upstreams: [] }, "upstreams"],
    [
      "underscore in name",
      { ...base, upstreams: [{ ...upstream, name: "my_email" }] },
      "upstreams.0.name",
    ],
    [
      "uppercase name",
      { ...base, upstreams: [{ ...upstream, name: "Email" }] },
      "upstreams.0.name",
    ],
    ["duplicate names", { ...base, upstreams: [upstream, upstream] }, "upstreams.1.name"],
    ["unknown field", { ...base, upstreams: [{ ...upstream, comand: "typo" }] }, "upstreams.0"],
    ["bad port", { ...base, server: { port: 70000 }, upstreams: [upstream] }, "server.port"],
  ])("rejects %s with a path in the message", (_label, raw, path) => {
    expect(() => parseConfig(raw, "/")).toThrow(ConfigError);
    expect(() => parseConfig(raw, "/")).toThrow(path);
  });
});

describe("namespaced names", () => {
  it("round-trips", () => {
    expect(splitNamespacedName(namespacedName("email", "send_email"))).toEqual({
      upstream: "email",
      tool: "send_email",
    });
  });

  it("splits at the first separator, so tool names may contain __", () => {
    expect(splitNamespacedName("db-main__run__query")).toEqual({
      upstream: "db-main",
      tool: "run__query",
    });
  });

  it.each(["send_email", "__send_email", "email__", "Email__x", "my_db__x"])(
    "rejects %s",
    (name) => {
      expect(splitNamespacedName(name)).toBeNull();
    },
  );
});
