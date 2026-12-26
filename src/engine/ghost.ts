import { normalizeAngleDeg } from './raycast';
import {
  FIXED_DT,
  GHOST_SAMPLE_STRIDE,
  MAX_GHOST_FRAMES,
  type GhostTrack,
  type GhostTuple,
  type RoundNumber,
  type Vec2,
} from './types';

export interface GhostSample {
  readonly pos: Vec2;
  readonly angleDeg: number;
  readonly reversing: boolean;
}

export class GhostRecorder {
  private frames: GhostTuple[] = [];
  private dashFrames: boolean[] = [];

  reset(): void {
    this.frames = [];
    this.dashFrames = [];
  }

  recordTick(tickIndex: number, pos: Vec2, angleDeg: number, isDashing = false): void {
    if (tickIndex < 0 || tickIndex % GHOST_SAMPLE_STRIDE !== 0) return;
    if (this.frames.length >= MAX_GHOST_FRAMES) return;

    const x = Math.round(pos.x);
    const y = Math.round(pos.y);
    const deg = Math.round(normalizeAngleDeg(angleDeg));
    this.frames.push([x === 0 ? 0 : x, y === 0 ? 0 : y, deg === 0 ? 0 : deg]);
    this.dashFrames.push(Boolean(isDashing));
  }

  finalize(roundOrigin: RoundNumber, durationS: number): GhostTrack {
    const safeDuration = Number.isFinite(durationS) ? Math.max(0, durationS) : 0;
    return {
      roundOrigin,
      durationS: safeDuration,
      frames: this.frames.slice(),
      dashFrames: this.dashFrames.slice(),
    };
  }
}

export function sampleGhostDashState(track: GhostTrack, elapsedS: number): boolean {
  const dashFrames = track.dashFrames;
  const count = track.frames.length;
  if (!dashFrames || dashFrames.length === 0 || count === 0) return false;
  if (count === 1 || !Number.isFinite(track.durationS) || track.durationS <= 0 || !Number.isFinite(elapsedS)) {
    return Boolean(dashFrames[0]);
  }

  const safeElapsed = Math.max(0, elapsedS);
  const cycleDurationS = track.durationS * 2;
  const phaseS = Number.isFinite(cycleDurationS) ? safeElapsed % cycleDurationS : safeElapsed;
  const reversing = phaseS >= track.durationS;
  const localT = Math.max(
    0,
    Math.min(1, reversing ? 2 - phaseS / track.durationS : phaseS / track.durationS),
  );
  const maxIdx = Math.min(count, dashFrames.length) - 1;
  const idx = Math.max(0, Math.min(maxIdx, Math.round(localT * maxIdx)));
  return Boolean(dashFrames[idx]);
}

const SENTRY_WINDOW_S = 0.75;
const SENTRY_TRAVEL_PX = 12;
const SENTRY_SWEEP_DEG = 55;
const SENTRY_SWEEP_HZ = 0.35;

export function samplePingPongFrame(track: GhostTrack, elapsedS: number): GhostSample {
  const sample = sampleRecordedFrame(track, elapsedS);
  if (elapsedS < SENTRY_WINDOW_S || !Number.isFinite(elapsedS) || !track.frames.length ||
      !(track.durationS > 0) || !Number.isFinite(track.durationS)) return sample;

  // Measure travel, not just endpoint displacement: a ping-pong turn can double back.
  let travel = 0;
  let prev = sample.pos;
  const stride = FIXED_DT * GHOST_SAMPLE_STRIDE;
  for (let i = 1; i <= Math.ceil(SENTRY_WINDOW_S / stride); i++) {
    const pos = sampleRecordedFrame(track, elapsedS - Math.min(i * stride, SENTRY_WINDOW_S)).pos;
    travel += Math.hypot(pos.x - prev.x, pos.y - prev.y);
    if (travel >= SENTRY_TRAVEL_PX) return sample;
    prev = pos;
  }

  const recorded = sample.reversing ? sample.angleDeg - 180 : sample.angleDeg;
  const phase = 2 * Math.PI * ((elapsedS - SENTRY_WINDOW_S) * SENTRY_SWEEP_HZ % 1);
  return { ...sample, angleDeg: normalizeAngleDeg(recorded + SENTRY_SWEEP_DEG * Math.sin(phase)) };
}

export function sampleOneShotFrame(track: GhostTrack, elapsedS: number): GhostSample {
  return sampleRecordedFrame(track, elapsedS, false);
}

function sampleRecordedFrame(track: GhostTrack, elapsedS: number, pingPong = true): GhostSample {
  const frames = track.frames;
  const count = frames.length;
  if (count === 0) {
    return { pos: { x: 0, y: 0 }, angleDeg: 0, reversing: false };
  }

  const first = frames[0]!;
  if (count === 1 || !Number.isFinite(track.durationS) || track.durationS <= 0 || !Number.isFinite(elapsedS)) {
    return {
      pos: { x: first[0], y: first[1] },
      angleDeg: normalizeAngleDeg(first[2]),
      reversing: false,
    };
  }

  const safeElapsed = Math.max(0, elapsedS);
  const cycleDurationS = track.durationS * 2;
  const phaseS = pingPong
    ? Number.isFinite(cycleDurationS) ? safeElapsed % cycleDurationS : safeElapsed
    : Math.min(safeElapsed, track.durationS);
  const reversing = pingPong && phaseS >= track.durationS;
  const localT = Math.max(0, Math.min(1, reversing ? 2 - phaseS / track.durationS : phaseS / track.durationS));

  const maxIdx = count - 1;
  const scaled = localT * maxIdx;
  const i0 = Math.max(0, Math.min(maxIdx, Math.floor(scaled)));
  const i1 = Math.max(0, Math.min(maxIdx, i0 + 1));
  const alpha = scaled - i0;

  const f0 = frames[i0]!;
  const f1 = frames[i1]!;

  const x = f0[0] + (f1[0] - f0[0]) * alpha;
  const y = f0[1] + (f1[1] - f0[1]) * alpha;
  const deltaDeg = normalizeAngleDeg(f1[2] - f0[2]);
  const baseAngle = normalizeAngleDeg(f0[2] + deltaDeg * alpha);
  const angleDeg = reversing ? normalizeAngleDeg(baseAngle + 180) : baseAngle;

  return { pos: { x, y }, angleDeg, reversing };
}
