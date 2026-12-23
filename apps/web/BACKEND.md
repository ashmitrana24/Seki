# Backend contract

## The email signup

Both email forms call this through `joinWaitlist` in `lib/api.ts`. The site serves it itself, in `app/api/waitlist/route.ts` (why: `docs/adr/0021-waitlist.md`).

```
POST {NEXT_PUBLIC_API_URL}/waitlist
Content-Type: application/json

{ "email": "person@example.com" }
```

| Answer | When |
|---|---|
| `204` | Stored, or already on the list. The two look the same on purpose |
| `400` | Not a valid email |
| `411`, `413` | No declared body length, or more than 1 KB |
| `429` | More than 10 posts in an hour from one address |
| `500` | The database is missing or unreachable |

- Any 2xx answer shows "You're on the list." The body is ignored.
- Anything else, or no answer, shows "That didn't go through. Please try again in a moment."
- Without `NEXT_PUBLIC_API_URL`, the form says it isn't connected and sends nothing.

### Set it up

From the repo root, with the dev Postgres running (`pnpm db:up`):

```bash
cp apps/web/.env.example apps/web/.env.local
docker compose exec postgres createdb -U seki seki_waitlist
corepack pnpm --filter @seki/web migrate
```

In production, set `WAITLIST_DATABASE_URL` to a database of its own, run `migrate` against it, and set `NEXT_PUBLIC_API_URL=/api` before the build, because Next inlines it. Run the site behind one proxy that sets `X-Forwarded-For`: the rate limit trusts the header's last entry.

## Optional: a real console

The console on the page is a demo that runs in the browser with sample data. It never touches your backend.

To use the real policy engine for `check`, replace `checkCall` in `lib/policy.ts` with a request and await it in `components/Console.tsx`. It returns `"allow"`, `"hold"` or `"deny"`. Give public visitors a sandbox, never a live workspace.

## Keep in step

The same sample policy appears in three places: `lib/policy.ts`, `policy.yaml` in `content/workspace.ts`, and the cards in `AGENT_CALLS` in `content/site.ts`. Change them together.
