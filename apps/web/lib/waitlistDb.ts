import pg from "pg";

let pool: pg.Pool | undefined;

/** The waitlist database. Server-side only. */
export function database(): pg.Pool {
  if (pool) return pool;
  const connectionString = process.env.WAITLIST_DATABASE_URL;
  // Without this check pg would quietly try a default local database.
  if (!connectionString) throw new Error("WAITLIST_DATABASE_URL is not set");
  pool = new pg.Pool({
    connectionString,
    max: 5,
    connectionTimeoutMillis: 5_000,
    query_timeout: 5_000,
  });
  // An idle connection dropping must not crash the site; the next query reconnects.
  pool.on("error", () => undefined);
  return pool;
}
