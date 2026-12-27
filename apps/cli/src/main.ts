import { readFile } from "node:fs/promises";
import { userInfo } from "node:os";
import { Command } from "commander";
import { loadPolicy } from "@seki/policy";
import { createPool, createStore, migrate, type Store } from "@seki/store";
import {
  agentsCreate,
  approvalsDecide,
  approvalsList,
  approvalsShow,
  agentsList,
  agentsRevoke,
  agentsRevokeToken,
  agentsToken,
  agentsTokens,
  auditExport,
  auditVerify,
  CliError,
  operatorsCreate,
  operatorsList,
  operatorsRevoke,
  replay,
  sessionsList,
  sessionsRevoke,
  toolsDecide,
  toolsRevoke,
  toolsList,
  toolsShow,
  type Io,
} from "./commands.js";

const io: Io = { out: (line = "") => process.stdout.write(`${line}\n`) };

function databaseUrl(): string {
  const url = process.env["DATABASE_URL"];
  if (url === undefined || url === "")
    throw new CliError("DATABASE_URL is not set (see .env.example)");
  return url;
}

/** Run a command with a store, always closing the pool. */
async function withStore(fn: (store: Store) => Promise<void>): Promise<void> {
  const pool = createPool(databaseUrl());
  try {
    await fn(createStore(pool));
  } finally {
    await pool.end();
  }
}

/** Who made a decision, for the record. */
function operator(): string {
  return process.env["SEKI_OPERATOR"] ?? userInfo().username;
}

const program = new Command().name("seki").description("Seki admin CLI").showHelpAfterError();

program
  .command("migrate")
  .description("apply pending database migrations")
  .action(async () => {
    await migrate(databaseUrl(), (msg) => {
      io.out(msg);
    });
    io.out("Migrations up to date.");
  });

const agents = program.command("agents").description("manage agent identities");
agents
  .command("create <id>")
  .description("create an agent and print its first bearer token")
  .option("--name <name>", "display name")
  .action((id: string, opts: { name?: string }) =>
    withStore((s) => agentsCreate(s, io, id, opts.name, operator())),
  );
agents
  .command("token <id>")
  .description("issue an additional token (for rotation)")
  .action((id: string) => withStore((s) => agentsToken(s, io, id, operator())));
agents
  .command("tokens <id>")
  .description("list an agent's tokens by prefix, with their state")
  .action((id: string) => withStore((s) => agentsTokens(s, io, id)));
agents
  .command("revoke-token <id> <prefix>")
  .description("revoke one token, named by the prefix `agents tokens` shows")
  .action((id: string, prefix: string) =>
    withStore((s) => agentsRevokeToken(s, io, id, prefix, operator())),
  );
agents
  .command("list")
  .description("list agents")
  .action(() => withStore((s) => agentsList(s, io)));
agents
  .command("revoke <id>")
  .description("revoke an agent and all its tokens")
  .action((id: string) => withStore((s) => agentsRevoke(s, io, id, operator())));

const operators = program.command("operators").description("manage dashboard operators");
operators
  .command("create <id>")
  .description("create an operator and print its sign-in token")
  .option("--name <name>", "display name")
  .action((id: string, opts: { name?: string }) =>
    withStore((s) => operatorsCreate(s, io, id, opts.name, operator())),
  );
operators
  .command("list")
  .description("list operators")
  .action(() => withStore((s) => operatorsList(s, io)));
operators
  .command("revoke <id>")
  .description("revoke an operator, its token and its dashboard sessions")
  .action((id: string) => withStore((s) => operatorsRevoke(s, io, id, operator())));

const tools = program.command("tools").description("review upstream tool definitions (pinning)");
tools
  .command("list")
  .description("list recorded tool definitions")
  .option("--status <status>", "pending | approved | rejected")
  .action((opts: { status?: string }) => withStore((s) => toolsList(s, io, opts.status)));
tools
  .command("show <name>")
  .description("show every recorded definition of a tool")
  .action((name: string) => withStore((s) => toolsShow(s, io, name)));
for (const [verb, decision] of [
  ["approve", "approved"],
  ["reject", "rejected"],
] as const) {
  tools
    .command(`${verb} <name>`)
    .description(`${verb} the pending definition of a tool`)
    .option("--hash <prefix>", "definition hash prefix, required if several are pending")
    .action((name: string, opts: { hash?: string }) =>
      withStore((s) => toolsDecide(s, io, decision, name, opts.hash, operator())),
    );
}

tools
  .command("revoke <name>")
  .description("withdraw approval from a tool; its calls are denied until a re-review")
  .action((name: string) => withStore((s) => toolsRevoke(s, io, name, operator())));

const approvals = program.command("approvals").description("decide calls held for a human");
approvals
  .command("list")
  .description("list approval requests (pending by default)")
  .option("--status <status>", "pending | approved | denied | expired | consumed", "pending")
  .action((opts: { status: string }) => withStore((s) => approvalsList(s, io, opts.status)));
approvals
  .command("show <id>")
  .description("show the exact call, the rule and the session state")
  .action((id: string) => withStore((s) => approvalsShow(s, io, id)));
approvals
  .command("approve <id>")
  .description("let the call run, once")
  .option("--note <text>", "why")
  .action((id: string, opts: { note?: string }) =>
    withStore((s) => approvalsDecide(s, io, "approved", id, operator(), opts.note)),
  );
approvals
  .command("deny <id>")
  .description("refuse the call")
  .option("--note <text>", "why")
  .action((id: string, opts: { note?: string }) =>
    withStore((s) => approvalsDecide(s, io, "denied", id, operator(), opts.note)),
  );

const sessions = program.command("sessions").description("list sessions; kill switch");
sessions
  .command("list")
  .description("list recent sessions")
  .option("--agent <id>", "only this agent's sessions")
  .action((opts: { agent?: string }) => withStore((s) => sessionsList(s, io, opts.agent)));
sessions
  .command("revoke <id>")
  .description("cut a session off on its next request and expire its approvals")
  .action((id: string) => withStore((s) => sessionsRevoke(s, io, id, operator())));

const audit = program.command("audit").description("the tamper-evident audit log");
audit
  .command("verify")
  .description("check the hash chain and print its head hash")
  .action(() => withStore((s) => auditVerify(s, io)));
audit
  .command("export")
  .description("write events as JSON Lines to stdout")
  .option("--session <id>", "only this session's events")
  .action((opts: { session?: string }) => withStore((s) => auditExport(s, io, opts.session)));

program
  .command("notify")
  .description("alerts for held calls")
  .command("test")
  .description("send a test message to the Slack webhook in the gateway config")
  .action(async () => {
    // Loaded here so that other commands do not pay for loading the gateway.
    const { loadConfigFile, postToSlack } = await import("@seki/gateway");
    const { notifications } = await loadConfigFile(
      process.env["SEKI_CONFIG"] ?? "gateway.config.yaml",
    );
    if (notifications === undefined) {
      throw new CliError("the gateway config has no `notifications` section");
    }
    await postToSlack(notifications, {
      text: `Test message from Seki. Alerts for held calls will arrive here and link to <${notifications.dashboardUrl}/approvals|the dashboard>.`,
    });
    io.out("Sent. Check the Slack channel.");
  });

program
  .command("replay")
  .description("re-decide a recorded session's calls under another policy")
  .requiredOption("--session <id>", "session to replay")
  .requiredOption("--policy <file>", "policy YAML to replay against")
  .action(async (opts: { session: string; policy: string }) => {
    const policy = loadPolicy(await readFile(opts.policy, "utf8"));
    await withStore((s) => replay(s, io, opts.session, policy));
  });

program.parseAsync().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(`seki: ${message}\n`);
  process.exitCode = 1;
});
