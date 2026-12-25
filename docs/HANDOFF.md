# MIRROR BREACH — Rolling Task Context Handoff (Keep <= 40 Lines)

## Current State
- **Last Completed Milestone:** Milestone 4 — Pure-Math Web Audio API Synthesizer (`src/audio/synth.ts`) + `src/main.ts` Hook
- **Next Milestone:** Milestone 5 — 10-Foot Booth HUD, Attract Mode Leaderboard & Viral QR Proof Card
- **Build / Test Baseline:** `tsc --noEmit` PASS | `vitest` 11 files / 63 tests PASS | `vite build` PASS

## Completed Audio & Entry Modules (`src/audio/` + `src/main.ts`)
- `src/audio/synth.ts`: zero external audio files, strict TS (zero `any`), lazy `AudioContext` unlock/resume with headless/blocked-audio safety, ended-source cleanup for transient nodes, `DynamicsCompressorNode` limiter -> `masterGain` (`MASTER_GAIN_LEVEL = 0.45`).
- Pure-math exports: `PENTATONIC_SEMITONES`, `BASE_PENTATONIC_FREQ_HZ`, `MAX_VOICES_PER_SEC` (`12/sec`), `REWIND_FREQ_START_HZ` (`220`), `REWIND_FREQ_END_HZ` (`1320`), `computeDetuneRatio` (`±1.5%`), `computePentatonicFreq`, `computeRewindSweepFreq`, `computeEnvelopeGain`, `VoiceLimiter`.
- `SoundEngine`: `unlock()`, `isUnlocked()`, `isMuted()`, `setMuted()`, `toggleMute()`, `resetRunState()`, `consumeEvents(events)` wired for `core_pickup`, `shard_pickup`, `graze`, `round_clear` (`45ms` latch), `rewind_start` (`0.6s` bandpass sawtooth + noise `220->1320Hz`), `ghost_live`, `player_caught`, `detonation_tick`, `full_breach`.
- `src/main.ts`: unlocks synth on first `keydown`/`pointerdown`, `KeyM` mute toggle, `resetRunState()` on `R` instant reset, consumes `nextSnap.events` outside `'attract'`.

## Completed Render Modules (`src/render/`)
- `palette.ts` (`PALETTE`, `hexToRgba`), `sprites.ts` (`BLOOM_SCALE=0.5`, `createGlowSpriteAtlas`, `bakeArenaBackdrop`), `effects.ts` (`MotionRibbon`, `DampedSpring`, `ParticlePool`, `FloatingPopupPool`), `renderer.ts` (`CanvasRenderer`, zero `shadowBlur`).

## Passing Test Suites (`tests/` — 11 files / 63 tests)
- Engine: `seed.test.ts` (7), `rotation.test.ts` (2), `raycast.test.ts` (7), `hitbox.test.ts` (10), `ghost.test.ts` (5), `simulation.test.ts` (8).
- Render, Audio & Scaffold: `render-helpers.test.ts` (7), `render-invariants.test.ts` (5, AST guard), `dpr-watch.test.ts` (1), `smoke.test.ts` (1), `audio.test.ts` (10).

## Locked Invariants & Gates (`npm run relay`)
- Zero DOM/Canvas/Audio in `src/engine/`; zero `shadowBlur` in `src/render/` (AST guard + relay literal check).
- `docs/HANDOFF.md` <= 40 lines; `docs/REVIEW_PACKET.md` <= 60 lines (gitignored); follow `docs/COMMIT_RULES.md`.

## Next Chat Entry Point (Milestone 5 — 10-Foot HUD, Leaderboard & QR Proof Card)
- Read `docs/HANDOFF.md`, `docs/PLAN.md` (Milestone 5 section), and `docs/COMMIT_RULES.md`.
- Create `src/engine/leaderboard.ts` (Top-5 model, rank delta, 5-line Run-Story Grid, share URL) + `src/render/qr.ts` (zero-dep QR encoder/draw).
- Create `src/ui/hud.ts` (`>=12vh` top bar, `>=48px` type, `YOU vs #1 BOOTH` pace bar, Attract Mode leaderboard ticker) and `src/ui/proofCard.ts` (rank delta, copy story, QR canvas, 3-letter initials in `localStorage`).
- Update `index.html`, `src/styles.css`, and `src/main.ts` (`setShowCanvasHud(false)`, HUD/ProofCard wiring, mute indicator); add leaderboard/QR tests and run `npm run relay -- --log M5`.
