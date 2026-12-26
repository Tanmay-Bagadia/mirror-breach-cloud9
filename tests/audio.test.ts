import { describe, expect, it } from 'vitest';
import {
  BASE_PENTATONIC_FREQ_HZ,
  computeDetuneRatio,
  computeEnvelopeGain,
  computePentatonicFreq,
  computeRewindSweepFreq,
  MASTER_GAIN_LEVEL,
  MAX_VOICES_PER_SEC,
  PENTATONIC_SEMITONES,
  REWIND_FREQ_END_HZ,
  REWIND_FREQ_START_HZ,
  SoundEngine,
  VoiceLimiter,
  type AudioBufferLike,
  type AudioBufferSourceNodeLike,
  type AudioContextLike,
  type AudioNodeLike,
  type AudioParamLike,
  type BiquadFilterNodeLike,
  type DynamicsCompressorNodeLike,
  type GainNodeLike,
  type OscillatorNodeLike,
} from '../src/audio/synth';
import { REWIND_DURATION_S, type SimulationEvent } from '../src/engine/types';

function makeParam(initial = 0) {
  const calls: Array<{ method: string; value: number; time: number }> = [];
  const param: AudioParamLike = {
    value: initial,
    setValueAtTime(value: number, startTime: number) {
      this.value = value;
      calls.push({ method: 'setValueAtTime', value, time: startTime });
      return param;
    },
    linearRampToValueAtTime(value: number, endTime: number) {
      calls.push({ method: 'linearRampToValueAtTime', value, time: endTime });
      return param;
    },
    exponentialRampToValueAtTime(value: number, endTime: number) {
      calls.push({ method: 'exponentialRampToValueAtTime', value, time: endTime });
      return param;
    },
    cancelScheduledValues(cancelTime: number) {
      calls.push({ method: 'cancelScheduledValues', value: 0, time: cancelTime });
      return param;
    },
  };
  return { param, calls };
}

function makeFakeAudioContext() {
  const oscillators: Array<{
    type: OscillatorType;
    freqCalls: Array<{ method: string; value: number; time: number }>;
    startedAt: number | null;
    stoppedAt: number | null;
    disconnectCalls: number;
    onended: (() => void) | null;
  }> = [];
  const filters: Array<{
    type: BiquadFilterType;
    freqCalls: Array<{ method: string; value: number; time: number }>;
    disconnectCalls: number;
  }> = [];
  const noiseStarts: number[] = [];
  const noiseSources: Array<{
    startedAt: number | null;
    stoppedAt: number | null;
    disconnectCalls: number;
    onended: (() => void) | null;
  }> = [];
  const gainNodes: Array<{
    param: AudioParamLike;
    calls: Array<{ method: string; value: number; time: number }>;
    disconnectCalls: number;
  }> = [];
  let resumeCalls = 0;
  let limiterCreated = false;
  let currentTime = 1.0;

  const destination: AudioNodeLike = { connect: (d) => d };

  const ctx: AudioContextLike = {
    get currentTime() {
      return currentTime;
    },
    sampleRate: 44100,
    state: 'suspended',
    destination,
    resume() {
      resumeCalls += 1;
      return Promise.resolve();
    },
    createGain(): GainNodeLike {
      const g = makeParam(1);
      const record = { ...g, disconnectCalls: 0 };
      gainNodes.push(record);
      return {
        gain: g.param,
        connect: (d) => d,
        disconnect: () => {
          record.disconnectCalls += 1;
        },
      } as GainNodeLike;
    },
    createOscillator(): OscillatorNodeLike {
      const freq = makeParam(440);
      const record = {
        type: 'sine' as OscillatorType,
        freqCalls: freq.calls,
        startedAt: null as number | null,
        stoppedAt: null as number | null,
        disconnectCalls: 0,
        onended: null as (() => void) | null,
      };
      oscillators.push(record);
      return {
        get type() {
          return record.type;
        },
        set type(v: OscillatorType) {
          record.type = v;
        },
        get onended() {
          return record.onended;
        },
        set onended(v: (() => void) | null) {
          record.onended = v;
        },
        frequency: freq.param,
        connect: (d) => d,
        disconnect() {
          record.disconnectCalls += 1;
        },
        start(when = 0) {
          record.startedAt = when;
        },
        stop(when = 0) {
          record.stoppedAt = when;
        },
      } as OscillatorNodeLike;
    },
    createBiquadFilter(): BiquadFilterNodeLike {
      const freq = makeParam(1000);
      const q = makeParam(1);
      const record = { type: 'lowpass' as BiquadFilterType, freqCalls: freq.calls, disconnectCalls: 0 };
      filters.push(record);
      return {
        get type() {
          return record.type;
        },
        set type(v: BiquadFilterType) {
          record.type = v;
        },
        disconnect() {
          record.disconnectCalls += 1;
        },
        frequency: freq.param,
        Q: q.param,
        connect: (d) => d,
      } as BiquadFilterNodeLike;
    },
    createBuffer(_channels: number, length: number): AudioBufferLike {
      const data = new Float32Array(length);
      return {
        length,
        getChannelData: () => data,
      };
    },
    createBufferSource(): AudioBufferSourceNodeLike {
      const record = {
        startedAt: null as number | null,
        stoppedAt: null as number | null,
        disconnectCalls: 0,
        onended: null as (() => void) | null,
      };
      noiseSources.push(record);
      return {
        buffer: null,
        loop: false,
        get onended() {
          return record.onended;
        },
        set onended(v: (() => void) | null) {
          record.onended = v;
        },
        connect: (d) => d,
        disconnect() {
          record.disconnectCalls += 1;
        },
        start(when = 0) {
          record.startedAt = when;
          noiseStarts.push(when);
        },
        stop(when = 0) {
          record.stoppedAt = when;
        },
      } as AudioBufferSourceNodeLike;
    },
    createDynamicsCompressor(): DynamicsCompressorNodeLike {
      limiterCreated = true;
      return {
        threshold: makeParam(-24).param,
        knee: makeParam(30).param,
        ratio: makeParam(12).param,
        attack: makeParam(0.003).param,
        release: makeParam(0.25).param,
        connect: (d) => d,
      };
    },
  };

  return {
    ctx,
    oscillators,
    filters,
    noiseStarts,
    noiseSources,
    gainNodes,
    getResumeCalls: () => resumeCalls,
    wasLimiterCreated: () => limiterCreated,
    advanceTime: (dtS: number) => {
      currentTime += dtS;
    },
    finishScheduledSources: () => {
      for (const oscillator of oscillators) oscillator.onended?.();
      for (const source of noiseSources) source.onended?.();
    },
  };
}

describe('audio pitch & envelope math', () => {
  it('follows the locked pentatonic ladder across combo steps and wraps mod 10', () => {
    expect(computePentatonicFreq(0)).toBeCloseTo(BASE_PENTATONIC_FREQ_HZ, 5);
    for (let n = 0; n < 20; n += 1) {
      const expectedSemis = PENTATONIC_SEMITONES[n % 10] ?? 0;
      const expectedHz = BASE_PENTATONIC_FREQ_HZ * 2 ** (expectedSemis / 12);
      expect(computePentatonicFreq(n)).toBeCloseTo(expectedHz, 5);
    }
    expect(computePentatonicFreq(-3)).toBeCloseTo(BASE_PENTATONIC_FREQ_HZ, 5);
    expect(computePentatonicFreq(Number.NaN)).toBeCloseTo(BASE_PENTATONIC_FREQ_HZ, 5);
  });

  it('bounds micro-detune strictly to ±1.5%', () => {
    expect(computeDetuneRatio(-1)).toBeCloseTo(0.985, 6);
    expect(computeDetuneRatio(0)).toBeCloseTo(1.0, 6);
    expect(computeDetuneRatio(1)).toBeCloseTo(1.015, 6);
    expect(computeDetuneRatio(9)).toBeCloseTo(1.015, 6);
    expect(computeDetuneRatio(-9)).toBeCloseTo(0.985, 6);
  });

  it('computes exponential tape-rewind sweep from 220Hz to 1320Hz', () => {
    expect(computeRewindSweepFreq(-0.5)).toBeCloseTo(REWIND_FREQ_START_HZ, 5);
    expect(computeRewindSweepFreq(0)).toBeCloseTo(REWIND_FREQ_START_HZ, 5);
    expect(computeRewindSweepFreq(0.5)).toBeCloseTo(Math.sqrt(220 * 1320), 4);
    expect(computeRewindSweepFreq(1)).toBeCloseTo(REWIND_FREQ_END_HZ, 5);
    expect(computeRewindSweepFreq(2)).toBeCloseTo(REWIND_FREQ_END_HZ, 5);
  });

  it('computes safe attack/decay envelope gains', () => {
    expect(computeEnvelopeGain(-0.01, 0.05, 0.2, 0.8)).toBe(0);
    expect(computeEnvelopeGain(0.025, 0.05, 0.2, 0.8)).toBeCloseTo(0.4, 5);
    expect(computeEnvelopeGain(0.05, 0.05, 0.2, 0.8)).toBeCloseTo(0.8, 5);
    expect(computeEnvelopeGain(0.15, 0.05, 0.2, 0.8)).toBeCloseTo(0.2, 5);
    expect(computeEnvelopeGain(0.25, 0.05, 0.2, 0.8)).toBe(0);
    expect(computeEnvelopeGain(Number.NaN, 0.05, 0.2, 0.8)).toBe(0);
  });
});

describe('VoiceLimiter', () => {
  it('enforces a hard 12/sec sliding window cap and releases expired slots', () => {
    const limiter = new VoiceLimiter(MAX_VOICES_PER_SEC);
    for (let i = 0; i < MAX_VOICES_PER_SEC; i += 1) {
      expect(limiter.tryAcquire(10 + i * 0.01)).toBe(true);
    }
    expect(limiter.tryAcquire(10.5)).toBe(false);
    expect(limiter.activeCount(10.5)).toBe(MAX_VOICES_PER_SEC);

    // After 1.0s elapses past the first timestamp, one slot reopens.
    expect(limiter.tryAcquire(11.01)).toBe(true);
    limiter.reset();
    expect(limiter.activeCount(11.01)).toBe(0);
  });
});

describe('SoundEngine safety & event synthesis', () => {
  it('disconnects transient audio nodes when scheduled sources finish', () => {
    const fake = makeFakeAudioContext();
    const engine = new SoundEngine({ createContext: () => fake.ctx, random: () => 0.5 });
    engine.unlock();
    engine.consumeEvents([{ type: 'rewind_start', round: 1 }]);

    fake.finishScheduledSources();

    expect(fake.oscillators[0]?.disconnectCalls).toBe(1);
    expect(fake.noiseSources[0]?.disconnectCalls).toBe(1);
    expect(fake.gainNodes.slice(1).every((node) => node.disconnectCalls === 1)).toBe(true);
    expect(fake.filters.every((filter) => filter.disconnectCalls === 1)).toBe(true);
  });

  it('stops active and future scheduled sources on resetRunState, cleans up once, and preserves mute/context', () => {
    let contextCreates = 0;
    const fake = makeFakeAudioContext();
    const engine = new SoundEngine({
      createContext: () => {
        contextCreates += 1;
        return fake.ctx;
      },
      random: () => 0.5,
    });
    engine.unlock();
    engine.consumeEvents([
      { type: 'rewind_start', round: 1 },
      { type: 'full_breach', totalScore: 12000 },
    ]);

    const oldOscCount = fake.oscillators.length;
    const oldNoiseCount = fake.noiseSources.length;
    // Full breach chord schedules future oscillators up to +120ms ahead (1.0 -> 1.12).
    expect(fake.oscillators.some((osc) => (osc.startedAt ?? 0) > fake.ctx.currentTime)).toBe(true);

    fake.advanceTime(0.02);
    const resetAt = fake.ctx.currentTime;
    engine.resetRunState();

    for (const osc of fake.oscillators.slice(0, oldOscCount)) {
      expect(osc.stoppedAt).toBeCloseTo(resetAt, 6);
    }
    for (const noise of fake.noiseSources.slice(0, oldNoiseCount)) {
      expect(noise.stoppedAt).toBeCloseTo(resetAt, 6);
    }

    // Firing onended afterwards must not double-disconnect any node.
    fake.finishScheduledSources();
    expect(fake.oscillators.slice(0, oldOscCount).every((osc) => osc.disconnectCalls === 1)).toBe(true);
    expect(fake.noiseSources.slice(0, oldNoiseCount).every((n) => n.disconnectCalls === 1)).toBe(true);
    expect(fake.gainNodes.slice(1).every((g) => g.disconnectCalls === 1)).toBe(true);
    expect(fake.filters.every((f) => f.disconnectCalls === 1)).toBe(true);

    // Context is reused and fresh pickups remain audible when unmuted.
    expect(contextCreates).toBe(1);
    engine.consumeEvents([{ type: 'core_pickup', pos: { x: 200, y: 200 }, combo: 2 }]);
    expect(fake.oscillators.length).toBeGreaterThan(oldOscCount);

    // Reset preserves mute state.
    engine.setMuted(true);
    engine.resetRunState();
    expect(engine.isMuted()).toBe(true);
    const mutedCount = fake.oscillators.length;
    engine.consumeEvents([{ type: 'shard_pickup', pos: { x: 200, y: 200 }, combo: 2 }]);
    expect(fake.oscillators.length).toBe(mutedCount);
  });

  it('safely no-ops when AudioContext is unavailable in headless environments', () => {
    const engine = new SoundEngine({ createContext: () => null });
    expect(engine.isUnlocked()).toBe(false);
    expect(() => engine.unlock()).not.toThrow();
    expect(engine.isUnlocked()).toBe(false);

    const events: SimulationEvent[] = [
      { type: 'core_pickup', pos: { x: 100, y: 100 }, combo: 2 },
      { type: 'rewind_start', round: 1 },
      { type: 'full_breach', totalScore: 10000 },
    ];
    expect(() => engine.consumeEvents(events)).not.toThrow();
    expect(engine.toggleMute()).toBe(true);
    expect(engine.isMuted()).toBe(true);
  });

  it('lazily creates limiter + master gain on unlock and respects mute state', () => {
    const fake = makeFakeAudioContext();
    const engine = new SoundEngine({
      createContext: () => fake.ctx,
      random: () => 0.5,
    });

    expect(fake.wasLimiterCreated()).toBe(false);
    engine.consumeEvents([{ type: 'graze', sourceId: 't1', pos: { x: 0, y: 0 }, combo: 1 }]);
    expect(fake.oscillators.length).toBe(0);

    engine.unlock();
    expect(engine.isUnlocked()).toBe(true);
    expect(fake.wasLimiterCreated()).toBe(true);
    expect(fake.getResumeCalls()).toBe(1);

    const masterGain = fake.gainNodes[0];
    expect(masterGain?.param.value).toBeCloseTo(MASTER_GAIN_LEVEL, 5);

    engine.setMuted(true);
    expect(masterGain?.param.value).toBe(0);
    engine.consumeEvents([{ type: 'shard_pickup', pos: { x: 0, y: 0 }, combo: 1 }]);
    expect(fake.oscillators.length).toBe(0);

    engine.setMuted(false);
    expect(masterGain?.param.value).toBeCloseTo(MASTER_GAIN_LEVEL, 5);
  });

  it('scales graze chime pitch with combo and schedules 0.6s rewind sweep (220Hz -> 1320Hz)', () => {
    const fake = makeFakeAudioContext();
    const engine = new SoundEngine({
      createContext: () => fake.ctx,
      random: () => 0.5,
    });
    engine.unlock();

    engine.consumeEvents([{ type: 'graze', sourceId: 'g1', pos: { x: 0, y: 0 }, combo: 1 }]);
    const firstGrazeFreq = fake.oscillators[0]?.freqCalls[0]?.value ?? 0;

    engine.consumeEvents([{ type: 'graze', sourceId: 'g1', pos: { x: 0, y: 0 }, combo: 4 }]);
    const higherGrazeFreq = fake.oscillators[2]?.freqCalls[0]?.value ?? 0;
    expect(higherGrazeFreq).toBeGreaterThan(firstGrazeFreq);
    expect(firstGrazeFreq).toBeCloseTo(computePentatonicFreq(0), 4);
    expect(higherGrazeFreq).toBeCloseTo(computePentatonicFreq(3), 4);

    const oscCountBeforeRewind = fake.oscillators.length;
    const filterCountBeforeRewind = fake.filters.length;
    engine.consumeEvents([{ type: 'rewind_start', round: 1 }]);
    expect(fake.oscillators.length).toBe(oscCountBeforeRewind + 1);
    const rewindFilter = fake.filters[filterCountBeforeRewind];
    expect(rewindFilter?.type).toBe('bandpass');
    expect(rewindFilter?.freqCalls[0]?.value).toBeCloseTo(REWIND_FREQ_START_HZ, 4);
    expect(rewindFilter?.freqCalls[1]?.value).toBeCloseTo(REWIND_FREQ_END_HZ, 4);
    expect((rewindFilter?.freqCalls[1]?.time ?? 0) - (rewindFilter?.freqCalls[0]?.time ?? 0)).toBeCloseTo(
      REWIND_DURATION_S,
      5,
    );
    expect(fake.noiseStarts.length).toBeGreaterThan(0);
  });

  it('adds a crisp high reset chime to shard pickup', () => {
    const fake = makeFakeAudioContext();
    const engine = new SoundEngine({ createContext: () => fake.ctx, random: () => 0.5 });
    engine.unlock();

    engine.consumeEvents([{ type: 'shard_pickup', pos: { x: 200, y: 200 }, combo: 2, points: 600 }]);

    expect(fake.oscillators).toHaveLength(4);
    expect(fake.oscillators[3]?.freqCalls[0]?.value).toBeGreaterThan(1000);
  });

  it('caps rapid detonation ticks at 12 voices/sec and plays all palette events cleanly', () => {
    const fake = makeFakeAudioContext();
    const engine = new SoundEngine({
      createContext: () => fake.ctx,
      random: () => 0.5,
    });
    engine.unlock();

    const burst: SimulationEvent[] = Array.from({ length: 25 }, (_, i) => ({
      type: 'detonation_tick' as const,
      pointsAwarded: 100 + i,
      pos: { x: 640, y: 360 },
    }));
    engine.consumeEvents(burst);
    expect(fake.oscillators.length).toBe(MAX_VOICES_PER_SEC);

    fake.advanceTime(1.1);
    const countBefore = fake.oscillators.length;
    engine.consumeEvents([
      { type: 'core_pickup', pos: { x: 0, y: 0 }, combo: 2 },
      { type: 'shard_pickup', pos: { x: 0, y: 0 }, combo: 3 },
      { type: 'round_clear', round: 1, bankedPoints: 2000, secondsLeft: 5 },
      { type: 'ghost_live', round: 2 },
      { type: 'player_caught', round: 2, pos: { x: 0, y: 0 } },
      { type: 'full_breach', totalScore: 15000 },
    ]);
    expect(fake.oscillators.length).toBeGreaterThan(countBefore + 6);
  });

  it('gates 4-round escalating step-sequencer pulse strictly to active unmuted human play', () => {
    const fake = makeFakeAudioContext();
    const engine = new SoundEngine({ createContext: () => fake.ctx, random: () => 0.5 });
    engine.unlock();

    // Inactive (Attract Mode / Proof Card) must emit zero pulse oscillators or noise.
    engine.updateLoopState({ round: 1, active: false, lockOnProgress: 0 });
    fake.advanceTime(0.5);
    engine.updateLoopState({ round: 4, active: false, lockOnProgress: 0 });
    expect(fake.oscillators.length).toBe(0);
    expect(fake.noiseSources.length).toBe(0);

    // Muted active play emits zero pulse oscillators or noise.
    engine.setMuted(true);
    engine.updateLoopState({ round: 1, active: true, lockOnProgress: 0 });
    fake.advanceTime(0.3);
    engine.updateLoopState({ round: 1, active: true, lockOnProgress: 0 });
    expect(fake.oscillators.length).toBe(0);
    engine.setMuted(false);

    // R1: minimal sub-pulse only (low sine <= 80Hz).
    engine.updateLoopState({ round: 1, active: true, lockOnProgress: 0 });
    const r1Osc = fake.oscillators.length;
    expect(r1Osc).toBeGreaterThanOrEqual(1);
    expect(fake.oscillators[0]?.freqCalls[0]?.value ?? 999).toBeLessThanOrEqual(80);
    expect(fake.noiseSources.length).toBe(0);

    // R2: adds bassline layer.
    engine.resetRunState();
    fake.advanceTime(0.5);
    const r2Start = fake.oscillators.length;
    engine.updateLoopState({ round: 2, active: true, lockOnProgress: 0 });
    const r2Added = fake.oscillators.length - r2Start;
    expect(r2Added).toBeGreaterThan(r1Osc);

    // R3: adds tense arp layer.
    engine.resetRunState();
    fake.advanceTime(0.5);
    const r3Start = fake.oscillators.length;
    engine.updateLoopState({ round: 3, active: true, lockOnProgress: 0 });
    const r3Added = fake.oscillators.length - r3Start;
    expect(r3Added).toBeGreaterThan(r2Added);

    // R4: double-time percussion adds noise hits at 0.125s step cadence.
    engine.resetRunState();
    fake.advanceTime(0.5);
    const r4NoiseStart = fake.noiseSources.length;
    engine.updateLoopState({ round: 4, active: true, lockOnProgress: 0 });
    fake.advanceTime(0.13);
    engine.updateLoopState({ round: 4, active: true, lockOnProgress: 0 });
    expect(fake.noiseSources.length - r4NoiseStart).toBeGreaterThanOrEqual(2);

    // Transitioning to inactive (proof card) stops all active sequencer nodes.
    const activeOscs = fake.oscillators.slice();
    const stopAt = fake.ctx.currentTime;
    engine.updateLoopState({ round: 4, active: false, lockOnProgress: 0 });
    expect(activeOscs.every((osc) => osc.stoppedAt !== null && osc.stoppedAt <= stopAt + 1e-6)).toBe(true);
  });

  it('plays dash whoosh, lock-on rising pitch-bend, close call relief chime, and cancels all nodes on resetRunState', () => {
    const fake = makeFakeAudioContext();
    const engine = new SoundEngine({ createContext: () => fake.ctx, random: () => 0.5 });
    engine.unlock();

    // Dash whoosh & CLOSE CALL relief chime & PHASE GRAZE.
    const oscBefore = fake.oscillators.length;
    const noiseBefore = fake.noiseSources.length;
    engine.consumeEvents([
      { type: 'dash_start', pos: { x: 100, y: 100 }, dir: { x: 1, y: 0 } },
      { type: 'phase_graze', sourceId: 'ghost-1', pos: { x: 140, y: 100 }, points: 350, combo: 1 },
      { type: 'close_call', pos: { x: 160, y: 100 }, points: 500, combo: 1 },
    ]);
    expect(fake.oscillators.length).toBeGreaterThan(oscBefore + 3);
    expect(fake.noiseSources.length).toBeGreaterThan(noiseBefore);

    // Lock-on continuous pitch-bend rises with lockOnProgress and cleans up on resetRunState().
    const lockOscStart = fake.oscillators.length;
    engine.updateLoopState({ round: 1, active: true, lockOnProgress: 0.2 });
    expect(fake.oscillators.length).toBeGreaterThan(lockOscStart);
    const lockOsc = fake.oscillators[lockOscStart]!;
    const fLow = lockOsc.freqCalls[lockOsc.freqCalls.length - 1]?.value ?? 0;

    fake.advanceTime(0.05);
    engine.updateLoopState({ round: 1, active: true, lockOnProgress: 0.85 });
    const fHigh = lockOsc.freqCalls[lockOsc.freqCalls.length - 1]?.value ?? 0;
    expect(fHigh).toBeGreaterThan(fLow);

    fake.advanceTime(0.05);
    const resetTime = fake.ctx.currentTime;
    engine.resetRunState();
    expect(lockOsc.stoppedAt).toBeCloseTo(resetTime, 6);
    expect(lockOsc.disconnectCalls).toBe(1);
    fake.finishScheduledSources();
    expect(lockOsc.disconnectCalls).toBe(1);
  });
});
