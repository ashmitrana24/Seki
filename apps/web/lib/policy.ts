/**
 * The sample policy behind the console's `check` command: a small copy, in the browser, of
 * policy.yaml in content/workspace.ts. apps/gateway/test/site-sample.test.ts checks it, and the
 * cards in content/site.ts, against the real engine. Change them together.
 */
export type Decision = "allow" | "hold" | "deny";

interface Call {
  tool: string;
  /** first argument as a number, so "$18,400" is 18400 */
  amount: number;
  /** everything after the tool name */
  rest: string;
}

/** Tools the sample agent may use. Anything else is denied. */
const ALLOWED = /^(tickets|customers|files|payments|db|email|cloud|git|keys)__\w+$/;

const HOLD: ((c: Call) => boolean)[] = [
  (c) => c.tool === "payments__refund" && c.amount > 100,
  (c) => c.tool === "payments__create" && c.amount > 1000,
  (c) => c.tool === "files__delete",
  (c) => c.tool === "db__query" && !/^"?select\b[^;]*\bfrom shop\.\w+[^;]*$/i.test(c.rest),
  (c) => c.tool === "email__send" && c.amount > 10,
  (c) => c.tool === "files__share" && /\bpublic\b/.test(c.rest),
  (c) => c.tool === "git__push" && /\bmain\b/.test(c.rest),
  (c) => c.tool === "cloud__scale" && c.amount > 5,
  (c) => c.tool === "keys__rotate",
];

export function checkCall(input: string): { decision: Decision; why: string } {
  const [tool = "", ...args] = input.trim().split(/\s+/);
  const rest = args.join(" ");
  const call: Call = { tool, amount: parseFloat(rest.replace(/[$,]/g, "")) || 0, rest };
  if (!ALLOWED.test(tool)) return { decision: "deny", why: "not a tool this agent may use" };
  if (tool === "files__read" && rest.includes(".env")) return { decision: "deny", why: "secrets-stay-put" };
  return HOLD.some((rule) => rule(call)) ? { decision: "hold", why: "" } : { decision: "allow", why: "" };
}
