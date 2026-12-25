# MIRROR BREACH — booth and submission audit

**What this change does:** This report traces one shared keyboard/display through repeated runs, idle demos, local scores and a phone handoff at `ed06b79`. It proposes fixes only. **8 P0 · 13 P1**; start with 1–5.

**Evidence.** Read `docs/SPEC.md` §§2, 4–7 against the implementation, all 12 test suites, `tests/helpers/navigate.ts`, `scripts/relay.mjs` and the existing build. Used in-memory bundles, deterministic engine replays, a nonpersistent 1280×720 WebKit view with controlled animation frames, and Apple Vision. “Verify” below means a future acceptance check, not an already passing test. No files were built or regenerated: `scripts/relay.mjs:180–224` (`main`) would rebuild `dist/` and write `docs/REVIEW_PACKET.md`.

**Reference checks that held:**

- `src/engine/simulation.ts:169–180,277–368` (`stepFrame`, `stepFixedTick`, `finishRewind`, `stepDetonation`): replay `tests/simulation.test.ts:144–175` with `tests/helpers/navigate.ts:65` (`findWaypointInput`) on `2026-12-18-05` at 120 Hz. All four clears reached `summary`, with six hit-stop ticks and 72 rewind ticks per clear, then 360 detonation ticks. A 45 ms threshold rounds up to 50 ms; not a stuck state. `caught` and `summary` are the actual end phases. All nine `SimulationEvent` variants in `src/engine/types.ts:105–114` have branches in both `src/audio/synth.ts:316–357` and `src/render/renderer.ts:234–289` (`consumeEvents`).
- `src/main.ts:103–163` (`instantRestart`, key/blur listeners) and `src/ui/proofCard.ts:120–155,222–254` (`isTypingInitials`, `hide`, `commitInitials`): WebKit synthetic `R`/`M` left the focused field and mute state alone, then worked immediately after blur. The probe exposed the existing field on a timeout card to isolate focus, not qualification. Keyup and window blur clear movement; repeat `R`/`M` is guarded. `tests/simulation.test.ts:177–205` times only `startRun`, not first paint. To certify §6, record keydown → first reset paint on booth hardware, including a cold audio unlock; require <50 ms.
- `src/ui/qr.ts:18–268,324–457` (`selectVersion`, `rsGeneratorPoly`, `rsComputeEcc`, `buildInterleavedCodewords`, `applyFormatBits`, `encodeQrMatrix`, `drawQrToCanvas`): byte mode, V1–10 L, 8/16-bit counts, alternating pads, three separated finders, timing/alignment patterns, fixed dark cell, zigzag, eight mask predicates, BCH format `0x537` XOR `0x5412`, version `0x1f25` for V7+. At each version's maximum payload, both format copies agreed with the L table. Deinterleaving and evaluating each block at roots α⁰…αⁿ⁻¹ using independent GF(256) multiplication modulo `0x11D` gave zero remainders, including V10's two 68- and two 69-data-byte blocks. **271** payload bytes fit, 272 throw; 274 is data codewords, not payload bytes.
- Reproduce the scan check with the two URLs in `tests/ui.test.ts:132–136` and the first URL with 175 `x` characters inserted before `?`. Paint `drawQrToCanvas` rectangles with four light modules on each side, resample to 192×192 as a nearest-neighbor grayscale approximation of `src/styles.css:651–656` (`.proof-qr-canvas`), then compare `VNDetectBarcodesRequest` payloads to the original strings. **70/81/256 bytes → V4/V5/V10 → all matched.** This tests decoding, not navigation, glare or a physical camera. The Vitest suite itself only checks structure, repeatability and density.
- `src/render/` has zero `shadowBlur` text hits. `tests/render-invariants.test.ts:33–80` (`hasShadowBlurAccess`) also checks renamed and bracket access. `src/render/sprites.ts:51–72,222–229` (`createGlowSpriteAtlas`, `bakeArenaBackdrop`) caches sprites/backdrops; `src/render/renderer.ts:43–45,211–216` (`CanvasRenderer.render`) uses bounded pools and additive 640×360 bloom. In WebKit the 98 px top bar ended exactly where the 1105×622 canvas began; `.hud-timer-value` and `.hud-score-value` in `src/styles.css:176–185,263–270` have 48 px minima. The stage banner, not the top bar, covers play.

## P0 — Must-Fix Bugs / Spec Violations

### 1. A successful scan opens a demo, not the player's result

- **Cause/repro:** `src/ui/proofCard.ts:209–216` (`ProofCardOverlay.show`) and `src/ui/leaderboard.ts:256–265` (`buildResultShareUrl`) emit a query, but `src/main.ts:27–35,213–230` boots `startAttractMode` unconditionally. Open `/?seed=2026-12-25-09&score=14200&rounds=4&grazes=6` in a fresh tab: no result reader, just the live demo. At a localhost booth the URL also points to the phone itself. This breaks `docs/SPEC.md:57` even when decoding succeeds.
- **Fix:** Use a public, path-preserving share base. Parse and range-check the four fields once on startup; show a read-only result and a clear play action. Do not invent missing time/history, auto-dismiss via the game loop, or insert shared scores into the booth board. Suppress the scan invitation if no reachable base is configured.
- **Verify:** Open that query on a second device, expect `14,200`, `4/4`, `6` and the original seed after 13 s, then start a fresh game. Compare storage before/after. Missing fields, `rounds=5` and negative scores must not create a result. Scan from both iOS and Android at the installed display size.

### 2. An abandoned initials field can lock the booth indefinitely

- **Cause/repro:** `src/main.ts:117–128,165–199` (`keydown`, canvas `pointerdown`, `tick`) treats `src/ui/proofCard.ts:153–155` (`isTypingInitials`) as fresh activity **every frame**. Qualify, focus the input and walk away: the card remains after 13 s and the next player's `R` types a letter. Conversely, clicking COPY near 12 s does not reset the timer. A background gap counts as at most 50 ms.
- **Fix:** Separate hotkey suppression from inactivity. Timestamp real key/input/pointer activity across the stage and HUD, restart the deadline when the card opens, and compare monotonic wall time, not clamped physics time. On expiry call `hide()` before restarting the demo. Retain the deliberate transition exemptions.
- **Verify:** Focus, type `RM`, wait 11 s, type `A`, wait 11 s: still open, no restart/mute. Wait another 1.1 s: input blurred, demo visible, no unsaved score persisted. Repeat with COPY at 11 s and with a 13 s gap between frames. Enter/Escape must still release the shortcuts immediately.

### 3. Demo rewinds drop the start prompt, ignore starts and send live audio

- **Cause/repro:** `src/engine/simulation.ts:105,160–166,277–317,492–503` keeps `isAttract` privately but exposes `hitstop`/`rewinding` as the phase. `src/main.ts:141–150,165–172,201–211` and `src/ui/hud.ts:117–119,151–187` (`HudOverlay.update`) infer demo ownership from that phase. Run `startAttractMode('2026-12-25-00')` at 60 Hz with `computeAttractInput` until `round_clear`; tap Space or the canvas during `rewind_start`. The board/CTA vanishes, the tap is ignored, and both sounds pass the gate after audio has been unlocked.
- **Fix:** Expose the existing demo flag on `EngineSnapshot` in `src/engine/types.ts:125–148`. Use it for start routing, HUD and sound gating; keep phase for the renderer's actual animation.
- **Verify:** Extend `tests/simulation.test.ts:78–115` through a demo clear. At both transitions assert demo ownership and zero calls to `SoundEngine.consumeEvents`; separately tap Space, a movement key and canvas during each phase. Each must immediately start human R1, with no demo history. Human rewinds must still sound once.

### 4. A kiosk never rolls over to the next hourly vault

- **Cause/repro:** `src/engine/simulation.ts:146–167` (`constructor`, `startRun`, `startAttractMode`) samples `src/engine/rng.ts:1–7` (`getHourlySeedKey`) only at construction unless given a key. `src/main.ts:27–47,103–115,191–198` supplies none afterward. Boot at 09:59 UTC and retry at 10:01; a freshly loaded station uses a different vault and leaderboard from the old tab.
- **Fix:** Pass a fresh UTC key from the app at human run start and demo entry; refresh a continuously running demo once the hour changes. Keep an active run and its unsaved card pinned to the original key. Reuse `syncLeaderboard` and preserve explicit engine seeds for tests.
- **Verify:** Use `vi.setSystemTime` across `2026-12-25T10:00:00Z` in a new `tests/seed.test.ts` scenario. Assert old card saves to `mirror-breach:lb:2026-12-25-09`, retry and idle demo show `…-10`, and the arena matches a new `…-10` simulation.

### 5. QR mask selection omits the finder-like pattern penalty

- **Cause/repro:** `src/ui/qr.ts:271–322,398–422` (`computePenalty`, `encodeQrMatrix`) jumps from rule 2 to 4. Score the eight candidates for `https://mirror-breach.pages.dev/?seed=2026-12-25-09&score=9000&rounds=4&grazes=6` with and without rule 3. Including the light border and finder-like runs changes the winning mask. This is a strict conformance gap, **not** evidence of a failed phone scan.
- **Fix:** Count horizontal and vertical dark/light `1:1:3:1:1` patterns with qualifying four-unit light space before or after, including the outside light border; add 40 per qualifying occurrence before comparing candidates. Keep the current ECC and format placement.
- **Verify:** In `tests/ui.test.ts` add an independent penalty fixture for each direction, reversed and border cases, and a near miss. For the URL above compare the selected format ID with the minimum of all eight fully scored matrices, then round-trip the exact URL with an independent decoder. Do not rely on dark density alone.

### 6. The renderer can move the player backward at 144 Hz

- **Cause/repro:** `src/main.ts:51–53,221–223` (`tick`) computes a second remainder using `%`; `src/engine/simulation.ts:169–180` (`stepFrame`) uses epsilon-tolerant subtraction. Feed six `1/144` frames of rightward movement from rest: the engine has consumed five ticks with zero remainder while the display alpha is nearly 1. On frame seven no tick runs and alpha drops to about 0.833. `src/render/renderer.ts:134` (`render`) blends the same two positions backward. Demo resets also reset only the engine clock.
- **Fix:** Return the engine's residual fraction via a read-only getter or snapshot field and remove the parallel accumulator. Use the current position, not a cycling blend, when the simulation is frozen.
- **Verify:** In `tests/simulation.test.ts` combine `stepFrame` with `src/render/effects.ts:6–12` (`interpolatePos`); hold right for 24 frames at 144 Hz, assert monotonic x and 320/144 px increments after startup. Repeat at 60/120 Hz and verify zero residual after both resets.

### 7. The advertised 60 s hard cap is not a wall-clock cap

- **Cause/repro:** `docs/SPEC.md:23,35–39` and `README.md:8` promise a hard cap. `src/main.ts:174–177` (`tick`) and `src/engine/simulation.ts:169–179,277–307,370–375` (`stepFrame`, `stepFixedTick`, `stepActivePlay`) count only clamped active ticks. Feed 150 × 100 ms with left held at spawn: after 15 real seconds R1 still has 7.5 s. Even at full speed, four transitions and detonation add `4 × (6 + 72)/120 + 3 = 5.6 s` outside the active budget. This is a budget calculation, not a measured 65.6 s playthrough.
- **Fix:** Keep the six-tick physics cap. Define the cutoff explicitly: for a strict 60 s handoff, use a monotonic run deadline, preserve banked scores, settle any earned bonus once and skip remaining presentation at the deadline. If four full 15 s rounds plus all animations take precedence, amend the hard-cap claim instead; those guarantees conflict.
- **Verify:** Drive an injected clock at 10 and 60 Hz, including a 5 s stall and a late fourth clear. Assert no frame advances more than six movement ticks, the first frame at/after the deadline displays the final score once, and restart grants a fresh deadline. Check the full-breach score against the uninterrupted payout.

### 8. Exact lethal-edge hits depend on heading representation

- **Cause/repro:** `src/engine/physics.ts:52–60` (`classifyConeHit`) compares the radian difference from `src/engine/raycast.ts:14–30` (`shortestAngleDiffRad`) directly with the 21° limit. From `(400,360)` with range 340 and no walls, compare facing −21° toward `(580,360)` with the same geometry rotated 90° (69° toward `(400,540)`). The exact boundary switches from lethal to graze by floating-point noise. `tests/hitbox.test.ts:74–87` samples offsets of 2°, 23° and 30°, not 21°.
- **Fix:** Use a tiny angular comparison tolerance, e.g. `1e-12` radians, on inclusive edges, not a larger gameplay hitbox. Keep line of sight first.
- **Verify:** Add those two cases, their ±360° equivalents and both signs of 21° to `tests/hitbox.test.ts`. Require lethal at the edge, graze at 21.000001°, and none with a pillar blocking either ray.

## P1 — High-Impact Feel, Audio & Booth Polish

### 9. The unattended demo can repeat the same loss without showing a ghost

- **Cause/repro:** `src/engine/simulation.ts:558–573,584–629` (`failRound`, `computeAttractInput`) restarts identical local steering against the same seed. It repels from emitter positions, not beams, and has no recovery route. Replay each `2026-12-25-00` through `-23` for 1,800 frames at 60 Hz using the `src/main.ts:201–206` input rule. **14 of 24** never reached R2; `-11` timed out twice without a pickup. A spectator can miss the game's central mechanic entirely.
- **Fix:** After a repeated failed route, switch to a verified demo-only waypoint sequence or recorded successful input loop. Keep the competition seed and leaderboard independent; do not run the test navigator's full path search each frame.
- **Verify:** Turn the sweep into a parameterized `tests/simulation.test.ts` case. Require a clear, visible rewind and `ghost_live` within 30 s per demo, and verify a manual start still opens the correct hourly vault.

### 10. First-time players get a start button but no controls or objective

- **Cause/repro:** Read `src/ui/hud.ts:94–114` (`HudOverlay` constructor) at boot, then click the prompt without a keyboard hint. `src/main.ts:82–101,165–172` (`readPlayerInput`, `pointerdown`) starts the clock but only keys move. `src/render/renderer.ts:333–375,514–590` (`drawExitBeacon`, `drawCollectible`) labels shards and the locked exit, not the required core. A click-only player gets no way to steer.
- **Fix:** Add one persistent attract instruction: “WASD / arrows · take the large gold core → exit · avoid red.” Show the current objective until the first pickup; advertise `R` on the active HUD. Identify the keyboard requirement rather than implying touch control.
- **Verify:** At 1280×720 and 1920×1080, ask a new player ten feet away to name the keys and first target before starting. Start with an arrow, confirm immediate motion and a switch to EXIT on `core_pickup`, with no blocking tutorial.

### 11. Score ties can deny a legitimate top-five entry

- **Cause/repro:** `src/ui/leaderboard.ts:87–96,161–206` (`sortLeaderboard`, `qualifiesForTop5`, `computeProjectedRank`, `computeRankDeltaText`) and `src/ui/proofCard.ts:183–207` (`show`) disagree. Copy `seedDefaultBoard('A')[4]`, set initials `XYZ`, time 20 s and timestamp 999. At 4,320 points and two clears, the card says tied #5, projects #6 and refuses entry, but `insertLeaderboardEntry` puts XYZ fifth ahead of 22.1 s NRD.
- **Fix:** Use one comparator over complete entries for preview, qualification, delta and insertion. Keep the nonzero score rule and a stable tie timestamp from preview through save.
- **Verify:** In `tests/ui.test.ts:70–82` supplement the score-only threshold checks with faster, slower, more-rounds and exact-tie candidates. Compare the displayed rank and ability to save with the actual insertion result.

### 12. Partial or foreign storage pollutes the board; failed writes still say SAVED

- **Cause/repro:** `src/ui/leaderboard.ts:98–159` (`resolveStorage`, `isValidEntry`, `loadLeaderboard`, `saveLeaderboard`) safely catches denied access and malformed JSON, but accepts a row from seed B with `roundsCleared: 77` under A. Return `JSON.stringify(seedDefaultBoard('A').slice(0,4))` from `getItem`: the top five become C9X, C9X, BLZ, BLZ, VEX. Throw from `setItem`; `src/ui/proofCard.ts:233–255` (`commitInitials`) still claims a durable save.
- **Fix:** Validate seed, initials, integer counts, ranges and finite nonnegative times/scores. Fill only vacant slots with absent demo rows. Return write success, preserve the in-memory board on failure and say “Session only.”
- **Verify:** Add `StorageLike` cases to `tests/ui.test.ts` for both examples, malformed JSON, denied getter/read and quota errors. Assert no duplicate fillers, no foreign rows, session-only feedback after a failed write and normal reload after a good write.

### 13. The three-character prompt accepts empty and partial names

- **Cause/repro:** `src/ui/proofCard.ts:120–138,203–207,233–251` (`commitInitials`) accepts Enter/SAVE unconditionally. `src/ui/leaderboard.ts:75–78` (`sanitizeInitials`) strips its own padding: empty → `YOU`, `a` → `A`, `al` → `AL`. An accidental Enter permanently disables editing for that score.
- **Fix:** Require exactly three sanitized characters in the commit path, not just `maxlength`; keep the existing `A9Z` contract in `tests/ui.test.ts:49–60` and label it “3 characters.” Show inline feedback and retain focus for incomplete input.
- **Verify:** Try empty, `!`, `A`, `AL` by both submission paths: no write. Submit `rm9` once: one `RM9` row, blurred field, immediate `M`/`R` response. Escape must dismiss focus without saving.

### 14. Instant restart leaves the previous player's scheduled sounds running

- **Cause/repro:** Press `R` at the start of a rewind or within 40 ms of `full_breach`. `src/main.ts:103–115` (`instantRestart`) calls `src/audio/synth.ts:311–314` (`resetRunState`), which clears counters only. `spawnTone`, `spawnNoise` and `playFullBreachChord` at lines 363–444, 551–561 schedule sources up to 120 ms ahead; `onended` cleanup does not cancel them. The previous cue can continue into R1.
- **Fix:** Track active and future sources until `onended`; stop them at `currentTime` on reset, retaining existing disconnection callbacks and mute state. Do not recreate the audio context.
- **Verify:** Extend `tests/audio.test.ts:277–289` using `makeFakeAudioContext`: schedule a sweep and chord, advance 20 ms, reset. Verify stop times for every old source, including future notes, cleanup once, and a fresh pickup audible unless muted.

### 15. The result card hides timeout, and the final rewind promises another R4

- **Cause/repro:** Hold left against the edge for 15 s to avoid idle. `src/engine/simulation.ts:406–408,558–576` (`failRound`) sets `TIME EXPIRED`, but `src/main.ts:35` disables canvas messaging and `src/ui/proofCard.ts:178–182` (`show`) always says `CAUGHT IN ROUND 1`. On R4 clear, `src/ui/hud.ts:151–164` (`update`) clamps the next round to four and announces `GHOST 04 LOCKED FOR R4` before detonation.
- **Fix:** Use the engine's failure reason on the card. For `round === TOTAL_ROUNDS`, announce final tally rather than another patrol. Keep the full-breach outcome distinct.
- **Verify:** In a browser compare a left-wall timeout and a deliberate turret hit. Replay `tests/simulation.test.ts:144–175` through the HUD and check that only R1–3 name a next hunter and R4 leads to ×2, cascade and one summary.

### 16. The round banner covers a traversable lane

- **Cause/repro:** `src/styles.css:305–323` (`.hud-banner`) sits above the canvas. `src/render/sprites.ts:112–130` (`drawArenaFrame`) draws the upper rim at y=84, but `src/engine/physics.ts:19,129–132` (`movePlayerWithPillars`) allows y=20. In 1280×720 WebKit the R3 message measured x=320–960, y=116–206; logical `(640,60)` maps to approximately `(640,150)`. From R3 spawn hold up-left then left into that lane before the 2.5 s banner expires. The nearly opaque banner covers the player and potential beams.
- **Fix:** Put the transition text in reserved HUD space, not over traversable pixels, and align the decorative top rim with the other margins. Preserve the timer/score minima and the existing physics bounds.
- **Verify:** At 720p and 1080p, trace the top lane during the entire R3 announcement. Confirm the banner rectangle misses the canvas, the full line is readable at ten feet, and no clock, pace or score text is clipped.

### 17. Ghost name pills fall off the canvas and stack on crossing routes

- **Cause/repro:** `src/render/renderer.ts:688–728` (`drawGhost`) always centers an 18 px pill at `x` starting at `y+20`. Record a detour against the bottom wall at y=700, then clear: the replay's label occupies y=720–738. At x=20 it clips horizontally; two ghosts at `(600,400)` and `(610,404)` overprint. The 11 logical px font scales to about 9.5 CSS px at 720p.
- **Fix:** Clamp the measured box, flip above near the bottom and offset against already placed pills and the player. Use a legible screen-space minimum or compact ID when crowded.
- **Verify:** Render a controlled R4 snapshot with those two crossing ghosts and one at `(20,700)`. At both booth resolutions check that all three pill rectangles stay within the canvas, are mutually disjoint and the IDs can be read from ten feet.

### 18. Repeated results progressively reduce QR backing resolution

- **Cause/repro:** `src/ui/qr.ts:425–445` (`drawQrToCanvas`) uses its previous output size as the next budget. `src/ui/proofCard.ts:93,209–216` (`show`) reuses one canvas. On a 212 px canvas alternate the first test URL with the same base/seed and `score=0&rounds=0&grazes=0`. V5/V4 widths fall **180 → 164 → 135 → 123 → 90 → 82**, still stretched to 192 CSS px. An overcapacity call throws before clearing the previous image; the catch changes only the caption.
- **Fix:** Derive each integer module size from a stable target, not `canvas.width`; align the displayed size with that grid where possible. Clear/hide the previous symbol before encoding and on unavailable context/error. Restore it only on success.
- **Verify:** In `tests/ui.test.ts` capture `fillRect` calls for 20 alternations. Require constant width per version and four clear modules on all sides. Follow a valid URL with 272 ASCII bytes: no stale symbol. Retry a short URL and scan on the actual display.

### 19. The documented GitHub Pages project deployment loses its assets

- **Cause/repro:** `docs/HANDOFF.md:24–26` says to deploy `dist/` directly. `package.json:6–12` (`scripts.build`) uses Vite's default root base. Resolve the existing `dist/index.html:7–8` script and stylesheet against `https://example.github.io/mirror-breach-cloud9/`: both request `/assets/…` outside the project. A project-only Pages site has no game there. This does not affect a root deployment.
- **Fix:** Document a Pages-specific `npm run build -- --base=/mirror-breach-cloud9/` or use a relative asset base; keep the correct project path in `buildResultShareUrl`. Alternatively document only a confirmed root-hosted demo.
- **Verify:** Open the hosted subpath with cache disabled. JS and CSS must return 200 under the project path, the demo must start, and a result query must survive refresh and scanning. No live deployment was assumed.

### 20. Judges cannot launch or reproduce the booth demo from the README

- **Cause/repro:** Follow `README.md:7–31` (`Core Mechanics`, `Technical Architecture`, `Project Structure`) from a clean checkout. It ends with “In progress,” no install/start instructions, controls, working demo, video or tooling/methodology links. `docs/HANDOFF.md:4–6` declares readiness. The [event requirements](https://cloud9.devpost.com/) and [Category 3 specifics](https://cloud9.devpost.com/details/submission-specifics) ask for a working project, public source with instructions, methodology, JetBrains roles and a public YouTube demo ≤3 minutes. This is a repo evidence gap, not a claim about an unseen Devpost submission.
- **Fix:** Add the tested Node version from `.github/workflows/ci.yml:17–33` (`verify`), `npm ci`, `npm run dev`, controls, offline/local score scope, production link, method and tool roles. Link a short video showing start → heist → own route becomes threat → result → next player, plus sustained operation. Explain why route planning under pressure works for a waiting line.
- **Verify:** A judge starting signed out must be able to follow only the README to launch, finish and reset twice and open the public video and demo. Show repeated runs with network disconnected after load. Root `LICENSE` and tracked `.idea/` already exist; Rider, GRID and a second screen are not mandatory.

### 21. The $1,000 workflow entry is a check log, not yet a linked tool story

- **Cause/repro:** Open `docs/AI_SHOWCASE.md:4–39` (`M1`–`M5`) alone. The catches are useful, but it does not attribute the work to specific eligible tools or explain human review. Follow M5's `cd15a40`: it is the audio cleanup, not the QR tests at `ed06b79`. `scripts/relay.mjs:163–178` (`appendShowcaseEntry`) records the HEAD at check time. `docs/SPEC.md:12–14` describes intended roles, not evidence of actions.
- **Fix:** Add a short case study above the log: actual WebStorm/Junie or Air task, context supplied, failing example, human decision, fix and measured outcome. Link the M1 guard `2dd6a26`, M2 tick fix `9f12f30` or M4 cleanup `cd15a40` to its regression. Label check-time hashes as baselines. Link the published section directly from the README and optional bonus submission; use only genuine evidence.
- **Verify:** Open that anchor signed out and follow one problem → tool contribution → reviewed diff → test. Confirm the reader sees a lesson, not just green checks. The [bonus instructions](https://cloud9.devpost.com/details/submission-specifics) allow a short write-up **or** video via direct URL; extra IDE folders are not a substitute.

## P2 — Optional Cleanup

### 22. Avoid repeated snapshot copies and unchanged HUD writes before redesigning rendering

- **Cause/repro:** Count `src/engine/simulation.ts:182–206` (`getSnapshot`) calls from `src/main.ts:179–206` (`tick`): three per ordinary frame, four in active demo steering. Each copies arrays and entities. `src/ui/hud.ts:117–149` (`update`) rewrites stable labels and reads `offsetWidth` after DOM writes on combo changes. `src/engine/raycast.ts:81–136` (`computeVisibilityCone`) rebuilds static corners/segments each tick; `src/render/renderer.ts:399–457` (`drawLaserCone`) creates two gradients per live cone, up to eight per R4 frame.
- **Evidence/fix:** A tight Node replay of 3,600 × `1/60` demo frames (`2026-12-25-05`, same pre-step snapshot pattern, `PerformanceObserver` entry type `gc`) recorded 129 collections, longest ≈1.8 ms. This is not a browser frame-drop measurement. Reuse the pre-step snapshot unless the mode changed and update text only when values change. Before further caching, profile a 60 s R4-heavy browser run with allocation sampling; compare GC pauses and frame times against 16.7/8.3 ms at 60/120 Hz.

### 23. Rewind can spin the wrong way and draw past its moving head

- `src/render/effects.ts:29–53` (`sampleRewindPath`) lerps raw degrees and rounds the index used by `src/render/renderer.ts:789–846` (`drawRewindSequence`). For `[[110,140,180],[102,132,-135]]` at 0.5 it returns 22.5° and index 1, not −157.5° and lower segment 0. The white path visits the endpoint then doubles back. Use `normalizeAngleDeg` as in `src/engine/ghost.ts:80–82` (`samplePingPongFrame`), floor the segment and include the partial first segment. Assert both values and endpoints in `tests/render-helpers.test.ts:76–91`.

### 24. A failed clipboard fallback can leave an invisible control behind

- In `src/ui/proofCard.ts:257–293` (`copyStoryGrid`), deny clipboard permission and make `document.execCommand('copy')` throw. Click COPY twice and count `document.body`'s direct textarea children: removal is skipped on each exception. Move removal to `finally`, select the visible `.proof-story` on failure and verify no extra controls remain after retry.

### 25. The relay can contradict the syntax-aware guard

- `scripts/relay.mjs:68–90` (`checkNoShadowBlur`) uses `includes('ctx.shadowBlur')`. Evaluate that predicate and `tests/render-invariants.test.ts:33–72` (`hasShadowBlurAccess`) on `// ctx.shadowBlur` and `renderer['shadowBlur'] = 1`: opposite results both ways. Vitest still blocks the actual access, but the standalone label can report a false pass or fail. Derive the gate from the AST check and keep both strings as regression inputs.

### 26. An interrupted sweep can finish well before the visual rewind

- Start `src/audio/synth.ts:480–511` (`playRewindSweep`), then block animation frames for 500 ms while the audio clock advances. `src/main.ts:174–177` (`tick`) gives `src/engine/simulation.ts:293–299` (`stepFixedTick`) only 50 ms: about 550 ms of animation versus 100 ms of audio remain. This is a clock mismatch, not a missing event. On a large gap, stop the old cue and reschedule from `rewindProgress` for the remaining duration. Verify with a controlled 500 ms gap and compare the filter endpoint to the last rewind frame without increasing physics catch-up.

**Verdict:** Fix 1–8 before declaring spec compliance. **Not checked:** physical-phone scans, ten-foot human legibility, actual speaker output, sustained browser GPU/GC performance, public hosting and external submission status. No fresh relay or Vitest pass is claimed.