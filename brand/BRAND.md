# Seki brand kit

**Seki** (関, Japanese for "checkpoint") is the brand for the Agent Action Firewall: a gateway between AI agents and their MCP tools that inspects every tool call and holds the risky ones until a person approves them.

On Japan's old highways, a *sekisho* (関所) was a checkpoint where every traveller stopped and passed only with a permit. Seki does the same for tool calls: they flow through the checkpoint, and the risky ones wait for your permit.

## The mark

A boom barrier in one monoline stroke: a base, a post and a long arm. The vermilion dot is the call that has reached the barrier and is resting on it, held until you approve. In the lockup, that dot sits at the same height as the dot of the "i" in *seki*, so the mark and the wordmark rhyme.

- Stroke: 4.5 units on a 48.5 × 36.85 box (4.2 in the lockup, 6.2 in the favicon), round caps and joins.
- The dot is the only coloured element. Never recolour the barrier.
- The base always sits on a horizontal line: never rotate or flip the mark.
- Clear space: at least the dot-to-arm height (a quarter of the mark's height) on every side.
- Minimum size: mark 14 px tall on screen (use favicon.svg below 24 px); lockup 80 px wide.

## Wordmark and lockup

- Wordmark: "seki" in lowercase, Inter Display Regular, tracking −0.5%, outlined to paths.
- Lockup: the mark is as tall as the wordmark (top of the "k" to the baseline), and the barrier's base sits on the baseline.
- Use `seki-lockup-black` on light backgrounds and `seki-lockup-white` on dark ones.

## Colour

| Name | Hex | Use |
|---|---|---|
| Ink | #0A0A0A | text, mark, dark surfaces |
| Paper | #FAFAFA | light surfaces |
| Graphite | #5C5C5C | secondary text on Paper |
| Ash | #A3A3A3 | secondary text on Ink |
| Line light | #E6E6E6 | hairlines on Paper |
| Line dark | #262626 | hairlines on Ink |
| **Shu** | **#F04E23** | vermilion, the one accent: a call held at the checkpoint |

Shu (朱) is the traditional Japanese vermilion. It means one thing: *a human is needed*. Use it for the logo dot, the held state and pending counts. Allowed and blocked calls stay black and white (✓, ✕, strike-through). On Paper it reaches about 3.5:1, so use it for shapes and large text, not body text on light backgrounds.

## Type (all free, SIL Open Font License, on Google Fonts)

- **Inter Display**: wordmark and headlines (600 for headlines, 400 for the wordmark).
- **Inter**: interface and body text (400, 500).
- **JetBrains Mono**: tool names, arguments, policies and logs.
- **Noto Sans JP**: only for the 関 character, used as a small signature on covers and the website footer. Never inside the logo.

## Motion

The logo builds in five steps that never overlap: the base draws, the post rises, the arm draws raised, the arm lowers, and the vermilion call drops in and rests on the barrier (1.84 s). Draws and arrivals use ease-out, cubic-bezier(0.33, 1, 0.68, 1); the barrier lowering uses ease-in-out, cubic-bezier(0.65, 0, 0.35, 1). Letters rise in one at a time after it. Full timing, the held-call loop and every file format are in `motion/MOTION.md`.

- Keep motion calm: no bounce, no overshoot, no 3D, no glow.
- Never start two steps at once.
- Respect reduced motion: show the finished logo.

## Voice

Short, calm, exact. Say what was stopped and why, then what the person can do: "Held at the checkpoint: `stripe.create_refund` for $4,200. Above your $500 limit." No fear words, no exclamation marks.

## Do

- Keep the logo black and white with the vermilion dot.
- Use the mark alone in tight spaces (favicon, avatar, CLI banner).
- Use Shu only for the held state.

## Don't

- Don't colour the barrier, or add gradients, glows, shadows or 3D.
- Don't rotate, flip or stretch the mark.
- Don't drop the dot in colour versions (mono files are for one-colour printing only).
- Don't set the wordmark in capitals, or swap it for 関.
- Don't use torii gates, cherry blossoms or other Japanese clichés.

## Files

| Folder | What's in it |
|---|---|
| `logo/svg/` | mark (black, white, mono black, mono white), wordmark, horizontal lockup |
| `logo/png/` | the same at 1024 px (mark), 2000 to 2400 px wide (wordmark, lockup), plus previews on Paper and Ink |
| `icon/` | app icon square and rounded (SVG, 1024, 512, 192), apple-touch-icon 180, favicon.svg, favicon 16/32/48 PNG and .ico |
| `social/` | 1200 × 630 link preview card |
| `motion/` | logo, lockup reveal, wordmark, app splash and held-call loop as MP4, transparent WebM, Lottie, HTML/CSS and Android splash; see MOTION.md |
| `tokens/` | tokens.css and tokens.json |
| `brand-book/` | the brand book page as HTML |
| `source-scripts/` | `generate.py` rebuilds every asset; `sekilib.py` holds the geometry; `build_brandbook.py` builds the page |

Rebuild: `cd source-scripts && python3 -I generate.py` (needs `cairosvg`, `fonttools`, `pillow` and Inter Display installed).

## Name check (21 Dec 2026)

npm: `seki` is held by an old unrelated package (semantic web middleware, last changed 2022); `seki-cli` and `seki-mcp` were free. No AI agent or security product called Seki turned up in web searches. Seki is also a common Japanese surname. Not checked from here: domains (seki.dev, getseki.com, seki.sh), the GitHub org name and trademarks. Check those before you rely on them.
