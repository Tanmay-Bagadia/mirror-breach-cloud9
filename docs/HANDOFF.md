# MIRROR BREACH — Rolling Task Context Handoff (Keep <= 40 Lines)

## Current State
- **Last Completed Milestone:** Milestone 0: Setup & Plan (`docs/PLAN.md`)
- **Next Milestone:** Milestone 1 — Project Scaffold, Types, Seeded Arena & 4-Corner Rotation
- **Build / Test Baseline:** Not yet initialized (no `package.json` yet; Milestone 1 scaffolds Vite + TS + Vitest)

## Verified Workspace Files & Skills
- **Root & Docs:** `LICENSE`, `README.md`, `skills-lock.json`, `docs/SPEC.md`, `docs/PLAN.md`, `docs/HANDOFF.md`, `docs/SKILLS_INSTALL_LIST.md`, `docs/PLAYBOOK_SUMMARY.md`, `docs/ANTIGRAVITY_PROMPTS_AND_TOKENS.md`, `docs/references/`
- **Installed `.agents/skills/` (5/5 cap):** `canvas-math-synth`, `game-superpowers`, `writing-plans`, `verification-before-completion`, `frontend-design`

## Key Locked Interfaces & File Paths (`docs/PLAN.md`)
- **Headless Engine (`src/engine/`, ZERO DOM/Canvas/Audio):** `types.ts` (`WORLD_WIDTH=1280`, `WORLD_HEIGHT=720`, `FIXED_DT=1/120`, `GhostTuple`, `ArenaLayout`, `EngineSnapshot`, `SimulationEvent`), `rng.ts` (`mulberry32`, `getHourlySeedKey`), `arena.ts` (`CORNER_ROTATION`, `generateArena`, `isArenaReachable`), `raycast.ts` (`computeVisibilityCone`, `hasLineOfSight`), `ghost.ts` (`GhostRecorder`, `samplePingPongFrame`), `physics.ts` (`classifyConeHit`, `movePlayerWithPillars`, `computeRoundScore`), `simulation.ts` (`MirrorBreachSimulation`, `computeAttractInput`), `leaderboard.ts`.
- **Render / Audio / UI:** `src/render/` (`palette.ts`, `sprites.ts`, `effects.ts`, `renderer.ts`, `qr.ts`), `src/audio/synth.ts` (`SoundEngine`), `src/ui/` (`hud.ts`, `proofCard.ts`), `src/main.ts`.
- **Vitest Suite (`tests/`, run with `--reporter=dot`):** `rotation.test.ts`, `seed.test.ts`, `raycast.test.ts`, `hitbox.test.ts`, `ghost.test.ts`, `simulation.test.ts`.

## Setup Blockers & Gotchas
- **Commit Rule:** Follow `docs/COMMIT_RULES.md` for all local commits.
- **Strict TS & Headless Boundary:** Enforce `noUncheckedIndexedAccess: true`; keep `src/engine/` pure Node/TS with zero browser globals.
- **Hot-Loop Bans:** Zero `ctx.shadowBlur` in `src/render/` (use pre-baked glow sprites + `0.5x` `640×360` `'lighter'` bloom canvas); zero external image/audio files.
- **Ghost & Cone Invariants:** `30Hz` recording (`GHOST_SAMPLE_STRIDE=4`, `<= 451` frames/round); `42°` lethal core inside `60°` ray-cast occluded cone; `1.2s` harmless wireframe warm-up.
- **No blockers observed** during unpack or skill installation (`npx skills add`).

## Next Chat Entry Point
- Open a fresh Antigravity chat in **Fast/Execution Mode with Helium (High)** (strictly **Neon (High) + Helium (High)** only — zero Flash, zero Hydrogen; never drop Helium below High for code; reserve **Neon (High)** for planning, Milestone 2 physics/ray-cast, and Milestone 3's initial visual match), read `docs/HANDOFF.md` + `docs/PLAN.md` (Milestone 1) + `docs/SPEC.md`, and execute **Milestone 1** (Tasks 1.1–1.2: `package.json`, `tsconfig.json`, `vitest.config.ts`, `src/engine/types.ts`, `rng.ts`, `arena.ts`, `tests/rotation.test.ts`, `tests/seed.test.ts`) verified by `npx vitest run --reporter=dot`.
