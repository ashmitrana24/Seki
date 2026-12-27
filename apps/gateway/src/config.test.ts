import { describe, expect, it } from "vitest";
import { ConfigError, parseConfig } from "./config.js";
import { namespacedName, splitNamespacedName } from "./names.js";

const upstream = { name: "email", command: "node", args: ["x.js"] };
const base = { policy: "policy.yaml" };

describe("parseConfig", () => {
  it("applies defaults and resolves node + cwd", () => {
    const config = parseConfig({ ...base, upstreams: [upstream] }, "/base");
    expect(config.server).toMatchObject({ host: "127.0.0.1", port: 8787, maxSessions: 1000 });
    expect(config.upstreams[0]).toMatchObject({
      transport: "stdio",
      command: process.execPath,
      cwd: expect.stringMatching(/base$/) as string,
    });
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

describe("http upstreams", () => {
  const remote = { name: "crm", transport: "http", url: "https://mcp.example.com/mcp" };
  const parse = (upstream: object, env: Record<string, string> = {}) =>
    parseConfig({ ...base, upstreams: [{ ...remote, ...upstream }] }, "/base", env).upstreams[0];

  it("fills header variables from the environment", () => {
    const u = parse({ headers: { Authorization: "Bearer ${CRM_TOKEN}" } }, { CRM_TOKEN: "abc" });
    expect(u).toMatchObject({ transport: "http", headers: { Authorization: "Bearer abc" } });
  });

  it.each([{}, { CRM_TOKEN: "" }])("refuses a missing or empty variable (%o)", (env) => {
    expect(() => parse({ headers: { Authorization: "Bearer ${CRM_TOKEN}" } }, env)).toThrow(
      /header 'Authorization': environment variable 'CRM_TOKEN' is not set/,
    );
  });

  it("does not repeat an invalid header value in the error", () => {
    let message = "";
    try {
      parse({ headers: { "X-Key": "${KEY}" } }, { KEY: "s3cret\nvalue" });
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toMatch(/header 'X-Key'/);
    expect(message).not.toContain("s3cret");
  });

  it.each(["http://localhost:9000/mcp", "http://127.0.0.1:9000/mcp", "http://[::1]:9000/mcp"])(
    "allows plain http to loopback: %s",
    (url) => {
      expect(parse({ url })).toMatchObject({ url });
    },
  );

  it("allows plain http elsewhere only when asked", () => {
    const url = "http://crm.internal/mcp";
    expect(() => parse({ url })).toThrow(/upstreams\.0\.url: must be https/);
    expect(parse({ url, allowInsecureHttp: true })).toMatchObject({ url });
  });

  it.each([
    ["a lookalike of loopback", { url: "http://127.0.0.1.evil.example/mcp" }, "must be https"],
    ["credentials in the URL", { url: "https://u:p@mcp.example.com/" }, "credentials"],
    ["another scheme", { url: "file:///etc/passwd" }, "must be an http(s) URL"],
    ["a reserved header", { headers: { "Mcp-Session-Id": "x" } }, "headers.Mcp-Session-Id"],
    ["stdio fields", { command: "node" }, "upstreams.0"],
    ["an unknown transport", { transport: "sse" }, "upstreams.0.transport"],
  ])("rejects %s", (_label, upstream, message) => {
    expect(() => parse(upstream)).toThrow(message);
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

describe("notifications", () => {
  const parse = (slackWebhookUrl: string, dashboardUrl = "https://seki.example.com", env = {}) =>
    parseConfig(
      { ...base, upstreams: [upstream], notifications: { slackWebhookUrl, dashboardUrl } },
      "/",
      env,
    ).notifications;

  it("reads the webhook address from the environment", () => {
    const url = "https://hooks.slack.com/services/T/B/x";
    expect(parse("${HOOK}", undefined, { HOOK: url })?.slackWebhookUrl).toBe(url);
    expect(() => parse("${HOOK}")).toThrow(/environment variable 'HOOK' is not set/);
  });

  it("needs https, and never repeats the address in the error", () => {
    const attempt = () => parse("http://hooks.slack.com/services/secret");
    expect(attempt).toThrow(/notifications\.slackWebhookUrl: must be an https URL/);
    expect(attempt).not.toThrow(/secret/);
    expect(() => parse("not a url")).toThrow(ConfigError);
  });

  it("needs a dashboard origin without a path", () => {
    expect(() => parse("https://x.test/a", "https://seki.example.com/path")).toThrow(
      /dashboardUrl/,
    );
  });
});
