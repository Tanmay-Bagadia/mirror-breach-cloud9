# MIRROR BREACH — Master Technical & Game Design Specification

## 1. Elevator Pitch
**MIRROR BREACH** is a top-down 2D stealth heist with up to 60 seconds of play (4 rounds × 15s). Each cleared route rewinds in `0.6s` and becomes a patrol in subsequent rounds. By Round 4, three blue drones retrace your earlier routes with wall-occluded crimson lasers.

## 2. Tech Stack & Compatibility ($0 Budget, 60–120 FPS Everywhere)
- **Build & Language:** Vite + TypeScript (strict mode, `noUncheckedIndexedAccess: true`)
- **Renderer:** Pure HTML5 Canvas 2D (`1280×720` logical coordinate space scaled cleanly to any 16:9/fullscreen viewport via `devicePixelRatio`)
- **Audio:** Native Web Audio API procedural synthesizer (zero `.mp3`/`.wav` files)
- **Testing:** Vitest `5.1.x` (`17` test files / `242` tests) on Node.js `26` in CI and before the GitHub Pages build.
- **Hosting:** GitHub Pages (static deploy, `0` runtime dependencies, `0` `ctx.shadowBlur`).
- **IDE / Agent Split (Cloud9 Rubric Compliance):**
  - **Antigravity:** Milestone implementation, procedural math/audio generation, browser visual QA.
  - **JetBrains WebStorm + JetBrains Air / Junie:** All Vitest test runs, TypeScript refactoring passes, performance profiling, git commits, and `.idea/` + `.air/`/`.junie/` workflow evidence for Cloud9 Criterion #1 and the $1,000 `AI_SHOWCASE.md` bonus.

## 3. Daylight Architectural Blueprint (`src/render/palette.ts`)
- **Floor and paper:** Matte alabaster `#EFECE6`, drafting grid `#DDD7CC` / `#C9C2B4`, paper cards `#F7F4EE`, ink `#14171D`, white `#FFFFFF`.
- **Cover:** Charcoal walls `#181B22`, sides `#2A2F3A`, shade `#1F242E`, roofs `#14171D` and hard shadows `rgba(24, 27, 34, 0.16)`.
- **Cloud9 blue:** `#009EE2` with `#0A2538` outlines. The player is a solid diamond with a motion ribbon and charge ring; drones have angular bodies and dotted paths.
- **Signal crimson:** `#E62626` for hostile visors, hatched cones, lock-on warning, reboot ring and Core Breach perimeter.
- **Matte gold:** `#D99200` / `#F0B429` for the rotating octagonal Core, small diamond shards and hollow, tagged Rival pacer.

## 4. Core Gameplay Loop & Pre-Mortem Fixes (Non-Negotiable)
1. **4 Rounds × 15 Seconds = 60s Hard Booth Cap.** Count only active `playing` time, excluding hit-stop, rewind, detonation and pauses.
   - Hiding the tab or blurring the window clears held movement and queued dash, freezing the simulation, round timer, and `60s` booth cap until focus returns (with clock rebase on resume).
2. **4-Corner Rotating Spawns & Exits (Fixes Spawn/Exit Camping):**
   - Round 1: Spawn Top-Left `(110, 140)` → Exit Bottom-Right `(1170, 620)`
   - Round 2: Spawn Bottom-Left `(110, 620)` → Exit Top-Right `(1170, 140)`
   - Round 3: Spawn Top-Right `(1170, 140)` → Exit Bottom-Left `(110, 620)`
   - Round 4: Spawn Bottom-Right `(1170, 620)` → Exit Top-Left `(110, 140)`
3. **1.2s Ghost Warm-Up:** At the start of Rounds 2–4, past-self drones materialize as harmless hollow wireframes for `1.2s` before their crimson laser cones snap live.
4. **Turret and shards:** Every round has a seeded central sweeping turret and three optional Risk Shards. Each shard awards `300 × combo`, increases the combo, resets Dash cooldown and combo decay, and emits a matte-gold ring, `+pts · DASH` pill and reset chime.
5. **Anti-Cheese Rules (Kills Wall-Hugging & Stalling):**
   - **Speed Multiplier:** Clearing a round banks `round(1000 × combo × (1 + 0.15 × secondsRemaining))`.
   - **Phase Dash:** Dash at `2.4×` speed for `0.12s` with a `2.5s` cooldown. Passing through a live ghost beam without shattering can award `350 × combo` once per dash (Phase Graze).
   - **Inner-60% Core Spawns:** Mandatory Data Core always spawns inside the central `60%` bounding box, forcing routes through contested center lanes.
   - **Breach State:** Core pickup reverses the central turret's sweep smoothly from its current angle and escalates it from `50° / 0.25 Hz` to `75° / 0.36 Hz`. The pickup triggers a `30ms` hit-stop and `0.25` camera trauma; attract-mode exit routing predicts this post-Core sweep. While carrying the Core, a crimson `#E62626` perimeter pulse and center-to-exit chevrons guide the escape, with static guides for reduced-motion preference.
   - **Shatter Dash:** While dashing, first contact within `48px` (closest-point segment distance) of a live ghost when outside its `±21°` forward arc at either contact or dash entry shatters it once per round for `400 × combo`. Shattering increments combo, refunds Dash, disables that ghost's cone for `2.5s`, triggers `45ms` hit-stop and crimson/ink streaks; head-on front-arc dashes remain phase dashes/grazes. Live unshattered ghosts show a dashed blue rear/flank cue while Dash is ready.
   - **Ghost reboot:** The `OFFLINE` wireframe changes to `REBOOT` for the final `0.6s` of the same `2.5s` disable. A filling crimson ring and pulsing visor (steady under reduced motion) warn of recovery. The dashed cone remains harmless until expiry.
   - **Ping-Pong Ghost Loop:** If a player finishes a round in `6s`, that ghost reverses smoothly back and forth along its recorded path for the remaining `9s` of future rounds.
   - **Parked Ghost Sentry:** A ghost traveling `< 12px` over the last `0.75s` sweeps its cone sinusoidally `±55°` around its recorded facing at `0.35 Hz` until moving again. The sweep continues through playback reversals.
6. **Tape Rewind:** Reaching the unlocked Exit triggers `45ms` hit-stop, then `0.6s` of reverse playback with chevrons, a blue drone with a crimson visor, and a rising synth sweep. The next round announces which route now hunts the player.
7. **Banked Scoring & Full-Breach Bonus:** Each cleared round banks permanently (no zero-score walk-of-shame on a Round 4 death). Clearing all 4 rounds awards a **`×2` Full Breach Bonus** + a **3-second automated End-of-Run Detonation** converting leftover seconds and uncollected shards into cascading bonus points.

## 5. Exact Math & Performance Invariants (Stress-Test Fixes)
- **Fixed-Timestep Physics:** Decoupled accumulator `FIXED_DT = 1 / 120` s (`8.333ms`). Render interpolates smoothly on 60Hz, 120Hz, and 144Hz monitors.
- **Forgiving Hitboxes & Near-Miss Graze:**
  - Player collision hurtbox = `75%` of visual diamond radius (`25%` inset).
  - Lethal laser sight-cone = `70%` of visual beam angular width (`42°` lethal core inside `60°` visual cone).
  - Moving faster than `40px/s` inside the outer `18°` visual fringe (or within `12px` of the cone edge outside the lethal core) triggers **`GRAZE +x1`**. Each turret or ghost requires a fringe exit and `0.45s` cooldown before paying again.
  - Combo loses one level every `3.2s` of active play down to `x1` (survives one routine pillar-wait turret pass). Grazes (including Phase Graze), shards, shatters and Core pickups refresh the interval even at `x8`; hit-stop and rewind pause it.
  - Escaping at `>= 35%` of the `120ms` lock-on awards **CLOSE CALL** (`500 × combo`) once per turret or individual ghost per round. Overlapping cones share one lock attributed to its first source.
- **2D Ray-Cast Visibility Polygon (Zero Wall Clipping):**
  - Every ghost's `60°` laser cone MUST be clipped against all rectangular cover pillars using a 2D ray-vs-segment visibility polygon (casting rays to cone boundaries + pillar corners `±0.0001 rad` inside the cone). Lasers NEVER bleed through cover pillars.
- **Quantized 30Hz Ghost Storage:**
  - Record player state every 4 physics ticks (`30Hz`) as compact integer tuples `[Math.round(x), Math.round(y), Math.round(angleDeg)]` (~450 frames per 15s round ≈ `4 KB`).
- **Hard edges:** No `ctx.shadowBlur` anywhere in `src/render/`. Bake floor grain, drafting geometry and hazard hatching into reusable canvases and patterns.
- **Deterministic Hourly Seed (`Mulberry32`):**
  - Arena pillar layout (from curated, BFS-verified cover templates) + Core positions seed from `YYYY-MM-DD-HH` so all booth players in the same hour compete on an identical vault.

## 6. Booth UX, 10-Foot Readability & Viral Proof
- **Zero-Modal Instant Restart:** `R` resets the run in `< 50ms` for the active player session (keeping their callsign across retries, `launchCountdownRemainingS = 0`). Entering from Attract mode or clicking `NEW PLAYER` opens a compact **Player Check-In** overlay (`^[A-Z0-9]{3}$`, `Enter`/`Space` or Gamepad `A`/`Start` submits unconditionally; empty auto-assigns `P01`..`P99`, blocking previously claimed callsigns and offensive tags, while hiding the bottom attract CTA). Gamepad `Y`/`Start` restarts active sessions instantly.
- **Round 1 Launch Countdown:** Only a live player's Round 1 start after Check-In begins with `launchCountdownRemainingS = 1.2` (`0.4s`/beat: `3` → `2` → `1`), emitting `launch_tick` (`3`, `2`, `1`) and `launch_go`. Attract Mode, Rounds 2–4, and instant `R` retries stay at `0`. While active, the `15.0s` timer, `60s` cap, player motion, Dash, turret sweep, and Rival/ghost playback freeze and the player takes no damage. Input is ignored during the first `0.2s` (`remaining > 1.0s`, dropping queued Dash) to block Check-In bleed; once `remaining <= 1.0s`, any directional movement or Dash sets `launchCountdownRemainingS = 0` and runs live gameplay on that tick. The renderer draws a centered `3`/`2`/`1` card with `MOVE TO START`, a contracting spawn focus ring, and a `0.3s` `BREACH // GO` fade (zero `ctx.shadowBlur`); Web Audio plays subtle rising ticks and an upbeat launch tone while keeping the R1 pulse paused until launch.
- **Attract Mode:** The `12s` idle timeout never interrupts live play. An abandoned round expires at `15s`, then the proof card returns to the AI demo and Top 5 leaderboard after `40s` idle (clearing the active session).
  - The demo cycles through R2–R4, opening with a live R1 replay. It predicts moving cones and the Core reversal, steers around blocked routes and replans after escape dashes or large detours using normal player physics.
  - At `1366×768` and `1920×1080`, the Top 5 sits in a dedicated right-column grid track (`.game-stage[data-attract='true']`, `>= 94px` gutter) without covering the canvas. Locked exits read `EXIT LOCKED`; pre-Core active-play banners read `GRAB GOLD CORE → REACH EXIT`; the demo strip teaches `PAST PATHS BECOME GHOSTS · SHARDS RESET DASH · FLANK-DASH GHOSTS TO SHATTER`.
  - Check-In shows `ENTER / SPACE · A / START`; `Space` submits unconditionally (empty auto-assigns `P01`–`P99`; partial/invalid input stays on Check-In with a validation error) while the bottom attract CTA stays hidden.
- **10-Foot HUD:** The top bar shows the round, timer, score, combo and Dash charge, plus `AGENT: XXX` for an active session. Pace fill caps at 100%.
  - `DEMO PACE` shows demo points or score / record. `PACING #1 XXX` shows score / target while the Rival is present.
  - Otherwise, `VAULT RECORD: UNCLAIMED` shows points on an empty board. `YOU vs #1 BOOTH` shows score / record until the player overtakes it, then `NEW #1 (+delta)`.
- **Session-Locked Anti-Spoofing & Auto-Save:** Check-In validates and reserves callsigns under an origin-wide Web Lock per `mirror-breach:claimed:${seedKey}` (synchronous recheck without Web Locks). Legacy leaderboard names count as claimed. A duplicate custom name or failed reservation keeps Check-In open; competing auto-IDs advance to the next free number. Scores auto-save under the active `sessionId` with one Personal Best row per callsign (`PERSONAL BEST KEPT` when lower).
- **Hourly #1 Rival Ghost (I1):** When an auto-saved run takes rank #1, it stores `{ initials, score, tracks }` for its cleared rounds under `mirror-breach:rival:${seedKey}`. Rival tracks omit dash flags, downsample to `15Hz`, and stay below `15KB`; unavailable, corrupt or quota-blocked rival storage never blocks Top 5 writes. On player-run start, the matching round replays once as a matte-gold hollow diamond with a faint breadcrumb and `#1 ${initials}` tag, then fades as `FIN` at the exit. It has no cone, collision, graze, close-call, shatter, scoring or attract-AI effect; clearing faster than the rival emits `AHEAD OF #1`.
  - The Rival diamond uses a `2.5px` stroke and a `12px` bold monospace gold tag on an ink pill, distinct from pickups.
- **Proof Card:** Shows the score and rank feedback, a shareable five-line Run-Story Grid and a locally generated QR code. Share/QR URLs include `seed`, `score`, `rounds`, `grazes`, and (for active sessions with non-blocked callsigns) `&callsign=`; opening one renders `AGENT XXX · READ-ONLY SNAPSHOT` (unsigned, read-only, never writes to the booth board).

## 7. Required Vitest Unit Tests (`tests/`)
1. `rotation.test.ts`: Verify all 4 rounds use distinct non-overlapping Spawn/Exit corners and `1.2s` ghost warm-up prevents `t=0` kills.
2. `ghost.test.ts`: Verify 30Hz quantization size (`<= 451` frames for 15s) and ping-pong index bounds (never out-of-range or NaN).
3. `raycast.test.ts`: Verify laser sight-cone polygon strictly terminates at cover pillar segments and never hits a player hidden behind a pillar.
4. `hitbox.test.ts`: Verify `70%` lethal core vs `100%` visual cone triggers `GRAZE` without killing the player.
5. `seed.test.ts`: Verify Mulberry32 hourly seed produces identical pillar/core coordinates across runs and guarantees open spawn-to-core-to-exit pathing.
