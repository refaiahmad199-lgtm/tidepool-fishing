# 🎣 Tidepool Fishing

[![make.fun](https://make.fun/badge/best-fishing-game-20261213-1200.svg)](https://make.fun/bounty/best-fishing-game-20261213-1200)
[![rank](https://make.fun/badge/best-fishing-game-20261213-1200/refaiahmad199-lgtm/tidepool-fishing/rank.svg)](https://make.fun/bounty/best-fishing-game-20261213-1200)
[![reward](https://make.fun/badge/best-fishing-game-20261213-1200/refaiahmad199-lgtm/tidepool-fishing/reward.svg)](https://make.fun/bounty/best-fishing-game-20261213-1200)

One day on the pier, one coin quota, one Golden Koi. Cast into water you can
see through, hook one of six species, fight it in against a line-tension
meter that snaps if you get greedy, sell every catch into the day log, and
spend the coins on better bait, line and rod — all before the sun goes down.

## How to play

- **Aim** — move the mouse (or ← →) to place the cast marker.
- **Cast** — hold Space or the mouse button to charge cast power, release to throw.
- **Hook** — watch the bobber; when the **!** pops, press Space / click instantly.
- **Fight** — hold to reel, release to ease line tension. Fish telegraph a
  surge (⚠) before they run: reeling through a surge spikes tension and can
  snap the line. Land the fish before it drags the line out.
- **Sell & upgrade** — every catch lands in *Today's Catch Log* with species,
  weight and coin value. Spend coins in the **Pier Shop** (click, or keys
  1 · 2 · 3): Shiny Bait (rarer bites), Braided Line (higher tension limit),
  Carbon Rod (farther casts, faster reels).
- **Win / lose** — reach **350 coins** before the 2:30 sunset timer ends.
  Press **R** for a new day.

Six species with their own depth, temper and price: Sunfish, Perch, Rainbow
Trout (darts), Largemouth Bass (hard surges), Catfish (heavy bottom weight)
and the rare Golden Koi (best coin per kilo — if your line holds).

## Structure

- `main.ts` — Node 22 entry builder; writes `game/`, `screenshots/` and
  `dossier.json` to `MAKEFUN_OUTPUT_DIR` (default `/output`), payloads
  embedded and sha256-verified, fully deterministic.
- `vendor/makefun-game.ts` — the make.fun game kit (unmodified).
- `game/index.html` + `game/game.js` — the whole game: one canvas, hand-drawn
  vector art, WebAudio bleeps, zero network, zero assets. Screenshot scenes
  are reproducible via `?shot=cast|fight|log|shop&seed=1`.
- `screenshots/` — four 1280×480 renders of the real game.

Run the builder with `node main.ts`, or just open `game/index.html` in a
desktop browser to play.
