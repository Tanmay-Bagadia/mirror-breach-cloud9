# MIRROR BREACH — Best AI-Powered Workflow Story

**Cloud9 × JetBrains: Sky's The Limit 2026** · Category 3: Event Mini Game · [Play Live](https://tanmay-bagadia.github.io/mirror-breach-cloud9/) · [Visual Tour](../README.md#visual-tour)

## From prototype to booth: adopting an existing project in WebStorm

With 126 tests passing, a first-time player at a 720p booth could still see the controls cover the Core. The tests knew the words were there. They couldn't tell us where Chrome put them.

MIRROR BREACH started as a prototype in another IDE. We brought it into **JetBrains WebStorm** with its existing engine, assumptions and bugs. Working with **JetBrains Air / Junie (GPT-6.3 Astra, Eco mode)**, we used WebStorm's TypeScript inspections and Vitest runner to trace failures across the simulation, input and UI. We kept the [project configuration](../.idea/) and [Junie plans](../.junie/plans/) in Git so the reasoning behind a change could travel with the code.

## The WebStorm + Junie TDD loop

1. **Start with a contract.** Read the [spec](SPEC.md) and [rolling handoff](HANDOFF.md), then turn the next [milestone](PLAN.md) into a [testable plan](../.junie/plans/rubric-sprint-and-booth-upgrades.md). The [shared skills](../.agents/skills/) keep the same Canvas and audio constraints across sessions.
2. **Reproduce before editing.** Ask Junie for the smallest failing Vitest case. Check *why* it's red, change the implementation, then run the test and suite again. For example, at `10.45s` left, independently rounding two clocks can give a player an extra tenth. [The regression](../tests/ui.test.ts) checks `00:10.5`, `10.5s left` and `4.5s elapsed` together.
3. **Measure what the test can't see.** Run the production preview in headless Chrome. Use the Chrome DevTools Protocol (CDP) to capture the screen and compare element bounds, scroll heights and focus behavior at booth and phone sizes.
4. **Gate the handoff.** [`npm run relay`](../scripts/relay.mjs) checks strict TypeScript, Vitest, Vite production build, zero `ctx.shadowBlur` in the renderer and a handoff of at most 40 lines. [An AST test](../tests/render-invariants.test.ts) also catches alternate spellings the literal scan misses.

## What WebStorm + Junie built and caught

The first four rows document the inherited engineering checks. A checkpoint is the checkout **before review**; the linked commit is the actual change. The final three rows show the WebStorm booth sprints.

| Review checkpoint | What failed or needed protection | Fix and test evidence |
| --- | --- | --- |
| M1 · `ae7f3db` | A literal search missed `other.shadowBlur` and bracket access. | [`2dd6a26`](https://github.com/Tanmay-Bagadia/mirror-breach-cloud9/commit/2dd6a2645a252a3e32f0677c0baac774ab175637) parses TypeScript and checks alternate spellings in `render-invariants.test.ts`. |
| M2 · `703b048` | Placement retries could change the seeded layout, extreme elapsed times broke ghost interpolation, and the clock drifted by `2.1e-13s`. | [`9f12f30`](https://github.com/Tanmay-Bagadia/mirror-breach-cloud9/commit/9f12f303c8806b9cd12a85c699951a8206859561) keeps one layout, wraps time before interpolation and derives the clock from ticks. Seed, ghost and simulation tests cover all three. |
| M3 · `9f12f30` | Moving between displays could change pixel density without firing a resize. | [`3f32c9e`](https://github.com/Tanmay-Bagadia/mirror-breach-cloud9/commit/3f32c9ed3534e59b2bea30919f851337321f219c) re-arms `matchMedia` after each DPR change; `dpr-watch.test.ts` exercises successive changes. |
| M4 · `3f32c9e` | One-shot Web Audio nodes stayed connected after playback. | [`cd15a40`](https://github.com/Tanmay-Bagadia/mirror-breach-cloud9/commit/cd15a400710fd11b3124677c08132703a815d2db) disconnects each voice graph on `onended`; `audio.test.ts` checks cleanup. |
| Booth audit · 126 tests | The HUD overflowed at 720p and mobile taps could start a keyboard game. | [`19a4d7e`](https://github.com/Tanmay-Bagadia/mirror-breach-cloud9/commit/19a4d7edcabeea32e39c654ec90bc3ef4ea30f88) reserved space for controls, guarded touch starts and added `COPY LINK`. CDP exposed a cascade override and clipped scores at 641px. **144 tests.** |
| Re-audit · 144 tests | Initials pushed Retry below the fold. After `R`, a focused Audio button could steal `Space`. | [`45b1d1d`](https://github.com/Tanmay-Bagadia/mirror-breach-cloud9/commit/45b1d1d87382189f6543ff3a90caa3d545c1bdb7) recovered 31px at 720p, separated the 1024px clock and score, released focus on reset and clarified `CORE SECURED`. **145 tests.** |
| Final sprint · `61c04a5` | Spectators had to wait for a ghost. The booth needed a second display and a controller. | [`35db01b`](https://github.com/Tanmay-Bagadia/mirror-breach-cloud9/commit/35db01bafd4428cf13a208327ad6085f266abeb3) added a first-frame R2 ghost, a clean R1 handoff, a live `?mode=board` route, Gamepad API input and the six UX fixes below. **177 tests.** |

## Adversarial blind browser QA

We gave an independent browser reviewer the running game without implementation context. The first **7.5/10** report pointed to the obscured Core at 1280×720, a clipped `TOP 5 BOOTH` at 390×844 and too little time to share a result. Back in WebStorm, Junie reproduced input and sharing failures in Vitest. We used the actual browser for pixel checks. That distinction mattered: a later CSS rule could undo a correct fix while the fake DOM stayed green.

The second blind review scored **8.5/10** and found the initials and reset issues. For the final polish we synchronized the clock and card, filled cleared Core diamonds in both rendered and copied stories, explained zero-point grazes, made the pace bar fill immediately at the target, and returned focus to gameplay on movement. The sixth pass addressed the overlapping vault stamp, mobile margins and a dimmed shared view with `WATCH LIVE DEMO`.

## Visual evidence: one run, three screens

![First frame: Ghost 01 patrols the recorded route while the gold Core is still available](media/attract-1080p.png)

Chrome started in R2 and switched to a clean R1 on `Space`. With simulated stick input, the player cleared two rounds and finished with **7,949 points**. The [720p card](media/proof-card-720p.png) shows `11.3s` left in R3 on both displays and 75px below Retry. Its QR decoded to the exact clipboard URL shown on the [390px phone](media/mobile-shared-qr.png). Dismissing it returned to the demo, and tapping the canvas didn't start a run.

![Second monitor after saving C9X: 7,949 points, two clears and two grazes](media/board-1080p.png)

One save updated **two independent board windows**. We blocked storage events in one and disabled `BroadcastChannel` in the other. Both showed `C9X`. Simply seeing one window update would never have proved that the fallback worked.

To reproduce the code checks, run `npm ci` and `npm run relay` (**14 files, 177 tests**). To try the handoff, open the [game](https://tanmay-bagadia.github.io/mirror-breach-cloud9/) and [board](https://tanmay-bagadia.github.io/mirror-breach-cloud9/?mode=board) in the same browser profile and save a qualifying score.

<!-- Before submission, insert two real WebStorm captures here: the Junie plan with a failing regression, then the green Vitest run and relay output. -->