# MIRROR BREACH — Rolling Task Context Handoff (Keep <= 40 Lines)

## Current State
- **Last Completed Milestone:** Booth viewport and Proof Card fixes (720p HUD, mobile leaderboard and keyboard guidance, copy link, 40s run-card idle timeout).
- **Relay Baseline:** `tsc --noEmit` PASS | `vitest` 13 test files / 144 tests PASS | `vite build` PASS (`base: './'`) | `shadowBlur` 0 hits | `HANDOFF.md` 32/40 lines.
- **Next Entry Point:** Browser smoke check at 1280×720 / 1920×1080 + README/AI showcase curation (#20–#21) + deployment.

## Completed Milestones (M1–M5 + P0/P1 + Gameplay Upgrade + Visual-Overhaul)
- **M1–M5:** Headless `120Hz` engine (`src/engine/`), zero-`shadowBlur` Canvas 2D renderer (`src/render/`), voice-capped pentatonic Web Audio (`src/audio/synth.ts`), `12vh` booth HUD + Proof Card + zero-dep ISO QR (`src/ui/`).
- **P0 + P1 Polish (1–19 resolved; #20–#21 deferred):**
  - Read-only shared view, monotonic inactivity, `isAttract`, hourly rollover, ISO QR Rule 3, `renderAlpha`, `60s` cap, attract recovery across 24 seeds, first-time cues, tie-break parity, storage validation, initials gate, audio reset cancel, reserved banner strip, ghost name pills, stable QR resolution, `base: './'`.
- **Gameplay Upgrade (5/5 complete):**
  - Empty vaults (`VAULT RECORD: UNCLAIMED`), Phase Dash (`Space`/`Shift`, `dashFrames` ghost replay, `PHASE GRAZE`), `120ms` lock-on grace + `CLOSE CALL`, `3` deterministic Risk Shards/round, 4-round escalating Web Audio.
- **Visual-Overhaul (Daylight Architectural Blueprint):**
  - **Surface & 2.5D Architecture (`src/render/sprites.ts`, `palette.ts`):** Matte alabaster `#EFECE6`, startup-baked `128x128` deterministic grain `CanvasPattern`, `#DDD7CC` drafting grid, 2.5D extruded charcoal blocks (`#181B22`/`#2A2F3A`/`#14171D`, `1.045x` outward projection from center), unified hard-edge cast shadows (`rgba(24, 27, 34, 0.16)`).
  - **Actors, Cones & Pickups (`src/render/renderer.ts`):** Cloud9 Blue `#009EE2` player & ghost trails with `#0A2538` outlines, dash squash-stretch & afterimages, radial dash-ready ring; Signal Crimson `#E62626` cones with startup-baked animated 45° diagonal hazard-hatch `CanvasPattern`; Matte Gold `#D99200` rotating octagon Core vs. diamond Risk Shards; `120ms` tightening crimson reticle + screen-edge vignette.
  - **Game Feel & Rewind (`src/render/effects.ts`, `renderer.ts`, `main.ts`):** Tiered `small`/`medium`/`large` feedback, summed-sine `trauma²` shake & shared-deadline `45ms` `HitStopController` decaying on `unscaledDt`, `easeOutBack` world-space popups (`PHASE GRAZE`, `CLOSE CALL +500`, `SHARD +300`), Chronos Rewind horizontal scanline slice-offsets + `3px` RGB chromatic split.
  - **Swiss Brutalist UI (`src/ui/hud.ts`, `proofCard.ts`, `qr.ts`, `styles.css`, `index.html`):** `#F7F4EE` cards, `#14171D` ink, `2px` solid borders, `#009EE2` CTAs, `#E62626` danger accents, `#FFFFFF`/`#14171D` QR block; bottom controls, `YOUR PAST PATHS BECOME LASER GHOSTS · CORE → EXIT` Attract hook, and demo-only score labels.

## Passing Test Suites (`tests/` — 13 test files / 144 tests)
- Engine: `seed.test.ts` (8), `rotation.test.ts` (2), `raycast.test.ts` (7), `hitbox.test.ts` (11), `ghost.test.ts` (6), `simulation.test.ts` (42).
- Render, Audio, UI & Scaffold: `render-helpers.test.ts` (10), `render-invariants.test.ts` (5, AST guard), `dpr-watch.test.ts` (1), `smoke.test.ts` (1), `audio.test.ts` (13), `ui.test.ts` (28), `main-input.test.ts` (10).

## Locked Invariants & Gates (`npm run relay`)
- Zero DOM/Canvas/Audio in `src/engine/`; zero `shadowBlur` in `src/render/` (AST guard + relay check).
- `docs/HANDOFF.md` <= 40 lines; `docs/REVIEW_PACKET.md` <= 60 lines (gitignored); commits follow `docs/COMMIT_RULES.md`.
- Zero external assets, APIs, or runtime npm dependencies; QR runs 100% locally.

## Next Actions
- Visual smoke check at 1280×720 / 1920×1080 (verify 2.5D pillars, animated hatch cones, rewind glitch, Swiss HUD, Proof Card).
- Complete **README (#20)** & **AI showcase case study (#21)** with live URLs, then deploy `dist/`.
- See `docs/AI_SHOWCASE.md` for the blind playtest, regression tests and live Chrome viewport audit.
