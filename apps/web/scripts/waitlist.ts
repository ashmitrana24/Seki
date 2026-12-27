// Look after the waitlist: count it, export it, or delete one person's address on request.
//   node --env-file=.env.deploy scripts/waitlist.ts count | export | delete <email>
import pg from "pg";

const [command, email] = process.argv.slice(2);
const connectionString = process.env.WAITLIST_DATABASE_URL;
const usage = "usage: waitlist count | export | delete <email>";

function fail(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

if (!["count", "export", "delete"].includes(command)) fail(usage);
if ((command === "delete") !== Boolean(email)) fail(usage);
if (!connectionString) fail("WAITLIST_DATABASE_URL is not set");

const client = new pg.Client({ connectionString, connectionTimeoutMillis: 10_000 });
await client.connect();
try {
  if (command === "count") {
    const { rows } = await client.query<{ n: number }>("SELECT count(*)::int AS n FROM waitlist");
    process.stdout.write(`${rows[0]?.n ?? 0}\n`);
  } else if (command === "export") {
    const { rows } = await client.query<{ email: string; created_at: Date }>(
      "SELECT email, created_at FROM waitlist ORDER BY created_at, email",
    );
    // Quoted, and never starting with a character a spreadsheet would run as a formula.
    const cell = (s: string) => `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replaceAll('"', '""')}"`;
    process.stdout.write("email,created_at\n");
    for (const r of rows) process.stdout.write(`${cell(r.email)},${r.created_at.toISOString()}\n`);
  } else {
    const { rowCount } = await client.query("DELETE FROM waitlist WHERE email = $1", [email.trim().toLowerCase()]);
    if (rowCount === 0) fail("not on the list");
    process.stdout.write("deleted\n");
  }
} finally {
  await client.end();
}
