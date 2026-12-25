import { describe, expect, it } from 'vitest';
import { computeAttractInput, MirrorBreachSimulation } from '../src/engine/simulation';
import {
  DETONATION_DURATION_S,
  FIXED_DT,
  GRAZE_COOLDOWN_S,
  HITSTOP_S,
  MAX_FRAME_DT,
  REWIND_DURATION_S,
  ROUND_DURATION_S,
  type EngineSnapshot,
  type SimulationEvent,
} from '../src/engine/types';
import { findWaypointInput } from './helpers/navigate';

function clearCurrentRound(sim: MirrorBreachSimulation): { snap: EngineSnapshot; events: SimulationEvent[] } {
  const events: SimulationEvent[] = [];
  let snap = sim.getSnapshot();
  for (let i = 0; i < 1800 && (snap.phase === 'playing' || snap.phase === 'attract'); i++) {
    const goal = snap.coreCollected ? snap.arena.exit : snap.arena.coreSpawn;
    snap = sim.stepFrame(FIXED_DT, findWaypointInput(snap, goal));
    events.push(...snap.events);
  }
  return { snap, events };
}

function advanceThroughRewind(sim: MirrorBreachSimulation): {
  snap: EngineSnapshot;
  sawHitstop: boolean;
  sawRewind: boolean;
  rewindSamples: number[];
} {
  let snap = sim.getSnapshot();
  let sawHitstop = snap.phase === 'hitstop';
  let sawRewind = snap.phase === 'rewinding';
  const rewindSamples: number[] = [];

  for (let i = 0; i < 120 && (snap.phase === 'hitstop' || snap.phase === 'rewinding'); i++) {
    snap = sim.stepFrame(FIXED_DT, { moveX: 0, moveY: 0 });
    if (snap.phase === 'hitstop') sawHitstop = true;
    if (snap.phase === 'rewinding') {
      sawRewind = true;
      rewindSamples.push(snap.rewindProgress);
    }
  }
  return { snap, sawHitstop, sawRewind, rewindSamples };
}

describe('headless 120Hz simulation and state machine', () => {
  it('clamps tab-backgrounded frame dt to MAX_FRAME_DT (0.05s = 6 ticks)', () => {
    const sim = new MirrorBreachSimulation('2026-12-18-01');
    const snap = sim.stepFrame(5.0, { moveX: 0, moveY: 0 });
    expect(snap.roundTimeRemainingS).toBeCloseTo(ROUND_DURATION_S - MAX_FRAME_DT, 4);
    expect(snap.totalTimeElapsedS).toBeCloseTo(MAX_FRAME_DT, 4);
  });

  it('expires a stationary round at the 1800th fixed tick without timer drift', () => {
    const sim = new MirrorBreachSimulation('2026-12-18-01');
    let snap = sim.getSnapshot();
    for (let frame = 0; frame < ROUND_DURATION_S / MAX_FRAME_DT; frame++) {
      snap = sim.stepFrame(MAX_FRAME_DT, { moveX: 0, moveY: 0 });
    }

    expect(snap.phase, `elapsed=${snap.totalTimeElapsedS}, remaining=${snap.roundTimeRemainingS}`).toBe('caught');
    expect(snap.roundTimeRemainingS).toBe(0);
    expect(snap.totalTimeElapsedS).toBeCloseTo(ROUND_DURATION_S, 10);
  });

  it('ignores negative and non-finite frame dt values', () => {
    const sim = new MirrorBreachSimulation('2026-12-18-01');
    for (const dt of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const snap = sim.stepFrame(dt, { moveX: 0, moveY: 0 });
      expect(snap.totalTimeElapsedS).toBe(0);
      expect(snap.roundTimeRemainingS).toBe(ROUND_DURATION_S);
    }
  });

  it('transitions ATTRACT -> PLAYING and computes clamped attract steering input', () => {
    const sim = new MirrorBreachSimulation('2026-12-18-01');
    sim.startAttractMode('2026-12-18-01');
    const attractSnap = sim.getSnapshot();
    expect(attractSnap.phase).toBe('attract');

    const aiInput = computeAttractInput(attractSnap);
    expect(Math.hypot(aiInput.moveX, aiInput.moveY)).toBeLessThanOrEqual(1.0001);
    expect(Math.hypot(aiInput.moveX, aiInput.moveY)).toBeGreaterThan(0.1);

    sim.startRun('2026-12-18-01');
    expect(sim.getSnapshot().phase).toBe('playing');
  });

  it('transitions Round 1 clear -> hitstop (45ms) -> rewind (0.6s) -> Round 2 playing with banked score', () => {
    const sim = new MirrorBreachSimulation('2026-12-18-01');
    const { snap: cleared, events } = clearCurrentRound(sim);

    expect(cleared.phase).toBe('hitstop');
    expect(cleared.bankedScore).toBeGreaterThan(0);
    expect(cleared.ghostTracks).toHaveLength(1);
    expect(events.some((e) => e.type === 'core_pickup')).toBe(true);
    expect(events.some((e) => e.type === 'round_clear')).toBe(true);

    const { snap: r2, sawHitstop, sawRewind, rewindSamples } = advanceThroughRewind(sim);
    expect(sawHitstop).toBe(true);
    expect(sawRewind).toBe(true);
    expect(rewindSamples[0]).toBeLessThan(0.2);
    expect(rewindSamples[rewindSamples.length - 1]).toBeGreaterThan(0.8);
    expect(Math.ceil((HITSTOP_S + REWIND_DURATION_S) / FIXED_DT)).toBeGreaterThan(70);

    expect(r2.round).toBe(2);
    expect(r2.phase).toBe('playing');
    expect(r2.bannerText).toBe('ROUND 2 — YOUR RUN 1 NOW HUNTS YOU');
    expect(r2.bankedScore).toBe(cleared.bankedScore);
    expect(r2.ghosts).toHaveLength(1);
    expect(r2.ghosts[0]!.isWarmingUp).toBe(true);
  });

  it('awards GRAZE +x1 with 0.45s per-source cooldown when skirting the outer turret fringe', () => {
    const sim = new MirrorBreachSimulation('2026-12-18-01');
    let snap = sim.getSnapshot();
    const grazeEvents: SimulationEvent[] = [];

    // Move near turret fringe at 25° offset from turret angle while staying outside lethal core
    for (let i = 0; i < 600; i++) {
      const t = snap.turret;
      const fringeRad = ((t.angleDeg + 25.5) * Math.PI) / 180;
      const target = {
        x: t.pos.x + Math.cos(fringeRad) * 260,
        y: t.pos.y + Math.sin(fringeRad) * 260,
      };
      const dx = target.x - snap.playerPos.x;
      const dy = target.y - snap.playerPos.y;
      const len = Math.hypot(dx, dy);
      const input = len > 2 ? { moveX: dx / len, moveY: dy / len } : { moveX: 0, moveY: 0 };
      snap = sim.stepFrame(FIXED_DT, input);
      grazeEvents.push(...snap.events.filter((e) => e.type === 'graze'));
      if (snap.phase !== 'playing') break;
    }

    expect(grazeEvents.length).toBeGreaterThanOrEqual(1);
    expect(snap.comboMult).toBeGreaterThanOrEqual(2);
    expect(snap.turret.grazeCooldownS).toBeLessThanOrEqual(GRAZE_COOLDOWN_S);
  });

  it('clears Rounds 1-4 for ×2 Full Breach Bonus, 3s detonation, and summary', () => {
    const sim = new MirrorBreachSimulation('2026-12-18-05');
    let sumRoundScores = 0;

    for (let round = 1; round <= 4; round++) {
      const { snap: cleared } = clearCurrentRound(sim);
      expect(cleared.phase).toBe('hitstop');
      const lastEntry = cleared.history[cleared.history.length - 1]!;
      sumRoundScores += lastEntry.bankedScore;
      const { snap: afterRewind } = advanceThroughRewind(sim);
      if (round < 4) {
        expect(afterRewind.phase).toBe('playing');
        expect(afterRewind.round).toBe(round + 1);
      } else {
        expect(afterRewind.phase).toBe('detonating');
        expect(afterRewind.bankedScore).toBe(sumRoundScores * 2);
      }
    }

    // Step through 3s detonation
    const detEvents: SimulationEvent[] = [];
    let snap = sim.getSnapshot();
    const detTicks = Math.ceil((DETONATION_DURATION_S + 0.1) / FIXED_DT);
    for (let i = 0; i < detTicks; i++) {
      snap = sim.stepFrame(FIXED_DT, { moveX: 0, moveY: 0 });
      detEvents.push(...snap.events);
    }
    expect(snap.phase).toBe('summary');
    expect(snap.detonationProgress).toBe(1);
    expect(detEvents.some((e) => e.type === 'detonation_tick')).toBe(true);
    expect(snap.bankedScore).toBeGreaterThanOrEqual(sumRoundScores * 2);
  });

  it('keeps prior banked score intact on timeout/caught and resets in <50ms via startRun', () => {
    const sim = new MirrorBreachSimulation('2026-12-18-01');
    const { snap: cleared } = clearCurrentRound(sim);
    const round1Score = cleared.bankedScore;
    expect(round1Score).toBeGreaterThan(0);
    advanceThroughRewind(sim);

    // Let Round 2 timer expire
    let snap = sim.getSnapshot();
    for (let i = 0; i < 400 && snap.phase === 'playing'; i++) {
      snap = sim.stepFrame(MAX_FRAME_DT, { moveX: 0, moveY: 0 });
    }
    expect(snap.phase).toBe('caught');
    expect(snap.bankedScore).toBe(round1Score);
    expect(snap.history).toHaveLength(2);
    expect(snap.history[1]!.cleared).toBe(false);

    const t0 = performance.now();
    sim.startRun('2026-12-18-01');
    const elapsedMs = performance.now() - t0;
    const resetSnap = sim.getSnapshot();
    expect(elapsedMs).toBeLessThan(50);
    expect(resetSnap.phase).toBe('playing');
    expect(resetSnap.round).toBe(1);
    expect(resetSnap.bankedScore).toBe(0);
    expect(resetSnap.comboMult).toBe(1);
    expect(resetSnap.ghostTracks).toHaveLength(0);
    expect(resetSnap.history).toHaveLength(0);
  });
});
