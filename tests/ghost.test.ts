import { describe, expect, it } from 'vitest';
import { GhostRecorder, sampleGhostDashState, samplePingPongFrame } from '../src/engine/ghost';
import { MAX_GHOST_FRAMES, ROUND_DURATION_S, type GhostTrack } from '../src/engine/types';

describe('30Hz quantized ghost recorder and ping-pong playback', () => {
  it('sweeps a parked five-second recording continuously through playback reversals', () => {
    const recorder = new GhostRecorder();
    for (let tick = 0; tick < 600; tick++) recorder.recordTick(tick, { x: 110, y: 140 }, 20);
    const track = recorder.finalize(1, 5);
    expect(samplePingPongFrame(track, 0.74).angleDeg).toBe(20);
    for (let tick = 90; tick <= 720; tick++) {
      const time = tick / 120;
      const sample = samplePingPongFrame(track, time);
      expect(sample.pos).toEqual({ x: 110, y: 140 });
      expect(sample.angleDeg).toBeCloseTo(20 + 55 * Math.sin(2 * Math.PI * 0.35 * (time - 0.75)), 6);
    }
  });

  it('sweeps below 12px in the last 0.75s but not at 12px or on a moving turnaround', () => {
    const angle = (distance: number) => samplePingPongFrame({
      roundOrigin: 1, durationS: 1.5, frames: [[0, 0, 0], [distance * 2, 0, 0]],
    }, 1).angleDeg;
    expect(angle(11)).toBeGreaterThan(0);
    expect(angle(12)).toBe(0);
    const turnaround = samplePingPongFrame({
      roundOrigin: 1, durationS: 1, frames: [[0, 0, 0], [100, 0, 0]],
    }, 1.375);
    expect(Math.abs(turnaround.angleDeg)).toBe(180);
  });
  it('records every 4 physics ticks as rounded integer tuples capped at <= 451 frames for 15s', () => {
    const recorder = new GhostRecorder();
    const totalTicks = ROUND_DURATION_S * 120; // 1800 ticks
    for (let tick = 0; tick <= totalTicks + 120; tick++) {
      recorder.recordTick(tick, { x: 100.4 + tick * 0.25, y: 200.6 }, 179.7);
    }

    const track = recorder.finalize(1, ROUND_DURATION_S);
    expect(track.roundOrigin).toBe(1);
    expect(track.durationS).toBe(ROUND_DURATION_S);
    expect(track.frames.length).toBeLessThanOrEqual(MAX_GHOST_FRAMES);
    expect(track.frames.length).toBe(MAX_GHOST_FRAMES);

    for (const tuple of track.frames) {
      expect(tuple).toHaveLength(3);
      expect(Number.isInteger(tuple[0])).toBe(true);
      expect(Number.isInteger(tuple[1])).toBe(true);
      expect(Number.isInteger(tuple[2])).toBe(true);
      expect(Number.isFinite(tuple[0])).toBe(true);
      expect(Number.isFinite(tuple[1])).toBe(true);
      expect(Number.isFinite(tuple[2])).toBe(true);
    }
  });

  it('samples ping-pong triangle wave smoothly and flips angle by 180° in reverse', () => {
    const track: GhostTrack = {
      roundOrigin: 1,
      durationS: 6.0,
      frames: [
        [100, 200, 0],
        [400, 200, 0],
        [700, 200, 0],
      ],
    };

    const s0 = samplePingPongFrame(track, 0);
    const s3 = samplePingPongFrame(track, 3);
    const s6 = samplePingPongFrame(track, 6);
    const s9 = samplePingPongFrame(track, 9);
    const s12 = samplePingPongFrame(track, 12);
    const s15 = samplePingPongFrame(track, 15);

    expect(s0).toEqual({ pos: { x: 100, y: 200 }, angleDeg: 0, reversing: false });
    expect(s3.pos.x).toBeCloseTo(400, 3);
    expect(s3.reversing).toBe(false);
    expect(s3.angleDeg).toBeCloseTo(0, 3);

    expect(s6.pos.x).toBeCloseTo(700, 3);
    expect(s6.reversing).toBe(true);
    expect(Math.abs(s6.angleDeg)).toBeCloseTo(180, 3);

    expect(s9.pos.x).toBeCloseTo(400, 3);
    expect(s9.reversing).toBe(true);
    expect(Math.abs(s9.angleDeg)).toBeCloseTo(180, 3);

    expect(s12.pos.x).toBeCloseTo(100, 3);
    expect(s12.reversing).toBe(false);
    expect(s12.angleDeg).toBeCloseTo(0, 3);

    expect(s15.pos.x).toBeCloseTo(400, 3);
    expect(s15.reversing).toBe(false);

    for (const s of [s0, s3, s6, s9, s12, s15]) {
      expect(Number.isNaN(s.pos.x)).toBe(false);
      expect(Number.isNaN(s.pos.y)).toBe(false);
      expect(Number.isNaN(s.angleDeg)).toBe(false);
    }
  });

  it('interpolates angle across ±180° wraparound without spiking through 0°', () => {
    const track: GhostTrack = {
      roundOrigin: 2,
      durationS: 2.0,
      frames: [
        [100, 100, 170],
        [200, 100, -170],
      ],
    };

    const mid = samplePingPongFrame(track, 1.0);
    expect(Math.abs(mid.angleDeg)).toBeCloseTo(180, 3);
  });

  it('handles single-frame, zero-duration, empty, and negative/NaN elapsedS safely', () => {
    const single: GhostTrack = {
      roundOrigin: 1,
      durationS: 0,
      frames: [[110, 140, 45]],
    };
    expect(samplePingPongFrame(single, 0)).toEqual({
      pos: { x: 110, y: 140 },
      angleDeg: 45,
      reversing: false,
    });
    expect(samplePingPongFrame(single, 9.5)).toEqual({
      pos: { x: 110, y: 140 },
      angleDeg: 45,
      reversing: false,
    });
    expect(samplePingPongFrame(single, Number.NaN)).toEqual({
      pos: { x: 110, y: 140 },
      angleDeg: 45,
      reversing: false,
    });

    const empty: GhostTrack = { roundOrigin: 1, durationS: 0, frames: [] };
    expect(samplePingPongFrame(empty, 3)).toEqual({
      pos: { x: 0, y: 0 },
      angleDeg: 0,
      reversing: false,
    });

    const negative = samplePingPongFrame(
      { roundOrigin: 1, durationS: 4, frames: [[10, 20, 0], [50, 20, 0]] },
      -2,
    );
    expect(negative.pos).toEqual({ x: 10, y: 20 });
    expect(negative.reversing).toBe(false);
  });

  it('keeps two-frame samples finite and in bounds for extreme finite elapsed/duration ratios', () => {
    const track: GhostTrack = {
      roundOrigin: 1,
      durationS: 1e-308,
      frames: [[10, 20, -170], [50, 80, 170]],
    };

    const sample = samplePingPongFrame(track, Number.MAX_VALUE);
    expect(Number.isFinite(sample.pos.x)).toBe(true);
    expect(Number.isFinite(sample.pos.y)).toBe(true);
    expect(Number.isFinite(sample.angleDeg)).toBe(true);
    expect(sample.pos.x).toBeGreaterThanOrEqual(10);
    expect(sample.pos.x).toBeLessThanOrEqual(50);
    expect(sample.pos.y).toBeGreaterThanOrEqual(20);
    expect(samplePingPongFrame(track, Number.MAX_VALUE).pos.y).toBeLessThanOrEqual(80);
  });

  it('records and replays ping-pong dash state without changing 3-element GhostTuple shape', () => {
    const recorder = new GhostRecorder();
    recorder.recordTick(0, { x: 100, y: 100 }, 0, false);
    recorder.recordTick(4, { x: 126, y: 100 }, 0, true);
    recorder.recordTick(8, { x: 152, y: 100 }, 0, true);
    recorder.recordTick(12, { x: 162, y: 100 }, 0, false);

    const track = recorder.finalize(1, 3.0);
    expect(track.frames).toHaveLength(4);
    for (const tuple of track.frames) {
      expect(tuple).toHaveLength(3);
    }
    expect(track.dashFrames).toEqual([false, true, true, false]);

    expect(sampleGhostDashState(track, 0)).toBe(false);
    expect(sampleGhostDashState(track, 1.0)).toBe(true);
    expect(sampleGhostDashState(track, 2.0)).toBe(true);
    expect(sampleGhostDashState(track, 3.0)).toBe(false);
    // Reverse half of ping-pong mirrors dash window accurately.
    expect(sampleGhostDashState(track, 4.0)).toBe(true);
    expect(sampleGhostDashState(track, 6.0)).toBe(false);

    // Tracks without dashFrames safely report false.
    expect(sampleGhostDashState({ roundOrigin: 1, durationS: 2, frames: [[0, 0, 0], [10, 0, 0]] }, 1)).toBe(false);
  });
});
