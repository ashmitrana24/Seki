# Seki frontend

The Seki landing page in Next.js (App Router), React and TypeScript.

## Run it

Part of the repo's pnpm workspace. Needs Node 22.13 or newer. Run from the repo root:

```bash
corepack pnpm install
corepack pnpm --filter @seki/web dev     # http://localhost:3000
```

For production: `corepack pnpm --filter @seki/web build`, then `... start`. The root `pnpm check` typechecks and lints this app with the rest of the repo.

## Where things are

| Path | What it holds |
|---|---|
| `content/site.ts` | The lists: features, receipt, cards, prices, FAQ |
| `content/workspace.ts` | The files shown in the sample console |
| `components/` | One file per section. Headlines and short intros are written here |
| `styles/` | One stylesheet per section, loaded in order by `app/globals.css` |
| `lib/engine/` | Canvas and scroll animations, started by `components/SiteEngine.tsx` |
| `lib/api.ts` | The only file in the browser that talks to the backend |
| `app/api/waitlist/` | Stores the email signups |
| `migrations/` | The waitlist database's schema |
| `lib/policy.ts` | Sample rules behind the console's `check` command |
| `lib/events.ts` | Messages between components and animations |

## Connect the backend

Copy `.env.example` to `.env.local`, create the waitlist database, and restart. `BACKEND.md` has the steps and the request format.

## Before launch

- The Team plan has no price yet. Set `price` in `PLANS` in `content/site.ts` once it does.
- Privacy and terms (`app/privacy`, `app/terms`) describe what the code does today. Update them if you add analytics, cookies or another place that stores data. The contact address is in `components/LegalPage.tsx`.
- Set `NEXT_PUBLIC_SITE_URL` to your domain before the build. Link previews, `robots.txt` and the sitemap use it.
- `apps/gateway/test/site-sample.test.ts` checks the sample policy and calls against the real engine. No test checks the features and FAQ: compare them with the product when either changes.
