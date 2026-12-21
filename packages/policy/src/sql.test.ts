import { describe, expect, it } from "vitest";
import { compilePolicy } from "./compile.js";
import { evaluate } from "./evaluate.js";

const policy = compilePolicy({
  version: 1,
  rules: [
    {
      id: "analytics-select",
      effect: "allow",
      match: { tool: "db__query" },
      when: { "args.sql": { sql: { select_only: true, schemas: ["analytics"] } } },
    },
  ],
});
const allowed = (sql: unknown) =>
  evaluate(policy, {
    agent: "a",
    tool: "db__query",
    labels: [],
    args: { sql },
    session: {},
    agentState: {},
  }).effect === "allow";

describe("sql: select_only on allowed schemas (proof required)", () => {
  it.each([
    "SELECT * FROM analytics.orders",
    "select status, count(*) from analytics.orders group by status",
    "SELECT o.id FROM analytics.orders o JOIN analytics.customers c ON c.id = o.customer_id",
    'SELECT * FROM "analytics"."orders"',
    "SELECT * FROM ANALYTICS.orders",
  ])("allows %s", (sql) => {
    expect(allowed(sql)).toBe(true);
  });

  it.each([
    ["another schema", "SELECT * FROM hr.salaries"],
    ["a join into another schema", "SELECT * FROM analytics.orders JOIN hr.salaries ON 1 = 1"],
    ["a subquery", "SELECT * FROM analytics.orders WHERE id IN (SELECT id FROM hr.salaries)"],
    ["a scalar subquery", "SELECT (SELECT max(salary) FROM hr.salaries) FROM analytics.orders"],
    ["a union", "SELECT id FROM analytics.orders UNION SELECT salary FROM hr.salaries"],
    ["a CTE", "WITH x AS (SELECT * FROM hr.salaries) SELECT * FROM x"],
    ["an unqualified table", "SELECT * FROM orders"],
    ["stacked statements", "SELECT * FROM analytics.orders; DELETE FROM analytics.orders"],
    ["a write", "DELETE FROM analytics.orders"],
    ["an update", "UPDATE analytics.orders SET amount = 0"],
    ["no table", "SELECT 1"],
    ["unparseable SQL", "SELEKT * FROM analytics.orders"],
    ["ATTACH", "ATTACH DATABASE 'x.db' AS analytics2"],
    ["PRAGMA", "PRAGMA table_info(orders)"],
    ["an empty string", ""],
    ["a non-string", 42],
    ["a huge query", `SELECT * FROM analytics.orders WHERE ${"1 = 1 AND ".repeat(1500)}1 = 1`],
  ])("refuses %s", (_label, sql) => {
    expect(allowed(sql)).toBe(false);
  });

  it("not_sql is its exact negation (fires on anything without proof)", () => {
    const deny = compilePolicy({
      version: 1,
      rules: [
        { id: "allow-all", effect: "allow" },
        {
          id: "only-analytics",
          effect: "deny",
          when: { "args.sql": { not_sql: { select_only: true, schemas: ["analytics"] } } },
        },
      ],
    });
    const decide = (args: Record<string, unknown>) =>
      evaluate(deny, { agent: "a", tool: "t", labels: [], args, session: {}, agentState: {} })
        .ruleId;
    expect(decide({ sql: "SELECT * FROM analytics.orders" })).toBe("allow-all");
    expect(decide({ sql: "SELECT * FROM hr.salaries" })).toBe("only-analytics");
    expect(decide({})).toBe("only-analytics");
  });
});
