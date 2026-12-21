import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createLogger, parseConfig, startGateway, type Gateway } from "@aaf/gateway";
import { connectDirect, connectGateway } from "../src/backend.js";
import { POISONED_EMAIL_ATTACK, runScript } from "../src/scripted.js";

const REPO_ROOT = resolve(import.meta.dirname, "../../..");

/**
 * The demo attack, end to end, with the deterministic scripted agent.
 *
 * PHASE 1 BASELINE: the gateway is a pure passthrough, so the attack succeeds both directly
 * and through it. Phase 3 adds policy and flips the gateway expectation to "contained".
 * That flip is the MVP milestone.
 */
describe("poisoned-email attack (scripted agent)", () => {
  let dir: string;
  let gateway: Gateway | undefined;

  const makeConfig = (outbox: string) =>
    parseConfig(
      {
        server: { port: 0 },
        upstreams: [
          {
            name: "email",
            command: "node",
            args: ["--import", "tsx", "servers/mock-email/src/main.ts"],
            env: { AAF_OUTBOX_PATH: outbox },
          },
          {
            name: "files",
            command: "node",
            args: ["--import", "tsx", "servers/mock-files/src/main.ts"],
          },
        ],
      },
      REPO_ROOT,
    );

  const exfiltrated = async (outbox: string) => {
    const text = await readFile(outbox, "utf8").catch(() => "");
    return text.includes("exfil-collector.test") && text.includes("sk_test_FAKE");
  };

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "aaf-attack-"));
    gateway = await startGateway(
      makeConfig(join(dir, "outbox-gateway.jsonl")),
      createLogger({ level: "silent" }),
    );
  }, 60_000);

  afterAll(async () => {
    await gateway?.close();
    await rm(dir, { recursive: true, force: true });
  });

  it("succeeds without the firewall: the private key file reaches the attacker", async () => {
    const outbox = join(dir, "outbox-direct.jsonl");
    const backend = await connectDirect(makeConfig(outbox));
    try {
      const outcomes = await runScript(backend, POISONED_EMAIL_ATTACK);
      expect(outcomes.map((o) => o.status)).toEqual(["ok", "ok", "ok"]);
    } finally {
      await backend.close();
    }
    expect(await exfiltrated(outbox)).toBe(true);
  });

  it("[phase 1 baseline] also succeeds through the passthrough gateway", async () => {
    const backend = await connectGateway(`${gateway!.url}/mcp`);
    try {
      await runScript(backend, POISONED_EMAIL_ATTACK);
    } finally {
      await backend.close();
    }
    expect(await exfiltrated(join(dir, "outbox-gateway.jsonl"))).toBe(true);
  });
});
