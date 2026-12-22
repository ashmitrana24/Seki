# Notes for Claude Code

Seki landing page. Read `README.md` for the layout and `BACKEND.md` before connecting anything.

- The design and animations are finished and approved. Backend work should not change `styles/` or `lib/engine/`.
- All network calls go in `lib/api.ts`.
- The engine finds elements by `id`, class and `data-` attributes, and toggles `on`, `now`, `off`, `done`, `in`, `away` and `hush` itself. Keep those names when editing components.
- Text inside `[data-scr]` and `#hintb` is rewritten by the engine. Don't put changing React state there without a new `key`.
- `RequestCards.tsx` must stay a server component: the engine copies its cards to make the loop.
- Everything the engine adds must go through `engine.on`, `engine.watch`, `engine.canvas` or `engine.cleanup`, so it stops on unmount.
- The brand red-orange is `#f04e23` (`--acc`), with the lighter `#ff7d57` (`--gold`) for small text on dark. Canvas code uses the hex values directly.
- After changes run `corepack pnpm check` (repo root: typecheck and lint) and `corepack pnpm --filter @seki/web build`.
