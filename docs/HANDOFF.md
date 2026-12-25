# MIRROR BREACH — Rolling Task Context Handoff (Keep <= 40 Lines)

## Current State
- **Last Completed Milestone:** Milestone 3 — Pure-Math Canvas 2D Renderer, `0.5x` Offscreen Bloom & Playable `rAF` Loop
- **Next Milestone:** Milestone 4 — Procedural Web Audio API Synthesizer (`src/audio/synth.ts`)
- **Build / Test Baseline:** `tsc --noEmit` PASS | `vitest` 10 files / 53 tests PASS | `vite build` PASS

## Completed Render & Entry Modules (`src/render/` + `src/main.ts`)
- `src/render/palette.ts`: locked `PALETTE` (`#070B14`, `#132038`, `#22D3EE`, `#F43F5E`, `#F59E0B`, `#F8FAFC`) + `hexToRgba`.
- `src/render/sprites.ts`: `BLOOM_SCALE=0.5` (`640×360`), `createGlowSpriteAtlas` (pre-baked radial orbs: cyan/crimson/gold/white + static backdrop/bloom buffers), `bakeArenaBackdrop` (obsidian floor, PCB traces, beveled hatched pillars cached once per `seedKey`).
- `src/render/effects.ts`: `RIBBON_CAPACITY=20`, `MotionRibbon` (zero-alloc `Float32Array` ring buffer, `8px->1px`), `DampedSpring`, `ParticlePool` (160 cap), `FloatingPopupPool` (12 cap), `interpolatePos`, `sampleRewindPath`, `formatRoundTimer`.
- `src/render/renderer.ts`: `CanvasRenderer` (`resize`, `render`, `resetEffects`, `setShowCanvasHud`) — ray-casted `60°` cones with distinct `42°` lethal core, `1.2s` wireframe warm-up ring, dotted patrol paths, `0.6s` white-to-crimson rewind chevrons, `3s` detonation arcs, `'lighter'` `0.5x` bloom, built-in minimal top telemetry strip & round banner.
- `src/main.ts`: live Attract Mode on boot, any-key start, `WASD`/Arrows movement, `<50ms` `R` instant reset, `12s` idle return to Attract Mode, resize on viewport or DPR changes.

## Passing Test Suites (`tests/` — 10 files / 53 tests)
- Engine: `seed.test.ts` (7), `rotation.test.ts` (2), `raycast.test.ts` (7), `hitbox.test.ts` (10), `ghost.test.ts` (5), `simulation.test.ts` (8).
- Render & Scaffold: `render-helpers.test.ts` (7), `render-invariants.test.ts` (5, AST guard), `dpr-watch.test.ts` (1), `smoke.test.ts` (1).

## Locked Invariants & Gates (`npm run relay`)
- Zero DOM/Canvas/Audio in `src/engine/` (untouched in M3); zero `shadowBlur` in `src/render/` (AST guard + relay literal check).
- `docs/HANDOFF.md` <= 40 lines; `docs/REVIEW_PACKET.md` <= 60 lines (gitignored); follow `docs/COMMIT_RULES.md`.
- Note: `src/render/bootstrap.ts` kept untouched; `src/engine/leaderboard.ts` & `src/ui/` stay for Milestone 5.

## Next Chat Entry Point (Milestone 4 — Web Audio API Procedural Synth)
- Read `docs/HANDOFF.md`, `docs/PLAN.md` (Task 4.2 Web Audio section), `docs/SPEC.md` (Sections 2 & 4.6), and `.agents/skills/canvas-math-synth/SKILL.md`.
- Implement `src/audio/synth.ts` (`SoundEngine`: `unlock()`, `setMuted(muted)`, `consumeEvents(events)`), zero external audio files.
- Enforce pentatonic pitch ladder (`261.63 * 2^(PENTATONIC[n%10]/12)`, `±1.5%` micro-detune), `12/sec` voice cap, and `0.6s` tape-rewind sawtooth + noise sweep (`220Hz -> 1320Hz`).
- Wire `SoundEngine` into `src/main.ts` (`M` mute toggle, unlock on first gesture) and add pure-math Web Audio helper Vitest tests; run `npm run relay -- --log M4`.
