import { randomBytes } from "node:crypto";
import pg from "pg";
import { createPool, migrate, type Pool } from "./db.js";

export interface TestDatabase {
  url: string;
  pool: Pool;
  drop: () => Promise<void>;
}

/**
 * Create an isolated, fully migrated database on the test server. Each test file gets its
 * own, so files can run in parallel without seeing each other's rows.
 */
export async function createTestDatabase(adminUrl: string): Promise<TestDatabase> {
  const name = `seki_test_${randomBytes(6).toString("hex")}`;
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE ${name}`);
  } finally {
    await admin.end();
  }

  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  await migrate(url.toString());
  const pool = createPool(url.toString());

  return {
    url: url.toString(),
    pool,
    drop: async () => {
      await pool.end();
      const cleanup = new pg.Client({ connectionString: adminUrl });
      await cleanup.connect();
      try {
        await cleanup.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      } finally {
        await cleanup.end();
      }
    },
  };
}
