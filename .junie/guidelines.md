# Project Guidelines

- Keep `src/engine/` headless, deterministic, and pure math at a fixed 120 Hz.
- Do not import DOM, Canvas, or Audio APIs into `src/engine/`.
- Keep the Daylight Architectural Blueprint renderer in Canvas 2D; do not use `ctx.shadowBlur` in `src/render/`.
- Preserve the AST-enforced render invariant and its regression test.
- Keep runtime dependencies at zero; production `dist/` may contain only HTML, JavaScript, and CSS.
- For behavior changes, add a failing Vitest regression first, verify Red, implement the smallest fix, then verify Green.
- Run `npm run relay` before each commit; it gates TypeScript, Vitest, production build, render guardrails, and handoff length.
- Keep `docs/HANDOFF.md` at or below 40 lines.
- Make one logical change per commit and follow `docs/COMMIT_RULES.md`.