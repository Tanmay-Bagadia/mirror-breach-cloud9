# MIRROR BREACH — Rolling Task Context Handoff (Keep <= 40 Lines)

## Current State
- **Last Completed Milestone:** Task 2 — Session-locked callsigns, anti-spoofing, booth-safe filter & auto-save PB dedup.
- **Relay Baseline:** `npm run relay` PASS | `tsc --noEmit` | `vitest` 16 files / 225 tests | `vite build` | render guardrails.
- **#20 DONE:** [README](../README.md) with [Play Live](https://tanmay-bagadia.github.io/mirror-breach-cloud9/), gameplay GIF and five screenshots in `docs/media/` only.
- **#21 DONE:** [AI Showcase](AI_SHOWCASE.md) with WebStorm + Junie [plans](../.junie/plans/), commit evidence and blind QA (7.5/10 → 8.5/10).
- **Booth:** Demo opens in R2 with one live ghost; keyboard/gamepad starts fresh R1. `?mode=board` follows same-profile hourly scores via BroadcastChannel and storage events. Rank #1 runs also store compact, harmless 15Hz rival tracks per seed.
- **Proof:** Shared clock rounding, filled clear diamonds, graze guidance, full pace bar, movement focus release and read-only mobile `WATCH LIVE DEMO`.
- **Chrome:** 1080p first frame + independent board transports, 720p initials (75px below Retry), 1024px clock gap (36px), 390px touch (10px margins). QR and copied link match.

## Completed Milestones (M1–M5 + P0/P1 + Gameplay Upgrade + Visual-Overhaul + I1)
- **M1–M5:** Headless `120Hz` engine (`src/engine/`), zero-`shadowBlur` Canvas 2D renderer (`src/render/`), voice-capped pentatonic Web Audio (`src/audio/synth.ts`), `12vh` booth HUD + Proof Card + zero-dep ISO QR (`src/ui/`).
- **P0 + P1 Polish (1–19 resolved):**
  - Read-only shared view, monotonic inactivity, `isAttract`, hourly rollover, ISO QR Rule 3, `renderAlpha`, `60s` cap, attract recovery across 24 seeds, first-time cues, tie-break parity, storage validation, initials gate, audio reset cancel, reserved banner strip, ghost name pills, stable QR resolution, `base: './'`.
- **Gameplay Upgrade (5/5 complete):**
  - Empty vaults (`VAULT RECORD: UNCLAIMED`), Phase Dash (`Space`/`Shift`, `dashFrames` ghost replay, `PHASE GRAZE`), `120ms` lock-on grace + `CLOSE CALL`, `3` deterministic Risk Shards/round, 4-round escalating Web Audio.
- **Visual-Overhaul (Daylight Architectural Blueprint):**
  - **Surface & 2.5D Architecture (`src/render/sprites.ts`, `palette.ts`):** Matte alabaster `#EFECE6`, startup-baked `128x128` deterministic grain `CanvasPattern`, `#DDD7CC` drafting grid, 2.5D extruded charcoal blocks (`#181B22`/`#2A2F3A`/`#14171D`, `1.045x` outward projection from center), unified hard-edge cast shadows (`rgba(24, 27, 34, 0.16)`).
  - **Actors, Cones & Pickups (`src/render/renderer.ts`):** Cloud9 Blue `#009EE2` player & ghost trails with `#0A2538` outlines, dash squash-stretch & afterimages, radial dash-ready ring; Signal Crimson `#E62626` cones with startup-baked animated 45° diagonal hazard-hatch `CanvasPattern`; Matte Gold `#D99200` rotating octagon Core vs. diamond Risk Shards; `120ms` tightening crimson reticle + screen-edge vignette.
  - **Game Feel & Rewind (`src/render/effects.ts`, `renderer.ts`, `main.ts`):** Tiered `small`/`medium`/`large` feedback, summed-sine `trauma²` shake & shared-deadline `45ms` `HitStopController` decaying on `unscaledDt`, `easeOutBack` world-space popups (`PHASE GRAZE`, `CLOSE CALL +500`, `SHARD +300`), Chronos Rewind horizontal scanline slice-offsets + `3px` RGB chromatic split.
  - **Swiss Brutalist UI (`src/ui/hud.ts`, `proofCard.ts`, `qr.ts`, `styles.css`, `index.html`):** `#F7F4EE` cards, `#14171D` ink, `2px` solid borders, `#009EE2` CTAs, `#E62626` danger accents, `#FFFFFF`/`#14171D` QR block; bottom controls, `YOUR PAST PATHS BECOME LASER GHOSTS · CORE → EXIT` Attract hook, and demo-only score labels.

## Passing Test Suites (`tests/` — 16 Vitest files / 225 tests)
- Engine: `seed.test.ts`, `rotation.test.ts`, `raycast.test.ts`, `hitbox.test.ts`, `ghost.test.ts`, `simulation.test.ts`, `shatter-sim.test.ts`.
- Render, Audio, UI & Scaffold: `render-helpers.test.ts`, `render-invariants.test.ts` (AST guard), `dpr-watch.test.ts`, `smoke.test.ts`, `audio.test.ts`, `ui.test.ts`, `leaderboard-session.test.ts`, `main-input.test.ts`, `board.test.ts`.
- Browser: `/tests/attract-layout.html` on the dev server checks 1366×768 marker clearance with 0–5 rows.

## Locked Invariants & Gates (`npm run relay`)
- Zero DOM/Canvas/Audio in `src/engine/`; zero `shadowBlur` in `src/render/` (AST guard + relay check).
- `docs/HANDOFF.md` <= 40 lines; `docs/REVIEW_PACKET.md` <= 60 lines (gitignored); commits follow `docs/COMMIT_RULES.md`.
- Zero external assets, APIs, or runtime npm dependencies; QR runs 100% locally.

## Next Actions
- Record and publish the `< 3 min` YouTube demo.
- Submit the game and demo on Devpost.
