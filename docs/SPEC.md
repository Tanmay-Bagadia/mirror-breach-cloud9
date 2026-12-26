# MIRROR BREACH — Master Technical & Game Design Specification

## 1. Elevator Pitch
**MIRROR BREACH** is a 60-second (4 rounds × 15s) top-down 2D tactical stealth-heist booth game built in pure math (HTML5 Canvas 2D + Web Audio API synth, zero external image/audio assets). Every finished 15-second round **rewinds in 0.6s and transforms into an independent, ping-ponging crimson security drone** patrolling your exact recorded path with a wall-occluded laser sight-cone. By Round 4, you are weaving through 3 simultaneous copies of your own earlier routes.

## 2. Tech Stack & Compatibility ($0 Budget, 60–120 FPS Everywhere)
- **Build & Language:** Vite + TypeScript (strict mode, `noUncheckedIndexedAccess: true`)
- **Renderer:** Pure HTML5 Canvas 2D (`1280×720` logical coordinate space scaled cleanly to any 16:9/fullscreen viewport via `devicePixelRatio`)
- **Audio:** Native Web Audio API procedural synthesizer (zero `.mp3`/`.wav` files)
- **Testing:** Vitest (headless deterministic engine invariants)
- **Hosting:** Vercel or GitHub Pages (free static deploy)
- **IDE / Agent Split (Cloud9 Rubric Compliance):**
  - **Antigravity:** Milestone implementation, procedural math/audio generation, browser visual QA.
  - **JetBrains WebStorm + JetBrains Air / Junie:** All Vitest test runs, TypeScript refactoring passes, performance profiling, git commits, and `.idea/` + `.air/`/`.junie/` workflow evidence for Cloud9 Criterion #1 and the $1,000 `AI_SHOWCASE.md` bonus.

## 3. Locked 4-Color Visual Token Palette (Match `docs/references/`)
- **Obsidian Floor:** `#070B14` (subtle `#132038` blueprint circuit grid)
- **Player Cyan:** `#22D3EE` (4-vertex glowing diamond + 20-point tapered motion ribbon)
- **Hostile Ghost Crimson:** `#F43F5E` (past-self drones, dotted historical paths, translucent `60°` laser cones)
- **Core / Graze Gold:** `#F59E0B` (rotating concentric Data Cores, `GRAZE +x1` sparks, `#1 BOOTH` pace marker)

## 4. Core Gameplay Loop & Pre-Mortem Fixes (Non-Negotiable)
1. **4 Rounds × 15 Seconds = 60s Hard Booth Cap.** Count only active `playing` time, excluding hit-stop, rewind, detonation and pauses.
   - Hiding the tab clears held movement and queued dash, freezing simulation and run time until visible again.
2. **4-Corner Rotating Spawns & Exits (Fixes Spawn/Exit Camping):**
   - Round 1: Spawn Top-Left `(110, 140)` → Exit Bottom-Right `(1170, 620)`
   - Round 2: Spawn Bottom-Left `(110, 620)` → Exit Top-Right `(1170, 140)`
   - Round 3: Spawn Top-Right `(1170, 140)` → Exit Bottom-Left `(110, 620)`
   - Round 4: Spawn Bottom-Right `(1170, 620)` → Exit Top-Left `(110, 140)`
3. **1.2s Ghost Warm-Up:** At the start of Rounds 2–4, past-self drones materialize as harmless hollow wireframes for `1.2s` before their crimson laser cones snap live.
4. **Anti-Boring Round 1:** Even in Round 1, include **1 deterministic central sweeping laser turret** (seeded by hourly Mulberry32 PRNG) + **2 optional high-risk Gold Multiplier Shards (`+x1` each)** placed in interior pockets. Each shard awards `300 × combo`, increases the combo, resets dash cooldown and its decay timer, and emits a matte-gold ring, `+pts · DASH` pill, and procedural reset chime.
5. **Anti-Cheese Rules (Kills Wall-Hugging & Stalling):**
   - **Speed Multiplier:** Clearing a round banks `RoundScore = BaseCorePoints × ComboMult × (1 + 0.15 × SecondsRemaining)`.
   - **Inner-60% Core Spawns:** Mandatory Data Core always spawns inside the central `60%` bounding box, forcing routes through contested center lanes.
   - **Breach State:** Core pickup reverses the central turret's sweep smoothly from its current angle and escalates it from `50° / 0.25 Hz` to `75° / 0.36 Hz`. The pickup triggers a `30ms` hit-stop and `0.25` camera trauma; attract-mode exit routing predicts this post-Core sweep. While carrying the Core, a crimson `#E62626` perimeter pulse and center-to-exit chevrons guide the escape, with static guides for reduced-motion preference.
   - **Shatter Dash:** While dashing, first contact within `48px` (closest-point segment distance) of a live ghost when outside its `±21°` forward arc at either contact or dash entry shatters it once per round for `400 × combo`. Shattering increments combo, refunds Dash, disables that ghost's cone for `2.5s`, triggers `45ms` hit-stop and crimson/ink streaks; head-on front-arc dashes remain phase dashes/grazes. Live unshattered ghosts show a dashed blue rear/flank cue while Dash is ready.
   - **Ghost reboot:** The `OFFLINE` wireframe changes to `REBOOT` for the final `0.6s` of the same `2.5s` disable. A filling crimson ring and pulsing visor (steady under reduced motion) warn of recovery. The dashed cone remains harmless until expiry.
   - **Ping-Pong Ghost Loop:** If a player finishes a round in `6s`, that ghost reverses smoothly back and forth along its recorded path for the remaining `9s` of future rounds.
   - **Parked Ghost Sentry:** A ghost traveling `< 12px` over the last `0.75s` sweeps its cone sinusoidally `±55°` around its recorded facing at `0.35 Hz` until moving again. The sweep continues through playback reversals.
6. **0.6s Visual "Tape Rewind" Transition:** On hitting the Exit, freeze for `45ms` hit-stop, flash the player's cyan path white, rewind it backward to its origin in `0.6s` with rewind chevrons (`<<<`) and a rising synth tape-rewind sweep, morph it into crimson `GHOST 0X`, and display a 10-foot banner (`ROUND 2 — YOUR RUN 1 NOW HUNTS YOU`).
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
- **BAN `ctx.shadowBlur` IN THE HOT LOOP:**
  - Never call `ctx.shadowBlur` inside `requestAnimationFrame`. Pre-bake radial glow sprites into offscreen canvases at startup, and composite emissive strokes onto a half-resolution (`640×360`) offscreen bloom canvas with `globalCompositeOperation = 'lighter'`.
- **Deterministic Hourly Seed (`Mulberry32`):**
  - Arena pillar layout (from curated, BFS-verified cover templates) + Core positions seed from `YYYY-MM-DD-HH` so all booth players in the same hour compete on an identical vault.

## 6. Booth UX, 10-Foot Readability & Viral Proof
- **Zero-Modal Instant Restart:** `R` resets the run in `< 50ms` for the active player session (keeping their callsign across retries). Entering from Attract mode or clicking `NEW PLAYER` opens a compact **Player Check-In** overlay (`^[A-Z0-9]{3}$`, `Enter`/`Space` or Gamepad `A`/`Start` on empty auto-assigns `P01`..`P99`, blocking previously claimed callsigns and offensive tags). Gamepad `Y`/`Start` restarts active sessions instantly.
- **Attract Mode:** The `12s` idle timeout never interrupts live play. An abandoned round expires at `15s`, then the proof card returns to the AI demo and Top 5 leaderboard after `40s` idle (clearing the active session).
  - The demo cycles through R2–R4, opening with a live R1 replay. It predicts moving cones and the Core reversal, steers around blocked routes and replans after escape dashes or large detours using normal player physics.
  - At `1366×768`, the Top 5 fits in the right gutter without covering the canvas. The strip teaches `PAST PATHS BECOME GHOSTS · SHARDS RESET DASH · FLANK-DASH TO SHATTER`.
  - Check-In shows `ENTER / SPACE · A / START` for a complete callsign or an empty field (auto-ID). Space never submits a partial name.
- **10-Foot HUD:** Top bar occupies `>= 12%` viewport height with `>= 48px` timer/score typography, `AGENT: XXX` session tag, and a live `YOU vs #1 BOOTH` pace bar.
- **Session-Locked Anti-Spoofing & Auto-Save:** Check-In validates and reserves callsigns under an origin-wide Web Lock per `mirror-breach:claimed:${seedKey}` (synchronous recheck without Web Locks). Legacy leaderboard names count as claimed. A duplicate custom name or failed reservation keeps Check-In open; competing auto-IDs advance to the next free number. Scores auto-save under the active `sessionId` with one Personal Best row per callsign (`PERSONAL BEST KEPT` when lower).
- **Hourly #1 Rival Ghost (I1):** When an auto-saved run takes rank #1, it stores `{ initials, score, tracks }` for its cleared rounds under `mirror-breach:rival:${seedKey}`. Rival tracks omit dash flags, downsample to `15Hz`, and stay below `15KB`; unavailable, corrupt or quota-blocked rival storage never blocks Top 5 writes. On player-run start, the matching round replays once as a matte-gold hollow diamond with a faint breadcrumb and `#1 ${initials}` tag, then fades as `FIN` at the exit. It has no cone, collision, graze, close-call, shatter, scoring or attract-AI effect; clearing faster than the rival emits `AHEAD OF #1`.
  - The Rival diamond uses a `2.5px` stroke and a `12px` bold monospace gold tag on an ink pill, distinct from pickups.
- **End-of-Run Viral Proof Card:** Displays exact delta to the next leaderboard rank (*"Only 420 pts behind #3!"*), a 1-click spoiler-free 5-line emoji **Run-Story Grid** (encoding round clears, grazes, and time), and a dynamically generated **QR Code** (using a tiny zero-dep JS QR encoder) encoding the player's result card URL.

## 7. Required Vitest Unit Tests (`tests/`)
1. `rotation.test.ts`: Verify all 4 rounds use distinct non-overlapping Spawn/Exit corners and `1.2s` ghost warm-up prevents `t=0` kills.
2. `ghost.test.ts`: Verify 30Hz quantization size (`<= 451` frames for 15s) and ping-pong index bounds (never out-of-range or NaN).
3. `raycast.test.ts`: Verify laser sight-cone polygon strictly terminates at cover pillar segments and never hits a player hidden behind a pillar.
4. `hitbox.test.ts`: Verify `70%` lethal core vs `100%` visual cone triggers `GRAZE` without killing the player.
5. `seed.test.ts`: Verify Mulberry32 hourly seed produces identical pillar/core coordinates across runs and guarantees open spawn-to-core-to-exit pathing.
