/**
 * The sample policy behind the console's `check` command.
 * It mirrors policy.yaml in content/workspace.ts and the cards in content/site.ts: change all three together.
 * To use the real engine instead, replace `checkCall` with a request to your backend.
 */
export type Decision = "allow" | "hold" | "deny";

interface Call {
  tool: string;
  /** first argument as a number, so "$18,400" is 18400 */
  amount: number;
  /** the whole call in capitals */
  text: string;
}

const HOLD: ((c: Call) => boolean)[] = [
  (c) => c.tool === "payments.refund" && c.amount > 100,
  (c) => c.tool === "payments.create" && c.amount > 1000,
  (c) => c.tool.endsWith(".delete"),
  (c) => c.tool === "db.query" && /DROP|TRUNCATE/.test(c.text),
  (c) => c.tool === "email.send" && c.amount > 10,
  (c) => c.tool === "files.share" && c.text.includes("PUBLIC"),
  (c) => c.tool === "git.push" && /\bMAIN\b/.test(c.text),
  (c) => c.tool === "cloud.scale" && c.amount > 5,
  (c) => c.tool === "keys.rotate",
];

export function checkCall(input: string): Decision {
  const [tool = "", arg = "0"] = input.split(/\s+/);
  const call: Call = { tool, amount: parseFloat(arg.replace(/[$,]/g, "")) || 0, text: input.toUpperCase() };
  if (tool === "files.read" && call.text.includes(".ENV")) return "deny";
  return HOLD.some((rule) => rule(call)) ? "hold" : "allow";
}
