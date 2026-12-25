# MIRROR BREACH — Rolling Task Context Handoff (Keep <= 40 Lines)

## Current State
- **Last Completed Milestone:** P0 + P1 Polish complete (`docs/POLISH_PLAN.md` items 1–19; README #20 & manual showcase story #21 deferred to final submission pass)
- **Build / Test Baseline:** `tsc --noEmit` PASS | `vitest` 12 files / 109 tests PASS | `vite build` PASS (`base: './'`)
- **Next Entry Point:** Final Junie Lite verification + README/AI showcase curation (#20–#21) + Cloudflare Pages / Vercel deployment.

## Completed Milestones (M1–M5 + P0 + P1 Polish)
- **M1–M5:** Core headless `120Hz` engine (`src/engine/`), zero-`shadowBlur` Canvas 2D renderer + `0.5x` bloom (`src/render/`), voice-capped pentatonic Web Audio (`src/audio/synth.ts`), `13vh` booth HUD + Proof Card + zero-dep ISO QR (`src/ui/`).
- **P0 Polish (1–8 resolved):**
  - Read-only shared result view (#1), monotonic `InactivityTracker` (#2), `EngineSnapshot.isAttract` ownership (#3), hourly seed rollover (#4), ISO QR Rule 3 penalty (#5), engine `renderAlpha` (#6), `60s` wall-clock cap (#7), lethal-edge epsilon (#8).
- **P1 Polish (9–19 resolved; #20–#21 deferred):**
  - **#9 Attract Recovery:** Once-per-leg `planDemoWaypoints` fallback after attract failure (no diagonal corner cutting) + lethal-cone lookahead hold (`src/engine/simulation.ts`); all 24 hourly seeds `2026-12-25-00..-23` reach clear, rewind, and `ghost_live` within 30s.
  - **#10 First-Time Cues:** Single persistent attract instruction (`WASD / arrows · take the large gold core → exit · avoid red`), `KEYBOARD REQUIRED` CTA badge, active `R RESET` hint, `CORE` canvas label, objective switch `GOLD CORE → EXIT`.
  - **#11 Tie-Break Parity:** Unified `compareLeaderboardEntries` across preview, qualification, delta, and insertion with preserved preview timestamp (`src/ui/leaderboard.ts`, `src/ui/proofCard.ts`).
  - **#12 Storage Validation:** Strict per-seed/range/integer/type check, absent-only demo fillers (no duplicates), `saveLeaderboard()` boolean result with `"Session only."` fallback feedback.
  - **#13 Initials Gate:** Exact 3-char `parseExactInitials` on Enter & SAVE click, inline warning with retained focus, `Escape` blurs without saving.
  - **#14 Audio Reset Cancel:** Tracked active/future nodes stopped at `currentTime` on `resetRunState()` with once-only cleanup; context and mute preserved (`src/audio/synth.ts`).
  - **#15 Failure & R4 Copy:** Proof card shows engine `bannerText` (`TIME EXPIRED` / `TIME CAP` / `CAUGHT`), `completeRound()` clears stale banner, R4 rewind announces `PREPARING FINAL TALLY`.
  - **#16 Reserved Banner Strip:** `.hud-banner` moved into fixed-height `.hud-banner-slot` inside `#hud-root` above `<main id="game-stage">`; arena top rim aligned to `pad = 18` (`src/render/sprites.ts`, `src/styles.css`).
  - **#17 Ghost Name Pills:** Pure `layoutGhostLabelPills` (`src/render/effects.ts`) clamps, flips above near bottom, switches to compact `G01` when crowded (`16px` mono), separates pills from each other and player.
  - **#18 Stable QR Resolution:** `drawQrToCanvas` sizes integer modules from fixed `DEFAULT_QR_TARGET_PX = 212`, aligns CSS size, and clears/hides before encoding & on error/unavailable context (`src/ui/qr.ts`).
  - **#19 Relative Base:** Added `vite.config.ts` with `base: './'`; `dist/index.html` emits `./assets/...`.

## Passing Test Suites (`tests/` — 12 files / 109 tests)
- Engine: `seed.test.ts` (8), `rotation.test.ts` (2), `raycast.test.ts` (7), `hitbox.test.ts` (11), `ghost.test.ts` (5), `simulation.test.ts` (37).
- Render, Audio, UI & Scaffold: `render-helpers.test.ts` (8), `render-invariants.test.ts` (5, AST guard), `dpr-watch.test.ts` (1), `smoke.test.ts` (1), `audio.test.ts` (11), `ui.test.ts` (13).

## Locked Invariants & Gates (`npm run relay`)
- Zero DOM/Canvas/Audio in `src/engine/`; zero `shadowBlur` in `src/render/` (AST guard + relay check).
- `docs/HANDOFF.md` <= 40 lines; `docs/REVIEW_PACKET.md` <= 60 lines (gitignored); commits follow `docs/COMMIT_RULES.md`.
- Zero external APIs or runtime npm dependencies; QR runs 100% locally.

## Next Actions
- Run final **Junie Lite verification** and browser smoke check at 1280×720 / 1920×1080.
- Complete **README (#20)** & **AI showcase case study (#21)** with live URLs, then deploy `dist/` to **Cloudflare Pages** or **Vercel**.
- Relay log: `docs/AI_SHOWCASE.md` updated via `npm run relay -- --log P1-Polish`.
