# MIRROR BREACH — Rolling Task Context Handoff (Keep <= 40 Lines)

## Current State
- **Last Completed Milestone:** Milestone 1 — verified and pushed (Vite + Strict TS + Vitest Scaffold + Relay CI)
- **Next Milestone:** Milestone 2 — Headless Engine (`src/engine/`: types, RNG, arena, 2D ray-cast, 30Hz ghosts, 120Hz sim)
- **Build / Test Baseline:** `tsc --noEmit` PASS | `vitest` 2 files / 6 tests PASS | `vite build` PASS

## Model Routing & Discipline Rules (Helium-First — No Neon, Zero Flash)
- **Helium (xhigh):** Milestone 2 (engine, 2D ray-cast, 30Hz ghosts, TDD first), Milestone 3 initial visual-match pass.
- **Helium (High):** Milestone 1 (done), Milestone 3 tweaks, Milestone 4 (Web Audio), Milestone 5 (HUD, Attract, QR).
- **Hydrogen (High):** Rate-limit fallback only (never below High for code; zero Flash).
- **Milestone 2+ Standing Rule:** Use `test-driven-development` (failing Vitest invariant first) and `systematic-debugging` on any failure.

## Created / Verified Files (Milestone 1)
- **Config & CI:** `package.json`, `package-lock.json`, `tsconfig.json` (`strict`, `noUncheckedIndexedAccess`), `vitest.config.ts`, `.github/workflows/ci.yml`, `.gitignore` (`docs/REVIEW_PACKET.md`)
- **Relay & Logs:** `scripts/relay.mjs` (`npm run relay`), `docs/AI_SHOWCASE.md` (`--log M1`), `docs/REVIEW_PACKET.md` (gitignored, <= 60 lines)
- **App Skeleton:** `index.html`, `src/styles.css`, `src/main.ts`, `src/render/bootstrap.ts` (`1280×720` DPR canvas on `#070B14`)
- **Empty Module Dirs & Tests:** `src/engine/`, `src/audio/`, `src/ui/`, `tests/smoke.test.ts` (1) and `tests/render-invariants.test.ts` (5)

## Locked Invariants & Gates (`npm run relay`)
- Zero DOM/Canvas/Audio globals inside `src/engine/`; zero `shadowBlur` access in `src/render/` (AST Vitest guard; relay has a literal text check).
- `docs/HANDOFF.md` <= 40 lines (enforced by `relay.mjs`); `docs/REVIEW_PACKET.md` <= 60 lines.
- Follow `docs/COMMIT_RULES.md`; keep `docs/AI_SHOWCASE.md`, `.agents/skills/`, `LICENSE` tracked.
- `30Hz` recording (`GHOST_SAMPLE_STRIDE=4`, `<= 451` frames/round); `42°` lethal core inside `60°` occluded cone; `1.2s` warm-up.

## Next Chat Entry Point (Milestone 2 — Helium xhigh, TDD First)
- Open a fresh Antigravity chat with **Helium (xhigh)** (fallback only: **Hydrogen (High)**).
- Read `docs/HANDOFF.md`, `docs/PLAN.md` (Types + Milestone 1/2 engine tasks), and `docs/SPEC.md` (Sections 4–5 & 7).
- Follow `test-driven-development`: write failing Vitest invariants first (`rotation.test.ts`, `seed.test.ts`, `raycast.test.ts`, `hitbox.test.ts`, `ghost.test.ts`, `simulation.test.ts`).
- Implement headless `src/engine/` modules (`types.ts`, `rng.ts`, `arena.ts`, `raycast.ts`, `ghost.ts`, `physics.ts`, `simulation.ts`, `leaderboard.ts`) with zero DOM imports.
- Finish with `npm run relay -- --log M2` and clean atomic commits per `docs/COMMIT_RULES.md`.
