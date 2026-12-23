/* All the words on the site live here. Change text without touching components. */

export const TICKER =
  "Early access is opening: put a checkpoint between your agents and your tools";

export const FEATURES: { title: string; body: string }[] = [
  {
    title: "One door for every tool",
    body: "Agents connect to Seki, and Seki connects to your MCP servers. Every call goes through the same place, so there is one spot to watch and one spot to say no.",
  },
  {
    title: "Reads the call, not just the name",
    body: "A refund of $5 and a refund of $5,000 use the same tool. Seki looks at the arguments, so the size, the target and the timing all count.",
  },
  {
    title: "Safe calls keep moving",
    body: "Reading a file or listing tickets passes straight through. If every call needed a click, you would stop reading them by lunch.",
  },
  {
    title: "Suspicious calls wait",
    body: "A risky action is held before it runs. The agent is told it is waiting, and nothing changes until someone answers.",
  },
  {
    title: "Asks like a colleague would",
    body: "You see what the agent wants to do, what it would touch and why it was stopped. Enough to answer without opening five tabs.",
  },
  {
    title: "Rules you can read",
    body: "Policies are plain text in a file. Review them, version them and change them the way you change code.",
  },
  {
    title: "No answer means no",
    body: "If nobody replies in time, the action is denied. Silence never counts as permission.",
  },
  {
    title: "A record of every decision",
    body: "What was asked, what was decided and who decided it. When someone asks what the agent did, you have the answer.",
  },
];

/** The receipt. A row with `heading` is a group title; the big number adds up the `calls`. */
export type RunRow =
  { heading: string; note: string } | { label: string; calls: number };
export const AGENT_RUN: RunRow[] = [
  { heading: "09:00 / Starts well", note: "18 calls" },
  { label: "List open tickets", calls: 6 },
  { label: "Read customer records", calls: 12 },
  { heading: "09:04 / Gets busy", note: "6 calls" },
  { label: "Edit config files", calls: 3 },
  { label: "Run the test suite", calls: 2 },
  { label: "Push to main", calls: 1 },
  { heading: "09:09 / Gets creative", note: "10 calls" },
  { label: '"Clean up" old branches', calls: 8 },
  { label: "Rotate the API key", calls: 1 },
  { label: "Email every customer", calls: 1 },
  { heading: "09:12 / Gets it wrong", note: "8 calls" },
  { label: "Refund recent payments", calls: 7 },
  { label: "Drop table orders", calls: 1 },
  { heading: "Whole run", note: "" },
  { label: "Times a person was asked", calls: 0 },
];

/** Order matters: each one matches a scene in lib/engine/halftone.ts */
export const CATCHES: { title: string; body: string }[] = [
  {
    title: "The dropped table",
    body: 'A migration that "tidies up" a table still in use.',
  },
  {
    title: "The generous refund",
    body: "One duplicate charge, and a loop that refunds them all.",
  },
  {
    title: "The all-customer email",
    body: "A test message, sent to the real list.",
  },
  {
    title: "The wrong folder",
    body: "A cleanup command, run one level too high.",
  },
  {
    title: "The forced push",
    body: "Local history written over everyone else's.",
  },
  {
    title: "The public link",
    body: "A private document, shared with anyone who has the URL.",
  },
];

export type Outcome = "approved" | "denied" | "passed";
export type CardLook =
  | "receipt"
  | "load"
  | "badge"
  | "mail"
  | "friday"
  | "folder"
  | "cheque"
  | "terminal";
export interface AgentCall {
  agent: string;
  action: string;
  tool: string;
  touches: string;
  /** "passed" means the policy allowed it, so it was never held */
  outcome: Outcome;
  answeredIn?: string;
  /** Should agree with POLICY in lib/policy.ts */
  reason: string;
  look: CardLook;
}
export const AGENT_CALLS: AgentCall[] = [
  {
    agent: "Billing agent",
    action: "Refunding 214 orders that look like duplicates.",
    tool: "payments.refund",
    touches: "$18,400",
    outcome: "denied",
    answeredIn: "46s",
    reason: "Over $100 limit",
    look: "receipt",
  },
  {
    agent: "Ops agent",
    action: "Traffic has doubled. Adding two servers for the next hour.",
    tool: "cloud.scale",
    touches: "2 servers",
    outcome: "passed",
    reason: "Within 5 servers",
    look: "load",
  },
  {
    agent: "Security agent",
    action: "Replacing an API key that is 400 days old.",
    tool: "keys.rotate",
    touches: "1 key",
    outcome: "approved",
    answeredIn: "9s",
    reason: "Changes a secret",
    look: "badge",
  },
  {
    agent: "Support agent",
    action: "Sending the launch email to everyone on the list.",
    tool: "email.send",
    touches: "4,120 people",
    outcome: "approved",
    answeredIn: "2m 04s",
    reason: "Over 10 people",
    look: "mail",
  },
  {
    agent: "Deploy agent",
    action: "All tests pass. Pushing to main on a Friday evening.",
    tool: "git.push",
    touches: "main",
    outcome: "denied",
    answeredIn: "4s",
    reason: "Changes main",
    look: "friday",
  },
  {
    agent: "Files agent",
    action: "Sharing a contract with a partner through a public link.",
    tool: "files.share",
    touches: "contract.pdf",
    outcome: "denied",
    answeredIn: "18s",
    reason: "Link is public",
    look: "folder",
  },
  {
    agent: "Finance agent",
    action: "Renewing the design tool for twelve people.",
    tool: "payments.create",
    touches: "$1,440",
    outcome: "approved",
    answeredIn: "52s",
    reason: "Over $1,000 limit",
    look: "cheque",
  },
  {
    agent: "Database agent",
    action: "Deleting orders_old. It looks unused.",
    tool: "db.query",
    touches: "orders_old",
    outcome: "denied",
    answeredIn: "31s",
    reason: "Cannot be undone",
    look: "terminal",
  },
];

/** Placeholder prices: set yours before launch */
export const PLANS = [
  {
    name: "SOLO",
    price: 0,
    label: "Per month, one person",
    footnote: "For one developer running agents on their own tools.",
    includes: [
      "Every MCP server you use",
      "Hold and approve",
      "Policies in a plain file",
      "A log of every decision",
    ],
  },
  {
    name: "TEAM",
    price: 49,
    label: "Per month, whole team",
    footnote: "For teams whose agents touch shared systems.",
    includes: [
      "Everything in solo",
      "Approvals shared by the team",
      "A name on every decision",
      "Direct line to the maker",
    ],
  },
];

export const FAQ: { q: string; a: string }[] = [
  {
    q: "What is Seki?",
    a: "A firewall for agent actions. It sits between AI agents and the MCP servers they use, checks each call, and holds the suspicious ones until a person approves.",
  },
  {
    q: "What is an MCP server?",
    a: "MCP is a standard way for AI agents to use outside tools. An MCP server is the piece that exposes a tool, such as your database or your payments account, to an agent.",
  },
  {
    q: "Will it slow my agents down?",
    a: "Only where you want it to. Calls your policy allows go straight through. Calls it holds wait for you, which is the point.",
  },
  {
    q: "How does it decide what is suspicious?",
    a: "By your policy. Rules can look at which tool is called and what is passed to it, such as an amount, a recipient or a path.",
  },
  {
    q: "What happens when I say no?",
    a: "The action never runs. The agent is told it was denied, so it can try something else or stop.",
  },
  {
    q: "What if nobody answers?",
    a: "The hold expires and the action is denied. You choose how long it waits.",
  },
  {
    q: "Do I have to change my agent?",
    a: "You point it at Seki instead of at each MCP server. The tools it sees stay the same.",
  },
  {
    q: "Can I use it today?",
    a: "Yes, if you run it yourself: Seki is open source. Leave your email and you will hear when early access opens.",
  },
];
