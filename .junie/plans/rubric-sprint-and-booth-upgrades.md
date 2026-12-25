# MIRROR BREACH — rubric sprint and booth upgrades

**Goal:** Show the ghost mechanic immediately, support a controller and let spectators follow the hourly contest on a second monitor. Start at `61c04a5` (13 files, 145 tests).

**Boundaries:** Keep the [simulation](../../docs/SPEC.md) headless at 120 Hz. Use strict TypeScript, browser APIs and Daylight Blueprint Canvas 2D. No runtime packages, external assets, backend, render `shadowBlur` or changes to human scoring and warm-up rules.

## WebStorm + Junie implementation sequence

For each slice, add the regression first, run `npm test -- tests/<suite>.test.ts` and inspect the failure. Implement the smallest fix, rerun the slice, then run the full suite.

1. **First frame** — `simulation.test.ts`, `seed.test.ts`: check a deterministic live R2 ghost, Core pursuit and hourly rollover. In `src/engine/simulation.ts`, record a demo-only R1 route. A human start must discard all demo state.
2. **Second screen** — `board.test.ts`, `main-input.test.ts`: isolate `?mode=board` at `src/entry.ts`. In `src/ui/board.ts`, reread validated hourly standings on `mirror-breach-booth` and storage events. Exercise missing channels, stale seeds and UTC rollover.
3. **Input** — `main-input.test.ts`: poll standard pads in `src/main.ts` through `src/input/gamepad.ts`. Reject drift through 0.22, consume button edges once, release button focus on movement and preserve stationary keyboard activation and read-only views.
4. **Results** — `ui.test.ts`, `render-invariants.test.ts`: share tenths across HUD and story, distinguish cleared Cores, explain zero points, clamp pace and remove the conflicting stamp. Dim the shared header and dismiss to demo only on phones.

## Release checks

- Drive `vite preview` in Chrome. Compare 1080p first-frame labels and two independent board sync paths, 720p initials and Retry, 1024×768 clock clearance and 390×844 touch behavior. Decode the QR and compare it with the copied link.
- Keep the four captures in `docs/media/` only. Run `npm run relay` in isolation, inspect `dist/` for HTML/JS/CSS only and run `git diff --check`. Record the verified baseline in the [handoff](../../docs/HANDOFF.md) within 40 lines.
- Separate code, tests and sanitized plans from the submission story and media. Verify both commits on `origin/main`.