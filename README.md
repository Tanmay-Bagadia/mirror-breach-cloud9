# MIRROR BREACH

A 60-second top-down 2D stealth heist where every cleared round rewinds into an autonomous laser-cone patrol ghost of your own path.

![MIRROR BREACH live attract mode in Daylight Architectural Blueprint style with Ghost 01, EXIT LOCKED, and populated Top 5 Booth board in the right-column gutter](docs/media/hero-attract.webp)

**[Play Live](https://tanmay-bagadia.github.io/mirror-breach-cloud9/)** · **[Watch Demo Video on YouTube](<YOUTUBE_URL>)** *(TODO: add YouTube link before submit)* · **[Open the booth board](https://tanmay-bagadia.github.io/mirror-breach-cloud9/?mode=board)** · **[AI Workflow Story](docs/AI_SHOWCASE.md)**

The live demo opens in **R2/4** with `TOP 5 BOOTH` pinned in a dedicated right-column desktop gutter (`1366×768` and `1920×1080`, zero canvas overlap). Watch `GHOST 01` patrol the dotted route while the blue player chases the gold Core. Take over via Check-In and start fresh in **R1/4** after a `1.2s` `3 · 2 · 1` launch countdown (`0.2s` bleed guard; move or dash to skip; instant `R` retries skip it).

**Cloud9 × JetBrains: Sky's The Limit 2026** · Category 3: Event Mini Game · [MIT License](LICENSE)

## Visual Showcase

| Round 1 Launch Countdown (`3 · 2 · 1`) | Round 4 Peak Chaos (3 Ghosts + Rival) |
| --- | --- |
| ![Round 1 launch countdown showing 3 card, MOVE TO START, contracting spawn ring, GRAB GOLD CORE → REACH EXIT, and EXIT LOCKED](docs/media/launch-countdown.webp) | ![Round 4 showing GHOST 01, GHOST 02, GHOST 03, hollow gold #1 KAI rival diamond, crimson breach chevrons, and EXIT LIVE](docs/media/round4-chaos.webp) |
| `1.2s` launch countdown freezes timers and hazards (`0.2s` input bleed guard, then move/dash to skip). | All three past-self routes hunt simultaneously alongside the harmless gold `#1 KAI` pacer while `EXIT LIVE` pulses. |

| Proof Card & Mobile QR Snapshot | Second-Monitor Booth Board (`?mode=board`) |
| --- | --- |
| ![94,639 PTS Full Breach Proof Card with local QR code alongside 390×844 phone showing AGENT ACE · READ-ONLY SNAPSHOT](docs/media/proof-card-and-mobile.webp) | ![Live second-screen booth leaderboard displaying hourly Top 5 standings](docs/media/board-1080p.png) |
| **Callsign-tagged QR handoff:** shares `seed`, `score`, `rounds`, `grazes`, and `callsign` (`AGENT ACE · READ-ONLY SNAPSHOT`) via a zero-dep ISO QR code. Never writes to the booth board on load. | Same-origin, same-profile display powered by `BroadcastChannel('mirror-breach-booth')` with storage-event fallback. Hourly UTC rotation; no server required. |

## How to Play / Controls

1. **Grab the gold Core and reach the exit (`GRAB GOLD CORE → REACH EXIT`).** You have 15 seconds per round (60s hard booth cap). The Core flips the central turret into a faster reverse sweep and marks your exit path in crimson. Risk Shards award `300 × combo`, increase your multiplier, reset Dash cooldown and combo decay, and ping with a gold ring.
2. **Flank-dash ghosts to shatter them.** Dashing into a ghost from the side or behind awards `400 × combo`, refunds Dash, and disables that ghost's cone for 2.5 seconds (once per ghost each round). During the final 0.6 seconds, `REBOOT` and a filling crimson ring warn you before the laser returns.
3. **Leave yourself a way back.** Your route rewinds in 0.6 seconds, then patrols back and forth. Hide behind extruded charcoal pillars or Phase Dash through a laser cone. By Round 4, you are dodging three past versions of yourself.
4. **Clear all four rounds** to double your banked score. Chase the hourly booth record, then scan the Proof Card QR to take your callsign-tagged snapshot with you.

When a run takes hourly #1, its recorded paths become the next player's gold, harmless pacer. The hollow diamond follows the current round once and marks the rival's finish at the exit.

| Action | Keyboard | Standard gamepad |
| --- | --- | --- |
| Open Check-In from the demo | `Space` or move | `A`, `RB`, `RT` or move |
| Submit Check-In callsign or auto-ID | `Enter` or `Space` | `A` or `Start` |
| Move | `WASD` or arrows | Left stick or D-pad |
| Phase Dash | `Space` or `Shift` | `A`, `RB` or `RT` (press again to dash) |
| Restart | `R` | `Y` or `Start` |
| Toggle audio | `M` | Use the Audio button |

Enter three letters or digits at Check-In, or leave it blank for the next available `P01`–`P99`. `Space` submits unconditionally (and the bottom attract CTA hides behind the Check-In modal so nothing competes visually). Retries keep your callsign; choose `NEW PLAYER` to hand over. Switching tabs or blurring the window automatically pauses the round timer and 60s booth cap until focus returns. On phones, `WATCH LIVE DEMO` dismisses the shared snapshot without enabling touch play.

## Second-Monitor Booth Setup

Open [the game](https://tanmay-bagadia.github.io/mirror-breach-cloud9/) and [`?mode=board`](https://tanmay-bagadia.github.io/mirror-breach-cloud9/?mode=board) in separate windows **on the same origin and browser profile**. Move the board to the second screen and enter browser fullscreen. Qualifying scores save automatically under the checked-in callsign and highlight immediately.

## Engineering Highlights

- **120 Hz headless simulation.** Fixed ticks govern movement, detection, and deterministic hourly vaults (`Mulberry32`). Ghosts replay 30 Hz quantized path samples.
- **Launch countdown & pause safety.** Live Check-In Round 1 starts with a `1.2s` `3 · 2 · 1` launch countdown (`0.2s` bleed guard, move/dash to skip). Tab hide and window blur clear held inputs and freeze both the round timer and 60s cap.
- **Hourly #1 pacer.** A compact per-seed 15 Hz replay tracks the Top 5 leader as a harmless hollow gold diamond; unavailable or corrupt storage is skipped safely.
- **0 runtime dependencies / 0 `ctx.shadowBlur` / 0 external assets.** Pure-math Canvas 2D draws the Daylight Architectural Blueprint geometry, grain, and ray-cast cones. A procedural Web Audio synth scores the heist. README media stays outside the game bundle.
- **Local sharing.** A built-in ISO/IEC 18004 QR encoder packs `seed`, `score`, `rounds`, `grazes`, and `callsign` into a read-only URL without a backend or QR service.
- **17 test files / 242 Vitest tests on Node 26.** CI and GitHub Pages builds verify strict TypeScript, all 242 tests, production bundling, zero `ctx.shadowBlur` (literal + AST guard), and `docs/HANDOFF.md <= 40` lines.

## Built with JetBrains & AI Workflow

Built and hardened in **JetBrains WebStorm** with **Junie (Lite / Astra)** using a test-first loop, real Chromium CDP layout audits, and committed workflow artifacts:

- Shareable WebStorm run configurations live in [`.idea/runConfigurations/`](.idea/runConfigurations/) (`Dev Server`, `Relay Gate`, `Vitest Suite`) alongside project metadata in [`.idea/`](.idea/).
- Project guardrails and engineering plans live in [`.junie/guidelines.md`](.junie/guidelines.md) and [`.junie/plans/`](.junie/plans/).
- Read the full TDD and blind-QA story in [`docs/AI_SHOWCASE.md`](docs/AI_SHOWCASE.md).

## Local Development

Use Node.js 26, matching CI and the Pages build. The test runner is Vitest 5.1.x.

```bash
npm ci
npm run dev
```

Open the local URL printed by Vite. Use the [live build](https://tanmay-bagadia.github.io/mirror-breach-cloud9/) for QR sharing; localhost links are intentionally disabled.

Run `npm run relay` for type checking, tests, production build, and guardrails. Use `npm run preview` to serve the resulting `dist/`. With the dev server running, open `/tests/attract-layout.html` to check canvas clearance and all four corner markers at `1366×768` with zero to five leaderboard entries.

## Repository Structure

```text
├── src/
│   ├── engine/          # Headless simulation, ray casting and ghosts
│   ├── input/           # Standard Gamepad API polling
│   ├── render/          # Canvas 2D vault, actors and effects
│   ├── audio/           # Web Audio synth
│   └── ui/              # HUD, second screen, standings, Proof Card and QR
├── tests/               # 17 Vitest files / 242 tests + browser layout check
├── .idea/               # WebStorm project & shareable run configurations
├── .junie/              # Junie guidelines & engineering plans
├── scripts/relay.mjs    # Verification gate
├── .agents/skills/      # Shared engineering and review instructions
└── docs/                # Spec, plan, handoff and AI workflow story
    └── media/           # Compressed README showcase media only
```
