import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { CapabilityLabel } from "@seki/shared";
import { evaluate, loadPolicy } from "@seki/policy";
import { loadConfigFile } from "../src/config.js";
import { REPO_ROOT } from "../src/testing.js";

const CONFIG = join(REPO_ROOT, "deploy/config/gateway.config.yaml");

/** The starter files a new user copies (docs/getting-started.md). */
describe("deploy starter files", () => {
  it("the config loads and labels only tools of its upstreams", async () => {
    const config = await loadConfigFile(CONFIG);
    expect(config.registry.trustOnFirstUse).toBe(false);
    const upstreams = config.upstreams.map((u) => u.name);
    for (const tool of Object.keys(config.tools)) {
      expect(upstreams).toContain(tool.split("__")[0]);
    }
  });

  it("the policy starts in dry_run and does what its comments say", async () => {
    const policy = loadPolicy(await readFile((await loadConfigFile(CONFIG)).policy, "utf8"));
    expect(policy.mode).toBe("dry_run");
    const effect = (labels: CapabilityLabel[], agentState = {}, agent = "my-agent") =>
      evaluate(policy, { agent, tool: "learn__x", labels, args: {}, session: {}, agentState })
        .effect;
    const tainted = { private_data_seen: true, untrusted_content_seen: true };
    expect(effect(["ingests_untrusted"])).toBe("allow");
    expect(effect(["sends_external"])).toBe("allow");
    expect(effect(["sends_external"], tainted)).toBe("require_approval");
    expect(effect(["destructive"])).toBe("require_approval");
    expect(effect(["spends_money"])).toBe("require_approval");
    expect(effect(["reads_private"], { calls_last_minute: 61 })).toBe("deny");
    expect(effect(["reads_private"], {}, "stranger")).toBe("deny");
  });
});
