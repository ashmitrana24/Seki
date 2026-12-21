// The SQLite-only build: the upstream mock database is SQLite, and parsing with the same
// dialect the database executes narrows the gap between what we check and what runs.
import sqlite from "node-sql-parser/build/sqlite.js";

export interface CompiledSql {
  /** Lower-case schema names every table reference must be in. */
  schemas: ReadonlySet<string>;
}

/** Longer queries never satisfy the check (bounds parser cost on agent-controlled input). */
const MAX_SQL_LENGTH = 10_000;
const parser = new sqlite.Parser();
const OPTIONS = { database: "sqlite" };

/**
 * True only with proof that `value` is exactly one SELECT whose every table reference is
 * schema-qualified with an allowed schema. Anything else is not proof:
 * - more than one statement, or any statement that is not a SELECT;
 * - a table without a schema (including CTE names), or in another schema;
 * - no table at all (nothing to check the query against);
 * - SQL the parser cannot read.
 * Subqueries, joins, unions and CTE bodies are all in the parser's table list.
 */
export function sqlAllowed(spec: CompiledSql, value: unknown): boolean {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_SQL_LENGTH) {
    return false;
  }
  try {
    const ast = parser.astify(value, OPTIONS);
    const statements = Array.isArray(ast) ? ast : [ast];
    if (statements.length !== 1 || statements[0]?.type !== "select") return false;
    const tables = parser.tableList(value, OPTIONS);
    return (
      tables.length > 0 &&
      tables.every((ref) => {
        // "<statement type>::<schema or null>::<table>"
        const [type, schema] = ref.split("::");
        // SQLite schema names are case-insensitive.
        return type === "select" && schema !== undefined && spec.schemas.has(schema.toLowerCase());
      })
    );
  } catch {
    return false; // unparseable: not proof
  }
}
