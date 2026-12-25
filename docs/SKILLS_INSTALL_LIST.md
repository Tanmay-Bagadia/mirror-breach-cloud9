# Verified Public Agent Skills to Install (Keep Total <= 7 Skills)

Antigravity auto-discovers skills in `<workspace-root>/.agents/skills/<skill-name>/SKILL.md`.
Your custom `canvas-math-synth` skill is already placed in `.agents/skills/canvas-math-synth/`.

Install ONLY these **6 language-agnostic public skills** into `.agents/skills/`:

1. **Game Craft & Feel Audit:** `game-superpowers`
   - Repo: https://github.com/mike007jd/game-superpowers (`skills/game-superpowers/`)
   - Why: Compact MIT skill covering gameplay, presentation, player experience, and runtime polish.
2. **Spec-to-Plan Decomposition:** `writing-plans`
   - Repo: https://github.com/obra/superpowers (`skills/writing-plans/`)
   - Why: Converts `docs/SPEC.md` into unambiguous, checkable task steps with exact signatures and tests.
3. **Zero-Slop Verification Gate:** `verification-before-completion`
   - Repo: https://github.com/obra/superpowers (`skills/verification-before-completion/`)
   - Why: Blocks "should work" claims—forces running `npm test` and `npm run build` and checking exit code 0.
4. **Anti-Template UI Polish:** `frontend-design`
   - Repo: https://github.com/anthropics/skills (`skills/frontend-design/`)
   - Why: Eliminates generic AI-template HUDs; enforces intentional typography and high-contrast layout.
5. **Test-First Discipline (Milestone 2+):** `test-driven-development`
   - Repo: https://github.com/obra/superpowers (`skills/test-driven-development/SKILL.md`)
   - Why: Enforces writing a failing Vitest invariant before implementing engine/math features or bugfixes.
6. **Root-Cause Failure Triage (Milestone 2+):** `systematic-debugging`
   - Repo: https://github.com/obra/superpowers (`skills/systematic-debugging/SKILL.md`)
   - Why: Blocks speculative guesswork—requires isolating root cause with evidence before changing code on any failure.

## Explicitly Excluded (Stress-Test Catch)
- **Do NOT install `danicat/skills` raw** (`game-design`, `sprite-design`, `procedural-sfx`) — those skills are authored for **Go + Ebitengine** and will pollute a TypeScript + Vite + Canvas2D workspace. Their pure-math Canvas2D and Web Audio equivalents are already cleanly captured in `.agents/skills/canvas-math-synth/SKILL.md`.
