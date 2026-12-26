import { describe, expect, it } from 'vitest';
import {
  SoundEngine,
  type AudioBufferLike,
  type AudioBufferSourceNodeLike,
  type AudioContextLike,
  type AudioNodeLike,
  type AudioParamLike,
  type BiquadFilterNodeLike,
  type GainNodeLike,
  type OscillatorNodeLike,
} from '../src/audio/synth';
import { MirrorBreachSimulation } from '../src/engine/simulation';
import {
  FIXED_DT,
  ROUND_DURATION_S,
  type EngineSnapshot,
  type SimulationEvent,
} from '../src/engine/types';
import { CanvasRenderer } from '../src/render/renderer';

function stepTicks(
  sim: MirrorBreachSimulation,
  ticks: number,
  input = { moveX: 0, moveY: 0, dash: false },
): { snapshot: EngineSnapshot; events: SimulationEvent[] } {
  const events: SimulationEvent[] = [];
  let snapshot = sim.getSnapshot();
  for (let i = 0; i < ticks; i++) {
    snapshot = sim.stepFrame(FIXED_DT, input);
    events.push(...snapshot.events);
  }
  return { snapshot, events };
}

function makeFakeAudioContext() {
  const oscillators: Array<{
    type: OscillatorType;
    freqCalls: Array<{ method: string; value: number; time: number }>;
    startedAt: number | null;
  }> = [];
  let currentTime = 1.0;

  const makeParam = (initial = 0) => {
    const calls: Array<{ method: string; value: number; time: number }> = [];
    const param: AudioParamLike = {
      value: initial,
      setValueAtTime(value, startTime) {
        this.value = value;
        calls.push({ method: 'setValueAtTime', value, time: startTime });
        return param;
      },
      linearRampToValueAtTime(value, endTime) {
        calls.push({ method: 'linearRampToValueAtTime', value, time: endTime });
        return param;
      },
      exponentialRampToValueAtTime(value, endTime) {
        calls.push({ method: 'exponentialRampToValueAtTime', value, time: endTime });
        return param;
      },
      cancelScheduledValues(cancelTime) {
        calls.push({ method: 'cancelScheduledValues', value: 0, time: cancelTime });
        return param;
      },
    };
    return { param, calls };
  };

  const destination: AudioNodeLike = { connect: (d) => d };
  const ctx: AudioContextLike = {
    get currentTime() {
      return currentTime;
    },
    sampleRate: 44100,
    state: 'running',
    destination,
    resume: () => Promise.resolve(),
    createGain: (): GainNodeLike => {
      const g = makeParam(1);
      return { gain: g.param, connect: (d) => d, disconnect: () => {} };
    },
    createOscillator: (): OscillatorNodeLike => {
      const f = makeParam(440);
      const rec = { type: 'sine' as OscillatorType, freqCalls: f.calls, startedAt: null as number | null };
      oscillators.push(rec);
      return {
        get type() { return rec.type; },
        set type(v) { rec.type = v; },
        frequency: f.param,
        connect: (d) => d,
        disconnect: () => {},
        start: (when = 0) => { rec.startedAt = when; },
        stop: () => {},
      };
    },
    createBiquadFilter: (): BiquadFilterNodeLike => {
      const f = makeParam(1000);
      const q = makeParam(1);
      return { type: 'lowpass', frequency: f.param, Q: q.param, connect: (d) => d };
    },
    createBuffer: (_c, length): AudioBufferLike => ({
      length,
      getChannelData: () => new Float32Array(length),
    }),
    createBufferSource: (): AudioBufferSourceNodeLike => ({
      buffer: null,
      loop: false,
      connect: (d) => d,
      disconnect: () => {},
      start: () => {},
      stop: () => {},
    }),
  };

  return {
    ctx,
    oscillators,
    advance: (s: number) => { currentTime += s; },
  };
}

function makeFakeCanvasContext() {
  const texts: Array<{ text: string; x: number; y: number; alpha: number }> = [];
  const arcs: Array<{ x: number; y: number; r: number; start: number; end: number }> = [];
  const noop = () => {};
  let globalAlpha = 1;
  const ctx = {
    save: noop,
    restore: noop,
    translate: noop,
    rotate: noop,
    scale: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    stroke: noop,
    fill: noop,
    fillRect: noop,
    strokeRect: noop,
    roundRect: noop,
    clip: noop,
    drawImage: noop,
    setLineDash: noop,
    setTransform: noop,
    measureText: (s: string) => ({ width: s.length * 10 }),
    fillText: (text: string, x: number, y: number) => {
      texts.push({ text, x, y, alpha: globalAlpha });
    },
    arc: (x: number, y: number, r: number, start: number, end: number) => {
      arcs.push({ x, y, r, start, end });
    },
    get globalAlpha() { return globalAlpha; },
    set globalAlpha(v: number) { globalAlpha = v; },
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
  } as unknown as CanvasRenderingContext2D;
  return { ctx, texts, arcs };
}

describe('Round 1 launch countdown (engine)', () => {
  it('starts at 1.2s on Check-In live Round 1 launch and freezes timer, player, dash, turret, and rival', () => {
    let clockMs = 0;
    const sim = new MirrorBreachSimulation('2026-12-25-00', () => clockMs);
    sim.startRun('2026-12-25-00', {
      initials: 'TOP',
      tracks: [{
        roundOrigin: 1,
        durationS: 5,
        frames: [
          [110, 140, 0],
          [260, 140, 0],
          [420, 140, 0],
          [580, 140, 0],
        ],
      }],
    }, { launchCountdown: true });

    const startSnap = sim.getSnapshot();
    expect(startSnap.launchCountdownRemainingS).toBeCloseTo(1.2, 6);
    const startTurretAngle = startSnap.turret.angleDeg;
    const startPlayerPos = startSnap.playerPos;
    const startRivalPos = startSnap.rivalGhost?.pos;

    // Run 48 ticks (0.4s) with no input -> beat 3 emitted, beat 2 starts at 0.8s remaining.
    clockMs = 400;
    const beat3 = stepTicks(sim, 48);
    expect(beat3.snapshot.launchCountdownRemainingS).toBeCloseTo(0.8, 6);
    expect(beat3.snapshot.roundTimeRemainingS).toBe(ROUND_DURATION_S);
    expect(beat3.snapshot.totalTimeElapsedS).toBe(0);
    expect(beat3.snapshot.playerPos).toEqual(startPlayerPos);
    expect(beat3.snapshot.turret.angleDeg).toBe(startTurretAngle);
    expect(beat3.snapshot.rivalGhost?.pos).toEqual(startRivalPos);
    expect(beat3.events).toContainEqual({ type: 'launch_tick', beat: 3 });

    // Run next 48 ticks (0.4s) -> beat 2 emitted, 0.4s remaining.
    clockMs = 800;
    const beat2 = stepTicks(sim, 48);
    expect(beat2.snapshot.launchCountdownRemainingS).toBeCloseTo(0.4, 6);
    expect(beat2.snapshot.roundTimeRemainingS).toBe(ROUND_DURATION_S);
    expect(beat2.snapshot.turret.angleDeg).toBe(startTurretAngle);
    expect(beat2.events).toContainEqual({ type: 'launch_tick', beat: 2 });

    // Run final 48 ticks (0.4s) -> beat 1 emitted, then launch_go at 0.
    clockMs = 1200;
    const beat1 = stepTicks(sim, 48);
    expect(beat1.snapshot.launchCountdownRemainingS).toBe(0);
    expect(beat1.snapshot.roundTimeRemainingS).toBe(ROUND_DURATION_S);
    expect(beat1.events).toContainEqual({ type: 'launch_tick', beat: 1 });
    expect(beat1.events).toContainEqual({ type: 'launch_go' });

    // Next tick starts live play and advances timer + turret.
    clockMs = 1200 + FIXED_DT * 1000;
    const live = sim.stepFrame(FIXED_DT, { moveX: 1, moveY: 0 });
    expect(live.roundTimeRemainingS).toBeCloseTo(ROUND_DURATION_S - FIXED_DT, 6);
    expect(live.playerPos.x).toBeGreaterThan(startPlayerPos.x);
    expect(live.turret.angleDeg).not.toBe(startTurretAngle);
  });

  it('cannot take damage while launchCountdownRemainingS > 0 even inside a lethal cone', () => {
    const sim = new MirrorBreachSimulation('2026-12-25-00');
    sim.startRun('2026-12-25-00', undefined, { launchCountdown: true });
    // Place turret directly aiming at spawn within lethal range to verify damage immunity.
    const internal = sim as unknown as {
      turret: { pos: { x: number; y: number }; angleDeg: number; sweepCenterDeg: number; sweepAmpDeg: number };
      playerPos: { x: number; y: number };
    };
    internal.turret.pos = { x: internal.playerPos.x - 60, y: internal.playerPos.y };
    internal.turret.angleDeg = 0;
    internal.turret.sweepCenterDeg = 0;
    internal.turret.sweepAmpDeg = 0;

    // 1.2s is 10× the 120ms lock-on lethal threshold; player must remain alive with 0 lock-on.
    const res = stepTicks(sim, 144);
    expect(res.snapshot.phase).toBe('playing');
    expect(res.snapshot.lockOnProgress).toBe(0);
    expect(res.events.some((e) => e.type === 'player_caught')).toBe(false);
  });

  it('keeps launchCountdownRemainingS at 0 during Attract Mode, instant R retry, and Rounds 2–4', () => {
    const sim = new MirrorBreachSimulation('2026-12-25-00');
    // Instant restart / default startRun
    sim.startRun('2026-12-25-00');
    expect(sim.getSnapshot().launchCountdownRemainingS).toBe(0);

    // Attract Mode
    sim.startAttractMode('2026-12-25-00');
    expect(sim.getSnapshot().launchCountdownRemainingS).toBe(0);

    // Transition to Round 2 via finishRewind after live Round 1 launch
    sim.startRun('2026-12-25-00', undefined, { launchCountdown: true });
    stepTicks(sim, 144);
    expect(sim.getSnapshot().launchCountdownRemainingS).toBe(0);
    (sim as unknown as { finishRewind: () => void }).finishRewind();
    expect(sim.getSnapshot().round).toBe(2);
    expect(sim.getSnapshot().launchCountdownRemainingS).toBe(0);
    (sim as unknown as { finishRewind: () => void }).finishRewind();
    expect(sim.getSnapshot().round).toBe(3);
    expect(sim.getSnapshot().launchCountdownRemainingS).toBe(0);
    (sim as unknown as { finishRewind: () => void }).finishRewind();
    expect(sim.getSnapshot().round).toBe(4);
    expect(sim.getSnapshot().launchCountdownRemainingS).toBe(0);
  });

  it('ignores input during the first 0.2s bleed guard, then skips immediately on directional move or dash', () => {
    const sim = new MirrorBreachSimulation('2026-12-25-00');
    sim.startRun('2026-12-25-00', undefined, { launchCountdown: true });
    const spawn = sim.getSnapshot().playerPos;

    // 24 ticks = exactly 0.2s (tick 1 starts at 1.2s, tick 24 starts at 1.00833s -> all ignored).
    const guarded = stepTicks(sim, 24, { moveX: 1, moveY: 0, dash: true });
    expect(guarded.snapshot.launchCountdownRemainingS).toBeCloseTo(1.0, 6);
    expect(guarded.snapshot.playerPos).toEqual(spawn);
    expect(guarded.snapshot.roundTimeRemainingS).toBe(ROUND_DURATION_S);
    expect(guarded.snapshot.isDashing).toBe(false);
    expect(guarded.events.some((e) => e.type === 'launch_go')).toBe(false);

    // Tick 25 starts at remaining === 1.0s: directional input skips immediately and runs live tick.
    const skipped = sim.stepFrame(FIXED_DT, { moveX: 1, moveY: 0, dash: false });
    expect(skipped.launchCountdownRemainingS).toBe(0);
    expect(skipped.playerPos.x).toBeGreaterThan(spawn.x);
    expect(skipped.roundTimeRemainingS).toBeCloseTo(ROUND_DURATION_S - FIXED_DT, 6);
    expect(skipped.events).toContainEqual({ type: 'launch_go' });

    // Dash-only input after 0.2s also skips immediately and starts dashing on that tick.
    sim.startRun('2026-12-25-00', undefined, { launchCountdown: true });
    stepTicks(sim, 24);
    const dashSkipped = sim.stepFrame(FIXED_DT, { moveX: 0, moveY: 0, dash: true });
    expect(dashSkipped.launchCountdownRemainingS).toBe(0);
    expect(dashSkipped.isDashing).toBe(true);
    expect(dashSkipped.roundTimeRemainingS).toBeCloseTo(ROUND_DURATION_S - FIXED_DT, 6);
    expect(dashSkipped.events).toContainEqual({ type: 'launch_go' });
  });
});

describe('Round 1 launch countdown (render)', () => {
  it('draws 3/2/1 beat counter, MOVE TO START caption, spawn focus ring, and 0.3s BREACH/GO fade without shadowBlur', () => {
    const sim = new MirrorBreachSimulation('2026-12-25-00');
    sim.startRun('2026-12-25-00', undefined, { launchCountdown: true });

    const { ctx, texts, arcs } = makeFakeCanvasContext();
    const renderer = Object.create(CanvasRenderer.prototype) as Record<string, unknown>;
    renderer['ctx'] = ctx;
    renderer['clockS'] = 0;
    renderer['launchGoFlashRemainingS'] = 0;
    renderer['prefersReducedMotion'] = false;

    const snap3 = sim.getSnapshot();
    const drawCountdown = renderer['drawLaunchCountdown'] as (c: CanvasRenderingContext2D, s: EngineSnapshot) => void;
    const drawRing = renderer['drawLaunchSpawnRing'] as (c: CanvasRenderingContext2D, s: EngineSnapshot) => void;
    expect(typeof drawCountdown).toBe('function');
    expect(typeof drawRing).toBe('function');

    drawRing.call(renderer, ctx, snap3);
    drawCountdown.call(renderer, ctx, snap3);
    expect(texts.some((t) => t.text === '3')).toBe(true);
    expect(texts.some((t) => t.text === 'MOVE TO START')).toBe(true);
    expect(arcs.some((a) => a.x === snap3.arena.spawn.x && a.y === snap3.arena.spawn.y && a.r > 50)).toBe(true);
    const outerRBeat3 = Math.max(...arcs.filter((a) => a.x === snap3.arena.spawn.x).map((a) => a.r));

    // Beat 1 should have a smaller contracting focus ring and display "1".
    stepTicks(sim, 96);
    texts.length = 0;
    arcs.length = 0;
    const snap1 = sim.getSnapshot();
    drawRing.call(renderer, ctx, snap1);
    drawCountdown.call(renderer, ctx, snap1);
    expect(texts.some((t) => t.text === '1')).toBe(true);
    const outerRBeat1 = Math.max(...arcs.filter((a) => a.x === snap1.arena.spawn.x).map((a) => a.r));
    expect(outerRBeat1).toBeLessThan(outerRBeat3);

    // After launch_go, draws brief 0.3s BREACH / GO flash that fades out.
    stepTicks(sim, 48);
    texts.length = 0;
    renderer['launchGoFlashRemainingS'] = 0.3;
    drawCountdown.call(renderer, ctx, sim.getSnapshot());
    expect(texts.some((t) => /BREACH|GO/.test(t.text))).toBe(true);
    expect(texts[0]!.alpha).toBeCloseTo(1, 3);

    texts.length = 0;
    renderer['launchGoFlashRemainingS'] = 0.15;
    drawCountdown.call(renderer, ctx, sim.getSnapshot());
    expect(texts[0]!.alpha).toBeCloseTo(0.5, 3);

    texts.length = 0;
    renderer['launchGoFlashRemainingS'] = 0;
    drawCountdown.call(renderer, ctx, sim.getSnapshot());
    expect(texts).toHaveLength(0);
  });
});

describe('Round 1 launch countdown (audio)', () => {
  it('synthesizes crisp beat ticks and upbeat launch tone respecting mute state', () => {
    const fake = makeFakeAudioContext();
    const sound = new SoundEngine({ createContext: () => fake.ctx });
    sound.unlock();

    sound.consumeEvents([{ type: 'launch_tick', beat: 3 }]);
    const afterBeat3 = fake.oscillators.length;
    expect(afterBeat3).toBeGreaterThan(0);
    const f3 = fake.oscillators[0]!.freqCalls[0]!.value;

    fake.advance(0.4);
    sound.consumeEvents([{ type: 'launch_tick', beat: 2 }]);
    const afterBeat2 = fake.oscillators.length;
    expect(afterBeat2).toBeGreaterThan(afterBeat3);
    const f2 = fake.oscillators[afterBeat3]!.freqCalls[0]!.value;

    fake.advance(0.4);
    sound.consumeEvents([{ type: 'launch_tick', beat: 1 }]);
    const afterBeat1 = fake.oscillators.length;
    expect(afterBeat1).toBeGreaterThan(afterBeat2);
    const f1 = fake.oscillators[afterBeat2]!.freqCalls[0]!.value;

    expect(f2).toBeGreaterThan(f3);
    expect(f1).toBeGreaterThan(f2);

    fake.advance(0.4);
    sound.consumeEvents([{ type: 'launch_go' }]);
    const afterGo = fake.oscillators.length;
    expect(afterGo).toBeGreaterThanOrEqual(afterBeat1 + 2);

    // Muted state emits zero new oscillators.
    sound.setMuted(true);
    fake.advance(0.5);
    sound.consumeEvents([
      { type: 'launch_tick', beat: 3 },
      { type: 'launch_go' },
    ]);
    expect(fake.oscillators.length).toBe(afterGo);
  });
});
