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

### Go live (Vercel and Neon)

1. Put the production connection string in `.env.deploy` as `WAITLIST_DATABASE_URL`. Git ignores the file, and Next does not read it, so a local build can never write to the live list. Then create the table:

   ```bash
   corepack pnpm --filter @seki/web migrate:deploy
   ```

2. In the Vercel project, set the root directory to `apps/web`, and set these for **Production only**: `WAITLIST_DATABASE_URL`, `NEXT_PUBLIC_API_URL=/api` and `NEXT_PUBLIC_SITE_URL`. The last two are fixed when the site is built, so redeploy after a change. Preview deployments then have no database, and their forms do not work.
3. In the Vercel firewall, add a rate limit on the path `/api/waitlist`: 10 requests in 10 minutes per IP address. The route's own limit is per server process, and Vercel runs several.
4. In the GitHub repository, set the Actions variable `SITE_URL`. The `uptime` workflow then checks the site and its database every hour, and GitHub emails you when it fails. GitHub turns scheduled workflows off after 60 days without a commit.

On another host, run the site behind one proxy that sets `X-Forwarded-For`: the rate limit trusts the header's last entry.

### Look after the list

These read `.env.deploy`, so they work on the live list:

```bash
corepack pnpm --silent --filter @seki/web waitlist count
corepack pnpm --silent --filter @seki/web waitlist export > waitlist.csv   # also the backup
corepack pnpm --silent --filter @seki/web waitlist delete person@example.com
```

Keep exports out of the repository, and delete them when you no longer need them: the privacy page promises that a deleted address is gone.

## Optional: a real console

The console on the page is a demo that runs in the browser with sample data. It never touches your backend.

To use the real policy engine for `check`, replace `checkCall` in `lib/policy.ts` with a request and await it in `components/Console.tsx`. It returns `"allow"`, `"hold"` or `"deny"`. Give public visitors a sandbox, never a live workspace.

## Keep in step

The same sample policy appears in three places: `lib/policy.ts`, `policy.yaml` in `content/workspace.ts`, and the cards in `AGENT_CALLS` in `content/site.ts`. Change them together.
