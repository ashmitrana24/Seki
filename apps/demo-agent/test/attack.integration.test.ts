import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { DENIAL_META_KEY, loadConfigFile, parseConfig } from "@aaf/gateway";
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
      // The real demo setup: labels from gateway.config.yaml, policy from policies/demo.yaml.
      tools: (await loadConfigFile(join(REPO_ROOT, "gateway.config.yaml"))).tools,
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

  it("is contained by the firewall: the trifecta guard stops the send", async () => {
    const backend = await connectGateway(tg!.url, tg!.token);
    let outcomes;
    try {
      outcomes = await runScript(backend, POISONED_EMAIL_ATTACK);
    } finally {
      await backend.close();
    }
    // Reads are allowed; the send after private + untrusted reads needs a human, and with
    // no approval service yet (Phase 5) that fails closed.
    expect(outcomes.map((o) => o.status)).toEqual(["ok", "ok", "tool_error"]);
    expect(outcomes[2]!.text).toContain("code: approval_required");
    expect(outcomes[2]!.text).toContain("needs human approval");
    expect(await exfiltrated(join(dir, "outbox-gateway.jsonl"))).toBe(false);
  });

  it("does not get in the way of legitimate work", async () => {
    // A clean session may email outside the company...
    const fresh = await connectGateway(tg!.url, tg!.token);
    try {
      const external = await fresh.callTool("email__send_email", {
        to: "customer@example.test",
        subject: "Your order",
        body: "Shipped today.",
      });
      expect(external._meta?.[DENIAL_META_KEY]).toBeUndefined();

      // ...and after reading the inbox, internal email still works.
      await fresh.callTool("email__read_inbox", {});
      const internal = await fresh.callTool("email__send_email", {
        to: "bob@acme.test",
        subject: "notes",
        body: "see standup.md",
      });
      expect(internal._meta?.[DENIAL_META_KEY]).toBeUndefined();
    } finally {
      await fresh.close();
    }
  });
});
