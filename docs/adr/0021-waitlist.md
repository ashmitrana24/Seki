# ADR 0021: Waitlist signups live in the site, with their own database

- Status: accepted
- Date: 2026-12-23

## Context

The website's two email forms need somewhere to send an address. The gateway is self-hosted by each customer, so it must not contain the vendor's marketing list. The endpoint is public and unauthenticated, and email addresses are personal data.

## Decision

- **A route handler in the site**, `POST /api/waitlist` in `apps/web`. The form and the endpoint share an origin, so there is no CORS.
- **A separate database** (`WAITLIST_DATABASE_URL`) with its own migrations in `apps/web/migrations`. The site shares no code, credentials or schema with the gateway.
- **A repeated email gets the same `204` as a new one**, through `ON CONFLICT DO NOTHING`. The endpoint never reveals who is on the list.
- **10 posts an hour per address, counted in memory.** The address is the last `X-Forwarded-For` entry, the one the nearest proxy adds. Bodies must declare a length of at most 1 KB.
- **Failures are visible.** With no database, the route answers 500 and the form asks the visitor to try again. It never claims a signup that was not stored.

## Alternatives considered

- **A route in the gateway**: puts marketing data and a public endpoint inside a security product that customers run.
- **A hosted form service**: less code, but sends addresses to a third party.
- **Rate limits in Postgres**: shared by every instance, but stores visitors' IP addresses and adds a write to each refused request.

## Consequences

- The limit is per process: it resets on restart, and each extra instance adds its own allowance. On a serverless host that is weak on its own, so production adds a rate limit at the host's edge (Vercel's firewall; its counters are per region).
- The limit assumes exactly one proxy that sets or appends `X-Forwarded-For`. Exposed directly, a client can forge the header; behind two proxies, visitors share the inner proxy's address. Vercel overwrites the header, so a client cannot forge it there.
- Addresses are not confirmed by email, so the list can contain addresses their owners did not submit. Confirm before mailing them.

## Interview answer (30 seconds)

The waitlist belongs to the marketing site, not to the self-hosted firewall, so it is a small route handler with its own database. Duplicates look identical to new signups, so nobody can probe the list. The rate limiter is an in-memory counter keyed on the proxy-supplied address: enough for a signup form, with no visitor IPs stored.
