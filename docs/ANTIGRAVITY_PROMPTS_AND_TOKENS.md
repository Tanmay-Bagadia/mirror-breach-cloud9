# Antigravity Prompts, Helium Routing & Token-Efficiency Playbook

## 1. Strict Model & Mode Routing (Helium-First — Zero Flash)
This setup uses a **Helium-first pipeline** (no Neon access). **Do not use Flash for anything**, and **never drop below High for code**. Use **Hydrogen (High)** strictly as a rate-limit fallback, and run **JetBrains WebStorm + Air/Junie** after every milestone for review, Vitest hardening, and geometry audits:

| Milestone / Task | Antigravity Mode | Model | Why |
| :--- | :--- | :--- | :--- |
| **Milestone 0 (`docs/PLAN.md`)** | **Planning Mode** | **Helium (xhigh)** | Strongest architecture & interface lock; pins exact file paths, TypeScript interfaces, and test assertions upfront. |
| **Milestone 1 (Vite + TS + Vitest Scaffold + CI)** | **Fast / Execution Mode** | **Helium (High)** | Lean execution for well-defined scaffolding and CI setup; never drop below High for code. |
| **Milestone 2 (Headless Engine, Ray-Cast, 30Hz Ghosts)** | **Planning → Execution** | **Helium (xhigh)** | Hardest geometry/physics math (2D ray-cast wall occlusion, 120Hz accumulator, 30Hz ping-pong ghosts). |
| **Milestone 3 (Canvas2D Renderer & Offscreen Bloom)** | **Execution Mode** | **Helium (xhigh)** (initial visual-match pass vs `docs/references/*.png`) → **Helium (High)** (tweaks) | Highest precision for the initial reference match; lean execution for follow-up tweaks. |
| **Milestone 4 (Procedural Web Audio Synth)** | **Execution Mode** | **Helium (High)** | Self-contained Web Audio API module with exact math already pinned in `canvas-math-synth`. |
| **Milestone 5 (10-Foot HUD, Attract Mode, QR Card)** | **Execution Mode** | **Helium (High)** | Fast execution with `frontend-design` + `game-superpowers` against the locked visual spec. |
| **Rate-Limit Fallback Only** | **Execution Mode** | **Hydrogen (High)** | Fallback only when Helium hits rate limits (never below High for code; zero Flash). |
| **Post-Milestone Review, Hardening & Geometry Audit** | **JetBrains WebStorm + Air/Junie** | **Free Hackathon JetBrains AI Ultimate** | Mandatory post-milestone review, Vitest hardening, and geometry audit; builds genuine `.idea/` + `.air/`/`.junie/` evidence for Cloud9 Criterion #1 + $1,000 bonus. |

> **Standing Rule (Milestone 2+):** Always invoke **`test-driven-development`** (write a failing Vitest invariant first, then implement) and **`systematic-debugging`** on any test failure, bug, or unexpected behavior before proposing fixes.

---

## 2. Efficient Token-Usage Methods (Cut Token Burn by 60–70%)
1. **Mandatory `docs/HANDOFF.md` Auto-Context Protocol (1 Task = 1 Fresh Chat):**
   - Never let a single Antigravity chat grow past 1 milestone (long histories re-send tens of thousands of stale tokens on every turn and degrade code quality).
   - Every prompt below forces Antigravity to **automatically overwrite `docs/HANDOFF.md` (`<= 40 lines`)** at the end of the task with exact files created, key exported signatures, passing test counts, discovered gotchas, and the next task's entry point.
   - Every new chat boots by reading **only `docs/HANDOFF.md`** + the specific section of `docs/SPEC.md` / `docs/PLAN.md` it needs.
2. **Surgical File & Section Pointers (Never Paste Code into Chat):**
   - Always reference exact file paths and section numbers (e.g., *"Read `docs/SPEC.md` Sections 4–5"*). Never paste long files or terminal logs into prompts.
3. **Keep Active Skills Minimal (7 Max):**
   - Every skill in `.agents/skills/` adds metadata to every turn. Keep only these 7 core skills active (`canvas-math-synth`, `game-superpowers`, `writing-plans`, `verification-before-completion`, `frontend-design`, `test-driven-development`, `systematic-debugging`).
4. **Compact Test Output & Targeted Runs:**
   - Run single-file tests first (`npx vitest run tests/raycast.test.ts --reporter=dot`) while iterating, and run the full suite (`npx vitest run --reporter=dot`) once at milestone completion—avoiding giant verbose stack dumps in context.
5. **Diff-Only Edits & Small Modules (`<= 250 lines/file`):**
   - Split `src/engine/` and `src/render/` into small single-responsibility files (`raycast.ts`, `ghost.ts`, `bloom.ts`, `hud.ts`). Smaller files mean cheaper reads and exact surgical edits instead of full-file rewrites.
6. **Verify Headless Before Opening the Browser:**
   - Fix all math/state bugs via Vitest in milliseconds before invoking browser visual checks (browser screenshots are token-heavy—use them only once per visual milestone to verify against `docs/references/`).
7. **Effort Floor:**
   - *Never drop Helium (or Hydrogen fallback) below High for coding tasks (Medium drops Terminal-Bench sharply).*

---

## 3. Standard Auto-Handoff Suffix (Appended to Every Task)
Every prompt below ends with this mandatory rule so you never have to manually summarize context between chats:
> *"Before finishing, overwrite `docs/HANDOFF.md` (strictly `<= 40 lines`, dense bullets only) with: (1) Completed milestone & verified test/build command results, (2) Created/modified files and key exported types/functions, (3) Any edge-case fixes or constants locked during this task, and (4) Exact next milestone + files to read first in the next fresh chat."*

---

## 4. Copy-Paste Milestone Prompts for Antigravity

### Prompt 0 — Generate `docs/PLAN.md` *(Planning Mode · Helium (xhigh) · Fresh Chat)*
```text
Read `docs/HANDOFF.md` and `docs/SPEC.md`. Use the `writing-plans` skill.
Create `docs/PLAN.md` breaking MIRROR BREACH into 5 small, independently testable milestones (keep every source file focused and <= 250 lines):
1. Project scaffold (Vite + strict TypeScript + Vitest + CI + MIT LICENSE check)
2. Headless engine (`src/engine/`): 120Hz accumulator, 4-corner rotation, Mulberry32 hourly seed, 30Hz quantized ping-pong ghost recorder, 2D ray-cast sight-cone occlusion, inset hitboxes, and all 5 Vitest test files
3. Pure-math Canvas2D renderer (`src/render/`): offscreen 0.5x bloom (NO shadowBlur), hatched pillars, cyan ribbon trail, crimson occluded laser cones, 45ms hit-stop, and 0.6s tape-rewind morph
4. Procedural Web Audio synth (`src/audio/`): pentatonic pitch ladder, graze sparks, tape-rewind sweep, voice cap 12/s
5. Booth UX (`src/ui/`): 10-foot HUD, YOU vs #1 BOOTH pace bar, >12s AI Attract Mode, <50ms R restart, 3s end-of-run detonation, and 1-click emoji + QR Run-Story Card.

Pin exact file paths, TypeScript interfaces, and concise verification commands (`--reporter=dot`) for every task. Do not write application code yet.
Before finishing, overwrite `docs/HANDOFF.md` (strictly <= 40 lines) with the completed milestone, key interfaces locked in `docs/PLAN.md`, and the exact entry instruction for Milestone 1.
```

### Prompt 1 — Scaffold Repo *(Fast / Execution Mode · Helium (High) · Fresh Chat)*
```text
Read `docs/HANDOFF.md` and `docs/PLAN.md` Milestone 1 only.
Initialize Vite + strict TypeScript + Vitest + CI in the workspace root with minimal dependencies (zero heavy game engines). Add npm scripts `dev`, `build`, `typecheck`, and `test` (`vitest run --reporter=dot`).
Follow `verification-before-completion`: run `npm run typecheck && npm run build` and confirm exit code 0.
Before finishing, overwrite `docs/HANDOFF.md` (strictly <= 40 lines) with created files, verified command output, and the exact entry instruction for Milestone 2.
```

### Prompt 2 — Headless Engine & Unit Tests *(Planning → Execution · Helium (xhigh) · Fresh Chat)*
```text
Read `docs/HANDOFF.md`, `docs/SPEC.md` Sections 4, 5, and 7, and `docs/PLAN.md` Milestone 2.
Follow `test-driven-development` (write each failing Vitest invariant first) and use `systematic-debugging` on any failure.
Implement the entire headless simulation under `src/engine/` (small modular files <= 250 lines each, zero DOM/Canvas dependencies).
Enforce:
- 1/120s fixed physics step
- 4-corner rotating spawns/exits + 1.2s harmless ghost warm-up
- 30Hz quantized `[x, y, angleDeg]` ping-pong ghost playback
- True 2D ray-cast visibility polygon clipping for 60° laser cones against cover pillars (70% lethal inner core, 30% outer GRAZE fringe)
- Mulberry32 hourly deterministic seed with BFS-verified open paths.
Write and run all 5 Vitest suites under `tests/` (`npx vitest run --reporter=dot`). Follow `verification-before-completion`: run `npm test && npm run typecheck` and show actual passing output.
Before finishing, overwrite `docs/HANDOFF.md` (strictly <= 40 lines) with exported engine types/APIs, test pass counts, any tuned constants, and the exact entry instruction for Milestone 3.
```

### Prompt 3 — Pure-Math Canvas2D Renderer *(Execution Mode · Helium (xhigh) → Helium (High) · Fresh Chat)*
```text
Read `docs/HANDOFF.md`, `docs/SPEC.md` Sections 3 & 5, and `docs/PLAN.md` Milestone 3.
Inspect `docs/references/concept_round3_gameplay.png` and `docs/references/concept_rewind_transition.png`.
Use the `canvas-math-synth` and `game-superpowers` skills (and `test-driven-development` / `systematic-debugging` for any logic invariant or failure) to build `src/render/` in pure HTML5 Canvas 2D:
- Exact palette (#070B14, #132038, #22D3EE, #F43F5E, #F59E0B)
- Strictly ZERO `ctx.shadowBlur` in the render loop — use pre-baked glow sprites + a half-res 0.5x offscreen bloom canvas with `lighter` compositing
- Hatched cover pillars, 20-point tapered cyan ribbon trail, rotating concentric gold Data Core, dotted red ghost paths, wall-occluded crimson laser cones, 45ms hit-stop, and the 0.6s tape-rewind morph with `<<<` chevrons and `ROUND X — YOUR RUN Y NOW HUNTS YOU` banner.
Verify once in the browser at 60 FPS with zero console errors, then run `npm run typecheck && npm run build`.
Before finishing, overwrite `docs/HANDOFF.md` (strictly <= 40 lines) with renderer modules, verified FPS/build status, and the exact entry instruction for Milestone 4.
```

### Prompt 4 — Procedural Web Audio Synth *(Execution Mode · Helium (High) · Fresh Chat)*
```text
Read `docs/HANDOFF.md` and `docs/PLAN.md` Milestone 4.
Use the `canvas-math-synth` skill (plus `test-driven-development` / `systematic-debugging` for any pure logic or failure) to implement `src/audio/synth.ts` using pure Web Audio API (zero external audio files):
- Unlock cleanly on first user input + mute toggle (`M`)
- Pentatonic pitch-escalating chime ladder (`±1.5%` micro-detune, capped at 12 voices/sec) for Core pickups, Shards, and `GRAZE +x1`
- Crisp `0.6s` tape-rewind sweep synced to `AudioContext.currentTime`
- Sub-bass thump for round bank and 3s end-of-run detonation cascade.
Wire into game events and run `npm run typecheck && npm run build`.
Before finishing, overwrite `docs/HANDOFF.md` (strictly <= 40 lines) with audio module exports, verified build status, and the exact entry instruction for Milestone 5.
```

### Prompt 5 — 10-Foot Booth HUD, Attract Mode & Viral Proof Card *(Execution Mode · Helium (High) · Fresh Chat)*
```text
Read `docs/HANDOFF.md`, `docs/SPEC.md` Section 6, and `docs/PLAN.md` Milestone 5.
Use the `frontend-design` and `game-superpowers` skills (plus `test-driven-development` / `systematic-debugging` for any state invariant or failure) to implement `src/ui/` matching the clean top HUD in `docs/references/concept_round3_gameplay.png`:
- 10-foot readable top bar (`ROUND X/4`, timer, `YOU vs #1 BOOTH` live pace bar, Score & Multiplier)
- Instant `<50ms` `R` key full-run restart with zero confirmation modals
- Auto-triggered live AI **Attract Mode** after `>12s` idle cycling the Top-5 3-letter-initial booth leaderboard (`localStorage`)
- End-of-run screen with 3s detonation finale, exact point delta to next rank, 1-click spoiler-free 5-line emoji Run-Story Grid, and dynamic QR code proof card.
Verify once in the browser (60 FPS, zero console errors) and run `npm test && npm run build`.
Before finishing, overwrite `docs/HANDOFF.md` (strictly <= 40 lines) with final verification evidence and remaining polish items for JetBrains WebStorm + Air/Junie.
```

### Prompt 6 — JetBrains WebStorm + Air/Junie Post-Milestone Pass (For $1,000 AI Workflow Bonus)
Run in **JetBrains WebStorm** with **Air/Junie** (free hackathon JetBrains AI Ultimate trial) after every milestone:
1. Review diffs, audit TypeScript strictness, and verify zero per-frame allocations in `src/render/` and `src/engine/`.
2. Harden Vitest coverage (including 144Hz frame accumulation and viewport resize scaling) and run a geometry audit on ray-cast occlusion and hitboxes.
3. Capture 3–4 short screenshots/clips of WebStorm + Air/Junie in action and write `AI_SHOWCASE.md` documenting your workflow.
