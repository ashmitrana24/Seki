# ADR 0016: Result redaction (`allow_with_redaction`) and the SQL rule

- Status: accepted
- Date: 2026-12-21

## Context

FR11 asks for two things:

- A call may be allowed while sensitive data is hidden from the agent. Example: a reporting agent may query orders but must not see customer email addresses.
- Database access may be limited to read-only queries on approved schemas.

Both must follow the existing policy semantics:

- Precedence is order-independent (ADR 0002).
- Positive conditions need proof (ADR 0012).
- Nothing may silently widen what a policy allows.

## Decision

### Redaction

A rule with `effect: allow_with_redaction` must have a `redact` block, and only such a rule may have one. Schema validation enforces this, because a redaction rule that names nothing to redact would silently allow. The block has two parts:

- `patterns`:
  - `email`
  - `secret`: the credential formats in `maskSecrets`, the same masker the audit log uses (ADR 0015)
- `fields`: dotted paths such as `customer_email` or `rows.ssn`.

**Which rules apply.** Every matched redaction rule contributes to the `Decision.redact` spec, not only the winning rule. The masking is applied whenever the call runs, including after a human approves it. Combining all matching rules means the strictest masking wins, which fits the deny-wins model.

**Where masking happens.** `redactResult` (`packages/policy/src/redact.ts`) is pure. The gateway applies it to the upstream result before returning it (`proxy.ts`), and error results are included. It masks three things:

- **`fields`** replace the value at each path. A path walks into every array element.
- **The same paths in JSON text blocks.** Paths apply to `structuredContent` and also to any text block that parses as JSON, because MCP servers send structured results as JSON text too. Masking only one of the two would leak the field through the other.
- **`patterns`** mask substrings in every string, in every content block, embedded resources included.

**What gets recorded.** The result audit record stores `redacted: <count>`, never the values.

**Dry run.** `dry_run` mode enforces nothing, so it does not mask either.

### SQL rule

New condition operators `sql` and `not_sql`, used as `{ select_only: true, schemas: [analytics] }` (`packages/policy/src/sql.ts`).

They use pinned `node-sql-parser` in its SQLite build, the same dialect the upstream database runs. That narrows the gap between what is checked and what actually executes.

The check passes only with proof:

- the text parses as exactly one statement, and that statement is a SELECT;
- the parser's table list (which covers joins, subqueries, unions and CTE bodies) is not empty;
- every table reference is schema-qualified with an allowed schema. Schema names are compared case-insensitively, as in SQLite.

Each of these fails the check: an unqualified table, a CTE name, another schema, a second statement, a write, a PRAGMA, an ATTACH, a query with no table, unparseable text, and text over 10,000 characters. As with every operator, `not_sql` is the exact negation of `sql`, so a deny rule fires on anything that is not proven safe.

## Alternatives considered

- **Only the winning rule redacts**: an `allow` and a redaction rule matching the same call would then depend on precedence details. Rejected: combining all matching rules is simpler to reason about, and it is never less strict.
- **Redact `structuredContent` only**: the JSON text block carries the same data. Rejected.
- **Regex or keyword checks on the SQL** (`^SELECT`, no `;`): defeated by comments, CTEs and subqueries. Rejected in favour of a parser.
- **A read-only database user upstream instead**: that is the right control in production, and it should be used as well. The firewall rule adds a per-agent, per-schema limit that one database user cannot express, and it stops the query before it reaches the database.

## Consequences

- **Parser differential.** If the parser and the database disagree about what a query means, a crafted query could pass the check and do something else. Using the same dialect reduces the risk; a read-only database credential upstream removes it. The red-team suite (Phase 8) includes such attempts.
- **Schemas, not columns.** The SQL rule restricts schemas, not columns. Column-level masking is redaction's job, as the `select-only` example shows.
- **Output schemas.** A masked field becomes a string. A client that validates `structuredContent` against the tool's `outputSchema` may then reject the result. That fails closed: the agent sees an error, not the data.
- **Pattern masking is best effort** (emails, known credential formats). Field masking is exact. Use fields for anything that must never leak.
- The simulated database uses `node:sqlite`, which works without a flag only from Node 22.13. The minimum Node version rises from 22.12 (ADR 0001) to 22.13.
- **Example policies** (`policies/examples/`) cover the brief's use cases: support agent, trifecta, payments limit and SELECT-only. Each one has a test.

## Interview answer (30 seconds)

"`allow_with_redaction` must say what it masks, or the policy doesn't load. Every matching redaction rule contributes, so the strictest masking wins. Masking runs on the result before the agent sees it: both the structured content and the JSON text copy, because masking only one leaks through the other. For SQL I parse with the database's own dialect and require proof: one SELECT, and every table qualified with an allowed schema, including subqueries and CTEs. Anything the parser can't read is denied. The remaining risk is a parser differential, which is why you still use a read-only database user."
