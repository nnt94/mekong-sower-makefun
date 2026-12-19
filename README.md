# Mekong Sower — 18 sorties, 216 flooded paddies, 6 refits, 9 winds

[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/nnt94/mekong-sower-makefun/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/nnt94/mekong-sower-makefun/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

No mailbag, no sky-rings for their own sake: you fly a little
agricultural biplane over the flooded rice country of a great river
delta, and the fields below are the job. Twelve paddies per sortie are
marked gold with a target ring floating over them. Drop low, line up,
and hold the spray until each one turns a deep, even green — then
climb away before the egret flocks and palm crowns collect their toll.

Your tank runs dry fast. The blue canal that winds through every
sortie is your refill: skim it low and the scoop drinks the river
back into the tank, sampans scattering below. Crosswinds push the
spray sideways, so aim upwind of the gold. Between sorties, coins buy
six refits — tank, nozzles, engine, wing, rudder and spray bar — four
tiers each, across 18 sorties and 9 named winds, from mirror-calm
morning water to a violet storm-light finale over the mangroves.

Everything is drawn in code on one canvas: patchwork paddies in
flooded mirror, young green and ripe gold; canals with sampans; stilt
houses, palm clusters, lotus ponds, karst hills on the horizon and
egrets crossing your nose. Lit instruments show altitude, speed and
heading; a WebAudio synth hums the engine, hisses the spray and
chimes each finished field. No image files, no libraries, no network.

## How to play

Open `game/index.html` in a desktop browser (or serve `game/` on any
static server). You are already airborne over sortie 1.

- **Steer / climb** — `←` `→` `↑` `↓` or `W A S D`, or move the mouse.
- **Spray** — hold `SPACE` or the mouse button. Spray only bites below
  38 m and over a gold paddy; watch the coverage ring fill.
- **Boost** — hold `SHIFT` to hurry between fields (burns the clock
  slower, the tank faster when spraying).
- **Refill** — drop under 22 m over the blue canal and hold level;
  the scoop refills the tank.
- **Avoid** — egret flocks and palm crowns cost hull and your combo.
- **Shop** — after each sortie, spend coins on the six refits with
  `1`–`6` or clicks; `ENTER` launches the next sortie.
- `P` pause, `M` mute, `R` restart the sortie.

Finish all 12 paddies before the light goes for a perfect-sortie
bonus; partial coverage still pays by the field. Hull at zero ends
the sortie early — the delta keeps the plane, you keep the coins.

## Layout

- `game/` — the playable game, plain static files, no build step.
- `main.ts` — Node 22 hand-in: copies `game/` and `screenshots/` to
  the output directory and writes `dossier.json` with the vendored
  make.fun library in `vendor/makefun-game.ts`.
- `screenshots/` — four real renders of the game's own code.
