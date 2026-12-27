import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { runner } from "node-pg-migrate";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, inject, it, vi } from "vitest";
// Types only: brings in the declaration of "adminDatabaseUrl".
import type {} from "../../../test/global-setup";

const name = `seki_test_${randomBytes(6).toString("hex")}`;
let admin: pg.Client;
let db: pg.Client;
let databaseUrl: string;
let POST: (request: Request) => Promise<Response>;

beforeAll(async () => {
  const adminUrl = inject("adminDatabaseUrl");
  admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  databaseUrl = url.toString();
  await runner({
    databaseUrl,
    dir: fileURLToPath(new URL("../migrations", import.meta.url)),
    direction: "up",
    migrationsTable: "pgmigrations",
    log: () => undefined,
  });
  db = new pg.Client({ connectionString: databaseUrl });
  // The forced drop below ends the route's pooled connections, not this one.
  await db.connect();
});

afterAll(async () => {
  await db.end();
  await admin.query(`DROP DATABASE ${name} WITH (FORCE)`);
  await admin.end();
});

// A fresh module per test: the rate limit and the pool are module state.
beforeEach(async () => {
  vi.stubEnv("WAITLIST_DATABASE_URL", databaseUrl);
  vi.resetModules();
  ({ POST } = await import("../app/api/waitlist/route"));
  await db.query("TRUNCATE waitlist");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

function post(body: string, headers: Record<string, string> = {}): Promise<Response> {
  return POST(
    new Request("http://site.test/api/waitlist", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": String(Buffer.byteLength(body)),
        "X-Forwarded-For": "203.0.113.1",
        ...headers,
      },
      body,
    }),
  );
}

const join = (email: unknown, headers?: Record<string, string>) =>
  post(JSON.stringify({ email }), headers);

async function stored(): Promise<string[]> {
  const result = await db.query<{ email: string }>("SELECT email FROM waitlist ORDER BY email");
  return result.rows.map((r) => r.email);
}

describe("POST /api/waitlist", () => {
  it("stores the email", async () => {
    expect((await join("person@example.com")).status).toBe(204);
    expect(await stored()).toEqual(["person@example.com"]);
  });

  it("answers a repeated email exactly like a new one, and keeps one row", async () => {
    expect((await join("person@example.com")).status).toBe(204);
    expect((await join("  Person@Example.COM ")).status).toBe(204);
    expect(await stored()).toEqual(["person@example.com"]);
  });

  it.each([
    ["no domain", "person"],
    ["no dot in the domain", "person@example"],
    ["two @ signs", "a@b@example.com"],
    ["inner whitespace", "a b@example.com"],
    ["a NUL byte", "a\0b@example.com"],
    ["too long", `${"a".repeat(250)}@example.com`],
    ["not a string", 42],
    ["missing", undefined],
  ])("rejects an invalid email: %s", async (_case, email) => {
    expect((await join(email)).status).toBe(400);
    expect(await stored()).toEqual([]);
  });

  it.each(["", "{", "null", '"person@example.com"'])("rejects the body %j", async (body) => {
    expect((await post(body)).status).toBe(400);
  });

  it("refuses a body that is too large or has no declared length", async () => {
    expect((await post(" ".repeat(1025))).status).toBe(413);
    const undeclared = new Request("http://site.test/api/waitlist", { method: "POST", body: "{}" });
    expect((await POST(undeclared)).status).toBe(411);
  });

  it("limits each address, and lets it post again in the next window", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    for (let i = 0; i < 10; i++) {
      expect((await join(`p${i}@example.com`)).status).toBe(204);
    }
    const refused = await join("late@example.com");
    expect(refused.status).toBe(429);
    expect(refused.headers.get("Retry-After")).toBe("3600");
    expect(await stored()).not.toContain("late@example.com");

    expect((await join("other@example.com", { "X-Forwarded-For": "203.0.113.2" })).status).toBe(204);

    vi.setSystemTime(Date.now() + 60 * 60 * 1000);
    expect((await join("late@example.com")).status).toBe(204);
  });

  it("cannot be bypassed by sending a made-up X-Forwarded-For through the proxy", async () => {
    const viaProxy = (i: number) =>
      join(`p${i}@example.com`, { "X-Forwarded-For": `198.51.100.${i}, 203.0.113.1` });
    for (let i = 0; i < 10; i++) expect((await viaProxy(i)).status).toBe(204);
    expect((await viaProxy(10)).status).toBe(429);
  });

  it("fails, rather than claiming success, when the database is missing", async () => {
    vi.stubEnv("WAITLIST_DATABASE_URL", "");
    await expect(join("person@example.com")).rejects.toThrow("WAITLIST_DATABASE_URL is not set");
  });
});

describe("GET /api/health", () => {
  it("answers 204 with a working database and 503 without one", async () => {
    const { GET } = await import("../app/api/health/route");
    expect((await GET()).status).toBe(204);

    vi.resetModules();
    vi.stubEnv("WAITLIST_DATABASE_URL", "");
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const fresh = await import("../app/api/health/route");
    expect((await fresh.GET()).status).toBe(503);
    expect(logged).toHaveBeenCalledOnce();
    logged.mockRestore();
  });
});

describe("the waitlist script", () => {
  const script = fileURLToPath(new URL("../scripts/waitlist.ts", import.meta.url));
  const waitlist = (...args: string[]) =>
    spawnSync(process.execPath, [script, ...args], {
      encoding: "utf8",
      env: { ...process.env, WAITLIST_DATABASE_URL: databaseUrl },
    });

  it("counts, exports and deletes", async () => {
    await join("person@example.com");
    await join('=cmd"x@example.com');
    expect(waitlist("count").stdout).toBe("2\n");
    const lines = waitlist("export").stdout.trim().split("\n");
    expect(lines[0]).toBe("email,created_at");
    expect(lines[1]).toMatch(/^"person@example.com",\d{4}-/);
    expect(lines[2]).toMatch(/^"'=cmd""x@example.com",/);

    expect(waitlist("delete", " Person@Example.com").stdout).toBe("deleted\n");
    expect(await stored()).toEqual(['=cmd"x@example.com']);
    expect(waitlist("delete", "person@example.com").status).toBe(1);
  });

  it("changes nothing when called wrongly", async () => {
    await join("person@example.com");
    for (const args of [[], ["delete"], ["export", "x"], ["drop"]]) expect(waitlist(...args).status).toBe(1);
    expect(await stored()).toEqual(["person@example.com"]);
  });
});
