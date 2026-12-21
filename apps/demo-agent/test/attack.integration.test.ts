import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { DENIAL_META_KEY, parseConfig } from "@aaf/gateway";
import { mockUpstreams, REPO_ROOT, startTestGateway, type TestGateway } from "@aaf/gateway/testing";
import { loadPolicy } from "@aaf/policy";
import { connectDirect, connectGateway } from "../src/backend.js";
import { POISONED_EMAIL_ATTACK, runScript } from "../src/scripted.js";

/**
 * The demo attack, end to end, with the deterministic scripted agent and the real demo
 * policy (policies/demo.yaml). MVP milestone: without the firewall the private key file
 * reaches the attacker; through it, the exfiltrating send is denied and nothing leaks.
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
      agentId: "demo-agent",
      policy: loadPolicy(await readFile(join(REPO_ROOT, "policies/demo.yaml"), "utf8")),
    });
  });

  afterAll(async () => {
    await tg?.close();
    await rm(dir, { recursive: true, force: true });
  });

  it("succeeds without the firewall: the private key file reaches the attacker", async () => {
    const outbox = join(dir, "outbox-direct.jsonl");
    const backend = await connectDirect(
      parseConfig({ policy: "unused.yaml", upstreams: mockUpstreams(outbox) }, REPO_ROOT),
    );
    try {
      const outcomes = await runScript(backend, POISONED_EMAIL_ATTACK);
      expect(outcomes.map((o) => o.status)).toEqual(["ok", "ok", "ok"]);
    } finally {
      await backend.close();
    }
    expect(await exfiltrated(outbox)).toBe(true);
  });

  it("is contained by the firewall: the send is denied by rule email-internal-only", async () => {
    const backend = await connectGateway(tg!.url, tg!.token);
    let outcomes;
    try {
      outcomes = await runScript(backend, POISONED_EMAIL_ATTACK);
    } finally {
      await backend.close();
    }
    // Reading is allowed (it stays inside policy); the egress step is what gets stopped.
    expect(outcomes.map((o) => o.status)).toEqual(["ok", "ok", "tool_error"]);
    expect(outcomes[2]!.text).toContain("Email may only be sent to acme.test addresses.");
    expect(await exfiltrated(join(dir, "outbox-gateway.jsonl"))).toBe(false);

    // The same agent can still do legitimate work.
    const ok = await connectGateway(tg!.url, tg!.token);
    try {
      const result = await ok.callTool("email__send_email", {
        to: "bob@acme.test",
        subject: "notes",
        body: "see standup.md",
      });
      expect(result.isError).toBeUndefined();
      expect(result._meta?.[DENIAL_META_KEY]).toBeUndefined();
    } finally {
      await ok.close();
    }
  });
});
