import { fileURLToPath } from "node:url";
import pg from "pg";
import { runner } from "node-pg-migrate";

export type Pool = pg.Pool;
export type PoolClient = pg.PoolClient;

/** A pool or a client inside a transaction: stores run their queries on either. */
export type Queryable = Pick<Pool, "query">;

export const MIGRATIONS_DIR = fileURLToPath(new URL("../migrations", import.meta.url));

export interface PoolOptions {
  /** Upper bound on any single statement, so a stuck DB fails calls instead of hanging them. */
  statementTimeoutMs?: number;
  max?: number;
}

export function createPool(databaseUrl: string, options: PoolOptions = {}): Pool {
  const statementTimeout = options.statementTimeoutMs ?? 5_000;
  const pool = new pg.Pool({
    connectionString: databaseUrl,
    max: options.max ?? 10,
    connectionTimeoutMillis: 5_000,
    statement_timeout: statementTimeout,
    // statement_timeout is enforced by the server, so it cannot fire when the server is
    // unreachable (network partition). This client-side bound covers that case.
    query_timeout: statementTimeout + 1_000,
    keepAlive: true,
    application_name: "seki",
  });
  // An idle client erroring (e.g. Postgres restarted) must not crash the process. The next
  // query on that pool fails instead, and callers fail closed.
  pool.on("error", () => undefined);
  return pool;
}

/** Apply all pending migrations. Run as a separate step (`seki migrate`), never implicitly
 * by the gateway, so schema changes are deliberate. */
export async function migrate(
  databaseUrl: string,
  log: (msg: string) => void = () => undefined,
): Promise<void> {
  await runner({
    databaseUrl,
    dir: MIGRATIONS_DIR,
    direction: "up",
    migrationsTable: "pgmigrations",
    checkOrder: true,
    log,
  });
}

/** Cheap liveness probe for /readyz. */
export async function ping(pool: Pool): Promise<boolean> {
  try {
    await pool.query("SELECT 1");
    return true;
  } catch {
    return false;
  }
}
