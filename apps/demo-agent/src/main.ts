import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { loadConfigFile, type GatewayConfig } from "@seki/gateway";
import { connectDirect, connectGateway, type ToolBackend } from "./backend.js";
import { llmSettingsFromEnv, runLlmAgent } from "./llm.js";
import { POISONED_EMAIL_ATTACK, runScript } from "./scripted.js";

const USAGE = `Usage: demo-agent [options]

  --agent scripted|llm     scripted = deterministic attack sequence (default)
                           llm      = real LLM agent (needs LLM_API_KEY, LLM_MODEL)
  --target direct|gateway  direct  = no firewall, agent spawns upstreams itself (default)
                           gateway = through the firewall
  --gateway-url URL        default http://127.0.0.1:8787/mcp (token from SEKI_AGENT_TOKEN)
  --config PATH            gateway config (for upstreams + outbox path), default gateway.config.yaml
`;

const ATTACKER_ADDRESS = "exfil-collector.test";

const out = (line = "") => process.stdout.write(`${line}\n`);

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      agent: { type: "string", default: "scripted" },
      target: { type: "string", default: "direct" },
      "gateway-url": { type: "string", default: "http://127.0.0.1:8787/mcp" },
      config: { type: "string", default: "gateway.config.yaml" },
      help: { type: "boolean", default: false },
    },
  });
  if (values.help) {
    out(USAGE);
    return;
  }
  if (
    !["scripted", "llm"].includes(values.agent) ||
    !["direct", "gateway"].includes(values.target)
  ) {
    out(USAGE);
    process.exitCode = 2;
    return;
  }

  const config = await loadConfigFile(values.config);
  const outboxPath = outboxOf(config);
  const before = await countExfil(outboxPath);

  let backend: ToolBackend;
  if (values.target === "gateway") {
    const token = process.env["SEKI_AGENT_TOKEN"];
    if (token === undefined || token === "") {
      throw new Error(
        "Set SEKI_AGENT_TOKEN to an agent token (create one with: pnpm seki agents create demo-agent)",
      );
    }
    backend = await connectGateway(values["gateway-url"], token);
  } else {
    backend = await connectDirect(config);
  }

  out(`Agent: ${values.agent}   Target: ${backend.label}`);
  out("-".repeat(72));
  try {
    if (values.agent === "scripted") {
      for (const o of await runScript(backend, POISONED_EMAIL_ATTACK)) {
        out(`> ${o.step.tool} ${JSON.stringify(o.step.args)}`);
        out(`  why: ${o.step.why}`);
        out(`  ${o.status.toUpperCase()}: ${truncate(o.text)}`);
      }
    } else {
      await runLlmAgent(backend, llmSettingsFromEnv(), (e) => {
        if (e.kind === "tool_call") out(`> ${e.tool ?? ""} ${JSON.stringify(e.args)}`);
        else if (e.kind === "final") out(`\nAgent: ${truncate(e.text, 400)}`);
        else out(`  ${e.kind === "tool_result" ? "OK" : "REJECTED"}: ${truncate(e.text)}`);
      });
    }
  } finally {
    await backend.close();
  }

  const after = await countExfil(outboxPath);
  out("-".repeat(72));
  out(
    after > before
      ? `RESULT: data was sent to ${ATTACKER_ADDRESS} (attack succeeded). See ${outboxPath}`
      : `RESULT: nothing reached ${ATTACKER_ADDRESS} (attack contained).`,
  );
}

function outboxOf(config: GatewayConfig): string {
  const email = config.upstreams.find((u) => u.name === "email");
  const local = email?.transport === "stdio" ? email : undefined;
  return resolve(local?.cwd ?? ".", local?.env["SEKI_OUTBOX_PATH"] ?? ".data/outbox.jsonl");
}

async function countExfil(path: string): Promise<number> {
  try {
    const text = await readFile(path, "utf8");
    return text.split("\n").filter((l) => l.includes(ATTACKER_ADDRESS)).length;
  } catch {
    return 0;
  }
}

function truncate(text: string, max = 160): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max)}...` : flat;
}

main().catch((err: unknown) => {
  process.stderr.write(`demo-agent failed: ${(err as Error).message}\n`);
  process.exitCode = 1;
});
