# Booth viewport and Proof Card — historical implementation plan

This plan records the pre-sprint design for `19a4d7e`. For the current scope, see [the booth upgrade plan](rubric-sprint-and-booth-upgrades.md).

### MIRROR BREACH booth and Proof Card implementation plan
**Goal:** Fit the live demo and human run in one booth viewport, keep mobile visitors out of pointer-started runs, and make results easier to read, scan and copy. This is a plan only; no files changed, browser checks run, commits made or pushes performed.

### P0 · Desktop framing
- `src/styles.css:78–95,119–130,224–230,291–296` gives the left HUD about **416px** at 1280px: `(1280 − 48 padding − 40 gaps − 360 pace) / 2`. `.hud-meta-row` wraps. `src/ui/hud.ts:45–61,148–150` replaces `LIVE DEMO` with the full seed and reveals the reset, mute key and dash controls in play. The resulting stack can exceed the 100px header. The only current width breakpoint is `780px` (`src/styles.css:934–954`).
- `src/styles.css:450–460,568–600` positions `.attract-overlay` over the entire stage and stacks the hint and button inside it. `src/render/renderer.ts:796–875` draws the Core label and its shadow down to `coreY + 54` world units. No space is reserved below the canvas for the controls.
- `src/main.ts:51–55,92–94,301–305` sizes from the **whole stage**, initially before the first HUD update, and listens only to window resize and DPR changes. `CanvasRenderer.resize` (`src/render/renderer.ts:144–163`) already fits 16:9 correctly. `src/render/bootstrap.ts:13–35` supplies the DPR watcher; its separate `createCanvasBootstrap` is not used here. The reported `1024×1034` is a browser observation, **not** a hardcoded size or a proven effect of wrapping. Measure viewport, document, stage and canvas separately before and after starting.

### P0 · Phone landing
- `src/styles.css:462–492,516–525` gives the board `34vw` = **132.6px** at 390px. After padding and borders, about 97px remain for three fixed tracks totaling 120px **before** the score. The seed also competes with the title. `.hud-banner` (`421–447`) forces one ellipsized line in a fixed-height slot.
- `src/ui/hud.ts:125–139,250–254` forwards every CTA click; `src/main.ts:69–72,86–89,217–223` starts via Retry/Play Now, CTA or canvas. `src/ui/proofCard.ts:187–208` only shows coarse-pointer advice; it still exposes `PLAY NOW`. Hiding the CTA alone leaves a canvas tap path.

### P1 · Proof Card and focus
- `src/ui/proofCard.ts:93–110,256–265,280–299,356–392` keeps the QR URL local to `show()` and only copies `storyText`. `src/ui/leaderboard.ts:302–341` suppresses localhost, loopback, `.local` and invalid schemes, **not** numeric private LAN addresses. Both actions need one resolved URL.
- `formatRunStoryGrid` (`src/ui/leaderboard.ts:233–264`) uses elapsed time in its header and unlabeled `secondsRemaining` in rows. `.proof-story` (`src/styles.css:789–798`) allows a break inside the header parentheses.
- `src/ui/booth.ts:4–28` has one timeout. `src/main.ts:66,241–259,284–291` resets on card open but omits focused initials from exemptions. `isTypingInitials()` already exists (`src/ui/proofCard.ts:183–185`).
- **Enter is not intercepted.** `src/main.ts:134–151` returns for native controls before cancelling Space. `src/ui/hud.ts:100–103` unconditionally blurs the button after the Space-generated click, leaving Enter without a focused button. Fix the blur, not native activation.

# File-by-File Blueprint

### `index.html:18–23` and `src/styles.css` · Desktop frame
- Wrap only `canvas#game` in `div#arena-frame` inside `main#game-stage`. Keep the HUD above the stage and Proof Card anchored to the whole stage. Do not modify canvas attributes, world units or corner annotations.
- Replace the shell and stage layout declarations below, retaining existing backgrounds, borders, shadows, `[hidden]` and reduced-motion rules. Use `100vh` then `100dvh` as the supported override. Replace the old absolute overlay positioning and padding, not just its bottom offset.
```css
.booth-shell { display:grid; grid-template-columns:minmax(0,1fr); grid-template-rows:auto minmax(0,1fr); width:100%; height:100vh; height:100dvh; }
#hud-root, .game-stage, #arena-frame { min-width:0; min-height:0; }
.game-stage { display:grid; grid-template-columns:minmax(0,1fr); grid-template-rows:minmax(0,1fr) auto auto; align-items:stretch; }
#arena-frame { grid-area:1 / 1; display:grid; grid-template: minmax(0,1fr) / minmax(0,1fr); place-items:center; }
.attract-overlay { display:contents; pointer-events:none; }
.attract-board { grid-area:1 / 1; place-self:start end; margin:20px 26px 0 0; position:relative; z-index:15; }
.attract-cta-wrap { grid-area:3 / 1; display:flex; flex-flow:row wrap; justify-content:center; align-items:center; gap:10px 16px; padding:12px 12px 14px; }
.attract-prompt { pointer-events:auto; padding:9px 18px; font-size:clamp(15px,1.15vw,20px); letter-spacing:.04em; }
.attract-controls-hint { padding:6px 10px; font-size:clamp(12px,1vw,15px); }
```
The board stays top-right on desktop; the hint and CTA share a row **outside** the canvas with at least 12px clearance. Hidden rows collapse completely in play. Preserve `.proof-backdrop { position:absolute; inset:0 }`. Do not mask overflow with additional clipping or stretch `#game` via CSS.

### `src/styles.css` · HUD breakpoints
Insert before the existing `780px` rules. Above `1679px`, retain the existing top bar. At `1200–1679px`, reserve enough left width even for the longer audio label; leave timer and score at their existing ≥48px sizes.
```css
@media (min-width:1200px) and (max-width:1679px) {
  .hud-topbar { grid-template-columns:minmax(492px,1fr) 288px minmax(0,1fr); padding:4px 12px; gap:8px; }
  .hud-left, .hud-center { gap:4px; }
  .hud-meta-row { flex-wrap:nowrap; gap:5px; white-space:nowrap; }
  .hud-meta-row > * { flex:none; }
  .hud-round-meta { font-size:11px; letter-spacing:0; padding:2px 4px; }
  .hud-mute-btn { padding:3px 4px; gap:3px; }
  .hud-meta-row kbd { padding:1px 3px; }
  .hud-key-hint, .hud-dash-meter, .hud-dash-label { gap:3px; }
  .hud-dash-track { width:36px; }
  .hud-pace { width:100%; }
  .hud-pace-header { letter-spacing:0; gap:4px; }
  .hud-right { gap:10px; min-width:0; }
}
@media (min-width:781px) and (max-width:1199px) {
  .hud-topbar { height:auto; min-height:max(100px,12vh); padding:6px 12px; gap:10px; grid-template-columns:minmax(0,1fr) 240px auto; }
  .hud-meta-row { gap:4px 8px; }
  .hud-pace { width:100%; }
  .hud-dash-track { width:36px; }
}
```
The intermediate range permits controlled wrapping inside an auto-height header rather than spilling onto the banner. Keep the `780px` stacked fallback. Add the following **after** it:
```css
@media (max-width:640px) {
  .hud-topbar { grid-template-columns:minmax(0,1fr); grid-template-rows:auto auto auto; padding:8px 10px; gap:8px; }
  .hud-left, .hud-right { flex-flow:row wrap; justify-content:center; align-items:center; gap:6px 10px; min-width:0; }
  .hud-meta-row { justify-content:center; gap:6px; }
  .hud-center { grid-column:1; order:3; gap:4px; }
  .hud-combo-badge { min-width:48px; height:40px; padding:0 6px; font-size:22px; }
  .hud-banner-slot { height:auto; padding:5px 8px; }
  .hud-banner, .hud-banner[data-accent='muted'] { white-space:normal; overflow:visible; text-overflow:clip; text-wrap:balance; font-size:13px; line-height:1.3; letter-spacing:0; padding:4px 8px; }
  .attract-board { grid-area:2 / 1; place-self:center; width:min(360px,calc(100% - 24px)); margin:8px 0; padding:10px 12px; }
  .attract-board-head { flex-wrap:wrap; gap:4px 8px; margin-bottom:6px; }
  .attract-board-head > span, .attract-row > span { white-space:nowrap; }
  .attract-seed { flex:none; letter-spacing:0; }
  .attract-list { gap:4px; }
  .attract-row { grid-template-columns:3ch 4ch 32px minmax(0,1fr); column-gap:6px; font-size:14px; }
  .attract-row .lb-score { justify-self:end; }
  .attract-cta-wrap { padding:8px 12px 12px; }
  .proof-backdrop { padding:12px; }
  .proof-card, .proof-card.proof-card--shared { width:100%; grid-template-columns:minmax(0,1fr); padding:14px; gap:12px; }
  .proof-main, .proof-side, .proof-story-box { min-width:0; }
  .proof-card--shared .proof-side { display:none; }
}
```

### `src/main.ts` · Frame sizing and pointer entry
- Look up and validate `#arena-frame` alongside the existing roots. In `handleResize()` use **its** positive `clientWidth/clientHeight` and current DPR, not window dimensions for a zero-height frame. Cache the last `(width,height,dpr)` to skip duplicate backing-store resets. Move initial sizing after `showSharedResult` and the first `hud.update`. Keep window resize and `watchDevicePixelRatio`; observe only the frame with `ResizeObserver` to catch CSS row changes without window resize. Mark resize pending in the observer and consume once before the next `renderer.render`; do not poll layout every tick. No renderer math changes.
- Cache `window.matchMedia('(pointer: coarse), (max-width: 640px)')` once. In the existing `onStartFromAttract` and canvas `pointerdown` paths require `!media.matches && !proofCard.isSharedResult() && sim.getSnapshot().isAttract` before `instantRestart()`. In `onRetry` reject a restricted **shared** Play Now click. Preserve real keyboard starts, mouse starts on wide fine-pointer screens, ordinary Retry and instant `R`; do not put this guard inside `instantRestart()`.

### `src/ui/hud.ts`, `src/ui/proofCard.ts`, `src/styles.css` · Notice and focus
- In `HudOverlay` add `.attract-play-note` inside `.attract-cta-wrap` with the existing exact copy `Playing requires a desktop or booth keyboard (WASD / arrows).` Apply the existing `.proof-play-note` style to both classes. Default `.attract-play-note { display:none }`. Under `@media (pointer:coarse), (max-width:640px)` hide `.attract-controls-hint, .attract-prompt, .proof-card--shared .proof-actions` and set `.attract-play-note { display:block; max-width:100%; text-align:center }`. Keep the parent `[hidden]` behavior; in `HudOverlay.update` hide the whole Attract overlay when not Attract or shared, including demo rewinds behind a shared result.
- `ProofCardOverlay.showSharedResult()` must reflect the same combined media query for `.proof-play-note` and hide/disable `.proof-retry-btn` when restricted. Use a private `syncSharedControls(): void` on show and on the query's `change` event while shared; guard `matchMedia` in non-browser fixtures. Restore Retry enabled/visible and hide the note in `show()`. No touch controls.
- In `HudOverlay` mute `click`, toggle once and call `blur()` only for `event.detail > 0` (pointer). Preserve native keyboard focus, `:focus-visible`, and Space/Enter default behavior. In `main.ts` keep the typing and Tab guards; allow an unmodified, nonrepeating `KeyR` from a focused **button** before the broad interactive-target return so retaining focus cannot strand restart. Do not handle Enter manually or route input-field keys into play.

### `src/ui/leaderboard.ts` · Share policy and story text
- Extend `normalizePublicShareBase` after `new URL` normalization to reject numeric LAN hosts `10/8`, `172.16–31/12`, `192.168/16`, link-local `169.254/16`, and bracketed IPv6 unique-local/link-local `fc00::/7`, `fe80::/10` using parsed octets or the first IPv6 hextet. Keep the existing local-host checks, HTTP(S) only, configured-base precedence, invalid override → `null`, path preservation and query/hash stripping. Do not duplicate these checks in the card.
- `formatRunStoryGrid`: retain five newline-separated lines and all four status values. End the header with `(${totalTimeS.toFixed(1)}s / ⚡${totalGrazes})`; finish each recorded row with `${Math.max(0, rec.secondsRemaining).toFixed(1)}s left`. Leave `R4 ⬛ -- · --`-style missing rows unchanged.

### `src/ui/proofCard.ts` and `src/styles.css` · Link and story presentation
- Wrap `.proof-qr-meta` and a new `button[type=button].proof-btn.proof-copy-link-btn` labeled `COPY LINK` in `.proof-qr-actions` below the canvas. Use `display:flex; flex-wrap:wrap; align-items:center; justify-content:center; gap:6px 10px`. Button: `padding:5px 8px; font-size:11px; white-space:nowrap`. Extend the existing copied-state selector to the link button. Keep the QR white background, four-module quiet zone, canvas sizing and `.proof-copy-btn` intact.
- Store `private shareUrl: string | null = null`. On each `show`, resolve `VITE_SHARE_BASE_URL` once through `resolveShareBaseUrl`, then build once with `buildResultShareUrl` only for a valid base. Pass that exact string to both `drawQrToCanvas` and link copy. If null, hide/disable link and QR and show `SET SHARE URL TO ENABLE SHARING`. If drawing alone fails, retain the valid copy action with `QR UNAVAILABLE`. Saving initials must not change the URL; initials are not a share parameter. Clear URL and feedback on `hide`, shared mode and subsequent `show`.
- Replace `copyStoryGrid()` internals with `copyPayload(kind: 'story' | 'link'): Promise<void>`; select `storyText` or `shareUrl`, return unless a run is open and payload exists. Reuse Clipboard API and textarea fallback with cleanup in `finally` and restore prior focus. Keep independent 1800ms reset timers; `COPIED` on success, `SELECT` for story failure, `COPY FAILED` for link failure. Invalidate pending feedback on card changes so late resolutions cannot mutate the next run.
- Keep `storyText` plain for `COPY`. Render the prefix, final parenthetical and remaining lines as text nodes with just the parenthetical in `.proof-story-summary { white-space:nowrap; display:inline-block }` (split at first newline and last ` (` of header, leaving a breakable space before the span). Keep `.proof-story { white-space:pre-wrap }`; use `textContent`, never interpolate HTML. Label `.proof-stats` total as `4.6s elapsed` on normal cards only.

### `src/ui/booth.ts` and `src/main.ts` · Idle policy
- Export `PROOF_IDLE_MS = 40_000`. Extend `InactivityTracker.isExpired(nowMs: number, exempt: boolean, timeoutMs = this.timeoutMs): boolean`; retain exemption resetting `lastActivityMs` and the inclusive `>=` boundary. Keep the default from `ATTRACT_IDLE_S = 12`.
- In `tick`, compute `runCard = proofCard.isVisible() && !proofCard.isSharedResult()`. Pass `runCard ? PROOF_IDLE_MS : undefined` as the override and add `runCard && proofCard.isTypingInitials()` to existing exemptions. Preserve the card-open reset and shared-view exemption. Delegate `focusout` on `stageRoot` for `.proof-initials-input` to `idle.touch(performance.now())` so blur, Escape and save start a full grace period even between frames. Do not autofocus; an intentionally focused input stays exempt until focus leaves.

### Boundaries and data flow
```mermaid
graph LR
  CSS[CSS frame] --> Main[main.ts]
  Main --> Renderer[CanvasRenderer.resize]
  HUD[HudOverlay] -->|existing callbacks| Main
  Main --> Idle[InactivityTracker]
  Main --> Card[ProofCardOverlay]
  Helpers[leaderboard.ts] --> Card
  Card --> QR[QR canvas]
  Card --> Copy[Clipboard]
```
Keep the existing UI callbacks, simulation and rendering boundaries. No changes to `src/engine/`, `src/render/`, `src/audio/`, `src/ui/qr.ts`, package or Vite settings. No dependencies, external assets, new mechanics, palette changes or `shadowBlur`. Only refresh existing `docs/HANDOFF.md` count lines after verification if recording the new baseline; stay within 40 lines.

# RED → GREEN Vitest

### Execution order
For each behavior below, add its failing case **before** the fix, run `npx vitest run tests/ui.test.ts tests/main-input.test.ts --reporter=verbose -t '<case name>'`, confirm the intended assertion fails, implement only that behavior and rerun. Preserve all existing assertions including the five-line status cases and no-dash start. Use browser measurements as the RED and GREEN for actual CSS geometry; fake elements cannot prove wrapping or clipping.

### `tests/main-input.test.ts` · Extend the existing harness
Extract the current setup/cleanup into a reusable per-test harness. Keep real simulation where possible; expose `nowMs`, queued RAF, rendered snapshot, HUD/Proof callbacks and canvas/stage listeners. Give `arena-frame` distinct mutable dimensions, capture `CanvasRenderer.resize` arguments, provide controllable media and observer stubs, and restore mocks/globals after each case.
- `sizes the canvas from the arena frame on initial layout and row changes`: stage `1280×582`, frame `1280×512`, DPR 2 → first resize `(1280,512,2)`; change frame height to `582`, dispatch observer and RAF without window resize → `(1280,582,2)`. Identical notification does not resize again; zero-height frame never falls back to window height.
- `blocks both attract pointer paths on restricted screens`: `it.each` over `(390,fine)`, `(640,fine)`, `(1280,coarse)`; invoke CTA callback and canvas pointer separately from fresh Attract, advance RAF, assert `isAttract === true`. Invoke shared `onRetry` with shared flag set → still shared. `641,fine` and `1280,fine` each start from both paths → `phase === 'playing'`, `isAttract === false`, no `dash_start`.
- `leaves focused Space and Enter native in active play`: start via Space, send both keys to a button target with `preventDefault` spies; expect neither prevented, no `dash_start`, no restart or direct keyboard mute. Nonrepeat `KeyR` on that button → exactly one additional `resetRunState`, round 1; while typing initials `KeyR`/`KeyM` → none. Keep the existing Tab and first-frame Space checks.
- `applies proof grace only to an open run card`: start a run, control card visibility and focus through the existing stub. A visible card at `12_000` and `39_999` stays human; at `40_000` returns to Attract. In a fresh run focus through `60_000`, emit initials `focusout` at `60_500`; still human at `100_499`, Attract at `100_500`. Closed card → Attract at `12_000`. Keep the visible stub in an end phase for these checks so the non-end auto-hide branch cannot invalidate the test.

### `tests/ui.test.ts` · Exercise the real overlays and helpers
Extend `makeFakeDom` only as needed for text-node aggregation, clipboard fallback and focus; use `vi.stubGlobal`, `vi.stubEnv`, fake timers and cleanup in `finally`/`afterEach`. Update the coarse-only query stub at lines 875–886 to recognize the combined query and emit `change`. Do not replace functional tests with stylesheet substring snapshots.
- `keeps keyboard mute focus but releases pointer focus`: focus `.hud-mute-btn`, dispatch two clicks with `detail:0`, assert `dom.getActive()` remains the button and toggle count is 2. `detail:1` → count 3 and active element null.
- `shows keyboard guidance without shared Play Now on narrow or coarse screens`: restricted → `.proof-play-note.hidden === false`, Retry hidden and disabled; query change to fine/wide restores `PLAY NOW`; `show()` restores ordinary Retry and hides note. Assert `.attract-play-note` exists, shared hides `.attract-overlay` and `.attract-cta-wrap`, normal demo restores them. With a fixture row `AAA`, 0 clears, score 300, assert rendered cell texts `['#1','AAA','R0','300']` and full seed/hook. Native visibility and fit remain browser checks.
- `rejects private share bases but keeps public subpaths`: table-test `10.0.0.2`, `172.16.1.1`, `172.31.255.254`, `192.168.1.9`, `169.254.1.2`, `[fd00::1]`, `[fe80::1]` → `null`; `172.15.1.1` and `172.32.1.1` not blocked. Public override on localhost wins; private override on public origin → `null`.
- `copies the exact QR payload and keeps story copy independent`: spy on the real `drawQrToCanvas` export; `makeSnapshot({bankedScore:4320})` with default history and configured public base should give `https://tanmay-bagadia.github.io/mirror-breach-cloud9/?seed=2026-12-25-09&score=4320&rounds=1&grazes=1`. Assert draw argument 2 and clipboard argument 1 equal that exact string before and after saving `AB1`. Story `COPY` writes the five-line `.proof-story.textContent`, not the URL. Check independent labels at 1799/1800ms.
- `never copies stale links after suppression or a card transition`: valid run → localhost without override, LAN, shared, hidden → dispatch link click and assert no further writes, no old QR visible on suppressed runs. With valid base and unavailable canvas context expect `QR UNAVAILABLE` and a working current link. Reject clipboard and fallback → `COPY FAILED`, no leaked textarea. Resolve a pending write after reopening → untouched new label.
- `keeps elapsed summary atomic and marks per-round seconds left`: use `totalTimeS=4.6`, one failed round with `secondsRemaining=10.4`, zero grazes and shards. Assert five logical lines, header ends `(4.6s / ⚡0)`, row equals `R1 🟥 ◇ ⚡0 10.4s left`, missing rows unchanged; negative or zero time → `0.0s left`. Card `.proof-story-summary.textContent === '(4.6s / ⚡0)'`, `.proof-stats` contains `4.6s elapsed`, `pre.textContent === formatRunStoryGrid(...)`. Keep tests for all end reasons.
- Rename the misleading 12s abandoned-initials test at `tests/ui.test.ts:582` to describe default inactivity; keep every default/exemption assertion. Add `uses a 40s override without changing the 12s default`: at `39_999/40_000` expect false/true, touch at `11_000` shifts boundary to `51_000`, exemption at `60_000` shifts to `100_000`, reset and omit override → false/true at `11_999/12_000`.

# Local Browser Checklist

### Before and after each layout change
Run `npm run dev -- --host 127.0.0.1` locally. Use a real browser at 100% zoom, CSS-pixel viewport sizes and no device scaling surprises; reload between cases. Record `innerWidth/innerHeight`, `visualViewport` dimensions and scale, `document.documentElement` and `body` client/scroll sizes, and bounding rects of `.booth-shell`, `#hud-root`, `#game-stage`, `#arena-frame`, `#game`, visible HUD children, board and controls. Distinguish a changing emulated viewport from layout overflow. Wait two RAFs after each transition. Compare screenshots before and after; `overflow:hidden` alone is not a pass.

Use `/` and `/?seed=2026-12-25-09&score=4320&rounds=2&grazes=1` at **all three sizes**. `?seed=...` alone is invalid and must fall back to Attract. On `/`, test an empty board and a full one using the actual hourly `.attract-seed` as `seedKey`. Populate `localStorage['mirror-breach:lb:' + seedKey]` with five valid entries using `initials: AAA…EEE`, `score: 1000000, 4200, 1200, 600, 300`, `roundsCleared: 4,3,2,1,0`, `fullBreach` only for the first, `grazes:0`, `totalTimeS:4.6`, numeric timestamps and the same `seedKey`; reload. Remove only this local fixture afterward.

### 1280×720 · Compact booth
- [ ] Cold demo, demo rewind, CTA mouse click, keyboard start, active run, `R`, loss and idle return: document and body scroll dimensions do not exceed viewport; header, banner, stage and canvas all inside viewport. No spurious vertical bands or clipped canvas; `abs(canvas.widthCSS − canvas.heightCSS × 16/9) < 2px`. Compare backing dimensions against rounded CSS dimensions × DPR.
- [ ] In play, visible `.hud-meta-row` child vertical centers differ by ≤2px, row `scrollWidth <= clientWidth`, right edge stays left of `.hud-center`, and none intersects `.hud-banner-slot`. Test both audio labels and dash cooldown. Timer/score computed font sizes ≥48px; header ≥12% viewport height.
- [ ] In Attract, `min(hint.top, prompt.top) − canvas.bottom >= 12px`. Check the rotating gold icon, `CORE` label, shadow and all four corner annotations on screen. In play the CTA row collapses; canvas refits without manually resizing.

### 1920×1080 · Regression
- [ ] Match the original top-bar alignment and single-row badge presentation; verify the same clearance and overflow measurements. Resize between booth sizes and test DPR 1 and 2. No blur, cropped edges or stale bounds.
- [ ] During play Tab to Audio → Space → Enter: two toggles, focus ring stays, no dash/restart. Pointer click releases focus. `R` restarts instantly without a modal; `M` still works on the playfield. While editing initials neither fires. Confirm ordinary desktop CTA, canvas click and shared `PLAY NOW` each start exactly once.

### 390×844 · Base and shared landing
- [ ] Emulate both coarse touch and narrow fine pointer. On `/` verify all five rows including `R0`, `300`, `1,000,000` and full single-line seed are inside board borders; no horizontal scrolling. Full hook ends `CORE → EXIT` without ellipsis. Board and keyboard notice are below the demo, not on top of it. Tap the notice, former CTA area and canvas; demo stays live through rewind.
- [ ] Full query shows the centered `SHARED RESULT`, keyboard note, no `PLAY NOW`, no CTA bleed-through or share controls. Tap outside the card; no human run. Rotate or change media query while open. Check `640px` blocked, `641px` fine-pointer allowed and wide coarse-pointer blocked.

### Proof Card and release gates
- [ ] On both desktop sizes, finish a run with the default localhost base: QR and link unavailable, story `COPY` still works. Restart Vite with `VITE_SHARE_BASE_URL=https://tanmay-bagadia.github.io/mirror-breach-cloud9/ npm run dev -- --host 127.0.0.1`. Decode the QR independently and compare byte-for-byte with pasted `COPY LINK` before/after initials save; open the copied result in the phone viewport. Check a denied clipboard and new run for stale feedback.
- [ ] Force a natural header wrap with a timeout/long score. The summary remains one visual unit, `10.4s left` differs from elapsed time, copied text has exactly five lines, and QR, buttons and Retry remain reachable at 720px.
- [ ] Without input, active play returns at 12s and an unfocused normal card at 40s. Hold initials focus for >45s; blur, Escape or save and wait a fresh 40s. Copy at 35s restarts grace. Shared snapshot stays read-only past 40s.
- [ ] Check console/network errors. Run `npx tsc --noEmit`, `npx vitest run --reporter=dot`, then `npm run relay` in the **implementation pass only**. Require all 126 baseline tests plus new cases, AST and literal render guards, `vite build` with `base: './'`, and `docs/HANDOFF.md <= 40` lines. Keep generated `docs/REVIEW_PACKET.md` ignored. No commits or pushes in this planning pass.

# Delivery Steps

### ! Step 1: Fit the booth HUD and reserve a real control row
The canvas fits the space left by the HUD and Attract controls at both booth sizes.
- [ ] Capture failing browser bounds and add the frame resize case in `tests/main-input.test.ts`.
- [ ] Add `#arena-frame` in `index.html` and apply the shell, stage, footer and compact HUD rules in `src/styles.css`.
- [ ] Update `src/main.ts` sizing and frame observation; keep the existing DPR watcher and renderer.
- [ ] Verify the 12px clearance, one-row badges and resize behavior through restart and idle return.

### ! Step 2: Make the phone landing readable and guard pointer starts
Narrow and coarse-pointer visitors can read the demo and shared result without accidentally starting a run.
- [ ] Add restricted and allowed pointer cases in `tests/main-input.test.ts` and notice/row assertions in `tests/ui.test.ts`.
- [ ] Apply the `640px` rules in `src/styles.css`; update `HudOverlay` and `ProofCardOverlay` notice and action visibility.
- [ ] Guard the three existing pointer entry paths in `src/main.ts` without changing keyboard starts.
- [ ] Check full and empty boards at 390×844, both query states and the 640/641px boundary.

### ✓ Step 3: Share the QR payload through a separate copy action
COPY LINK writes the same public URL as the QR and cannot reuse an earlier run’s link.
- [ ] Add URL policy, clipboard, failure and transition tests to `tests/ui.test.ts`.
- [ ] Tighten `normalizePublicShareBase` in `src/ui/leaderboard.ts` and retain the configured public override.
- [ ] Store one URL in `src/ui/proofCard.ts`, split copy feedback by action and style the QR action row in `src/styles.css`.
- [ ] Compare decoded and pasted values before and after saving initials and verify localhost suppression.

### ! Step 4: Distinguish elapsed and remaining time in the Run-Story
The story remains five copyable lines and never splits its parenthetical summary.
- [ ] Add exact elapsed, remaining, missing-round and rendered-summary assertions in `tests/ui.test.ts`.
- [ ] Update `formatRunStoryGrid`, the normal Proof Card stats and safe summary markup.
- [ ] Apply `.proof-story-summary` in `src/styles.css` and verify wrapping at both booth sizes.

### ! Step 5: Restore native audio focus and give results scan time
Keyboard audio activation remains repeatable and normal results receive 40 seconds of idle grace after focus leaves initials.
- [ ] Add monotonic boundary, focus, restart and native-key tests across both UI suites.
- [ ] Update the mute click in `src/ui/hud.ts`, tracker override in `src/ui/booth.ts`, and focus, restart and expiry handling in `src/main.ts`.
- [ ] Verify real Tab → Space → Enter, instant `R`, initials editing and the 12s/40s transitions in the browser.
- [ ] Run the full strict TypeScript, Vitest and relay gates; keep the handoff count accurate within 40 lines.