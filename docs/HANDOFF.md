# MIRROR BREACH — Rolling Task Context Handoff (Keep <= 40 Lines)

## Current State
- **Last Completed Milestone:** Milestone 2 — Headless Engine (`src/engine/`) + 6 Engine Vitest Suites (TDD verified)
- **Next Milestone:** Milestone 3 — Canvas 2D Renderer & `0.5x` Offscreen Bloom (`src/render/`: palette, sprites, effects, renderer)
- **Build / Test Baseline:** `tsc --noEmit` PASS | `vitest` 8 files / 45 tests PASS | `vite build` PASS

## Completed Engine Modules (`src/engine/` — Zero DOM/Canvas/Audio)
- `types.ts`: locked constants (`FIXED_DT=1/120`, `MAX_FRAME_DT=0.05`, `VISUAL_CONE_DEG=60`, `LETHAL_CONE_DEG=42`, `CONE_RANGE_PX=340`, `GHOST_WARMUP_S=1.2`, `HITSTOP_S=0.045`, `REWIND_DURATION_S=0.6`, `DETONATION_DURATION_S=3.0`, `MAX_GHOST_FRAMES=451`) & types (`Vec2`, `Rect`, `InputState`, `GhostTuple`, `GhostTrack`, `ActiveGhost`, `TurretState`, `CollectibleEntity`, `ArenaLayout`, `SimulationEvent`, `RoundHistoryEntry`, `EngineSnapshot`).
- `rng.ts`: `getHourlySeedKey(date?)`, `hashSeedKey(key)` (FNV-1a), `mulberry32(seed)`.
- `arena.ts`: `CORNER_ROTATION` (4 distinct non-overlapping corners), 4 symmetric cover templates (vault-stable across Rounds 1–4), inner-60% Core + 2 Gold Shards + central turret, `isArenaReachable`, `generateArena`.
- `raycast.ts`: `normalizeAngleRad/Deg`, `shortestAngleDiffRad`, `rectToSegments`, `castRayToSegments`, `computeVisibilityCone`, `hasLineOfSight` (`±0.0001 rad` corner rays, zero pillar bleed).
- `physics.ts`: `classifyConeHit` (`75%` hurtbox, `42°` lethal core, `18°`/`12px` graze fringe, LOS-gated), `movePlayerWithPillars`, `computeRoundScore`.
- `ghost.ts`: `GhostRecorder` (`30Hz` every 4 ticks, integer tuples `<= 451`), `samplePingPongFrame` (bounded cycle phase, safe bounds, `+180°` reverse).
- `simulation.ts`: `MirrorBreachSimulation` (`startRun`, `startAttractMode`, `stepFrame`, `getSnapshot`), `computeAttractInput`; round timer derives from 120Hz tick index.

## Passing Test Suites (`tests/` — 8 files / 45 tests)
- `seed.test.ts` (7), `rotation.test.ts` (2), `raycast.test.ts` (7), `hitbox.test.ts` (10), `ghost.test.ts` (5), `simulation.test.ts` (8, uses `tests/helpers/navigate.ts`), `smoke.test.ts` (1), `render-invariants.test.ts` (5).

## Locked Invariants & Gates (`npm run relay`)
- Zero DOM/Canvas/Audio globals inside `src/engine/`; zero `shadowBlur` in `src/render/` (AST guard + relay literal check).
- `docs/HANDOFF.md` <= 40 lines; `docs/REVIEW_PACKET.md` <= 60 lines (gitignored); follow `docs/COMMIT_RULES.md`.
- Note: `src/engine/leaderboard.ts` remains deferred to Milestone 5 per `docs/PLAN.md`.

## Next Chat Entry Point (Milestone 3 — Canvas 2D Renderer & Offscreen Bloom)
- Read `docs/HANDOFF.md`, `docs/PLAN.md` (Milestone 4 section), `docs/SPEC.md` (Sections 3, 4.6, 5), and `.agents/skills/canvas-math-synth/SKILL.md`.
- Implement `src/render/palette.ts`, `src/render/sprites.ts` (pre-baked radial glow sprites + `640×360` bloom canvas), `src/render/effects.ts` (`MotionRibbon`, `DampedSpring`, `ParticlePool`), and `src/render/renderer.ts` consuming `EngineSnapshot` only.
- Wire `CanvasRenderer` into `src/main.ts` (`rAF` + alpha interpolation), keep zero `shadowBlur`, verify via `npm run relay -- --log M3`.
