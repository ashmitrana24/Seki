import type { TestProject } from "vitest/node";

declare module "vitest" {
  interface ProvidedContext {
    /** Admin URL of a Postgres server for tests. Each test file creates its own database. */
    adminDatabaseUrl: string;
  }
}

/** Reuse the image the dev compose file uses, so tests download nothing extra. */
const IMAGE =
  "postgres:16-alpine@sha256:57c72fd2a128e416c7fcc499958864df5301e940bca0a56f58fddf30ffc07777";

/**
 * One Postgres for the whole test run. Set SEKI_TEST_DATABASE_URL to reuse a running server
 * (e.g. the compose one) and skip the container.
 */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const existing = process.env["SEKI_TEST_DATABASE_URL"];
  if (existing !== undefined && existing !== "") {
    project.provide("adminDatabaseUrl", existing);
    return () => Promise.resolve();
  }

  const { PostgreSqlContainer } = await import("@testcontainers/postgresql");
  const container = await new PostgreSqlContainer(IMAGE).start();
  project.provide("adminDatabaseUrl", container.getConnectionUri());
  return async () => {
    await container.stop();
  };
}
