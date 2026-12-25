# MIRROR BREACH — Rolling Task Context Handoff (Keep <= 40 Lines)

## Current State
- **Last Completed Milestone:** Milestone 5 — 10-Foot Booth UX, Attract Leaderboard & Viral QR Proof Card (ALL 5 MILESTONES COMPLETE)
- **Build / Test Baseline:** `tsc --noEmit` PASS | `vitest` 12 files / 68 tests PASS | `vite build` PASS (`77.44 kB` JS / `11.30 kB` CSS)
- **Status:** Deployment & Cloud9 hackathon submission ready (`npm run build` outputs static `dist/`, zero runtime deps, zero external assets).

## Completed Milestones (M1–M5)
- **M1 (`src/engine/types.ts`, `rng.ts`, `arena.ts`):** Locked constants/interfaces, `Mulberry32` hourly seeding (`YYYY-MM-DD-HH`), 4-corner spawn/exit rotation, BFS-verified cover templates & inner-60% Data Core spawns.
- **M2 (`src/engine/raycast.ts`, `physics.ts`):** Exact 2D ray-vs-segment visibility polygons (`±0.0001 rad`), `75%` hurtbox, `42°` lethal core inside `60°` cone, `GRAZE +x1` fringe (`12px` margin), pillar push-out kinematics.
- **M3 (`src/engine/ghost.ts`, `simulation.ts`):** Fixed `120Hz` accumulator (`dt <= 0.05s`), `30Hz` quantized ghost recording (`<= 451` tuples), ping-pong playback, `1.2s` warm-up, `0.045s` hit-stop + `0.6s` rewind, `×2` Full Breach + `3s` detonation, Attract AI.
- **M4 (`src/render/`, `src/audio/synth.ts`):** Zero-`shadowBlur` Canvas 2D renderer with pre-baked glow sprites, `0.5x` `'lighter'` bloom, 20-pt ribbon, damped springs, ghost label pill backdrops, and voice-capped (`12/s`) pentatonic Web Audio synth (`220->1320Hz` rewind sweep).
- **M5 (`src/ui/`, `index.html`, `src/styles.css`, `src/main.ts`):** `13vh` top HUD (`>= 48px` timer/score, live `YOU vs #1 BOOTH` pace bar, `M` mute indicator), `> 12s` Attract Mode Top-5 leaderboard + `PRESS ANY KEY TO BREACH`, Viral Proof Card (rank delta, 3-letter initials in `localStorage` per seed, 5-line emoji Run-Story Grid copy, zero-dep ISO QR canvas, `< 50ms` `R` reset).

## Passing Test Suites (`tests/` — 12 files / 68 tests)
- Engine: `seed.test.ts` (7), `rotation.test.ts` (2), `raycast.test.ts` (7), `hitbox.test.ts` (10), `ghost.test.ts` (5), `simulation.test.ts` (8).
- Render, Audio, UI & Scaffold: `render-helpers.test.ts` (7), `render-invariants.test.ts` (5, AST guard), `dpr-watch.test.ts` (1), `smoke.test.ts` (1), `audio.test.ts` (10), `ui.test.ts` (5).

## Locked Invariants & Gates (`npm run relay`)
- Zero DOM/Canvas/Audio in `src/engine/`; zero `shadowBlur` in `src/render/` (AST guard + relay literal check).
- `docs/HANDOFF.md` <= 40 lines; `docs/REVIEW_PACKET.md` <= 60 lines (gitignored); commits follow `docs/COMMIT_RULES.md`.
- Zero external APIs or runtime npm dependencies; QR encoder (`src/ui/qr.ts`) runs 100% locally (Versions 1–10 EC Level L).

## Deployment & Submission Readiness
- Static build: `npm run build` -> deploy `dist/` directly to Vercel / GitHub Pages / Cloudflare Pages.
- Verify manually in browser: audio unlock on first gesture, `M` mute toggle, `> 12s` idle Attract Mode, `R` instant reset (disabled only while typing initials), mobile/phone scan of Proof Card QR code.
- Relay log: `docs/AI_SHOWCASE.md` updated via `npm run relay -- --log M5`.
