# MIRROR BREACH

A 60-second top-down 2D stealth heist where every cleared round rewinds into an autonomous laser-cone patrol ghost of your own path.

**[Play Live](https://tanmay-bagadia.github.io/mirror-breach-cloud9/)** · **[Open the booth board](https://tanmay-bagadia.github.io/mirror-breach-cloud9/?mode=board)** · **[Read our Best AI-Powered Workflow Story](docs/AI_SHOWCASE.md)**

The live demo opens in **R2/4**. Watch `GHOST 01` patrol the dotted route while the blue player chases the gold Core. Take over and you start fresh in **R1/4** after a quick `3 · 2 · 1` launch countdown (move or dash after `0.2s` to skip; instant `R` retries skip it).

![Gameplay replay: the blue player moves through the vault, dashes and restarts](docs/media/gameplay-demo.gif)

**Cloud9 × JetBrains: Sky's The Limit 2026** · Category 3: Event Mini Game · [MIT License](LICENSE)

Hardened in **JetBrains WebStorm + JetBrains Air / Junie**. Follow the [engineering plans](.junie/plans/) from failing tests to [measured browser results](docs/AI_SHOWCASE.md).

## How to Play / Controls

1. **Take the large gold Core and reach the exit.** You have 15 seconds per round. The Core flips the turret into a faster reverse sweep and marks your exit path in crimson. Small diamond shards award `300 × combo`, increase your multiplier, reset Dash cooldown and combo decay, and ping with a gold ring.
2. **Shatter ghosts from the side or behind with a Dash.** It awards `400 × combo`, refunds Dash, and disables that ghost's cone for 2.5 seconds (once per ghost each round). During the final 0.6 seconds, `REBOOT` and a filling crimson ring warn you before the laser returns.
3. **Leave yourself a way back.** Your route rewinds in 0.6 seconds, then patrols back and forth. Hide behind pillars or Phase Dash through a laser cone. By round four, you're dodging three past versions of yourself.
4. **Clear all four rounds** to double your banked score. Chase the hourly booth record, then scan the Proof Card to take your result with you.

When a run takes hourly #1, its recorded paths become the next player's gold, harmless pacer. The hollow diamond follows the current round once and marks the rival's finish at the exit.

| Action | Keyboard | Standard gamepad |
| --- | --- | --- |
| Open Check-In from the demo | `Space` or move | `A`, `RB`, `RT` or move |
| Confirm callsign or accept an auto-ID | `Enter` or `Space` | `A` or `Start` |
| Move | `WASD` or arrows | Left stick or D-pad |
| Phase Dash | `Space` or `Shift` | `A`, `RB` or `RT` (press again to dash) |
| Restart | `R` | `Y` or `Start` |
| Toggle audio | `M` | Use the Audio button |

Enter three letters or digits at Check-In, or leave it blank for the next available `P01`–`P99`. Retries keep your callsign; choose `NEW PLAYER` to hand over. On desktop, press a controller button and look for `GAMEPAD READY`. On phones, `WATCH LIVE DEMO` dismisses the shared snapshot without enabling touch play.

## Second-monitor booth setup

Open [the game](https://tanmay-bagadia.github.io/mirror-breach-cloud9/) and [<code>?mode=board</code>](https://tanmay-bagadia.github.io/mirror-breach-cloud9/?mode=board) in separate windows **on the same origin and browser profile**. Move the board to the second screen and enter browser fullscreen. Qualifying scores save automatically under the checked-in callsign. The newest entry lights up, even if it isn't first.

`BroadcastChannel('mirror-breach-booth')` tells the display to reload the saved Top 5. Browser storage events work independently as a fallback. Standings rotate with the UTC hour; no server, account or cross-device sync is involved.

![Live booth leaderboard with C9X highlighted after saving 7,949 points](docs/media/board-1080p.png)

## Visual Tour

| Attract mode · 1080p | Inside the vault · 1080p |
| --- | --- |
| ![First frame of round two with a live ghost cone, gold Core and hourly Top 5](docs/media/attract-1080p.png) | ![Blue player approaching the gold Core while a pillar blocks the red cone](docs/media/gameplay-1080p.png) |
| The Daylight Architectural Blueprint style puts the live demo and booth leaderboard on a bright drafting grid. | Canvas 2D clips the hatched laser cone at the pillar. Hard edges keep cover legible with zero `shadowBlur`. |

| Proof Card · 1280×720 | Shared result · 390×844 |
| --- | --- |
| ![Two cleared rounds, 11.3 seconds left in R3, initials, Retry and QR code](docs/media/proof-card-720p.png) | <img src="docs/media/mobile-shared-qr.png" width="155" alt="7,949-point read-only phone snapshot with Watch Live Demo"> |
| **Try the QR handoff:** scan the code or [open the result](https://tanmay-bagadia.github.io/mirror-breach-cloud9/?seed=2026-12-25-00&score=7949&rounds=2&grazes=2). | The same 7,949 points, two clears and two grazes travel in the URL. Opening it never writes a booth score. |

## Engineering Highlights

- **120 Hz headless simulation.** Fixed ticks govern movement and detection. Ghosts replay 30 Hz path samples, and an hourly seed gives booth rivals the same vault.
- **Hourly #1 pacer.** A compact per-seed 15 Hz replay tracks the Top 5 leader as a gold blueprint marker; it has no cone, collisions or score effect and gracefully skips unavailable/corrupt storage.
- **0 runtime dependencies / 0 external assets.** Pure-math Canvas 2D draws the geometry, grain and light cones. A procedural Web Audio synth scores the heist. README media stays outside the game bundle.
- **Local sharing.** A built-in ISO/IEC 18004 QR encoder turns run stats into a URL without a backend or QR service.
- **242 Vitest tests across 17 files.** Coverage includes 24 hourly demo seeds, Round 1 launch countdown and bleed guard, tab-hide/blur freeze, Check-In `Space` submit, competing callsign claims, ghost reboot timing and midnight board rollover.

## Local Development

Use Node.js 26, matching CI and the Pages build. The test runner is Vitest 5.1.x.

```bash
npm ci
npm run dev
```

Open the local URL printed by Vite. Use the [live build](https://tanmay-bagadia.github.io/mirror-breach-cloud9/) for QR sharing; localhost links are intentionally disabled.

Run `npm run relay` for type checking, tests, production build and guardrails. Use `npm run preview` to serve the resulting `dist/`.
With the dev server running, open `/tests/attract-layout.html` to check canvas clearance and all four corner markers at 1366×768 with zero to five leaderboard entries.

## Repository Structure

```text
├── src/
│   ├── engine/          # Headless simulation, ray casting and ghosts
│   ├── input/           # Standard Gamepad API polling
│   ├── render/          # Canvas 2D vault, actors and effects
│   ├── audio/           # Web Audio synth
│   └── ui/              # HUD, second screen, standings, Proof Card and QR
├── tests/               # 17 Vitest files / 242 tests + browser layout check
├── .junie/plans/        # WebStorm + Junie engineering plans
├── scripts/relay.mjs    # Verification gate
├── .agents/skills/      # Shared engineering and review instructions
└── docs/                # Spec, plan, handoff and AI workflow story
    └── media/           # README screenshots and replay only
```
