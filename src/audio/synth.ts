import {
  HITSTOP_S,
  REWIND_DURATION_S,
  type RoundNumber,
  type SimulationEvent,
} from '../engine/types';

export const PENTATONIC_SEMITONES = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21] as const;
export const BASE_PENTATONIC_FREQ_HZ = 261.63;
export const MICRO_DETUNE_RANGE = 0.015;
export const MAX_VOICES_PER_SEC = 12;
export const REWIND_FREQ_START_HZ = 220;
export const REWIND_FREQ_END_HZ = 1320;
export const MASTER_GAIN_LEVEL = 0.45;
export const LOCK_ON_FREQ_START_HZ = 280;
export const LOCK_ON_FREQ_END_HZ = 1120;

const BASE_STEP_S = 0.25;
const DOUBLE_TIME_STEP_S = 0.125;
const BASS_PATTERN_HZ = [55, 55, 65.41, 73.42] as const;
const ARP_PATTERN_HZ = [220, 261.63, 329.63, 311.13] as const;

const NOISE_BUFFER_DURATION_S = 1.0;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/** Returns micro-detune multiplier within [1 - 0.015, 1 + 0.015] (±1.5%). */
export function computeDetuneRatio(detuneUnit: number): number {
  return 1 + clamp(detuneUnit, -1, 1) * MICRO_DETUNE_RANGE;
}

/**
 * Maps step count `n` to the locked pentatonic ladder:
 * `261.63 * 2^(PENTATONIC[n % 10] / 12)` with optional `±1.5%` micro-detune.
 */
export function computePentatonicFreq(n: number, detuneUnit = 0): number {
  const safeStep = Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
  const idx = safeStep % PENTATONIC_SEMITONES.length;
  const semitones = PENTATONIC_SEMITONES[idx] ?? 0;
  const baseHz = BASE_PENTATONIC_FREQ_HZ * 2 ** (semitones / 12);
  return baseHz * computeDetuneRatio(detuneUnit);
}

/** Exponential tape-rewind frequency sweep matching `220Hz -> 1320Hz` over 0.6s. */
export function computeRewindSweepFreq(progress01: number): number {
  const p = clamp(progress01, 0, 1);
  return REWIND_FREQ_START_HZ * (REWIND_FREQ_END_HZ / REWIND_FREQ_START_HZ) ** p;
}

/** Pure-math attack/decay envelope clamped safely to `[0, peakGain]`. */
export function computeEnvelopeGain(
  elapsedS: number,
  attackS: number,
  decayS: number,
  peakGain = 1,
): number {
  if (
    !Number.isFinite(elapsedS) ||
    !Number.isFinite(attackS) ||
    !Number.isFinite(decayS) ||
    !Number.isFinite(peakGain) ||
    peakGain <= 0
  ) {
    return 0;
  }
  const safeAttack = Math.max(0, attackS);
  const safeDecay = Math.max(0, decayS);
  const total = safeAttack + safeDecay;
  if (elapsedS < 0 || total <= 0 || elapsedS >= total) return 0;

  if (safeAttack > 0 && elapsedS < safeAttack) {
    return peakGain * (elapsedS / safeAttack);
  }
  if (safeDecay <= 0) return 0;
  const u = (elapsedS - safeAttack) / safeDecay;
  const remaining = Math.max(0, 1 - u);
  return peakGain * remaining * remaining;
}

/** Sliding 1-second window limiting concurrent SFX triggers (default 12/sec). */
export class VoiceLimiter {
  private readonly maxPerSec: number;
  private readonly timestamps: number[] = [];

  constructor(maxPerSec = MAX_VOICES_PER_SEC) {
    this.maxPerSec = Math.max(1, Math.floor(maxPerSec));
  }

  private prune(nowS: number): void {
    const safeNow = Number.isFinite(nowS) ? nowS : 0;
    if (this.timestamps.length > 0) {
      const last = this.timestamps[this.timestamps.length - 1];
      if (last !== undefined && safeNow < last) {
        this.timestamps.length = 0;
        return;
      }
    }
    const cutoff = safeNow - 1.0;
    let keepFrom = 0;
    while (keepFrom < this.timestamps.length) {
      const ts = this.timestamps[keepFrom];
      if (ts !== undefined && ts > cutoff) break;
      keepFrom += 1;
    }
    if (keepFrom > 0) {
      this.timestamps.splice(0, keepFrom);
    }
  }

  activeCount(nowS: number): number {
    this.prune(nowS);
    return this.timestamps.length;
  }

  tryAcquire(nowS: number): boolean {
    const safeNow = Number.isFinite(nowS) ? nowS : 0;
    this.prune(safeNow);
    if (this.timestamps.length >= this.maxPerSec) return false;
    this.timestamps.push(safeNow);
    return true;
  }

  reset(): void {
    this.timestamps.length = 0;
  }
}

export interface AudioParamLike {
  value: number;
  setValueAtTime(value: number, startTime: number): AudioParamLike;
  linearRampToValueAtTime(value: number, endTime: number): AudioParamLike;
  exponentialRampToValueAtTime(value: number, endTime: number): AudioParamLike;
  cancelScheduledValues?(cancelTime: number): AudioParamLike;
}

export interface AudioNodeLike {
  connect(destination: AudioNodeLike): AudioNodeLike;
  disconnect?(): void;
}

export interface GainNodeLike extends AudioNodeLike {
  readonly gain: AudioParamLike;
}

export interface OscillatorNodeLike extends AudioNodeLike {
  type: OscillatorType;
  readonly frequency: AudioParamLike;
  onended?: (() => void) | null;
  start(when?: number): void;
  stop(when?: number): void;
}

export interface BiquadFilterNodeLike extends AudioNodeLike {
  type: BiquadFilterType;
  readonly frequency: AudioParamLike;
  readonly Q: AudioParamLike;
}

export interface AudioBufferLike {
  readonly length: number;
  getChannelData(channel: number): Float32Array;
}

export interface AudioBufferSourceNodeLike extends AudioNodeLike {
  buffer: AudioBufferLike | null;
  loop: boolean;
  onended?: (() => void) | null;
  start(when?: number): void;
  stop(when?: number): void;
}

export interface DynamicsCompressorNodeLike extends AudioNodeLike {
  readonly threshold: AudioParamLike;
  readonly knee: AudioParamLike;
  readonly ratio: AudioParamLike;
  readonly attack: AudioParamLike;
  readonly release: AudioParamLike;
}

export interface AudioContextLike {
  readonly currentTime: number;
  readonly sampleRate: number;
  readonly state: AudioContextState;
  readonly destination: AudioNodeLike;
  resume(): Promise<void>;
  createGain(): GainNodeLike;
  createOscillator(): OscillatorNodeLike;
  createBiquadFilter(): BiquadFilterNodeLike;
  createBuffer(numberOfChannels: number, length: number, sampleRate: number): AudioBufferLike;
  createBufferSource(): AudioBufferSourceNodeLike;
  createDynamicsCompressor?(): DynamicsCompressorNodeLike;
}

export interface SoundEngineOptions {
  readonly createContext?: () => AudioContextLike | null;
  readonly maxVoicesPerSec?: number;
  readonly initialMuted?: boolean;
  readonly random?: () => number;
}

interface GlobalAudioHost {
  AudioContext?: new () => AudioContext;
  webkitAudioContext?: new () => AudioContext;
}

function defaultCreateAudioContext(): AudioContextLike | null {
  try {
    const host = globalThis as unknown as GlobalAudioHost;
    const Ctor = host.AudioContext ?? host.webkitAudioContext;
    if (typeof Ctor !== 'function') return null;
    return new Ctor() as unknown as AudioContextLike;
  } catch {
    return null;
  }
}

interface TrackedSource {
  stop(when: number): void;
  cleanup(): void;
}

export class SoundEngine {
  private readonly createContext: () => AudioContextLike | null;
  private readonly voiceLimiter: VoiceLimiter;
  private readonly random: () => number;
  private readonly activeSources = new Set<TrackedSource>();

  private ctx: AudioContextLike | null = null;
  private masterGain: GainNodeLike | null = null;
  private inputNode: AudioNodeLike | null = null;
  private noiseBuffer: AudioBufferLike | null = null;
  private muted: boolean;
  private detonationTickIndex = 0;
  private nextStepTimeS: number | null = null;
  private stepIndex = 0;
  private lockOnOsc: OscillatorNodeLike | null = null;
  private lockOnGain: GainNodeLike | null = null;
  private lockOnTracked: TrackedSource | null = null;

  constructor(options: SoundEngineOptions = {}) {
    this.createContext = options.createContext ?? defaultCreateAudioContext;
    this.voiceLimiter = new VoiceLimiter(options.maxVoicesPerSec ?? MAX_VOICES_PER_SEC);
    this.random = options.random ?? Math.random;
    this.muted = options.initialMuted ?? false;
  }

  /** Lazily create and resume AudioContext on the first user gesture. */
  unlock(): void {
    if (!this.ctx) {
      const created = this.createContext();
      if (!created) return;
      try {
        const masterGain = created.createGain();
        masterGain.gain.value = this.muted ? 0 : MASTER_GAIN_LEVEL;
        masterGain.connect(created.destination);

        let inputNode: AudioNodeLike = masterGain;
        if (typeof created.createDynamicsCompressor === 'function') {
          const limiter = created.createDynamicsCompressor();
          limiter.threshold.value = -10;
          limiter.knee.value = 6;
          limiter.ratio.value = 12;
          limiter.attack.value = 0.003;
          limiter.release.value = 0.12;
          limiter.connect(masterGain);
          inputNode = limiter;
        }

        const sampleRate = Math.max(8000, created.sampleRate || 44100);
        const frameCount = Math.floor(sampleRate * NOISE_BUFFER_DURATION_S);
        const buffer = created.createBuffer(1, frameCount, sampleRate);
        const channel = buffer.getChannelData(0);
        for (let i = 0; i < frameCount; i += 1) {
          channel[i] = this.random() * 2 - 1;
        }

        this.ctx = created;
        this.masterGain = masterGain;
        this.inputNode = inputNode;
        this.noiseBuffer = buffer;
      } catch {
        this.ctx = null;
        this.masterGain = null;
        this.inputNode = null;
        this.noiseBuffer = null;
        return;
      }
    }

    if (this.ctx.state === 'suspended') {
      try {
        void this.ctx.resume().catch(() => {
          // Swallow autoplay rejections cleanly in locked environments.
        });
      } catch {
        // Ignore synchronous resume failures in headless stubs.
      }
    }
  }

  isUnlocked(): boolean {
    return this.ctx !== null && this.inputNode !== null;
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) {
      this.stopLockOn(this.ctx?.currentTime ?? 0);
      this.nextStepTimeS = null;
    }
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const gainParam = this.masterGain.gain;
    if (typeof gainParam.cancelScheduledValues === 'function') {
      gainParam.cancelScheduledValues(now);
    }
    gainParam.setValueAtTime(muted ? 0 : MASTER_GAIN_LEVEL, now);
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  resetRunState(): void {
    this.detonationTickIndex = 0;
    this.nextStepTimeS = null;
    this.stepIndex = 0;
    this.voiceLimiter.reset();
    const now = this.ctx?.currentTime ?? 0;
    for (const source of Array.from(this.activeSources)) {
      source.stop(now);
      source.cleanup();
    }
    this.lockOnOsc = null;
    this.lockOnGain = null;
    this.lockOnTracked = null;
  }

  /**
   * Drives the escalating 4-round step-sequencer pulse and continuous lock-on
   * rising pitch-bend strictly during active, unmuted human play.
   */
  updateLoopState(state: {
    readonly round: RoundNumber;
    readonly active: boolean;
    readonly lockOnProgress: number;
  }): void {
    if (!this.ctx || !this.inputNode || this.muted || !state.active) {
      const now = this.ctx?.currentTime ?? 0;
      this.stopLockOn(now);
      if (this.nextStepTimeS !== null) {
        this.nextStepTimeS = null;
        this.stepIndex = 0;
        for (const source of Array.from(this.activeSources)) {
          source.stop(now);
          source.cleanup();
        }
      }
      return;
    }

    const now = this.ctx.currentTime;
    this.updateLockOn(state.lockOnProgress, now);

    const stepDur = state.round === 4 ? DOUBLE_TIME_STEP_S : BASE_STEP_S;
    if (this.nextStepTimeS === null || now >= this.nextStepTimeS + stepDur * 2) {
      this.nextStepTimeS = now;
    }
    if (now + 1e-6 >= this.nextStepTimeS) {
      this.playSequencerStep(state.round, this.stepIndex, now, stepDur);
      this.stepIndex += 1;
      this.nextStepTimeS = now + stepDur;
    }
  }

  consumeEvents(events: readonly SimulationEvent[]): void {
    if (!this.ctx || !this.inputNode || this.muted || events.length === 0) return;

    const now = this.ctx.currentTime;
    for (const event of events) {
      if (event.type === 'round_clear') {
        this.detonationTickIndex = 0;
      }
      if (!this.voiceLimiter.tryAcquire(now)) continue;

      switch (event.type) {
        case 'core_pickup':
          this.playCorePickup(now, event.combo);
          break;
        case 'shard_pickup':
          this.playShardPickup(now, event.combo);
          break;
        case 'graze':
          this.playGrazeChime(now, event.combo);
          break;
        case 'dash_start':
          this.playDashWhoosh(now);
          break;
        case 'phase_graze':
          this.playPhaseGrazeChime(now, event.combo);
          break;
        case 'close_call':
          this.playCloseCallRelief(now);
          break;
        case 'launch_tick':
          this.playLaunchTick(now, event.beat);
          break;
        case 'launch_go':
          this.playLaunchGo(now);
          break;
        case 'round_clear':
          this.playHitstopLatch(now);
          break;
        case 'rewind_start':
          this.playRewindSweep(now);
          break;
        case 'ghost_live':
          this.playGhostLivePulse(now);
          break;
        case 'player_caught':
          this.playPlayerCaught(now);
          break;
        case 'detonation_tick':
          this.playDetonationTick(now);
          break;
        case 'full_breach':
          this.playFullBreachChord(now);
          this.detonationTickIndex = 0;
          break;
      }
    }
  }

  private detuneUnit(): number {
    return this.random() * 2 - 1;
  }

  private spawnTone(
    type: OscillatorType,
    startFreqHz: number,
    endFreqHz: number,
    startTime: number,
    attackS: number,
    decayS: number,
    peakGain: number,
    destination: AudioNodeLike,
    onEnded?: () => void,
  ): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;

    const safeStartFreq = Math.max(20, startFreqHz);
    const safeEndFreq = Math.max(20, endFreqHz);
    const endTime = startTime + attackS + decayS;

    osc.frequency.setValueAtTime(safeStartFreq, startTime);
    if (Math.abs(safeEndFreq - safeStartFreq) > 0.1) {
      osc.frequency.exponentialRampToValueAtTime(safeEndFreq, endTime);
    }

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(Math.max(0.0002, peakGain), startTime + attackS);
    gain.gain.exponentialRampToValueAtTime(0.0001, endTime);

    osc.connect(gain);
    gain.connect(destination);

    let cleaned = false;
    let tracked: TrackedSource;
    const cleanup = (): void => {
      if (cleaned) return;
      cleaned = true;
      this.activeSources.delete(tracked);
      osc.disconnect?.();
      gain.disconnect?.();
      onEnded?.();
    };
    tracked = {
      stop: (when: number) => {
        try {
          osc.stop(when);
        } catch {
          // Ignore already-stopped or unstarted nodes.
        }
      },
      cleanup,
    };
    this.activeSources.add(tracked);
    osc.onended = cleanup;
    osc.start(startTime);
    osc.stop(endTime + 0.01);
  }

  private spawnNoise(
    filterType: BiquadFilterType,
    startCutoffHz: number,
    endCutoffHz: number,
    q: number,
    startTime: number,
    attackS: number,
    decayS: number,
    peakGain: number,
    onEnded?: () => void,
  ): void {
    if (!this.ctx || !this.inputNode || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.setValueAtTime(q, startTime);
    filter.frequency.setValueAtTime(Math.max(40, startCutoffHz), startTime);
    const endTime = startTime + attackS + decayS;
    if (Math.abs(endCutoffHz - startCutoffHz) > 1) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, endCutoffHz), endTime);
    }

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(Math.max(0.0002, peakGain), startTime + attackS);
    gain.gain.exponentialRampToValueAtTime(0.0001, endTime);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.inputNode);

    let cleaned = false;
    let tracked: TrackedSource;
    const cleanup = (): void => {
      if (cleaned) return;
      cleaned = true;
      this.activeSources.delete(tracked);
      src.disconnect?.();
      filter.disconnect?.();
      gain.disconnect?.();
      onEnded?.();
    };
    tracked = {
      stop: (when: number) => {
        try {
          src.stop(when);
        } catch {
          // Ignore already-stopped or unstarted nodes.
        }
      },
      cleanup,
    };
    this.activeSources.add(tracked);
    src.onended = cleanup;
    src.start(startTime);
    src.stop(endTime + 0.01);
  }

  /** Crisp dual-oscillator crystalline chord on Data Core pickup. */
  private playCorePickup(now: number, combo: number): void {
    if (!this.inputNode) return;
    const root = computePentatonicFreq(Math.max(2, combo + 1), this.detuneUnit());
    const fifth = root * 1.498;
    this.spawnTone('triangle', root, root * 1.005, now, 0.008, 0.28, 0.28, this.inputNode);
    this.spawnTone('sine', fifth, fifth, now + 0.025, 0.008, 0.26, 0.2, this.inputNode);
  }

  /** Ascending harmonic ping on +x1 Multiplier Risk Shard pickup. */
  private playShardPickup(now: number, combo: number): void {
    if (!this.inputNode) return;
    const base = computePentatonicFreq(Math.max(0, combo + 2), this.detuneUnit());
    this.spawnTone('sine', base, base * 1.122, now, 0.006, 0.16, 0.22, this.inputNode);
    this.spawnTone('triangle', base * 2, base * 2.245, now, 0.005, 0.12, 0.1, this.inputNode);
    this.spawnTone('sine', base * 1.5, base * 2.0, now + 0.025, 0.004, 0.14, 0.11, this.inputNode);
    this.spawnTone('triangle', 1174.66, 1567.98, now, 0.002, 0.09, 0.12, this.inputNode);
  }

  /** Crisp bandpass noise sweep + sub drop for Phase Dash. */
  private playDashWhoosh(now: number): void {
    if (!this.inputNode) return;
    this.spawnNoise('bandpass', 320, 2400, 1.5, now, 0.012, 0.125, 0.24);
    this.spawnTone('sine', 190, 82, now, 0.004, 0.11, 0.2, this.inputNode);
  }

  /** Shimmering dual-harmonic burst when dashing through a ghost cone. */
  private playPhaseGrazeChime(now: number, combo: number): void {
    if (!this.inputNode) return;
    const base = computePentatonicFreq(Math.max(1, combo + 1), this.detuneUnit());
    this.spawnTone('triangle', base, base * 1.25, now, 0.004, 0.16, 0.2, this.inputNode);
    this.spawnTone('sine', base * 1.5, base * 2.0, now + 0.015, 0.004, 0.15, 0.14, this.inputNode);
    this.spawnNoise('highpass', 3200, 6400, 2.0, now, 0.002, 0.06, 0.08);
  }

  /** Warm resolving triad relief chime when escaping a lethal lock-on grace window. */
  private playCloseCallRelief(now: number): void {
    if (!this.inputNode) return;
    this.spawnTone('triangle', 523.25, 523.25, now, 0.008, 0.28, 0.18, this.inputNode);
    this.spawnTone('sine', 659.25, 659.25, now + 0.03, 0.008, 0.26, 0.14, this.inputNode);
    this.spawnTone('sine', 783.99, 783.99, now + 0.06, 0.01, 0.28, 0.13, this.inputNode);
  }

  /** Subtle crisp metronome tick for Round 1 launch beats (3 -> 2 -> 1). */
  private playLaunchTick(now: number, beat: 3 | 2 | 1): void {
    if (!this.inputNode) return;
    const freq = beat === 3 ? 440 : beat === 2 ? 523.25 : 659.25;
    this.spawnTone('triangle', freq, freq * 0.99, now, 0.002, 0.065, 0.15, this.inputNode);
    this.spawnTone('sine', freq * 2, freq * 2, now, 0.002, 0.04, 0.06, this.inputNode);
  }

  /** Upbeat rising confirmation chord when Round 1 launches. */
  private playLaunchGo(now: number): void {
    if (!this.inputNode) return;
    this.spawnTone('triangle', 523.25, 523.25, now, 0.005, 0.18, 0.17, this.inputNode);
    this.spawnTone('sine', 659.25, 659.25, now + 0.025, 0.005, 0.17, 0.13, this.inputNode);
    this.spawnTone('triangle', 1046.5, 1046.5, now + 0.05, 0.006, 0.22, 0.14, this.inputNode);
  }

  /** Escalating 4-round rhythmic pulse: R1 sub -> R2 bass -> R3 arp -> R4 double-time percussion. */
  private playSequencerStep(round: RoundNumber, step: number, now: number, stepDur: number): void {
    if (!this.inputNode) return;
    const isMajorBeat = round === 4 ? step % 2 === 0 : true;

    // R1+: minimal sub-pulse.
    if (isMajorBeat) {
      this.spawnTone('sine', 55, 44, now, 0.006, 0.16, 0.1, this.inputNode);
    }

    // R2+: bassline groove.
    if (round >= 2 && isMajorBeat) {
      const bassStep = round === 4 ? Math.floor(step / 2) : step;
      const bassHz = BASS_PATTERN_HZ[bassStep % BASS_PATTERN_HZ.length]!;
      this.spawnTone('triangle', bassHz, bassHz * 0.99, now, 0.005, Math.min(0.18, BASE_STEP_S * 0.72), 0.085, this.inputNode);
    }

    // R3+: tense minor arpeggio.
    if (round >= 3 && isMajorBeat) {
      const arpStep = round === 4 ? Math.floor(step / 2) : step;
      const arpHz = ARP_PATTERN_HZ[arpStep % ARP_PATTERN_HZ.length]!;
      this.spawnTone('square', arpHz, arpHz * 1.005, now, 0.003, 0.09, 0.045, this.inputNode);
    }

    // R4: double-time percussion hits every 0.125s.
    if (round === 4) {
      if (step % 4 === 2) {
        this.spawnNoise('bandpass', 1800, 900, 1.4, now, 0.002, 0.06, 0.095);
      } else {
        this.spawnNoise('highpass', 6500, 8200, 1.2, now, 0.002, Math.min(0.035, stepDur * 0.35), 0.065);
      }
    }
  }

  private updateLockOn(lockOnProgress: number, now: number): void {
    const p = clamp(lockOnProgress, 0, 1);
    if (p <= 0 || !this.ctx || !this.inputNode) {
      this.stopLockOn(now);
      return;
    }

    const freq = LOCK_ON_FREQ_START_HZ * (LOCK_ON_FREQ_END_HZ / LOCK_ON_FREQ_START_HZ) ** p;
    const gainLevel = 0.035 + 0.105 * p;
    if (!this.lockOnOsc || !this.lockOnGain) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(gainLevel, now);
      osc.connect(gain);
      gain.connect(this.inputNode);

      let cleaned = false;
      const cleanup = (): void => {
        if (cleaned) return;
        cleaned = true;
        if (this.lockOnTracked) {
          this.activeSources.delete(this.lockOnTracked);
        }
        this.lockOnOsc = null;
        this.lockOnGain = null;
        this.lockOnTracked = null;
        osc.disconnect?.();
        gain.disconnect?.();
      };
      const tracked: TrackedSource = {
        stop: (when: number) => {
          try {
            osc.stop(when);
          } catch {
            // Ignore already-stopped nodes.
          }
        },
        cleanup,
      };
      this.lockOnOsc = osc;
      this.lockOnGain = gain;
      this.lockOnTracked = tracked;
      this.activeSources.add(tracked);
      osc.onended = cleanup;
      osc.start(now);
      return;
    }

    this.lockOnOsc.frequency.setValueAtTime(freq, now);
    this.lockOnGain.gain.setValueAtTime(gainLevel, now);
  }

  private stopLockOn(now: number): void {
    if (!this.lockOnTracked) return;
    const tracked = this.lockOnTracked;
    tracked.stop(now);
    tracked.cleanup();
  }

  /** Rising metallic spark chime whose pitch scales smoothly with active combo. */
  private playGrazeChime(now: number, combo: number): void {
    if (!this.inputNode) return;
    const step = Math.max(0, combo - 1);
    const fundamental = computePentatonicFreq(step, this.detuneUnit());
    this.spawnTone('triangle', fundamental, fundamental * 1.04, now, 0.004, 0.15, 0.22, this.inputNode);
    this.spawnTone('sine', fundamental * 2.756, fundamental * 2.8, now, 0.003, 0.11, 0.1, this.inputNode);
    this.spawnNoise('highpass', 2400, 5200, 1.8, now, 0.002, 0.055, 0.08);
  }

  /** Tight 45ms hit-stop impact latch right before the 0.6s tape-rewind sweep. */
  private playHitstopLatch(now: number): void {
    if (!this.inputNode) return;
    this.spawnTone('triangle', 190, 68, now, 0.003, HITSTOP_S, 0.3, this.inputNode);
    this.spawnTone('square', 784, 523.25, now, 0.002, HITSTOP_S, 0.08, this.inputNode);
  }

  /** Signature 0.6s tape-rewind sweep: bandpass sawtooth + white noise (220Hz -> 1320Hz). */
  private playRewindSweep(now: number): void {
    if (!this.ctx || !this.inputNode) return;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.setValueAtTime(2.6, now);
    filter.frequency.setValueAtTime(REWIND_FREQ_START_HZ, now);
    filter.frequency.exponentialRampToValueAtTime(REWIND_FREQ_END_HZ, now + REWIND_DURATION_S);
    filter.connect(this.inputNode);

    this.spawnTone(
      'sawtooth',
      REWIND_FREQ_START_HZ,
      REWIND_FREQ_END_HZ,
      now,
      0.025,
      REWIND_DURATION_S - 0.025,
      0.2,
      filter,
    );
    this.spawnNoise(
      'bandpass',
      REWIND_FREQ_START_HZ,
      REWIND_FREQ_END_HZ,
      1.6,
      now,
      0.03,
      REWIND_DURATION_S - 0.03,
      0.22,
      () => filter.disconnect?.(),
    );
  }

  /** Sharp laser lock-on pulse when ghosts finish 1.2s warm-up and go live. */
  private playGhostLivePulse(now: number): void {
    if (!this.ctx || !this.inputNode) return;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.setValueAtTime(4.0, now);
    filter.frequency.setValueAtTime(1400, now);
    filter.frequency.exponentialRampToValueAtTime(620, now + 0.12);
    filter.connect(this.inputNode);

    this.spawnTone('sawtooth', 1046.5, 440, now, 0.004, 0.06, 0.2, filter);
    this.spawnTone('square', 880, 920, now + 0.06, 0.003, 0.06, 0.14, filter, () => filter.disconnect?.());
  }

  /** Gritty descending synth burst on detection/timeout. */
  private playPlayerCaught(now: number): void {
    if (!this.ctx || !this.inputNode) return;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.setValueAtTime(3.2, now);
    filter.frequency.setValueAtTime(1500, now);
    filter.frequency.exponentialRampToValueAtTime(180, now + 0.38);
    filter.connect(this.inputNode);

    this.spawnTone('sawtooth', 260, 48, now, 0.008, 0.37, 0.26, filter, () => filter.disconnect?.());
    this.spawnTone('sawtooth', 274, 52, now, 0.008, 0.35, 0.18, filter);
    this.spawnNoise('lowpass', 1200, 160, 1.4, now, 0.005, 0.28, 0.24);
  }

  /** Rapid cascading arpeggio ticks synced to 3s Full-Breach detonation bonus ticks. */
  private playDetonationTick(now: number): void {
    if (!this.inputNode) return;
    const freq = computePentatonicFreq(this.detonationTickIndex, this.detuneUnit());
    this.detonationTickIndex += 1;
    this.spawnTone('triangle', freq, freq * 1.02, now, 0.003, 0.095, 0.22, this.inputNode);
  }

  /** Celebratory final crystalline chord on Full Breach completion. */
  private playFullBreachChord(now: number): void {
    if (!this.inputNode) return;
    const root = computePentatonicFreq(0, 0) * 2; // C5
    const third = root * 1.2599; // E5
    const fifth = root * 1.4983; // G5
    const octave = root * 2; // C6
    this.spawnTone('triangle', root, root, now, 0.015, 0.72, 0.24, this.inputNode);
    this.spawnTone('sine', third, third, now + 0.04, 0.015, 0.68, 0.18, this.inputNode);
    this.spawnTone('triangle', fifth, fifth, now + 0.08, 0.015, 0.64, 0.18, this.inputNode);
    this.spawnTone('sine', octave, octave, now + 0.12, 0.015, 0.6, 0.14, this.inputNode);
  }
}
