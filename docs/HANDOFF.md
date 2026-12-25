# MIRROR BREACH — Rolling Task Context Handoff (Keep <= 40 Lines)

## Current State
- **Last Completed Milestone:** Milestone 0: Setup & Plan (`docs/PLAN.md`)
- **Next Milestone:** Milestone 1 — Project Scaffold, CI, Types, Seeded Arena & 4-Corner Rotation
- **Build / Test Baseline:** Not yet initialized (no `package.json` yet; Milestone 1 scaffolds Vite + TS + Vitest + CI)

## Model Routing & Discipline Rules (Helium-First — No Neon, Zero Flash)
- **Helium (xhigh):** Milestone 0 (`docs/PLAN.md`), Milestone 2 (engine, 2D ray-cast, 30Hz ghosts), Milestone 3 initial visual-match pass.
- **Helium (High):** Milestone 1 (scaffold + CI), Milestone 3 tweaks, Milestone 4 (Web Audio), Milestone 5 (HUD, Attract Mode, QR).
- **Hydrogen (High):** Rate-limit fallback only (never below High for code; zero Flash).
- **JetBrains WebStorm + Air/Junie:** Mandatory post-milestone review, Vitest hardening, and geometry audit.
- **Milestone 2+ Standing Rule:** Use `test-driven-development` (failing Vitest invariant first) and `systematic-debugging` on any failure.

## Verified Workspace Files & Active Skills (7/7)
- **Root & Docs:** `LICENSE`, `README.md`, `skills-lock.json`, `docs/SPEC.md`, `docs/PLAN.md`, `docs/HANDOFF.md`, `docs/SKILLS_INSTALL_LIST.md`, `docs/PLAYBOOK_SUMMARY.md`, `docs/ANTIGRAVITY_PROMPTS_AND_TOKENS.md`, `docs/references/`
- **Active `.agents/skills/`:** `canvas-math-synth`, `game-superpowers`, `writing-plans`, `verification-before-completion`, `frontend-design`, `test-driven-development`, `systematic-debugging`

## Key Locked Interfaces & File Paths (`docs/PLAN.md`)
- **Headless Engine (`src/engine/`, ZERO DOM/Canvas/Audio):** `types.ts` (`WORLD_WIDTH=1280`, `WORLD_HEIGHT=720`, `FIXED_DT=1/120`, `GhostTuple`, `ArenaLayout`, `EngineSnapshot`, `SimulationEvent`), `rng.ts`, `arena.ts`, `raycast.ts`, `ghost.ts`, `physics.ts`, `simulation.ts`, `leaderboard.ts`.
- **Render / Audio / UI:** `src/render/` (`palette.ts`, `sprites.ts`, `effects.ts`, `renderer.ts`, `qr.ts`), `src/audio/synth.ts` (`SoundEngine`), `src/ui/` (`hud.ts`, `proofCard.ts`), `src/main.ts`.
- **Vitest Suite (`tests/`, `--reporter=dot`):** `rotation.test.ts`, `seed.test.ts`, `raycast.test.ts`, `hitbox.test.ts`, `ghost.test.ts`, `simulation.test.ts`.

## Gotchas & Invariants
- Follow `docs/COMMIT_RULES.md`; enforce `noUncheckedIndexedAccess: true`; zero browser globals in `src/engine/`.
- Zero `ctx.shadowBlur` in `src/render/` (use pre-baked glow sprites + `0.5x` `640×360` `'lighter'` bloom canvas); zero external assets.
- `30Hz` recording (`GHOST_SAMPLE_STRIDE=4`, `<= 451` frames/round); `42°` lethal core inside `60°` occluded cone; `1.2s` warm-up.

## Next Chat Entry Point (Milestone 1)
- Open a fresh Antigravity chat in **Fast / Execution Mode with Helium (High)** (fallback only: **Hydrogen (High)**).
- Read `docs/HANDOFF.md` + `docs/PLAN.md` (Milestone 1) + `docs/SPEC.md` and execute **Milestone 1** (Vite + strict TS + Vitest + CI, `src/engine/types.ts`, `rng.ts`, `arena.ts`, `tests/rotation.test.ts`, `tests/seed.test.ts`).
- Verify with `npx vitest run --reporter=dot`, `npm run typecheck`, and `npm run build`; then run WebStorm + Air/Junie post-milestone review.
