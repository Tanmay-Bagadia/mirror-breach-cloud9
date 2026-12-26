export const WORLD_WIDTH = 1280;
export const WORLD_HEIGHT = 720;
export const FIXED_DT = 1 / 120;
export const MAX_FRAME_DT = 0.05;
export const ROUND_DURATION_S = 15;
export const TOTAL_ROUNDS = 4;
export const RUN_HARD_CAP_S = TOTAL_ROUNDS * ROUND_DURATION_S;
export const GHOST_WARMUP_S = 1.2;
export const LAUNCH_COUNTDOWN_S = 1.2;
export const LAUNCH_COUNTDOWN_BEAT_S = 0.4;
export const LAUNCH_COUNTDOWN_SKIP_GUARD_S = 0.2;
export const HITSTOP_S = 0.045;
export const REWIND_DURATION_S = 0.6;
export const DETONATION_DURATION_S = 3.0;
export const ATTRACT_IDLE_S = 12.0;

export const PLAYER_VISUAL_RADIUS = 16;
export const PLAYER_HURTBOX_SCALE = 0.75; // 12px effective radius
export const PLAYER_SPEED_PX_S = 320;
export const DASH_DURATION_S = 0.12;
export const DASH_COOLDOWN_S = 2.5;
export const DASH_SPEED_MULT = 2.4;
export const PHASE_GRAZE_POINTS = 350;
export const LOCK_ON_DURATION_S = 0.12;
export const CLOSE_CALL_MIN_PROGRESS = 0.35;
export const CLOSE_CALL_POINTS = 500;
export const VISUAL_CONE_DEG = 60;
export const LETHAL_CONE_DEG = 42; // 70% of 60°
export const CONE_RANGE_PX = 340;
export const GRAZE_MARGIN_PX = 12;
export const GRAZE_COOLDOWN_S = 0.45;
export const GRAZE_MIN_SPEED_PX_S = 40;
export const COMBO_DECAY_S = 3.2;
export const BASE_CORE_POINTS = 1000;
export const SHARD_BONUS_POINTS = 250;
export const SHARD_PICKUP_POINTS = 300;
export const MAX_COMBO_MULT = 8;
export const GHOST_SAMPLE_STRIDE = 4; // 120Hz / 4 = 30Hz
export const MAX_GHOST_FRAMES = 451; // <= 451 for 15s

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
  dash?: boolean;
}

/** Compact 30Hz quantized sample: [round(x), round(y), round(angleDeg)] */
export type GhostTuple = readonly [number, number, number];

export interface GhostTrack {
  readonly roundOrigin: RoundNumber;
  readonly durationS: number;
  readonly frames: readonly GhostTuple[];
  readonly dashFrames?: readonly boolean[];
}

export interface RivalReplay {
  readonly initials: string;
  readonly tracks: readonly GhostTrack[];
}

export interface RivalGhostSnapshot {
  readonly initials: string;
  readonly pos: Vec2;
  readonly track: GhostTrack;
  readonly elapsedS: number;
  readonly alpha: number;
  readonly finished: boolean;
}

export interface ActiveGhost {
  readonly id: string;
  readonly roundOrigin: RoundNumber;
  readonly pos: Vec2;
  readonly prevPos: Vec2;
  readonly angleDeg: number;
  readonly isDashing: boolean;
  readonly warmupRemainingS: number;
  readonly isWarmingUp: boolean;
  readonly ghostDisabledRemainingS: number;
  readonly shatteredThisRound: boolean;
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
  readonly sweepDirection?: 1 | -1;
  readonly sweepPhaseOffsetRad?: number;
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
  readonly shardSpawns: readonly [Vec2, Vec2, Vec2];
  readonly turretOrigin: Vec2;
  readonly turretSweepCenterDeg: number;
}

export type SimulationEvent =
  | { type: 'core_pickup'; pos: Vec2; combo: number }
  | { type: 'shard_pickup'; pos: Vec2; combo: number; points?: number }
  | { type: 'graze'; sourceId: string; pos: Vec2; combo: number }
  | { type: 'dash_start'; pos: Vec2; dir: Vec2 }
  | { type: 'phase_graze'; sourceId: string; pos: Vec2; points: number; combo: number }
  | { type: 'shatter'; sourceId: string; pos: Vec2; points: number; combo: number }
  | { type: 'close_call'; pos: Vec2; points: number; combo: number }
  | { type: 'round_clear'; round: RoundNumber; bankedPoints: number; secondsLeft: number }
  | { type: 'rival_ahead'; round: RoundNumber; pos: Vec2 }
  | { type: 'launch_tick'; beat: 3 | 2 | 1 }
  | { type: 'launch_go' }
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
  readonly isAttract: boolean;
  readonly renderAlpha: number;
  readonly seedKey: string;
  readonly round: RoundNumber;
  readonly launchCountdownRemainingS: number;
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
  readonly rivalGhost?: RivalGhostSnapshot | null;
  readonly turret: TurretState;
  readonly rewindProgress: number; // 0..1 during 'rewinding'
  readonly rewindPath: readonly GhostTuple[];
  readonly detonationProgress: number;
  readonly isDashing: boolean;
  readonly dashDir: Vec2;
  readonly dashCooldownRemainingS: number;
  readonly dashCooldownProgress: number; // 0 (recharging) .. 1 (ready)
  readonly lockOnProgress: number; // 0..1 capture lock-on grace progress
  readonly bannerText: string | null;
  readonly demoWaypoints?: readonly Vec2[];
  readonly history: readonly RoundHistoryEntry[];
  readonly events: readonly SimulationEvent[];
}
