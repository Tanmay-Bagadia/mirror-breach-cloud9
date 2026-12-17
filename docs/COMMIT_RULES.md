# MIRROR BREACH — Git Commit & Tracking Rules

## 1. Commit Message Format (Conventional Commits)
- **Header:** `<type>(<scope>): <imperative summary>`
  - Max `72` characters, lowercase, no trailing period.
- **Allowed `<type>`:** `feat`, `fix`, `refactor`, `test`, `docs`, `perf`, `chore`, `style`
- **Allowed `<scope>`:** `engine`, `render`, `audio`, `ui`, `skills`, `setup`, `docs`, `ci`
- **Optional Body:** Short bullet list explaining *why* (architecture, trade-offs, invariants), never a diff dump.

Examples:
- `feat(engine): add 2d ray-cast visibility polygon for laser cones`
- `test(engine): verify 30hz ghost quantization and ping-pong bounds`
- `perf(render): pre-bake radial glow sprites to eliminate shadowBlur`

## 2. Atomicity & Quality Gate
- **One logical change per commit.** Never bundle an entire milestone into one commit; split cleanly (e.g., core logic → tests → UI/polish).
- **Zero broken commits:** Once scaffolded, `npx tsc --noEmit` and `npx vitest run --reporter=dot` must pass before committing.
- **Never commit:** `node_modules/`, `dist/`, `.env*`, or OS temp files (`.DS_Store`).

## 3. Cloud9 x JetBrains Hackathon Tracking Rule
- **Keep tracked in Git** (required/encouraged for the Best AI-Powered Workflow Story bonus):
  - `.idea/`, `.air/`, `.junie/`, `.agents/skills/`, `LICENSE`, `docs/`
- **Ignore only transient IDE caches** inside `.idea/`:
  - `.idea/workspace.xml`, `.idea/shelf/`, `.idea/usage.statistics.xml`

## 4. Local-First Workflow (Pre-GitHub)
- Commit locally on `main` after each logical unit.
- When the GitHub repository is created later, link and push via:
  - `git remote add origin <url> && git push -u origin main`
- Never amend or force-push published history; keep `git log` clean and human-readable for judges.
