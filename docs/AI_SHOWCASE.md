# MIRROR BREACH — Best AI-Powered Workflow Story

**Cloud9 × JetBrains: Sky's The Limit 2026** · Category 3: Event Mini Game · [Play Live](https://tanmay-bagadia.github.io/mirror-breach-cloud9/) · [Visual Tour](../README.md#visual-tour)

## Executive Thesis

At tick 1,800, a 15-second round still had `2.1e-13s` left. Later, with 126 tests passing, a player at a 720p booth could still see the HUD crowd the game. An engine test could catch the first defect. It took a fresh pair of eyes and a real browser to catch the second.

We gave each AI model the same spec, but gave the reviewer a different job: **show where the implementation breaks**. A failing test, a browser measurement or a reproducible input sequence decided what changed. A short handoff and a repeatable release gate let us switch tools without asking the next model to trust the previous conversation.

## The Relay Architecture & Guardrails

1. **Specify the behavior.** [SPEC.md](SPEC.md) defines the game rules and engine boundaries. [PLAN.md](PLAN.md) breaks them into milestones. The [shared skills](../.agents/skills/) give agents the same Canvas, audio, TDD and verification instructions.
2. **Prove the failure.** For a logic bug, write a Vitest regression, watch it fail for the expected reason, then make the smallest fix and rerun it (**RED → GREEN**). For layout, measure actual browser rectangles and scroll heights.
3. **Pass the work forward.** [The relay script](../scripts/relay.mjs) runs `tsc --noEmit`, Vitest and `vite build`. Vitest includes a [TypeScript AST guard](../tests/render-invariants.test.ts) for `shadowBlur`; the script also scans for literal `ctx.shadowBlur` and rejects a [rolling handoff](HANDOFF.md) over 40 lines. The next agent starts with the baseline, constraints and next task.

## Verifiable Multi-Model TDD Bug Catch Ledger

The early relay logs recorded the checkout **before** review. The links below point to the commits that actually changed the code and tests.

| Review checkpoint | What failed or needed protection | Fix and test evidence |
| --- | --- | --- |
| M1 · `ae7f3db` | A literal search missed `other.shadowBlur` and bracket access. | [`2dd6a26`](https://github.com/Tanmay-Bagadia/mirror-breach-cloud9/commit/2dd6a2645a252a3e32f0677c0baac774ab175637) parses TypeScript and checks alternate spellings in `render-invariants.test.ts`. |
| M2 · `703b048` | Placement retries could change the seeded layout, extreme elapsed times broke ghost interpolation, and the clock drifted by `2.1e-13s`. | [`9f12f30`](https://github.com/Tanmay-Bagadia/mirror-breach-cloud9/commit/9f12f303c8806b9cd12a85c699951a8206859561) keeps one layout, wraps time before interpolation and derives the clock from ticks. Seed, ghost and simulation tests cover all three. |
| M3 · `9f12f30` | Moving between displays could change pixel density without firing a resize. | [`3f32c9e`](https://github.com/Tanmay-Bagadia/mirror-breach-cloud9/commit/3f32c9ed3534e59b2bea30919f851337321f219c) re-arms `matchMedia` after each DPR change; `dpr-watch.test.ts` exercises successive changes. |
| M4 · `3f32c9e` | One-shot Web Audio nodes stayed connected after playback. | [`cd15a40`](https://github.com/Tanmay-Bagadia/mirror-breach-cloud9/commit/cd15a400710fd11b3124677c08132703a815d2db) disconnects each voice graph on `onended`; `audio.test.ts` checks cleanup. |
| Gameplay upgrade | Phase Dash had to survive the rewind into a ghost while the Daylight Architectural Blueprint overhaul changed the visuals. | [`831a70b`](https://github.com/Tanmay-Bagadia/mirror-breach-cloud9/commit/831a70ba38fc02cd393afd29da8500495bdbd529) ships the redesign with simulation, ghost and render-helper coverage. |
| Booth UX | Demo scores looked like player records, and gameplay shortcuts interfered with focused controls. | [`510aed1`](https://github.com/Tanmay-Bagadia/mirror-breach-cloud9/commit/510aed1d04a8d9155cbf7298173a346d4a20a528) separates demo labels, leads with the ghost hook and tests keyboard focus and mobile QR guidance. |

## Cross-Tool Blind QA Loop: The Breakout Finish

**First blind playtest · 7.5/10.** Antigravity approached the game cold. At 1280×720 the HUD overflowed and overlapped `CORE`. At 390×844 the leaderboard clipped and a tap could launch a keyboard-only game. The Proof Card needed a share fallback and more idle time. Our fake DOM could check which words appeared, but not where they landed.

**Repair · 126 → 144 tests.** In JetBrains WebStorm, JetBrains Air / Junie (GPT-6.3 Astra, Eco mode) turned the reported behaviors into regression tests. Measuring headless Chrome via the Chrome DevTools Protocol (CDP) exposed two more defects: a later CSS rule overrode the 720p fix, and leaderboard scores clipped at 641px. [The patch](https://github.com/Tanmay-Bagadia/mirror-breach-cloud9/commit/19a4d7edcabeea32e39c654ec90bc3ef4ea30f88) (`19a4d7e`) added 18 tests, `COPY LINK` and a 40-second run-card idle window.

**Second blind Antigravity playtest · 8.5/10.** [The final polish](https://github.com/Tanmay-Bagadia/mirror-breach-cloud9/commit/45b1d1d87382189f6543ff3a90caa3d545c1bdb7) (`45b1d1d`) gave the 720p Proof Card 31px more clearance, separated clock and score near 1024px, and renamed the pickup `CORE SECURED`. Test 145 captured a small but costly input sequence: focus Audio, press `R`, then `Space`. Reset now releases focus so the player dashes instead of muting the game.

**Independent finish.** We kept a three-track QA suite outside the game repository. Playwright passed three checks, including a real `COPY LINK` clipboard read and opening that URL in a `hasTouch: true` mobile context. The optional Midscene visual judge was skipped. `web-game-playtest` completed 16 steps and recorded the [replay](media/gameplay-demo.gif). A final blind check from an empty workspace confirmed the live QR handoff, zero console or network errors and zero overflow at the tested widths from 390px to 1920px.

## Reproducibility & Tooling Takeaway

Run `npm ci` followed by `npm run relay` to reproduce the frozen baseline: **13 test files / 145 tests**. Then try the focus sequence on the live build and scan the [720p Proof Card](media/proof-card-720p.png). Its QR decodes to the same URL Playwright copied. Compare the score and seed with the [390px snapshot](media/mobile-shared-qr.png).

WebStorm and Junie made the bug repeatable. Chrome CDP made the layout measurable. The blind browser reviewer supplied the part neither could infer from a green suite: what a first-time player would actually try.