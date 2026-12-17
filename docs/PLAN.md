# MIRROR BREACH Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `subagent-driven-development` (recommended) or `executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build MIRROR BREACH, a deterministic 60-second (4 × 15s) top-down tactical stealth-heist booth game in pure-math HTML5 Canvas 2D and Web Audio API synthesis, where each cleared round rewinds in 0.6s and returns as a ping-ponging crimson security ghost.

**Architecture:** Strictly decouple headless deterministic simulation (`src/engine/`, zero DOM/Canvas/WebAudio imports) from presentation (`src/render/`), procedural sound (`src/audio/`), and booth overlays (`src/ui/`). A fixed `120Hz` physics accumulator drives all movement, ray-casted `60°` laser cones, `30Hz` quantized ghost recording, and scoring, emitting discrete `SimulationEvent` records consumed by the `0.5x`-bloom Canvas renderer and voice-capped Web Audio synth.

**Tech Stack:** Vite, TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`), HTML5 Canvas 2D, Native Web Audio API, Vitest (`--reporter=dot`).

**Spec:** [`docs/SPEC.md`](SPEC.md) and [`.agents/skills/canvas-math-synth/SKILL.md`](../.agents/skills/canvas-math-synth/SKILL.md)

---

## Global Constraints

- **Strictly Headless Engine:** `src/engine/` MUST NOT import `window`, `document`, `CanvasRenderingContext2D`, or `AudioContext`; all engine logic runs under Node in Vitest.
- **120Hz Fixed-Timestep Accumulator:** `FIXED_DT = 1 / 120` s (`8.333ms`), frame delta clamped to `<= 0.05s` to avoid spiral-of-death; renderer interpolates via `alpha = accumulator / FIXED_DT`.
- **2D Ray-Cast Wall Occlusion:** Every `60°` laser sight-cone casts rays to both cone boundaries plus all cover-pillar vertices (`angle ± 0.0001 rad`) inside the FOV, sorting hits by angle; cones never bleed through pillars.
- **Quantized 30Hz Ghost Recordings:** Sample player state every 4 physics ticks (`120 / 4 = 30Hz`) as integer tuples `[Math.round(x), Math.round(y), Math.round(angleDeg)]` (`<= 451` frames per 15s round, `~4 KB`).
- **Zero `ctx.shadowBlur` in Render Loop:** Pre-bake radial glow sprites onto offscreen canvases at startup; draw emissive layers onto a `0.5x` (`640×360`) offscreen bloom canvas and composite with `globalCompositeOperation = 'lighter'`.
- **Pure-Math Web Audio API Synthesis:** Zero `.mp3`/`.wav`/`.png`/`.svg` external assets; unlock `AudioContext` on first user gesture; cap concurrent SFX voices at `12/sec`.
- **Locked 4-Color Palette:** Floor `#070B14`, Grid `#132038`, Player Cyan `#22D3EE`, Hostile Ghost Crimson `#F43F5E`, Core/Graze Gold `#F59E0B`.
- **Strict TypeScript & Compact Test Output:** `noUncheckedIndexedAccess: true` in `tsconfig.json`; run Vitest with `--reporter=dot`.

## Review Focus

1. **Zero-duration or instant-clear ghost tracks (`<= 1` frame):** If a round finishes in `< 4` ticks or `0` elapsed time, `samplePingPongFrame` must return frame `0` safely without division by zero or `NaN`. Pinned in Milestone 3 (`ghost.test.ts`).
2. **Boundary-aligned pillar corner occlusion:** When a laser origin aligns collinearly with a pillar edge or the player hugs the back corner of a pillar, `±0.0001 rad` ray offsets and segment occlusion checks must never leak a false lethal hit through the pillar. Pinned in Milestone 2 (`raycast.test.ts`).
3. **Angle wraparound across `±180°` / `0°↔360°`:** Ghost rotation and laser cone angle-difference math must use shortest signed angular distance (`normalizeAngleDeg`), preventing `179° -> -179°` spikes in cone sweep or ping-pong reversal. Pinned in Milestone 2 (`hitbox.test.ts`) & Milestone 3 (`ghost.test.ts`).
4. **Spawn-to-Core-to-Exit pathability on every hourly seed:** All curated pillar templates and inner-60% Data Core placements must pass BFS grid reachability so a wall never seals the player, core, or exit. Pinned in Milestone 1 (`seed.test.ts`).
5. **High-refresh-rate vs tab-backgrounded `dt` spikes:** Tab switching (`dt = 4.0s`) must clamp delta before accumulation and never drain the 15s round timer in a single frame or trigger multi-second ghost skips. Pinned in Milestone 3 (`simulation.test.ts`).

---

## Exact File Tree & Module Boundaries

```text
mirror-breach-cloud9/
├── index.html                  # Fullscreen 16:9 viewport shell & HUD root
├── package.json                # Vite, TypeScript, Vitest scripts (zero runtime deps)
├── tsconfig.json               # strict: true, noUncheckedIndexedAccess: true
├── vitest.config.ts            # Node environment for headless engine tests
├── src/
│   ├── engine/                 # HEADLESS ONLY (zero DOM/Canvas/Audio imports)
│   │   ├── types.ts            # Constants, state interfaces, event union
│   │   ├── rng.ts              # Mulberry32 PRNG & YYYY-MM-DD-HH seed key hashing
│   │   ├── arena.ts            # 4-corner rotation, pillar templates, BFS check, Core/Shards
│   │   ├── raycast.ts          # 2D ray-vs-segment visibility polygon & cone hit test
│   │   ├── ghost.ts            # 30Hz tuple recorder & ping-pong playback sampler
│   │   ├── physics.ts          # Player kinematics, pillar slide, graze/core/score math
│   │   ├── simulation.ts       # 120Hz accumulator, state machine, 0.6s rewind, Attract AI
│   │   └── leaderboard.ts      # Top-5 local data model, rank delta, 5-line Run-Story grid
│   ├── render/                 # PURE CANVAS 2D (reads EngineSnapshot only)
│   │   ├── palette.ts          # Locked 4-color hex tokens & alpha helpers
│   │   ├── sprites.ts          # Startup offscreen radial glow sprites & 0.5x bloom canvas
│   │   ├── effects.ts          # 20-pt zero-alloc ribbon, damped springs, particle pool
│   │   ├── renderer.ts         # 1280x720 DPR renderer, ray-cast cones, rewind chevrons
│   │   └── qr.ts               # Zero-dep deterministic QR matrix encoder + canvas draw
│   ├── audio/                  # PURE WEB AUDIO API (consumes SimulationEvent[])
│   │   └── synth.ts            # Voice-capped (12/s) pentatonic synth & 0.6s rewind sweep
│   ├── ui/                     # DOM HUD & END-OF-RUN OVERLAY
│   │   ├── hud.ts              # >=12% top bar, >=48px type, YOU vs #1 bar, round banner
│   │   └── proofCard.ts        # Viral Proof Card, rank delta, copy story, QR, initials
│   ├── styles.css              # High-contrast booth CSS (no generic templates)
│   └── main.ts                 # Input bindings, rAF loop, <50ms 'R' reset, >12s Attract
└── tests/
    ├── rotation.test.ts        # 4-corner non-overlap & 1.2s ghost warm-up safety
    ├── seed.test.ts            # Mulberry32 determinism & BFS pathability
    ├── raycast.test.ts         # Pillar occlusion & zero wall-bleed verification
    ├── hitbox.test.ts          # 75% hurtbox, 70% lethal cone, 18° graze fringe & cooldown
    ├── ghost.test.ts           # 30Hz <=451 frame cap & ping-pong index/angle bounds
    └── simulation.test.ts      # 120Hz accumulator clamp, rewind timing, score & x2 bonus
```

---

## Core Locked TypeScript Interfaces (`src/engine/types.ts`)

```typescript
export const WORLD_WIDTH = 1280;
export const WORLD_HEIGHT = 720;
export const FIXED_DT = 1 / 120;
export const MAX_FRAME_DT = 0.05;
export const ROUND_DURATION_S = 15;
export const TOTAL_ROUNDS = 4;
export const GHOST_WARMUP_S = 1.2;
export const HITSTOP_S = 0.045;
export const REWIND_DURATION_S = 0.6;
export const DETONATION_DURATION_S = 3.0;
export const ATTRACT_IDLE_S = 12.0;

export const PLAYER_VISUAL_RADIUS = 16;
export const PLAYER_HURTBOX_SCALE = 0.75; // 12px effective radius
export const PLAYER_SPEED_PX_S = 320;
export const VISUAL_CONE_DEG = 60;
export const LETHAL_CONE_DEG = 42;        // 70% of 60°
export const CONE_RANGE_PX = 340;
export const GRAZE_MARGIN_PX = 12;
export const GRAZE_COOLDOWN_S = 0.45;
export const BASE_CORE_POINTS = 1000;
export const SHARD_BONUS_POINTS = 250;
export const GHOST_SAMPLE_STRIDE = 4;     // 120Hz / 4 = 30Hz
export const MAX_GHOST_FRAMES = 451;      // <= 451 for 15s

export type RoundNumber = 1 | 2 | 3 | 4;
export type GamePhase =
  | 'ready'
  | 'playing'
  | 'hitstop'
  | 'rewinding'
  | 'detonating'
  | 'caught'
  | 'summary'
  | 'attract';

export interface Vec2 {
  readonly x: number;
  readonly y: number;
}

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface InputState {
  moveX: number; // -1..1
  moveY: number; // -1..1
}

/** Compact 30Hz quantized sample: [round(x), round(y), round(angleDeg)] */
export type GhostTuple = readonly [number, number, number];

export interface GhostTrack {
  readonly roundOrigin: RoundNumber;
  readonly durationS: number;
  readonly frames: readonly GhostTuple[];
}

export interface ActiveGhost {
  readonly id: string;
  readonly roundOrigin: RoundNumber;
  readonly pos: Vec2;
  readonly angleDeg: number;
  readonly warmupRemainingS: number;
  readonly isWarmingUp: boolean;
  readonly grazeCooldownS: number;
  readonly conePolygon: readonly Vec2[];
}

export interface TurretState {
  readonly id: string;
  readonly pos: Vec2;
  readonly angleDeg: number;
  readonly sweepCenterDeg: number;
  readonly sweepAmpDeg: number;
  readonly sweepHz: number;
  readonly grazeCooldownS: number;
  readonly conePolygon: readonly Vec2[];
}

export interface CollectibleEntity {
  readonly id: string;
  readonly kind: 'core' | 'shard';
  readonly pos: Vec2;
  readonly radius: number;
  readonly collected: boolean;
}

export interface ArenaLayout {
  readonly seedKey: string;
  readonly round: RoundNumber;
  readonly spawn: Vec2;
  readonly exit: Vec2;
  readonly pillars: readonly Rect[];
  readonly coreSpawn: Vec2;
  readonly shardSpawns: readonly [Vec2, Vec2];
  readonly turretOrigin: Vec2;
  readonly turretSweepCenterDeg: number;
}

export type SimulationEvent =
  | { type: 'core_pickup'; pos: Vec2; combo: number }
  | { type: 'shard_pickup'; pos: Vec2; combo: number }
  | { type: 'graze'; sourceId: string; pos: Vec2; combo: number }
  | { type: 'round_clear'; round: RoundNumber; bankedPoints: number; secondsLeft: number }
  | { type: 'rewind_start'; round: RoundNumber }
  | { type: 'ghost_live'; round: RoundNumber }
  | { type: 'player_caught'; round: RoundNumber; pos: Vec2 }
  | { type: 'detonation_tick'; pointsAwarded: number; pos: Vec2 }
  | { type: 'full_breach'; totalScore: number };

export interface RoundHistoryEntry {
  readonly round: RoundNumber;
  readonly cleared: boolean;
  readonly secondsRemaining: number;
  readonly grazes: number;
  readonly shardsCollected: number;
  readonly bankedScore: number;
}

export interface EngineSnapshot {
  readonly phase: GamePhase;
  readonly seedKey: string;
  readonly round: RoundNumber;
  readonly roundTimeRemainingS: number;
  readonly totalTimeElapsedS: number;
  readonly bankedScore: number;
  readonly comboMult: number;
  readonly playerPos: Vec2;
  readonly prevPlayerPos: Vec2;
  readonly playerAngleDeg: number;
  readonly coreCollected: boolean;
  readonly arena: ArenaLayout;
  readonly collectibles: readonly CollectibleEntity[];
  readonly ghosts: readonly ActiveGhost[];
  readonly ghostTracks: readonly GhostTrack[];
  readonly turret: TurretState;
  readonly rewindProgress: number; // 0..1 during 'rewinding'
  readonly rewindPath: readonly GhostTuple[];
  readonly detonationProgress: number;
  readonly bannerText: string | null;
  readonly history: readonly RoundHistoryEntry[];
  readonly events: readonly SimulationEvent[];
}
```

---

## Milestone 1: Project Scaffold, Types, Seeded Arena & 4-Corner Rotation

**Deliverable:** Build/test toolchain (`package.json`, `tsconfig.json`, `vitest.config.ts`), locked engine types, deterministic `Mulberry32` hourly seeding, 4-corner spawn/exit rotation, curated BFS-verified pillar templates, and passing `rotation.test.ts` & `seed.test.ts`.

### Task 1.1: Toolchain Config & Core Engine Types

**Files:**
- Create: `package.json`
- Create: `tsconfig.json`
- Create: `vitest.config.ts`
- Create: `src/engine/types.ts`

**Interfaces:**
- Produces: all constants, `Vec2`, `Rect`, `InputState`, `GhostTuple`, `GhostTrack`, `ActiveGhost`, `TurretState`, `CollectibleEntity`, `ArenaLayout`, `SimulationEvent`, `EngineSnapshot`.

- [ ] **Step 1: Initialize `package.json`, `tsconfig.json`, `vitest.config.ts`**
  - `package.json`: `"type": "module"`, scripts `dev: "vite"`, `build: "tsc --noEmit && vite build"`, `test: "vitest run --reporter=dot"`, `devDependencies`: `typescript`, `vite`, `vitest` (zero runtime npm dependencies).
  - `tsconfig.json`: `"target": "ES2022"`, `"module": "ESNext"`, `"moduleResolution": "bundler"`, `"strict": true`, `"noUncheckedIndexedAccess": true`, `"noEmit": true`, `"types": ["vitest/globals"]`.
  - `vitest.config.ts`: `environment: 'node'`, `include: ['tests/**/*.test.ts']`.
- [ ] **Step 2: Install devDependencies & verify Vitest CLI**
  - Run: `npm install && npx vitest --version`
  - Expected: clean install and printed Vitest version.
- [ ] **Step 3: Write `src/engine/types.ts`**
  - Define exact constants and interfaces listed in **Core Locked TypeScript Interfaces** above.
- [ ] **Step 4: Type-check**
  - Run: `npx tsc --noEmit`
  - Expected: exit code 0.

### Task 1.2: Deterministic Hourly PRNG & 4-Corner Arena Generator

**Files:**
- Create: `src/engine/rng.ts`
- Create: `src/engine/arena.ts`
- Test: `tests/rotation.test.ts`
- Test: `tests/seed.test.ts`

**Interfaces:**
- Consumes: `RoundNumber`, `Vec2`, `Rect`, `ArenaLayout`, `WORLD_WIDTH`, `WORLD_HEIGHT` from `src/engine/types.ts`.
- Produces:
  - `src/engine/rng.ts`:
    - `getHourlySeedKey(date?: Date): string` (returns `YYYY-MM-DD-HH` in UTC)
    - `hashSeedKey(key: string): number` (FNV-1a 32-bit unsigned hash)
    - `mulberry32(seed: number): () => number` (deterministic `[0, 1)` generator)
  - `src/engine/arena.ts`:
    - `CORNER_ROTATION: Record<RoundNumber, { spawn: Vec2; exit: Vec2 }>` matching exact spec coordinates:
      - `1`: `(110, 140)` -> `(1170, 620)`
      - `2`: `(110, 620)` -> `(1170, 140)`
      - `3`: `(1170, 140)` -> `(110, 620)`
      - `4`: `(1170, 620)` -> `(110, 140)`
    - `isArenaReachable(layout: ArenaLayout, clearancePx?: number): boolean` (coarse `40px` BFS grid from `spawn` verifying `coreSpawn`, `shardSpawns[0..1]`, and `exit` are reachable)
    - `generateArena(seedKey: string, round: RoundNumber): ArenaLayout` (picks from curated symmetric cover pillar templates, places `coreSpawn` inside central `60%` box `x ∈ [256, 1024]`, `y ∈ [144, 576]`, places 2 interior shards & central Round-1 turret outside pillar rects, and guarantees `isArenaReachable`).

- [ ] **Step 1: Write failing `tests/rotation.test.ts` and `tests/seed.test.ts`**
  - `tests/rotation.test.ts`:
    - Assert all 4 `CORNER_ROTATION` spawn points are distinct (`Set.size === 4`) and all 4 exit points are distinct (`Set.size === 4`), and match `(110,140)`, `(110,620)`, `(1170,140)`, `(1170,620)`.
    - Assert `spawn` never overlaps `exit` on the same round (`dist >= 900`).
  - `tests/seed.test.ts`:
    - Assert `generateArena('2026-12-18-01', 1)` produces deep-equal `pillars`, `coreSpawn`, `shardSpawns`, and `turretOrigin` across repeated calls.
    - Assert `coreSpawn` satisfies `256 <= x <= 1024` and `144 <= y <= 576` across 24 distinct hourly seeds × 4 rounds.
    - Assert `isArenaReachable(layout)` returns `true` for all 24 seeds × 4 rounds.
- [ ] **Step 2: Run tests to verify they fail**
  - Run: `npx vitest run tests/rotation.test.ts tests/seed.test.ts --reporter=dot`
  - Expected: FAIL (modules missing).
- [ ] **Step 3: Implement `src/engine/rng.ts` and `src/engine/arena.ts`**
  - Implement FNV-1a + `mulberry32`, 4+ curated cover-pillar templates (mirrored pockets, central crossbars, staggered lanes avoiding corners), inner-60% core rejection sampling against pillar inflation, and `40px` BFS reachability validation.
- [ ] **Step 4: Run Milestone 1 verification**
  - Run: `npx vitest run tests/rotation.test.ts tests/seed.test.ts --reporter=dot && npx tsc --noEmit`
  - Expected: all assertions PASS, exit code 0.

---

## Milestone 2: 2D Ray-Cast Visibility Cones, Hitboxes & Graze Math

**Deliverable:** Exact 2D ray-vs-segment visibility polygon builder preventing laser bleed through cover pillars, plus forgiving `75%` player hurtbox, `70%` (`42°`) lethal core vs `60°` visual fringe (`18°` / `12px`) `GRAZE +x1` detection, verified by `raycast.test.ts` and `hitbox.test.ts`.

### Task 2.1: 2D Ray-Cast Visibility Polygon

**Files:**
- Create: `src/engine/raycast.ts`
- Test: `tests/raycast.test.ts`

**Interfaces:**
- Consumes: `Vec2`, `Rect`, `VISUAL_CONE_DEG`, `CONE_RANGE_PX` from `src/engine/types.ts`.
- Produces:
  - `normalizeAngleRad(rad: number): number` (wraps to `(-π, π]`)
  - `normalizeAngleDeg(deg: number): number` (wraps to `(-180, 180]`)
  - `shortestAngleDiffRad(a: number, b: number): number`
  - `rectToSegments(rect: Rect): readonly [Vec2, Vec2][]`
  - `castRayToSegments(origin: Vec2, angleRad: number, maxDist: number, segments: readonly [Vec2, Vec2][]): Vec2`
  - `computeVisibilityCone(origin: Vec2, facingDeg: number, fovDeg: number, rangePx: number, pillars: readonly Rect[]): readonly Vec2[]` (returns ordered polygon starting at `origin`, then rays sorted by signed offset from `facingDeg` across `[-fov/2, +fov/2]`, casting at boundaries and pillar corners `±0.0001 rad` inside the FOV).
  - `hasLineOfSight(origin: Vec2, target: Vec2, pillars: readonly Rect[]): boolean`

- [ ] **Step 1: Write failing `tests/raycast.test.ts`**
  - Test unobstructed `60°` cone endpoints terminate at `rangePx`.
  - Test rectangular pillar placed directly in front of `origin` truncates cone rays at the pillar's front segment so no polygon vertex lies strictly behind the pillar relative to `origin`.
  - Test `hasLineOfSight` returns `false` when a pillar sits between `origin` and `target` (including near-corner grazing lines), and `true` when unobstructed.
- [ ] **Step 2: Run test to verify it fails**
  - Run: `npx vitest run tests/raycast.test.ts --reporter=dot`
  - Expected: FAIL.
- [ ] **Step 3: Implement `src/engine/raycast.ts`**
  - Convert arena bounds + pillars to segments, intersect ray `origin + t * dir` against segment `a + u * (b - a)` (`t >= 0`, `0 <= u <= 1`), cast at `facingRad ± halfFov` and each pillar corner `angle ± 0.0001` within `halfFov`, sort by relative angle, return `[origin, ...hits]`.
- [ ] **Step 4: Run test to verify it passes**
  - Run: `npx vitest run tests/raycast.test.ts --reporter=dot`
  - Expected: PASS.

### Task 2.2: Forgiving Hitboxes, Lethal Core vs Graze Fringe & Physics Kinematics

**Files:**
- Create: `src/engine/physics.ts`
- Test: `tests/hitbox.test.ts`

**Interfaces:**
- Consumes: `Vec2`, `Rect`, `PLAYER_VISUAL_RADIUS`, `PLAYER_HURTBOX_SCALE`, `VISUAL_CONE_DEG`, `LETHAL_CONE_DEG`, `CONE_RANGE_PX`, `GRAZE_MARGIN_PX` from `src/engine/types.ts`; `hasLineOfSight`, `shortestAngleDiffRad` from `src/engine/raycast.ts`.
- Produces:
  - `classifyConeHit(origin: Vec2, facingDeg: number, rangePx: number, playerPos: Vec2, pillars: readonly Rect[]): 'none' | 'graze' | 'lethal'`
    - Uses `hurtboxRadius = PLAYER_VISUAL_RADIUS * PLAYER_HURTBOX_SCALE` (`12px`).
    - Requires `hasLineOfSight(origin, playerPos, pillars)` (pillars block both lethal and graze).
    - Checks distance `<= rangePx + hurtboxRadius` (or `+ GRAZE_MARGIN_PX` for fringe).
    - Angle inside `LETHAL_CONE_DEG / 2` (`21°`) -> `'lethal'`.
    - Angle inside `VISUAL_CONE_DEG / 2` (`30°`) OR within `GRAZE_MARGIN_PX` (`12px`) perpendicular distance of the `60°` cone edges without entering lethal core -> `'graze'`.
  - `movePlayerWithPillars(pos: Vec2, input: InputState, dtS: number, pillars: readonly Rect[]): { pos: Vec2; angleDeg: number }` (clamped inside `[20, WORLD_WIDTH - 20] × [20, WORLD_HEIGHT - 20]` and pushed cleanly out of pillar AABBs).
  - `computeRoundScore(comboMult: number, secondsRemaining: number): number` (`Math.round(BASE_CORE_POINTS * comboMult * (1 + 0.15 * Math.max(0, secondsRemaining)))`).

- [ ] **Step 1: Write failing `tests/hitbox.test.ts`**
  - Test player at `0°` offset inside range returns `'lethal'`.
  - Test player at `25°` offset (between `21°` lethal half-angle and `30°` visual half-angle) returns `'graze'` (NOT `'lethal'`).
  - Test player `8px` outside the `30°` cone boundary (`<= 12px` margin) returns `'graze'`.
  - Test player at `0°` offset *behind* an occluding pillar returns `'none'` (not `'lethal'` and not `'graze'`).
  - Test wraparound angle case (`facingDeg = 178`, player at `-179°`, `3°` apart) returns `'lethal'`.
- [ ] **Step 2: Run test to verify it fails**
  - Run: `npx vitest run tests/hitbox.test.ts --reporter=dot`
  - Expected: FAIL.
- [ ] **Step 3: Implement `src/engine/physics.ts`**
  - Implement `classifyConeHit`, `movePlayerWithPillars` (normalized diagonal vector, circle-vs-AABB push-out), and `computeRoundScore`.
- [ ] **Step 4: Run Milestone 2 verification**
  - Run: `npx vitest run tests/raycast.test.ts tests/hitbox.test.ts --reporter=dot && npx tsc --noEmit`
  - Expected: PASS, exit code 0.

---

## Milestone 3: 120Hz Simulation Loop, 30Hz Ping-Pong Ghosts, Rewind & Scoring

**Deliverable:** Quantized 30Hz ghost recording & ping-pong playback, `1.2s` harmless wireframe warm-up, `0.045s` hit-stop + `0.6s` tape-rewind transition, Round 1 sweeping turret + 2 Gold Multiplier Shards, `×2` Full Breach Bonus + 3s automated End-of-Run Detonation, Attract Mode bot input, and passing `ghost.test.ts`, `rotation.test.ts` (warm-up safety), and `simulation.test.ts`.

### Task 3.1: 30Hz Quantized Ghost Recorder & Ping-Pong Playback

**Files:**
- Create: `src/engine/ghost.ts`
- Test: `tests/ghost.test.ts`

**Interfaces:**
- Consumes: `GhostTuple`, `GhostTrack`, `GHOST_SAMPLE_STRIDE`, `MAX_GHOST_FRAMES`, `Vec2` from `src/engine/types.ts`; `normalizeAngleDeg` from `src/engine/raycast.ts`.
- Produces:
  - `class GhostRecorder`: `reset()`, `recordTick(tickIndex: number, pos: Vec2, angleDeg: number): void` (pushes `[Math.round(x), Math.round(y), Math.round(angleDeg)]` when `tickIndex % GHOST_SAMPLE_STRIDE === 0` up to `MAX_GHOST_FRAMES`), `finalize(roundOrigin: RoundNumber, durationS: number): GhostTrack`.
  - `samplePingPongFrame(track: GhostTrack, elapsedS: number): { pos: Vec2; angleDeg: number; reversing: boolean }`
    - Maps `elapsedS` onto `[0, track.durationS]` using triangle wave (`cycle = elapsedS / dur`; odd cycles run backward and flip `angleDeg` by `+180°` normalized).
    - Linearly interpolates position and shortest-angle rotation between adjacent `frames[i]` and `frames[i + 1]`, clamping safely for `frames.length <= 1` or `durationS <= 0`.

- [ ] **Step 1: Write failing `tests/ghost.test.ts`**
  - Simulate `15 * 120 = 1800` physics ticks through `GhostRecorder`; assert `track.frames.length <= 451` and every tuple holds finite integers.
  - Test `samplePingPongFrame` on a `6.0s` recorded track at `t = 0, 3, 6, 9, 12, 15s`: assert indices never go out of bounds or produce `NaN`, `t = 9s` is near the midpoint moving in reverse (`reversing === true`, `angleDeg` flipped `180°`), and `t = 12s` returns to start.
  - Test single-frame (`durationS = 0`) edge case returns `frames[0]` with no `NaN`.
- [ ] **Step 2: Run test to verify it fails**
  - Run: `npx vitest run tests/ghost.test.ts --reporter=dot`
  - Expected: FAIL.
- [ ] **Step 3: Implement `src/engine/ghost.ts`**
- [ ] **Step 4: Run test to verify it passes**
  - Run: `npx vitest run tests/ghost.test.ts --reporter=dot`
  - Expected: PASS.

### Task 3.2: Headless 120Hz Simulation Engine & Attract AI

**Files:**
- Create: `src/engine/simulation.ts`
- Modify: `tests/rotation.test.ts` (add `1.2s` ghost warm-up safety test)
- Create: `tests/simulation.test.ts`

**Interfaces:**
- Consumes: `src/engine/types.ts`, `src/engine/rng.ts`, `src/engine/arena.ts`, `src/engine/raycast.ts`, `src/engine/physics.ts`, `src/engine/ghost.ts`.
- Produces:
  - `class MirrorBreachSimulation`:
    - `constructor(seedKey?: string)`
    - `startRun(seedKey?: string): void` (resets full 4-round run in `< 1ms`)
    - `startAttractMode(seedKey?: string): void`
    - `stepFrame(realDtS: number, input: InputState): EngineSnapshot` (clamps `realDtS <= MAX_FRAME_DT`, accumulates `FIXED_DT`, updates `prevPlayerPos` before each fixed tick, returns snapshot)
    - `getSnapshot(): EngineSnapshot`
  - `computeAttractInput(snapshot: EngineSnapshot): InputState` (steers demo bot toward uncollected Data Core then Exit while biasing away from pillars and live cones).

- [ ] **Step 1: Add warm-up test to `tests/rotation.test.ts` and write `tests/simulation.test.ts`**
  - `tests/rotation.test.ts`: Start Round 2 with a Round 1 ghost overlapping Round 2's spawn; step `1.15s` (`138` ticks) and assert `phase === 'playing'` and `ghosts[0].isWarmingUp === true` (zero `t=0` kills); step past `1.2s` and assert `isWarmingUp === false`.
  - `tests/simulation.test.ts`:
    - Test `stepFrame(5.0, input)` clamps delta to `MAX_FRAME_DT` (`0.05s` = 6 ticks) so timer drops by `0.05s`, not `5.0s`.
    - Test `GRAZE +x1` increments `comboMult` and enforces `0.45s` per-source cooldown.
    - Test clearing Round 1 (collecting Core + reaching Exit) triggers `'hitstop'` (`0.045s`) -> `'rewinding'` (`0.6s`, `rewindProgress` `0 -> 1`) -> Round 2 `'playing'` with `bannerText = 'ROUND 2 — YOUR RUN 1 NOW HUNTS YOU'` and permanently banked score.
    - Test clearing Round 4 awards `×2` Full Breach Bonus and enters `'detonating'` for `3.0s` before `'summary'`.
    - Test Round 4 death keeps Rounds 1–3 banked score intact.
- [ ] **Step 2: Run tests to verify they fail**
  - Run: `npx vitest run tests/rotation.test.ts tests/simulation.test.ts --reporter=dot`
  - Expected: FAIL.
- [ ] **Step 3: Implement `src/engine/simulation.ts`**
- [ ] **Step 4: Run Milestone 3 verification (all engine unit tests)**
  - Run: `npx vitest run --reporter=dot && npx tsc --noEmit`
  - Expected: ALL 6 test files (`rotation`, `seed`, `raycast`, `hitbox`, `ghost`, `simulation`) PASS, exit code 0.

---

## Milestone 4: Pure-Math Canvas 2D Renderer (Zero `shadowBlur`, `0.5x` Bloom) & Web Audio Synth

**Deliverable:** Zero-allocation Canvas 2D renderer matching `docs/references/` visual tokens (obsidian circuit floor, 20-point tapered player ribbon, pre-baked radial glow sprites, `0.5x` `'lighter'` offscreen bloom, ray-casted `60°` laser cones, `0.6s` tape-rewind chevrons, damped spring micro-screenshake) and pure-math Web Audio API synth (pentatonic graze ladder, `12/s` voice cap, `0.6s` tape-rewind sweep).

### Task 4.1: Palette, Pre-Baked Glow Sprites & Zero-Alloc Effects

**Files:**
- Create: `src/render/palette.ts`
- Create: `src/render/sprites.ts`
- Create: `src/render/effects.ts`

**Interfaces:**
- Consumes: `WORLD_WIDTH`, `WORLD_HEIGHT`, `Vec2` from `src/engine/types.ts`.
- Produces:
  - `src/render/palette.ts`: `PALETTE = { floor: '#070B14', grid: '#132038', cyan: '#22D3EE', crimson: '#F43F5E', gold: '#F59E0B', white: '#F8FAFC' } as const`.
  - `src/render/sprites.ts`: `GlowSpriteAtlas` (`cyanOrb`, `crimsonOrb`, `goldOrb`, `whiteFlash`, `bloomCanvas` at `640×360`), `createGlowSpriteAtlas(): GlowSpriteAtlas` (pre-renders radial gradients once at startup — zero `ctx.shadowBlur`).
  - `src/render/effects.ts`:
    - `class MotionRibbon`: fixed 20-slot `Float32Array` ring buffer (`push(x, y)`, `clear()`, `draw(ctx, bloomCtx)` rendering `8px -> 1px` width and `0.9 -> 0.0` alpha with zero per-frame allocations).
    - `class DampedSpring`: `step(dtS)` using `F = -k * x - c * v`, `impulse(v)`.
    - `class ParticlePool`: fixed `160`-particle pool for gold graze sparks, rewind flashes, and Round-4 detonation cascades.

- [ ] **Step 1: Implement `src/render/palette.ts`, `src/render/sprites.ts`, `src/render/effects.ts`**
- [ ] **Step 2: Type-check**
  - Run: `npx tsc --noEmit`
  - Expected: exit code 0.

### Task 4.2: Canvas 2D Renderer & Pure-Math Web Audio Synthesizer

**Files:**
- Create: `src/render/renderer.ts`
- Create: `src/audio/synth.ts`

**Interfaces:**
- Consumes: `EngineSnapshot`, `SimulationEvent`, `WORLD_WIDTH`, `WORLD_HEIGHT` from `src/engine/types.ts`; `GlowSpriteAtlas` from `src/render/sprites.ts`; `MotionRibbon`, `DampedSpring`, `ParticlePool` from `src/render/effects.ts`; `PALETTE` from `src/render/palette.ts`.
- Produces:
  - `src/render/renderer.ts`: `class CanvasRenderer` with `resize(viewportW: number, viewportH: number, dpr: number): void` and `render(snapshot: EngineSnapshot, alpha: number, frameDtS: number): void`.
    - Interpolates player position `(1 - alpha) * prevPlayerPos + alpha * playerPos`.
    - Draws `#070B14` floor + `#132038` circuit grid, cover pillars, corner Spawn/Exit pads, rotating concentric Gold Data Core & Shards, dotted ghost historical tracks, ray-casted `60°` crimson cones (wireframe outline only when `isWarmingUp`, filled translucent crimson + `0.5x` bloom when live), `0.6s` tape-rewind white path flash + `<<<` chevrons + crimson morph, and `globalCompositeOperation = 'lighter'` bloom pass.
    - Strictly ZERO occurrences of `shadowBlur` anywhere in `src/render/`.
  - `src/audio/synth.ts`: `class SoundEngine` with `unlock(): void`, `setMuted(muted: boolean): void`, `consumeEvents(events: readonly SimulationEvent[]): void`.
    - Pentatonic pitch ladder: `261.63 * 2 ** (PENTATONIC[n % 10]! / 12)` (`PENTATONIC = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21]`) with `±1.5%` micro-detune.
    - `12/sec` sliding-window voice limiter.
    - Signature `0.6s` tape-rewind SFX: bandpass-filtered sawtooth + white noise sweeping `220Hz -> 1320Hz` over `0.6s` scheduled via `AudioContext.currentTime`.

- [ ] **Step 1: Implement `src/render/renderer.ts` and `src/audio/synth.ts`**
- [ ] **Step 2: Verify zero `shadowBlur` and clean build**
  - Run: `rg -n "shadowBlur" src/ || echo "OK: zero shadowBlur" && npx tsc --noEmit`
  - Expected: `OK: zero shadowBlur` and exit code 0.

---

## Milestone 5: 10-Foot Booth HUD, Attract Mode, Viral Proof Card & QR Generator

**Deliverable:** Full playable booth experience (`index.html`, `src/styles.css`, `src/main.ts`, `src/ui/hud.ts`, `src/ui/proofCard.ts`, `src/engine/leaderboard.ts`, `src/render/qr.ts`) with `>= 12%` top HUD bar, `>= 48px` typography, live `YOU vs #1 BOOTH` pace bar, `<50ms` `R` instant restart, `>12s` idle Attract Mode cycling Top-5 leaderboard, 1-click 5-line Run-Story Grid copy, and dynamically encoded QR code.

### Task 5.1: Leaderboard, Rank Delta, Run-Story Grid & QR Matrix Encoder

**Files:**
- Create: `src/engine/leaderboard.ts`
- Create: `src/render/qr.ts`
- Modify: `tests/simulation.test.ts` (add leaderboard rank-delta & Run-Story formatting assertions)

**Interfaces:**
- Consumes: `RoundHistoryEntry` from `src/engine/types.ts`.
- Produces:
  - `src/engine/leaderboard.ts`:
    - `LeaderboardEntry { initials: string; score: number; fullBreach: boolean; seedKey: string; timestamp: number }`
    - `SEED_DEMO_LEADERBOARD: readonly LeaderboardEntry[]` (5 realistic booth scores for Attract Mode)
    - `computeRankDeltaText(score: number, board: readonly LeaderboardEntry[]): string` (e.g. `"Only 420 pts behind #3!"` or `"NEW #1 BOOTH RECORD!"`)
    - `formatRunStoryGrid(history: readonly RoundHistoryEntry[], totalScore: number, fullBreach: boolean): string` (5-line spoiler-free emoji grid encoding round clears, grazes, and time)
    - `buildResultShareUrl(baseUrl: string, entry: LeaderboardEntry): string`
  - `src/render/qr.ts`:
    - `encodeQrMatrix(text: string): readonly (readonly boolean[])[]` (pure-TS zero-dep QR byte-mode encoder with Reed-Solomon ECC)
    - `drawQrToCanvas(canvas: HTMLCanvasElement, text: string, fg?: string, bg?: string): void`

- [ ] **Step 1: Add rank-delta & Run-Story tests to `tests/simulation.test.ts`**
- [ ] **Step 2: Run test to verify it fails**
  - Run: `npx vitest run tests/simulation.test.ts --reporter=dot`
  - Expected: FAIL.
- [ ] **Step 3: Implement `src/engine/leaderboard.ts` and `src/render/qr.ts`**
- [ ] **Step 4: Run test to verify it passes**
  - Run: `npx vitest run tests/simulation.test.ts --reporter=dot`
  - Expected: PASS.

### Task 5.2: 10-Foot Booth HUD, Viral Proof Card & Main Application Loop

**Files:**
- Create: `index.html`
- Create: `src/styles.css`
- Create: `src/ui/hud.ts`
- Create: `src/ui/proofCard.ts`
- Create: `src/main.ts`

**Interfaces:**
- Consumes: `MirrorBreachSimulation`, `computeAttractInput` (`src/engine/simulation.ts`), `CanvasRenderer` (`src/render/renderer.ts`), `SoundEngine` (`src/audio/synth.ts`), `leaderboard.ts`, `qr.ts`.
- Produces:
  - `src/ui/hud.ts`: `class HudOverlay` managing the `>= 12vh` top bar (`>= 48px` timer/score, damped spring combo pop, `YOU vs #1 BOOTH` pace bar, 10-foot round banner, Attract Mode leaderboard ticker).
  - `src/ui/proofCard.ts`: `class ProofCardOverlay` displaying rank delta, 5-line Run-Story Grid with 1-click clipboard copy, dynamic QR canvas, and 3-letter initial submission saved to `localStorage`.
  - `src/main.ts`: WASD/Arrow + Touch joystick input, `R` key zero-modal instant restart (`< 50ms`), `M` mute toggle, `> 12s` idle timer triggering `sim.startAttractMode()`, `requestAnimationFrame` driver.

- [ ] **Step 1: Implement `index.html`, `src/styles.css`, `src/ui/hud.ts`, `src/ui/proofCard.ts`, `src/main.ts`**
- [ ] **Step 2: Final Milestone 5 verification gate**
  - Run: `npx vitest run --reporter=dot && npm run build`
  - Expected: ALL tests pass (`0` failures), `tsc --noEmit` clean, `vite build` succeeds with zero errors, and `rg -n "shadowBlur" src/` returns no matches.
