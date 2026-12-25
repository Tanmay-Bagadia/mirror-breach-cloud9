# MIRROR BREACH

[Play MIRROR BREACH](https://tanmay-bagadia.github.io/mirror-breach-cloud9/)

[MIT License](LICENSE)

A 60-second, top-down 2D tactical stealth-heist mini-game built for **Cloud9 x JetBrains: Sky's The Limit Hackathon 2026** (Category 3: Event Mini Game).

Every completed 15-second round rewinds in 0.6 seconds and transforms into an autonomous crimson security drone patrolling your exact recorded route with a wall-occluded laser cone. By Round 4, you are weaving through three simultaneous copies of your own earlier runs.

## Running Locally
```bash
npm ci
npm run dev
```

## Core Mechanics
- **4 Rounds × 15 Seconds:** Hard 60-second booth cap with 4-corner rotating spawns and exits.
- **0.6s Tape Rewind:** Cleared paths flash white, rewind backward to origin, and lock in as persistent 30Hz ping-pong patrol drones.
- **Risk-Reward Scoring:** Mandatory Data Cores spawn inside the contested central 60% zone, paired with high-risk multiplier shards, near-miss **Graze (`+x1`)** bonuses, speed multipliers, and a **×2 Full Breach** bonus.
- **Booth-First UX:** 10-foot readable HUD, live `YOU vs #1 BOOTH` pace bar, `<50ms` instant `R` restart, idle Attract Mode, and an end-of-run QR proof card.

## Technical Architecture
Built **100% in pure math** with zero external sprite sheets, textures, or audio files:
- **Stack:** Vite, TypeScript (strict mode), HTML5 Canvas 2D (`1280×720` logical viewport), Web Audio API procedural synth, and Vitest.
- **Deterministic Headless Engine (`src/engine/`):** Decoupled `120Hz` fixed-timestep physics accumulator (`FIXED_DT = 1/120s`) cleanly separated from rendering and audio.
- **2D Ray-Cast Visibility Polygons:** Every drone's 60° laser sight-cone is clipped against cover pillar segments using ray-vs-segment intersections—zero wall bleed.
- **Zero-Blur 60–120 FPS Rendering (`src/render/`):** Pre-baked offscreen glow sprites and half-resolution additive bloom compositing (no `ctx.shadowBlur` in the render loop).
- **Hourly Deterministic Vaults:** Curated cover layouts and core placements seeded via `Mulberry32` (`YYYY-MM-DD-HH`) so booth players compete on an identical map each hour.

## Project Structure
```text
├── docs/
│   ├── SPEC.md             # Architecture, physics invariants & game design spec
│   ├── PLAN.md             # Milestone breakdown & verification criteria
│   ├── COMMIT_RULES.md     # Conventional Commits & repository hygiene
│   └── references/         # Pure-math visual target concept frames
├── .agents/skills/         # Custom Canvas2D + Web Audio engineering skill specs
├── src/                    # (In progress) Headless engine, renderer, synth & HUD
├── tests/                  # (In progress) Vitest geometry, ray-cast & hitbox invariants
└── LICENSE                 # MIT License
