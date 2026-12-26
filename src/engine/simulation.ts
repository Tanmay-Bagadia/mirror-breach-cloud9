import { generateArena } from './arena';
import { GhostRecorder, sampleGhostDashState, sampleOneShotFrame, samplePingPongFrame } from './ghost';
import { classifyConeHit, computeRoundScore, movePlayerWithPillars } from './physics';
import { computeVisibilityCone } from './raycast';
import { getHourlySeedKey } from './rng';
import {
  CLOSE_CALL_MIN_PROGRESS,
  CLOSE_CALL_POINTS,
  COMBO_DECAY_S,
  CONE_RANGE_PX,
  DASH_COOLDOWN_S,
  DASH_DURATION_S,
  DASH_SPEED_MULT,
  DETONATION_DURATION_S,
  FIXED_DT,
  GHOST_WARMUP_S,
  GRAZE_COOLDOWN_S,
  GRAZE_MIN_SPEED_PX_S,
  HITSTOP_S,
  LAUNCH_COUNTDOWN_BEAT_S,
  LAUNCH_COUNTDOWN_S,
  LAUNCH_COUNTDOWN_SKIP_GUARD_S,
  LOCK_ON_DURATION_S,
  MAX_COMBO_MULT,
  MAX_FRAME_DT,
  PHASE_GRAZE_POINTS,
  PLAYER_SPEED_PX_S,
  PLAYER_VISUAL_RADIUS,
  REWIND_DURATION_S,
  ROUND_DURATION_S,
  RUN_HARD_CAP_S,
  SHARD_BONUS_POINTS,
  SHARD_PICKUP_POINTS,
  TOTAL_ROUNDS,
  VISUAL_CONE_DEG,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  type ActiveGhost,
  type ArenaLayout,
  type EngineSnapshot,
  type GamePhase,
  type GhostTrack,
  type GhostTuple,
  type InputState,
  type Rect,
  type RivalGhostSnapshot,
  type RivalReplay,
  type RoundHistoryEntry,
  type RoundNumber,
  type SimulationEvent,
  type TurretState,
  type Vec2,
} from './types';

const CORE_RADIUS_PX = 18;
const SHARD_RADIUS_PX = 14;
const EXIT_RADIUS_PX = 36;
const TURRET_SWEEP_AMP_DEG = 50;
const TURRET_SWEEP_HZ = 0.25;
const BREACH_TURRET_SWEEP_AMP_DEG = 75;
const BREACH_TURRET_SWEEP_HZ = 0.36;
const SHATTER_RADIUS_PX = 48;
const SHATTER_FRONT_ARC_DEG = 21;
const SHATTER_POINTS = 400;
const SHATTER_DISABLED_S = 2.5;
const BANNER_DURATION_S = 2.5;
const LAUNCH_COUNTDOWN_TICKS = Math.round(LAUNCH_COUNTDOWN_S / FIXED_DT);
const LAUNCH_COUNTDOWN_BEAT_TICKS = Math.round(LAUNCH_COUNTDOWN_BEAT_S / FIXED_DT);
const LAUNCH_COUNTDOWN_SKIP_ALLOWED_TICKS =
  LAUNCH_COUNTDOWN_TICKS - Math.round(LAUNCH_COUNTDOWN_SKIP_GUARD_S / FIXED_DT);
const RIVAL_FIN_FADE_S = 0.75;
const DETONATION_LEFTOVER_PTS_PER_S = 50;
const DETONATION_TICK_INTERVAL_S = 0.25;
const DEMO_GRID_CELL = 40;
const DEMO_WP_REACH_PX = 28;
const DEMO_DIRS: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [-1, 1],
  [1, -1],
  [-1, -1],
];
const EPS = 1e-9;

function isDemoCellBlocked(x: number, y: number, pillars: readonly Rect[], pad: number): boolean {
  if (x < 24 || x > WORLD_WIDTH - 24 || y < 24 || y > WORLD_HEIGHT - 24) return true;
  for (const r of pillars) {
    if (x >= r.x - pad && x <= r.x + r.w + pad && y >= r.y - pad && y <= r.y + r.h + pad) {
      return true;
    }
  }
  return false;
}

function turretAngleAt(turret: TurretState, timeS: number): number {
  const phase = (turret.sweepDirection ?? 1) * 2 * Math.PI * turret.sweepHz * timeS +
    (turret.sweepPhaseOffsetRad ?? 0);
  return turret.sweepCenterDeg + turret.sweepAmpDeg * Math.sin(phase);
}

function breachSweep(turret: TurretState, timeS: number) {
  const direction = turret.sweepDirection ?? 1;
  const oldPhase = direction * 2 * Math.PI * turret.sweepHz * timeS + (turret.sweepPhaseOffsetRad ?? 0);
  const principal = Math.asin(turret.sweepAmpDeg * Math.sin(oldPhase) / BREACH_TURRET_SWEEP_AMP_DEG);
  const phase = Math.cos(oldPhase) >= 0 ? principal : Math.PI - principal;
  const sweepDirection: 1 | -1 = direction === 1 ? -1 : 1;
  return {
    sweepDirection,
    sweepAmpDeg: BREACH_TURRET_SWEEP_AMP_DEG,
    sweepHz: BREACH_TURRET_SWEEP_HZ,
    sweepPhaseOffsetRad: phase - sweepDirection * 2 * Math.PI * BREACH_TURRET_SWEEP_HZ * timeS,
  };
}

function computeDemoCellHazard(
  arena: ArenaLayout,
  turret: TurretState,
  ghostTracks: readonly GhostTrack[],
  x: number,
  y: number,
  sampleTimeS: number,
): number {
  const turretDeg = turretAngleAt(turret, sampleTimeS);
  let cost = 0;

  if (Math.hypot(x - turret.pos.x, y - turret.pos.y) < 68) return 1e6;
  const tHit = classifyConeHit(turret.pos, turretDeg, CONE_RANGE_PX + 24, { x, y }, arena.pillars);
  if (tHit === 'lethal') cost += 500;
  else if (tHit === 'graze') cost += 160;

  if (arena.round === 2 || sampleTimeS >= GHOST_WARMUP_S) {
    for (const track of ghostTracks) {
      const sample = samplePingPongFrame(track, sampleTimeS);
      const gd = Math.hypot(x - sample.pos.x, y - sample.pos.y);
      if (gd < 58) return 1e6;
      const gHit = classifyConeHit(sample.pos, sample.angleDeg, CONE_RANGE_PX + 24, { x, y }, arena.pillars);
      if (gHit === 'lethal') cost += 500;
      else if (gHit === 'graze') cost += 160;
      else if (gd < 135) cost += 20;
    }
  }
  return cost;
}

/** Time-weighted demo waypoint planner. */
function planDemoWaypoints(
  arena: ArenaLayout,
  startPos: Vec2,
  goalPos: Vec2,
  turret: TurretState,
  ghostTracks: readonly GhostTrack[],
  roundElapsedS: number,
): Vec2[] {
  const cols = Math.ceil(WORLD_WIDTH / DEMO_GRID_CELL);
  const rows = Math.ceil(WORLD_HEIGHT / DEMO_GRID_CELL);
  const toCell = (p: Vec2): number => {
    const cx = Math.max(0, Math.min(cols - 1, Math.floor(p.x / DEMO_GRID_CELL)));
    const cy = Math.max(0, Math.min(rows - 1, Math.floor(p.y / DEMO_GRID_CELL)));
    return cy * cols + cx;
  };

  const startIdx = toCell(startPos);
  const targetIdx = toCell(goalPos);
  const size = cols * rows;
  const dist = new Float64Array(size).fill(Infinity);
  const travel = new Float64Array(size).fill(Infinity);
  const closed = new Uint8Array(size);
  const parent = new Int32Array(size).fill(-1);
  dist[startIdx] = 0;
  travel[startIdx] = 0;

  for (let iter = 0; iter < size; iter++) {
    let cur = -1;
    let bestD = Infinity;
    for (let i = 0; i < size; i++) {
      if (closed[i] === 0 && dist[i]! < bestD) {
        bestD = dist[i]!;
        cur = i;
      }
    }
    if (cur === -1 || cur === targetIdx) break;
    closed[cur] = 1;

    const cx = cur % cols;
    const cy = Math.floor(cur / cols);
    const curTravel = travel[cur]!;

    for (const [dx, dy] of DEMO_DIRS) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;
      const nIdx = ny * cols + nx;
      if (closed[nIdx] === 1) continue;
      const px = nx * DEMO_GRID_CELL + DEMO_GRID_CELL / 2;
      const py = ny * DEMO_GRID_CELL + DEMO_GRID_CELL / 2;
      if (nIdx !== targetIdx && isDemoCellBlocked(px, py, arena.pillars, 20)) continue;
      if (dx !== 0 && dy !== 0) {
        const adjAX = (cx + dx) * DEMO_GRID_CELL + DEMO_GRID_CELL / 2;
        const adjAY = cy * DEMO_GRID_CELL + DEMO_GRID_CELL / 2;
        const adjBX = cx * DEMO_GRID_CELL + DEMO_GRID_CELL / 2;
        const adjBY = (cy + dy) * DEMO_GRID_CELL + DEMO_GRID_CELL / 2;
        if (
          isDemoCellBlocked(adjAX, adjAY, arena.pillars, 18) ||
          isDemoCellBlocked(adjBX, adjBY, arena.pillars, 18)
        ) {
          continue;
        }
      }

      const edgeLen = Math.hypot(dx, dy);
      const nextTravel = curTravel + (edgeLen * DEMO_GRID_CELL) / PLAYER_SPEED_PX_S;
      const sampleTimeS = roundElapsedS + nextTravel;
      let stepCost = edgeLen + computeDemoCellHazard(arena, turret, ghostTracks, px, py, sampleTimeS);
      if (nextTravel < 0.35) {
        stepCost += computeDemoCellHazard(arena, turret, ghostTracks, px, py, roundElapsedS) * 0.5;
      }
      const nextD = bestD + stepCost;
      if (nextD < dist[nIdx]!) {
        dist[nIdx] = nextD;
        travel[nIdx] = nextTravel;
        parent[nIdx] = cur;
      }
    }
  }

  if (!Number.isFinite(dist[targetIdx])) {
    return [goalPos];
  }

  const waypoints: Vec2[] = [];
  let cur = targetIdx;
  while (cur !== -1 && cur !== startIdx) {
    if (cur === targetIdx) {
      waypoints.push(goalPos);
    } else {
      const cx = cur % cols;
      const cy = Math.floor(cur / cols);
      waypoints.push({
        x: cx * DEMO_GRID_CELL + DEMO_GRID_CELL / 2,
        y: cy * DEMO_GRID_CELL + DEMO_GRID_CELL / 2,
      });
    }
    cur = parent[cur]!;
  }
  waypoints.reverse();
  return waypoints.length > 0 ? waypoints : [goalPos];
}

function defaultNowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

interface MutableCollectible {
  id: string;
  kind: 'core' | 'shard';
  pos: Vec2;
  radius: number;
  collected: boolean;
}

interface MutableGhost {
  id: string;
  roundOrigin: RoundNumber;
  pos: Vec2;
  prevPos: Vec2;
  angleDeg: number;
  isDashing: boolean;
  warmupRemainingS: number;
  isWarmingUp: boolean;
  ghostDisabledRemainingS: number;
  shatteredThisRound: boolean;
  grazeCooldownS: number;
  conePolygon: readonly Vec2[];
}

interface MutableTurret {
  id: string;
  pos: Vec2;
  angleDeg: number;
  sweepCenterDeg: number;
  sweepAmpDeg: number;
  sweepHz: number;
  sweepDirection: 1 | -1;
  sweepPhaseOffsetRad: number;
  grazeCooldownS: number;
  conePolygon: readonly Vec2[];
}

function makeCollectibles(arena: ArenaLayout, round: RoundNumber): MutableCollectible[] {
  return [
    { id: `r${round}-core`, kind: 'core', pos: arena.coreSpawn, radius: CORE_RADIUS_PX, collected: false },
    { id: `r${round}-shard-0`, kind: 'shard', pos: arena.shardSpawns[0], radius: SHARD_RADIUS_PX, collected: false },
    { id: `r${round}-shard-1`, kind: 'shard', pos: arena.shardSpawns[1], radius: SHARD_RADIUS_PX, collected: false },
    { id: `r${round}-shard-2`, kind: 'shard', pos: arena.shardSpawns[2], radius: SHARD_RADIUS_PX, collected: false },
  ];
}

function makeTurret(arena: ArenaLayout): MutableTurret {
  const angleDeg = arena.turretSweepCenterDeg;
  return {
    id: 'central-turret',
    pos: arena.turretOrigin,
    angleDeg,
    sweepCenterDeg: arena.turretSweepCenterDeg,
    sweepAmpDeg: TURRET_SWEEP_AMP_DEG,
    sweepHz: TURRET_SWEEP_HZ,
    sweepDirection: 1,
    sweepPhaseOffsetRad: 0,
    grazeCooldownS: 0,
    conePolygon: computeVisibilityCone(
      arena.turretOrigin,
      angleDeg,
      VISUAL_CONE_DEG,
      CONE_RANGE_PX,
      arena.pillars,
    ),
  };
}

function recordDemoGhost(seedKey: string, attempt: number): GhostTrack {
  const arena = generateArena(seedKey, 1);
  const turret = makeTurret(arena);
  const recorder = new GhostRecorder();
  // Change crossing times on retries instead of replaying the same collision forever.
  const speed = PLAYER_SPEED_PX_S * (1 - (attempt % 3) * 0.2);
  let pos = arena.spawn;
  let tick = 0;
  for (const goal of [arena.coreSpawn, arena.exit]) {
    const path = planDemoWaypoints(arena, pos, goal, turret, [], tick * FIXED_DT);
    for (const point of path) {
      const dx = point.x - pos.x;
      const dy = point.y - pos.y;
      const angle = Math.atan2(dy, dx) * 180 / Math.PI;
      const ticks = Math.ceil(Math.hypot(dx, dy) / (speed * FIXED_DT));
      for (let i = 0; i < ticks; i++) {
        recorder.recordTick(tick++, { x: pos.x + dx * i / ticks, y: pos.y + dy * i / ticks }, angle);
      }
      pos = point;
    }
  }
  return recorder.finalize(1, tick * FIXED_DT);
}

export class MirrorBreachSimulation {
  private readonly nowMs: () => number;
  private seedKey: string;
  private phase: GamePhase = 'playing';
  private isAttract = false;
  private lastFrameMs = 0;
  private activeRunMs = 0;
  private round: RoundNumber = 1;
  private roundElapsedS = 0;
  private roundTimeRemainingS = ROUND_DURATION_S;
  private totalTimeElapsedS = 0;
  private accumulator = 0;
  private roundTickIndex = 0;

  private bankedScore = 0;
  private comboMult = 1;
  private nextComboDecayS = COMBO_DECAY_S;
  private readonly grazedFringes = new Set<string>();
  private roundGrazes = 0;
  private roundShards = 0;
  private roundBonusScore = 0;
  private totalUncollectedShards = 0;

  private arena!: ArenaLayout;
  private playerPos: Vec2 = { x: 0, y: 0 };
  private prevPlayerPos: Vec2 = { x: 0, y: 0 };
  private playerAngleDeg = 0;
  private dashRemainingS = 0;
  private dashCooldownRemainingS = 0;
  private dashDir: Vec2 = { x: 1, y: 0 };
  private dashEntryPos: Vec2 = { x: 0, y: 0 };
  private readonly dashEntryGhosts = new Map<string, { pos: Vec2; angleDeg: number }>();
  private phaseGrazeAwardedThisDash = false;
  private readonly dashGhostContacts = new Set<string>();
  private lockOnTimerS = 0;
  private lockOnSourceId: string | null = null;
  private readonly awardedCloseCalls = new Set<string>();
  private coreCollected = false;
  private collectibles: MutableCollectible[] = [];
  private turret!: MutableTurret;
  private ghostTracks: GhostTrack[] = [];
  private activeGhosts: MutableGhost[] = [];
  private rivalRun: RivalReplay | null = null;
  private ghostLiveEmitted = false;
  private recorder = new GhostRecorder();

  private hitstopTimerS = 0;
  private launchCountdownTicks = 0;
  private launchCountdownBeatEmitted: 3 | 2 | 1 | null = null;
  private rewindTimerS = 0;
  private rewindProgress = 0;
  private rewindPath: readonly GhostTuple[] = [];

  private detonationTimerS = 0;
  private detonationProgress = 0;
  private detonationBonusTarget = 0;
  private detonationBonusPaid = 0;
  private nextDetonationTickS = 0;

  private bannerText: string | null = null;
  private attractFailures = 0;
  private demoWaypoints: Vec2[] = [];
  private history: RoundHistoryEntry[] = [];
  private events: SimulationEvent[] = [];

  constructor(seedKey?: string, nowMs: () => number = defaultNowMs) {
    this.nowMs = nowMs;
    this.seedKey = seedKey ?? getHourlySeedKey();
    this.startRun(this.seedKey);
  }

  startRun(seedKey?: string, rivalRun?: RivalReplay, options?: { launchCountdown?: boolean }): void {
    if (seedKey !== undefined) {
      this.seedKey = seedKey;
    }
    this.isAttract = false;
    this.rivalRun = rivalRun ?? null;
    this.attractFailures = 0;
    this.resetRunState();
    if (options?.launchCountdown) {
      this.launchCountdownTicks = LAUNCH_COUNTDOWN_TICKS;
    }
    this.resetFrameClock();
    this.activeRunMs = 0;
    this.phase = 'playing';
  }

  startAttractMode(seedKey?: string): void {
    if (seedKey !== undefined) {
      this.seedKey = seedKey;
    }
    this.isAttract = true;
    this.rivalRun = null;
    this.attractFailures = 0;
    this.resetRunState();
    this.phase = 'attract';
  }

  resetFrameClock(): void {
    this.lastFrameMs = this.nowMs();
  }

  stepFrame(realDtS: number, input: InputState): EngineSnapshot {
    this.events = [];
    const clampedDt = Number.isFinite(realDtS) ? Math.min(MAX_FRAME_DT, Math.max(0, realDtS)) : 0;
    const now = this.nowMs();
    const elapsedMs = Math.max(0, now - this.lastFrameMs);
    this.lastFrameMs = now;
    if (this.phase === 'playing' && this.launchCountdownTicks <= 0 && clampedDt > 0) {
      this.activeRunMs += elapsedMs;
      if (this.activeRunMs >= RUN_HARD_CAP_S * 1000) {
        this.accumulator = 0;
        this.failRound('TIME CAP — 60s REACHED');
        this.roundTimeRemainingS = 0;
        return this.getSnapshot();
      }
    }
    this.accumulator += clampedDt;

    while (this.accumulator + EPS >= FIXED_DT) {
      this.accumulator = Math.max(0, this.accumulator - FIXED_DT);
      this.stepFixedTick(input);
    }

    return this.getSnapshot();
  }

  getSnapshot(): EngineSnapshot {
    const isRunningPhase = this.phase === 'playing' || this.phase === 'attract';
    const renderAlpha = isRunningPhase
      ? Math.max(0, Math.min(1, this.accumulator / FIXED_DT))
      : 1;
    return {
      phase: this.phase,
      isAttract: this.isAttract,
      renderAlpha,
      seedKey: this.seedKey,
      round: this.round,
      launchCountdownRemainingS: this.launchCountdownTicks * FIXED_DT,
      roundTimeRemainingS: this.roundTimeRemainingS,
      totalTimeElapsedS: this.totalTimeElapsedS,
      bankedScore: this.bankedScore,
      comboMult: this.comboMult,
      playerPos: this.playerPos,
      prevPlayerPos: this.prevPlayerPos,
      playerAngleDeg: this.playerAngleDeg,
      coreCollected: this.coreCollected,
      arena: this.arena,
      collectibles: this.collectibles.map((c) => ({ ...c })),
      ghosts: this.activeGhosts.map((g): ActiveGhost => ({ ...g })),
      ghostTracks: this.ghostTracks.slice(),
      rivalGhost: this.getRivalGhostSnapshot(),
      turret: { ...this.turret } satisfies TurretState,
      rewindProgress: this.rewindProgress,
      rewindPath: this.rewindPath,
      detonationProgress: this.detonationProgress,
      isDashing: this.dashRemainingS > EPS,
      dashDir: this.dashDir,
      dashCooldownRemainingS: this.dashCooldownRemainingS,
      dashCooldownProgress: Math.max(0, Math.min(1, 1 - this.dashCooldownRemainingS / DASH_COOLDOWN_S)),
      lockOnProgress: Math.max(0, Math.min(1, this.lockOnTimerS / LOCK_ON_DURATION_S)),
      bannerText: this.bannerText,
      demoWaypoints:
        this.isAttract && this.demoWaypoints.length > 0 ? this.demoWaypoints.slice() : undefined,
      history: this.history.slice(),
      events: this.events.slice(),
    };
  }

  private getRivalGhostSnapshot(): RivalGhostSnapshot | null {
    if (this.isAttract || !this.rivalRun) return null;
    const track = this.rivalRun.tracks[this.round - 1];
    if (!track || track.frames.length === 0 || !Number.isFinite(track.durationS) || track.durationS <= 0) return null;

    const finished = this.roundElapsedS >= track.durationS;
    const alpha = finished ? Math.max(0, 1 - (this.roundElapsedS - track.durationS) / RIVAL_FIN_FADE_S) : 1;
    if (alpha <= 0) return null;

    return {
      initials: this.rivalRun.initials,
      pos: finished ? this.arena.exit : sampleOneShotFrame(track, this.roundElapsedS).pos,
      track,
      elapsedS: Math.min(this.roundElapsedS, track.durationS),
      alpha,
      finished,
    };
  }

  private resetRunState(): void {
    this.totalTimeElapsedS = 0;
    this.accumulator = 0;
    this.bankedScore = 0;
    this.comboMult = 1;
    this.nextComboDecayS = COMBO_DECAY_S;
    this.totalUncollectedShards = 0;
    this.ghostTracks = this.isAttract ? [recordDemoGhost(this.seedKey, this.attractFailures)] : [];
    this.history = [];
    this.events = [];
    this.hitstopTimerS = 0;
    this.launchCountdownTicks = 0;
    this.launchCountdownBeatEmitted = null;
    this.rewindTimerS = 0;
    this.rewindProgress = 0;
    this.rewindPath = [];
    this.detonationTimerS = 0;
    this.detonationProgress = 0;
    this.detonationBonusTarget = 0;
    this.detonationBonusPaid = 0;
    this.nextDetonationTickS = 0;
    this.bannerText = null;
    this.demoWaypoints = [];
    this.setupRound(this.isAttract ? 2 : 1);
  }

  private get ghostWarmupS(): number {
    return this.isAttract && this.round === 2 ? 0 : GHOST_WARMUP_S;
  }

  private setupRound(round: RoundNumber): void {
    this.round = round;
    this.roundElapsedS = 0;
    this.roundTimeRemainingS = ROUND_DURATION_S;
    this.roundTickIndex = 0;
    this.roundGrazes = 0;
    this.grazedFringes.clear();
    this.roundShards = 0;
    this.roundBonusScore = 0;
    this.dashRemainingS = 0;
    this.dashCooldownRemainingS = 0;
    this.dashDir = { x: 1, y: 0 };
    this.dashEntryPos = this.arena?.spawn ?? { x: 0, y: 0 };
    this.dashEntryGhosts.clear();
    this.phaseGrazeAwardedThisDash = false;
    this.dashGhostContacts.clear();
    this.lockOnTimerS = 0;
    this.lockOnSourceId = null;
    this.awardedCloseCalls.clear();
    this.coreCollected = false;
    this.ghostLiveEmitted = false;
    this.recorder.reset();

    this.arena = generateArena(this.seedKey, round);
    this.playerPos = this.arena.spawn;
    this.prevPlayerPos = this.arena.spawn;
    this.playerAngleDeg =
      (Math.atan2(
        this.arena.coreSpawn.y - this.arena.spawn.y,
        this.arena.coreSpawn.x - this.arena.spawn.x,
      ) *
        180) /
      Math.PI;

    this.collectibles = makeCollectibles(this.arena, round);
    this.turret = makeTurret(this.arena);
    this.activeGhosts = this.ghostTracks.map((track) => {
      const sample = samplePingPongFrame(track, 0);
      return {
        id: `ghost-${track.roundOrigin}`,
        roundOrigin: track.roundOrigin,
        pos: sample.pos,
        prevPos: sample.pos,
        angleDeg: sample.angleDeg,
        isDashing: sampleGhostDashState(track, 0),
        warmupRemainingS: this.ghostWarmupS,
        isWarmingUp: this.ghostWarmupS > 0,
        ghostDisabledRemainingS: 0,
        shatteredThisRound: false,
        grazeCooldownS: 0,
        conePolygon: computeVisibilityCone(
          sample.pos,
          sample.angleDeg,
          VISUAL_CONE_DEG,
          CONE_RANGE_PX,
          this.arena.pillars,
        ),
      };
    });

    this.demoWaypoints =
      this.isAttract
        ? planDemoWaypoints(
            this.arena,
            this.playerPos,
            this.arena.coreSpawn,
            this.turret,
            this.ghostTracks,
            this.roundElapsedS,
          )
        : [];
  }

  private stepFixedTick(input: InputState): void {
    if (this.phase === 'ready' || this.phase === 'caught' || this.phase === 'summary') {
      return;
    }

    if (this.phase === 'hitstop') {
      this.hitstopTimerS += FIXED_DT;
      if (this.hitstopTimerS + EPS >= HITSTOP_S) {
        this.phase = 'rewinding';
        this.rewindTimerS = 0;
        this.rewindProgress = 0;
        this.events.push({ type: 'rewind_start', round: this.round });
      }
      return;
    }

    if (this.phase === 'rewinding') {
      this.rewindTimerS += FIXED_DT;
      this.rewindProgress = Math.min(1, this.rewindTimerS / REWIND_DURATION_S);
      if (this.rewindTimerS + EPS >= REWIND_DURATION_S) {
        this.finishRewind();
      }
      return;
    }

    if (this.phase === 'detonating') {
      this.stepDetonation();
      return;
    }

    this.stepActivePlay(input);
  }

  private finishRewind(): void {
    this.rewindProgress = 1;
    if (this.round < TOTAL_ROUNDS) {
      const nextRound = (this.round + 1) as RoundNumber;
      this.setupRound(nextRound);
      this.bannerText = `ROUND ${nextRound} — YOUR RUN ${nextRound - 1} NOW HUNTS YOU`;
      this.phase = this.isAttract ? 'attract' : 'playing';
      return;
    }

    if (this.isAttract) {
      this.attractFailures += 1;
      this.resetRunState();
      this.phase = 'attract';
      return;
    }

    this.beginFullBreachBonus();
    this.detonationTimerS = 0;
    this.detonationProgress = 0;
    this.nextDetonationTickS = DETONATION_TICK_INTERVAL_S;
    this.bannerText = 'FULL BREACH — ×2 BONUS';
    this.phase = 'detonating';
  }

  private beginFullBreachBonus(): void {
    this.bankedScore *= 2;
    this.events.push({ type: 'full_breach', totalScore: this.bankedScore });

    const totalLeftoverS = this.history.reduce((sum, entry) => sum + entry.secondsRemaining, 0);
    this.detonationBonusTarget = Math.round(
      totalLeftoverS * DETONATION_LEFTOVER_PTS_PER_S +
        this.totalUncollectedShards * SHARD_BONUS_POINTS,
    );
    this.detonationBonusPaid = 0;
  }


  private stepDetonation(): void {
    this.detonationTimerS += FIXED_DT;
    this.detonationProgress = Math.min(1, this.detonationTimerS / DETONATION_DURATION_S);

    const isDone = this.detonationTimerS + EPS >= DETONATION_DURATION_S;
    if (isDone || this.detonationTimerS + EPS >= this.nextDetonationTickS) {
      const desiredTotal = isDone
        ? this.detonationBonusTarget
        : Math.round(this.detonationBonusTarget * this.detonationProgress);
      const delta = desiredTotal - this.detonationBonusPaid;
      if (delta > 0) {
        this.detonationBonusPaid += delta;
        this.bankedScore += delta;
        this.events.push({
          type: 'detonation_tick',
          pointsAwarded: delta,
          pos: this.arena.turretOrigin,
        });
      }
      this.nextDetonationTickS += DETONATION_TICK_INTERVAL_S;
    }

    if (isDone) {
      this.detonationProgress = 1;
      this.phase = 'summary';
    }
  }

  private stepActivePlay(input: InputState): void {
    if (this.launchCountdownTicks > 0) {
      const canSkip = this.launchCountdownTicks <= LAUNCH_COUNTDOWN_SKIP_ALLOWED_TICKS;
      const moveX = Number.isFinite(input.moveX) ? input.moveX : 0;
      const moveY = Number.isFinite(input.moveY) ? input.moveY : 0;
      const hasSkipInput = canSkip && (Math.hypot(moveX, moveY) > 1e-4 || Boolean(input.dash));
      if (hasSkipInput) {
        this.launchCountdownTicks = 0;
        this.launchCountdownBeatEmitted = null;
        this.events.push({ type: 'launch_go' });
      } else {
        const beat = Math.min(
          3,
          Math.max(1, Math.ceil(this.launchCountdownTicks / LAUNCH_COUNTDOWN_BEAT_TICKS)),
        ) as 3 | 2 | 1;
        if (this.launchCountdownBeatEmitted !== beat) {
          this.launchCountdownBeatEmitted = beat;
          this.events.push({ type: 'launch_tick', beat });
        }
        this.launchCountdownTicks -= 1;
        if (this.launchCountdownTicks === 0) {
          this.launchCountdownBeatEmitted = null;
          this.events.push({ type: 'launch_go' });
        }
        return;
      }
    }

    this.prevPlayerPos = this.playerPos;
    this.totalTimeElapsedS += FIXED_DT;
    this.roundElapsedS = (this.roundTickIndex + 1) * FIXED_DT;
    this.roundTimeRemainingS = Math.max(0, ROUND_DURATION_S - this.roundElapsedS);

    if (this.bannerText !== null && this.roundElapsedS >= BANNER_DURATION_S) {
      this.bannerText = null;
    }

    if (input.dash && this.dashRemainingS <= EPS && this.dashCooldownRemainingS <= EPS) {
      const rawX = Number.isFinite(input.moveX) ? input.moveX : 0;
      const rawY = Number.isFinite(input.moveY) ? input.moveY : 0;
      const mag = Math.hypot(rawX, rawY);
      if (mag > 1e-4) {
        this.dashDir = { x: rawX / mag, y: rawY / mag };
      } else {
        const rad = (this.playerAngleDeg * Math.PI) / 180;
        this.dashDir = { x: Math.cos(rad), y: Math.sin(rad) };
      }
      this.dashRemainingS = DASH_DURATION_S;
      this.dashCooldownRemainingS = DASH_COOLDOWN_S;
      this.dashEntryPos = this.playerPos;
      this.dashEntryGhosts.clear();
      for (const ghost of this.activeGhosts) {
        this.dashEntryGhosts.set(ghost.id, { pos: ghost.pos, angleDeg: ghost.angleDeg });
      }
      this.phaseGrazeAwardedThisDash = false;
      this.dashGhostContacts.clear();
      this.events.push({ type: 'dash_start', pos: this.playerPos, dir: this.dashDir });
    }

    const dashingThisTick = this.dashRemainingS > EPS;
    const moved = movePlayerWithPillars(
      this.playerPos,
      dashingThisTick ? { moveX: this.dashDir.x, moveY: this.dashDir.y } : input,
      FIXED_DT,
      this.arena.pillars,
      this.playerAngleDeg,
      dashingThisTick ? DASH_SPEED_MULT : 1,
    );
    this.playerPos = moved.pos;
    this.playerAngleDeg = moved.angleDeg;

    this.recorder.recordTick(this.roundTickIndex, this.playerPos, this.playerAngleDeg, dashingThisTick);
    this.roundTickIndex++;

    this.updateTurret();
    this.updateGhosts();
    this.collectItems();
    if (this.isAttract && this.demoWaypoints.length > 0) {
      // An evasive dash or detour can leave the next waypoint behind cover.
      if ((this.demoWaypoints.length > 1 && this.distanceTo(this.demoWaypoints[0]!) > DEMO_GRID_CELL * 2.5) ||
          (dashingThisTick && this.dashRemainingS <= FIXED_DT + EPS)) {
        this.demoWaypoints = planDemoWaypoints(this.arena, this.playerPos,
          this.coreCollected ? this.arena.exit : this.arena.coreSpawn,
          this.turret, this.ghostTracks, this.roundElapsedS);
      }
      while (
        this.demoWaypoints.length > 1 &&
        this.distanceTo(this.demoWaypoints[0]!) <= DEMO_WP_REACH_PX
      ) {
        this.demoWaypoints.shift();
      }
    }

    if (this.coreCollected && this.distanceTo(this.arena.exit) <= EXIT_RADIUS_PX) {
      if (dashingThisTick) {
        this.dashRemainingS = Math.max(0, this.dashRemainingS - FIXED_DT);
      }
      this.dashCooldownRemainingS = Math.max(0, this.dashCooldownRemainingS - FIXED_DT);
      this.completeRound();
      return;
    }

    if (this.checkConeHazards(dashingThisTick)) {
      return;
    }

    if (this.comboMult > 1 && this.totalTimeElapsedS + EPS >= this.nextComboDecayS) {
      this.comboMult--;
      this.nextComboDecayS += COMBO_DECAY_S;
    }

    if (dashingThisTick) {
      this.dashRemainingS = Math.max(0, this.dashRemainingS - FIXED_DT);
    }
    this.dashCooldownRemainingS = Math.max(0, this.dashCooldownRemainingS - FIXED_DT);

    if (this.roundTimeRemainingS <= 0) {
      this.failRound(`TIME EXPIRED — ROUND ${this.round}`);
    }
  }

  private updateTurret(): void {
    this.turret.angleDeg = turretAngleAt(this.turret, this.roundElapsedS);
    this.turret.grazeCooldownS = Math.max(0, this.turret.grazeCooldownS - FIXED_DT);
    this.turret.conePolygon = computeVisibilityCone(
      this.turret.pos,
      this.turret.angleDeg,
      VISUAL_CONE_DEG,
      CONE_RANGE_PX,
      this.arena.pillars,
    );
  }


  private updateGhosts(): void {
    let anyWarmingBefore = false;
    let anyWarmingAfter = false;

    for (let i = 0; i < this.activeGhosts.length; i++) {
      const ghost = this.activeGhosts[i]!;
      const track = this.ghostTracks[i]!;
      if (ghost.isWarmingUp) anyWarmingBefore = true;

      const sample = samplePingPongFrame(track, this.roundElapsedS);
      ghost.prevPos = ghost.pos;
      ghost.pos = sample.pos;
      ghost.angleDeg = sample.angleDeg;
      ghost.isDashing = sampleGhostDashState(track, this.roundElapsedS);
      ghost.warmupRemainingS = Math.max(0, this.ghostWarmupS - this.roundElapsedS);
      ghost.isWarmingUp = this.roundElapsedS + EPS < this.ghostWarmupS;
      const disabledRemainingS = ghost.ghostDisabledRemainingS - FIXED_DT;
      ghost.ghostDisabledRemainingS = disabledRemainingS > EPS ? disabledRemainingS : 0;
      ghost.grazeCooldownS = Math.max(0, ghost.grazeCooldownS - FIXED_DT);
      ghost.conePolygon = computeVisibilityCone(
        ghost.pos,
        ghost.angleDeg,
        VISUAL_CONE_DEG,
        CONE_RANGE_PX,
        this.arena.pillars,
      );

      if (ghost.isWarmingUp) anyWarmingAfter = true;
    }

    if (anyWarmingBefore && !anyWarmingAfter && !this.ghostLiveEmitted) {
      this.ghostLiveEmitted = true;
      this.events.push({ type: 'ghost_live', round: this.round });
    }
  }

  private emitComboEvent(event: Extract<SimulationEvent, { type: 'core_pickup' | 'shard_pickup' | 'graze' | 'phase_graze' | 'shatter' }>): void {
    this.nextComboDecayS = this.totalTimeElapsedS + COMBO_DECAY_S;
    this.events.push(event);
  }

  private collectItems(): void {
    for (const item of this.collectibles) {
      if (item.collected) continue;
      if (this.distanceTo(item.pos) > PLAYER_VISUAL_RADIUS + item.radius) continue;

      item.collected = true;
      if (item.kind === 'core') {
        this.coreCollected = true;
        Object.assign(this.turret, breachSweep(this.turret, this.roundElapsedS));
        if (this.isAttract) {
          this.demoWaypoints = planDemoWaypoints(
            this.arena,
            this.playerPos,
            this.arena.exit,
            this.turret,
            this.ghostTracks,
            this.roundElapsedS,
          );
        }
        this.emitComboEvent({ type: 'core_pickup', pos: item.pos, combo: this.comboMult });
      } else {
        const points = SHARD_PICKUP_POINTS * this.comboMult;
        this.bankedScore += points;
        this.roundBonusScore += points;
        this.comboMult = Math.min(MAX_COMBO_MULT, this.comboMult + 1);
        this.roundShards += 1;
        this.dashCooldownRemainingS = 0;
        this.emitComboEvent({ type: 'shard_pickup', pos: this.playerPos, combo: this.comboMult, points });
      }
    }
  }

  private completeRound(): void {
    const track = this.recorder.finalize(this.round, this.roundElapsedS);
    this.ghostTracks.push(track);
    this.rewindPath = track.frames;

    const uncollectedInRound = this.collectibles.filter((c) => c.kind === 'shard' && !c.collected).length;
    this.totalUncollectedShards += uncollectedInRound;

    const clearPoints = computeRoundScore(this.comboMult, this.roundTimeRemainingS);
    this.bankedScore += clearPoints;
    const roundTotalPoints = clearPoints + this.roundBonusScore;
    this.history.push({
      round: this.round,
      cleared: true,
      secondsRemaining: this.roundTimeRemainingS,
      grazes: this.roundGrazes,
      shardsCollected: this.roundShards,
      bankedScore: roundTotalPoints,
    });

    this.events.push({
      type: 'round_clear',
      round: this.round,
      bankedPoints: roundTotalPoints,
      secondsLeft: this.roundTimeRemainingS,
    });
    const rivalTrack = this.rivalRun?.tracks[this.round - 1];
    if (rivalTrack && this.roundElapsedS + EPS < rivalTrack.durationS) {
      this.events.push({ type: 'rival_ahead', round: this.round, pos: this.playerPos });
    }

    this.bannerText = null;
    this.hitstopTimerS = 0;
    this.launchCountdownTicks = 0;
    this.launchCountdownBeatEmitted = null;
    this.rewindTimerS = 0;
    this.rewindProgress = 0;
    this.phase = 'hitstop';
  }

  private shatterGhostOnDash(ghost: MutableGhost): boolean {
    if (
      ghost.isWarmingUp ||
      ghost.ghostDisabledRemainingS > EPS ||
      ghost.shatteredThisRound ||
      this.dashGhostContacts.has(ghost.id)
    ) {
      return false;
    }

    const startX = this.prevPlayerPos.x - ghost.prevPos.x;
    const startY = this.prevPlayerPos.y - ghost.prevPos.y;
    const endX = this.playerPos.x - ghost.pos.x;
    const endY = this.playerPos.y - ghost.pos.y;
    const deltaX = endX - startX;
    const deltaY = endY - startY;
    const segLenSq = deltaX * deltaX + deltaY * deltaY;
    const closestT =
      segLenSq > EPS ? Math.max(0, Math.min(1, -(startX * deltaX + startY * deltaY) / segLenSq)) : 0;
    const closestX = startX + deltaX * closestT;
    const closestY = startY + deltaY * closestT;
    if (closestX * closestX + closestY * closestY > SHATTER_RADIUS_PX * SHATTER_RADIUS_PX) {
      return false;
    }

    this.dashGhostContacts.add(ghost.id);
    const absRelAngleDeg = (dx: number, dy: number, facingDeg: number): number => {
      const rel = Math.atan2(dy, dx) - (facingDeg * Math.PI) / 180;
      return Math.abs(Math.atan2(Math.sin(rel), Math.cos(rel))) * (180 / Math.PI);
    };
    const startDistSq = startX * startX + startY * startY;
    let contactT = closestT;
    if (startDistSq <= SHATTER_RADIUS_PX * SHATTER_RADIUS_PX) {
      contactT = 0;
    } else if (segLenSq > EPS) {
      const b = 2 * (startX * deltaX + startY * deltaY);
      const c = startDistSq - SHATTER_RADIUS_PX * SHATTER_RADIUS_PX;
      const disc = Math.max(0, b * b - 4 * segLenSq * c);
      contactT = Math.max(0, Math.min(1, (-b - Math.sqrt(disc)) / (2 * segLenSq)));
    }
    const contactAngleDeg = absRelAngleDeg(
      startX + deltaX * contactT,
      startY + deltaY * contactT,
      ghost.angleDeg,
    );
    const entryGhost = this.dashEntryGhosts.get(ghost.id) ?? { pos: ghost.pos, angleDeg: ghost.angleDeg };
    const entryAngleDeg = absRelAngleDeg(
      this.dashEntryPos.x - entryGhost.pos.x,
      this.dashEntryPos.y - entryGhost.pos.y,
      entryGhost.angleDeg,
    );
    if (contactAngleDeg <= SHATTER_FRONT_ARC_DEG && entryAngleDeg <= SHATTER_FRONT_ARC_DEG) {
      return false;
    }

    const points = SHATTER_POINTS * this.comboMult;
    ghost.shatteredThisRound = true;
    ghost.ghostDisabledRemainingS = SHATTER_DISABLED_S;
    this.dashCooldownRemainingS = 0;
    this.bankedScore += points;
    this.roundBonusScore += points;
    this.comboMult = Math.min(MAX_COMBO_MULT, this.comboMult + 1);
    this.emitComboEvent({
      type: 'shatter',
      sourceId: ghost.id,
      pos: this.playerPos,
      points,
      combo: this.comboMult,
    });
    return true;
  }

  private checkConeHazards(dashingThisTick: boolean): boolean {
    let inLethalCone = false;
    const grazeSources: (MutableTurret | MutableGhost)[] = [];
    for (const source of [this.turret, ...this.activeGhosts]) {
      if (
        'isWarmingUp' in source &&
        (source.isWarmingUp || source.ghostDisabledRemainingS > EPS)
      ) {
        continue;
      }
      if (dashingThisTick && 'isWarmingUp' in source && this.shatterGhostOnDash(source)) continue;
      const hit = classifyConeHit(source.pos, source.angleDeg, CONE_RANGE_PX, this.playerPos, this.arena.pillars);
      if (hit !== 'graze') this.grazedFringes.delete(source.id);
      if (dashingThisTick && source !== this.turret && hit !== 'none' && !this.phaseGrazeAwardedThisDash) {
        const points = PHASE_GRAZE_POINTS * this.comboMult;
        this.bankedScore += points;
        this.roundBonusScore += points;
        this.phaseGrazeAwardedThisDash = true;
        this.emitComboEvent({ type: 'phase_graze', sourceId: source.id, pos: this.playerPos, points, combo: this.comboMult });
      }
      if (hit === 'lethal') {
        inLethalCone = true;
        // Overlapping beams share one lock, owned by the source that started it.
        this.lockOnSourceId ??= source.id;
      } else if (hit === 'graze') {
        grazeSources.push(source);
      }
    }

    if (dashingThisTick) {
      this.lockOnTimerS = 0;
      this.lockOnSourceId = null;
      return false;
    }

    if (inLethalCone) {
      this.lockOnTimerS = Math.min(LOCK_ON_DURATION_S, this.lockOnTimerS + FIXED_DT);
      if (this.lockOnTimerS + EPS >= LOCK_ON_DURATION_S) {
        this.lockOnTimerS = LOCK_ON_DURATION_S;
        this.failRound(`CAUGHT IN ROUND ${this.round}`);
        return true;
      }
    } else {
      const prevProgress = this.lockOnTimerS / LOCK_ON_DURATION_S;
      const sourceId = this.lockOnSourceId;
      if (prevProgress + EPS >= CLOSE_CALL_MIN_PROGRESS && sourceId && !this.awardedCloseCalls.has(sourceId)) {
        const points = CLOSE_CALL_POINTS * this.comboMult;
        this.bankedScore += points;
        this.roundBonusScore += points;
        this.awardedCloseCalls.add(sourceId);
        this.events.push({
          type: 'close_call',
          pos: this.playerPos,
          points,
          combo: this.comboMult,
        });
      }
      this.lockOnTimerS = 0;
      this.lockOnSourceId = null;
    }

    if (this.distanceTo(this.prevPlayerPos) <= GRAZE_MIN_SPEED_PX_S * FIXED_DT + EPS) return false;
    for (const src of grazeSources) {
      if (src.grazeCooldownS <= EPS && !this.grazedFringes.has(src.id)) {
        this.grazedFringes.add(src.id);
        src.grazeCooldownS = GRAZE_COOLDOWN_S;
        this.comboMult = Math.min(MAX_COMBO_MULT, this.comboMult + 1);
        this.roundGrazes += 1;
        this.emitComboEvent({
          type: 'graze',
          sourceId: src.id,
          pos: this.playerPos,
          combo: this.comboMult,
        });
      }
    }

    return false;
  }

  private failRound(banner: string): void {
    this.events.push({ type: 'player_caught', round: this.round, pos: this.playerPos });
    this.history.push({
      round: this.round,
      cleared: false,
      secondsRemaining: this.roundTimeRemainingS,
      grazes: this.roundGrazes,
      shardsCollected: this.roundShards,
      bankedScore: this.roundBonusScore,
    });

    if (this.isAttract) {
      this.attractFailures += 1;
      this.resetRunState();
      this.phase = 'attract';
      return;
    }

    this.bannerText = banner;
    this.phase = 'caught';
  }

  private distanceTo(target: Vec2): number {
    return Math.hypot(this.playerPos.x - target.x, this.playerPos.y - target.y);
  }
}

function steerDemo(snapshot: EngineSnapshot, forward: InputState): InputState {
  if (snapshot.isDashing || snapshot.phase !== 'attract') return forward;
  const { turret, arena, playerPos } = snapshot;
  const dash = snapshot.lockOnProgress >= 0.5 && snapshot.dashCooldownRemainingS === 0;
  const elapsed = ROUND_DURATION_S - snapshot.roundTimeRemainingS;
  // Without Dash, allow time to run beyond the reach of a fast Breach sweep.
  const horizon = snapshot.dashCooldownRemainingS > 0 ? 0.4 : 0.25;
  const probes = Array.from({ length: horizon * 20 }, (_, step) => {
    const dt = (step + 1) / 20;
    const time = elapsed + dt;
    const cones: { pos: Vec2; angleDeg: number }[] = [];
    snapshot.ghosts.forEach((ghost, i) => {
      if (ghost.warmupRemainingS <= dt && ghost.ghostDisabledRemainingS <= dt) {
        cones.push(samplePingPongFrame(snapshot.ghostTracks[i]!, time));
      }
    });
    const boost = dash ? Math.min(dt, DASH_DURATION_S) * (DASH_SPEED_MULT - 1) : 0;
    return { dt, cones, time, travelS: dt + boost };
  });
  const risk = (input: InputState): number => {
    let cost = 0;
    let sweep = turret;
    let pos = playerPos;
    let traveledS = 0;
    for (const { dt, cones, time, travelS } of probes) {
      pos = movePlayerWithPillars(pos, input, travelS - traveledS, arena.pillars).pos;
      traveledS = travelS;
      if (!snapshot.coreCollected && sweep === turret &&
          Math.hypot(pos.x - arena.coreSpawn.x, pos.y - arena.coreSpawn.y) <= PLAYER_VISUAL_RADIUS + CORE_RADIUS_PX) {
        sweep = { ...turret, ...breachSweep(turret, time) };
      }
      if (dash && dt <= DASH_DURATION_S) continue;
      if (classifyConeHit(turret.pos, turretAngleAt(sweep, time), CONE_RANGE_PX, pos, arena.pillars) === 'lethal' ||
          cones.some(c => classifyConeHit(c.pos, c.angleDeg, CONE_RANGE_PX, pos, arena.pillars) === 'lethal')) {
        cost += 1 / dt;
      }
    }
    return cost;
  };
  let best = forward;
  let bestCost = risk(forward);
  if (bestCost > 0) {
    for (const [dx, dy] of DEMO_DIRS) {
      const length = Math.hypot(dx, dy);
      const candidate = { moveX: dx / length, moveY: dy / length };
      const cost = risk(candidate) + 1 - candidate.moveX * forward.moveX - candidate.moveY * forward.moveY;
      if (cost < bestCost) {
        best = candidate;
        bestCost = cost;
      }
    }
  }
  return { ...best, dash };
}

export function computeAttractInput(snapshot: EngineSnapshot): InputState {
  if (snapshot.demoWaypoints && snapshot.demoWaypoints.length > 0) {
    const wp = snapshot.demoWaypoints[0]!;
    const dx = wp.x - snapshot.playerPos.x;
    const dy = wp.y - snapshot.playerPos.y;
    const len = Math.hypot(dx, dy);
    if (len <= 1e-3) return { moveX: 0, moveY: 0 };
    return steerDemo(snapshot, { moveX: dx / len, moveY: dy / len });
  }

  const goal = snapshot.coreCollected ? snapshot.arena.exit : snapshot.arena.coreSpawn;
  let steerX = goal.x - snapshot.playerPos.x;
  let steerY = goal.y - snapshot.playerPos.y;
  const goalDist = Math.hypot(steerX, steerY);
  if (goalDist > 1e-3) {
    steerX /= goalDist;
    steerY /= goalDist;
  } else {
    return { moveX: 0, moveY: 0 };
  }

  // Repel from nearby pillars
  for (const r of snapshot.arena.pillars) {
    const nx = Math.max(r.x, Math.min(r.x + r.w, snapshot.playerPos.x));
    const ny = Math.max(r.y, Math.min(r.y + r.h, snapshot.playerPos.y));
    const dx = snapshot.playerPos.x - nx;
    const dy = snapshot.playerPos.y - ny;
    const d = Math.hypot(dx, dy);
    if (d > 1e-3 && d < 64) {
      const weight = ((64 - d) / 64) * 1.6;
      steerX += (dx / d) * weight;
      steerY += (dy / d) * weight;
    }
  }

  // Repel from active turret and live ghost origins
  const threats: Vec2[] = [snapshot.turret.pos];
  for (const g of snapshot.ghosts) {
    if (!g.isWarmingUp) threats.push(g.pos);
  }
  for (const t of threats) {
    const dx = snapshot.playerPos.x - t.x;
    const dy = snapshot.playerPos.y - t.y;
    const d = Math.hypot(dx, dy);
    if (d > 1e-3 && d < 210) {
      const weight = ((210 - d) / 210) * 1.25;
      steerX += (dx / d) * weight;
      steerY += (dy / d) * weight;
    }
  }

  const len = Math.hypot(steerX, steerY);
  if (len <= 1e-3) return { moveX: 0, moveY: 0 };
  return { moveX: steerX / len, moveY: steerY / len };
}
