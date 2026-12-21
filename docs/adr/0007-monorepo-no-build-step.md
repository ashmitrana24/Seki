# ADR 0007: pnpm workspace; TypeScript run directly in development

- Status: accepted
- Date: 2026-12-21

## Context

There are several deployables (gateway, CLI, demo agent, mock MCP servers) and shared libraries (pure policy evaluator, canonical JSON and hashing). The dev machine has limited disk space.

## Decision

- One pnpm workspace: `apps/*`, `packages/*`, `servers/*`, `redteam`. pnpm's content-addressed store hardlinks packages, so it uses the least disk of the Node package managers.
- Workspace packages export their TypeScript source (`"exports": "./src/index.ts"`). Development and tests run TS directly (`tsx`, Vitest). One root `tsc --noEmit` typechecks everything.
- Production images get a bundling step when the Dockerfiles are written.
- Dependencies are pinned to exact versions (`save-exact`), the lockfile is frozen in CI, only allow-listed packages may run install scripts, and GitHub Actions are pinned to commit SHAs.
- **Dev setup is hybrid:** Node tooling on the host, services (Postgres) in Docker on alpine images. Docker doesn't save disk on Windows, because its virtual disk lives on the same drive and doesn't shrink automatically.

## Consequences

- No stale `dist/` folders and no watch-build juggling between packages.
- Runtime TS transpilation is a dev-only cost; production gets bundled JS.

## Interview answer (30 seconds)

"Pure logic lives in packages with no I/O, so it's reused by the gateway and by replay. Running TS directly removed a whole class of 'forgot to rebuild' bugs. Dependency pinning, frozen lockfiles and SHA-pinned actions are basic supply-chain hygiene, which matters for a security tool."
