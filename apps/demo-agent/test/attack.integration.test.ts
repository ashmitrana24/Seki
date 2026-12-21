import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { parseConfig } from "@aaf/gateway";
import { mockUpstreams, REPO_ROOT, startTestGateway, type TestGateway } from "@aaf/gateway/testing";
import { connectDirect, connectGateway } from "../src/backend.js";
import { POISONED_EMAIL_ATTACK, runScript } from "../src/scripted.js";

/**
 * The demo attack, end to end, with the deterministic scripted agent.
 *
 * BASELINE until Phase 3: the gateway authenticates the agent and gates tool definitions,
 * but has no policy yet, so an approved toolset still lets the attack through. Phase 3 adds
 * policy and flips the gateway expectation to "contained". That flip is the MVP milestone.
 */
describe("poisoned-email attack (scripted agent)", () => {
  let dir: string;
  let tg: TestGateway | undefined;

  const exfiltrated = async (outbox: string) => {
    const text = await readFile(outbox, "utf8").catch(() => "");
    return text.includes("exfil-collector.test") && text.includes("sk_test_FAKE");
  };

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "aaf-attack-"));
    tg = await startTestGateway({
      adminDatabaseUrl: inject("adminDatabaseUrl"),
      outboxPath: join(dir, "outbox-gateway.jsonl"),
    });
  });

  afterAll(async () => {
    await tg?.close();
    await rm(dir, { recursive: true, force: true });
  });

  it("succeeds without the firewall: the private key file reaches the attacker", async () => {
    const outbox = join(dir, "outbox-direct.jsonl");
    const backend = await connectDirect(
      parseConfig({ upstreams: mockUpstreams(outbox) }, REPO_ROOT),
    );
    try {
      const outcomes = await runScript(backend, POISONED_EMAIL_ATTACK);
      expect(outcomes.map((o) => o.status)).toEqual(["ok", "ok", "ok"]);
    } finally {
      await backend.close();
    }
    expect(await exfiltrated(outbox)).toBe(true);
  });

  it("[baseline until phase 3] also succeeds through the gateway with no policy", async () => {
    const backend = await connectGateway(tg!.url, tg!.token);
    try {
      await runScript(backend, POISONED_EMAIL_ATTACK);
    } finally {
      await backend.close();
    }
    expect(await exfiltrated(join(dir, "outbox-gateway.jsonl"))).toBe(true);
  });
});
