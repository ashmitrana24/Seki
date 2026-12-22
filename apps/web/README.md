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
| `lib/api.ts` | The only file that talks to the backend |
| `lib/policy.ts` | Sample rules behind the console's `check` command |
| `lib/events.ts` | Messages between components and animations |

## Connect the backend

Copy `.env.example` to `.env.local`, set `NEXT_PUBLIC_API_URL`, and restart. `BACKEND.md` has the request format.

## Before launch

- Prices are placeholders: change `PLANS` in `content/site.ts` and remove the "Placeholder price" line in `components/Pricing.tsx`.
- Privacy and terms say "soon" in `components/Footer.tsx`.
- Set `NEXT_PUBLIC_SITE_URL` to your domain so the link preview image works.
- The features, FAQ and sample calls describe the planned product. Check each one against what you ship.
