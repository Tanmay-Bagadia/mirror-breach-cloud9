# MIRROR BREACH — Rolling Task Context Handoff (Keep <= 40 Lines)

## Current State
- **Last Completed Milestone:** P0 Polish (items 1–8 of `docs/POLISH_PLAN.md` resolved via TDD)
- **Build / Test Baseline:** `tsc --noEmit` PASS | `vitest` 12 files / 79 tests PASS | `vite build` PASS
- **Next Entry Point:** **P1 Polish** — items 9–21 in `docs/POLISH_PLAN.md` (start with #9 Attract AI recovery route & #10 first-time controls/objective cue).

## Completed Milestones (M1–M5 + P0 Polish)
- **M1 (`src/engine/types.ts`, `rng.ts`, `arena.ts`):** Locked constants/interfaces, `Mulberry32` hourly seeding (`YYYY-MM-DD-HH`), 4-corner spawn/exit rotation, BFS-verified cover templates & inner-60% Data Core spawns.
- **M2 (`src/engine/raycast.ts`, `physics.ts`):** Exact 2D ray-vs-segment visibility polygons (`±0.0001 rad`), `75%` hurtbox, `42°` lethal core inside `60°` cone, `GRAZE +x1` fringe (`12px` margin), pillar push-out kinematics.
- **M3 (`src/engine/ghost.ts`, `simulation.ts`):** Fixed `120Hz` accumulator (`dt <= 0.05s`), `30Hz` quantized ghost recording (`<= 451` tuples), ping-pong playback, `1.2s` warm-up, `0.045s` hit-stop + `0.6s` rewind, `×2` Full Breach + `3s` detonation, Attract AI.
- **M4 (`src/render/`, `src/audio/synth.ts`):** Zero-`shadowBlur` Canvas 2D renderer with pre-baked glow sprites, `0.5x` `'lighter'` bloom, 20-pt ribbon, damped springs, ghost label pill backdrops, and voice-capped (`12/s`) pentatonic Web Audio synth (`220->1320Hz` rewind sweep).
- **M5 (`src/ui/`, `index.html`, `src/styles.css`, `src/main.ts`):** `13vh` top HUD (`>= 48px` timer/score, live `YOU vs #1 BOOTH` pace bar, `M` mute indicator), `> 12s` Attract Mode Top-5 leaderboard + `PRESS ANY KEY TO BREACH`, Viral Proof Card (rank delta, 3-letter initials in `localStorage` per seed, 5-line emoji Run-Story Grid copy, zero-dep ISO QR canvas, `< 50ms` `R` reset).
- **P0 Polish (1–8 resolved):**
  - **#1 Shared Result View:** `parseSharedResult` + `resolveShareBaseUrl` (`src/ui/leaderboard.ts`) + read-only `showSharedResult` (`src/ui/proofCard.ts`) — no invented time/history, no auto-dismiss, no board writes, QR suppressed without public base.
  - **#2 Initials Inactivity:** `InactivityTracker` (`src/ui/booth.ts`) separates hotkey suppression from monotonic `performance.now()` activity timestamps across `keydown`/stage/HUD; `hide()` blurs before demo restart.
  - **#3 Attract Ownership:** `EngineSnapshot.isAttract` keeps demo prompts/start routing/audio gating consistent through demo hitstop/rewinds (`src/engine/`, `src/ui/hud.ts`, `src/render/renderer.ts`, `src/main.ts`).
  - **#4 Hourly Rollover:** Fresh `getHourlySeedKey()` on human start/demo entry + `maybeRefreshAttractSeed` for idle demo; active run/card pinned to original seed.
  - **#5 QR Rule 3:** Added ISO `1:1:3:1:1` finder-like penalty incl. quiet-zone border (`src/ui/qr.ts`), verified against independent scorer & byte-mode decode.
  - **#6 Engine Render Alpha:** `EngineSnapshot.renderAlpha` replaces parallel `main.ts` accumulator; renderer freezes position when not running (`144Hz`/`60Hz`/`120Hz` monotonic).
  - **#7 60s Wall-Clock Cap:** `RUN_HARD_CAP_S = 60` with injected monotonic clock (`src/engine/simulation.ts`), 6-tick max step, single Full Breach payout settlement at deadline.
  - **#8 Lethal-Edge Epsilon:** `ANGLE_EPS_RAD = 1e-12` on inclusive cone edges (`src/engine/physics.ts`), LOS checked first.

## Passing Test Suites (`tests/` — 12 files / 79 tests)
- Engine: `seed.test.ts` (8), `rotation.test.ts` (2), `raycast.test.ts` (7), `hitbox.test.ts` (11), `ghost.test.ts` (5), `simulation.test.ts` (12).
- Render, Audio, UI & Scaffold: `render-helpers.test.ts` (7), `render-invariants.test.ts` (5, AST guard), `dpr-watch.test.ts` (1), `smoke.test.ts` (1), `audio.test.ts` (10), `ui.test.ts` (10).

## Locked Invariants & Gates (`npm run relay`)
- Zero DOM/Canvas/Audio in `src/engine/`; zero `shadowBlur` in `src/render/` (AST guard + relay literal check).
- `docs/HANDOFF.md` <= 40 lines; `docs/REVIEW_PACKET.md` <= 60 lines (gitignored); commits follow `docs/COMMIT_RULES.md`.
- Zero external APIs or runtime npm dependencies; QR encoder (`src/ui/qr.ts`) runs 100% locally (Versions 1–10 EC Level L).

## Next Actions (P1 Polish)
- Resume at `docs/POLISH_PLAN.md` §P1 (items 9–21): attract recovery (#9), controls/objective cue (#10), leaderboard tie/storage/initials (#11–13), audio reset cancel (#14), timeout/R4 copy (#15), HUD banner/ghost pills/QR backing (#16–18), Pages base/README/AI showcase (#19–21).
- Relay log: `docs/AI_SHOWCASE.md` updated via `npm run relay -- --log P0-Polish`.
