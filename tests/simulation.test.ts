import { describe, expect, it } from 'vitest';
import { computeAttractInput, MirrorBreachSimulation } from '../src/engine/simulation';
import {
  DETONATION_DURATION_S,
  FIXED_DT,
  GRAZE_COOLDOWN_S,
  HITSTOP_S,
  MAX_FRAME_DT,
  PLAYER_SPEED_PX_S,
  REWIND_DURATION_S,
  ROUND_DURATION_S,
  RUN_HARD_CAP_S,
  type EngineSnapshot,
  type SimulationEvent,
} from '../src/engine/types';
import { interpolatePos } from '../src/render/effects';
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

  it('keeps isAttract true through demo hitstop and rewind while human runs stay false', () => {
    const sim = new MirrorBreachSimulation('2026-12-25-00');
    sim.startAttractMode('2026-12-25-00');
    expect(sim.getSnapshot().isAttract).toBe(true);

    const { snap: cleared } = clearCurrentRound(sim);
    expect(cleared.phase).toBe('hitstop');
    expect(cleared.isAttract).toBe(true);

    let sawRewind = false;
    let snap = cleared;
    for (let i = 0; i < 120 && (snap.phase === 'hitstop' || snap.phase === 'rewinding'); i++) {
      snap = sim.stepFrame(FIXED_DT, { moveX: 0, moveY: 0 });
      expect(snap.isAttract).toBe(true);
      if (snap.phase === 'rewinding') sawRewind = true;
    }
    expect(sawRewind).toBe(true);
    expect(snap.phase).toBe('attract');
    expect(snap.isAttract).toBe(true);

    // Human start during rewind clears demo ownership and starts R1 cleanly
    sim.startAttractMode('2026-12-25-00');
    clearCurrentRound(sim);
    for (let i = 0; i < 20 && sim.getSnapshot().phase !== 'rewinding'; i++) {
      sim.stepFrame(FIXED_DT, { moveX: 0, moveY: 0 });
    }
    expect(sim.getSnapshot().phase).toBe('rewinding');
    expect(sim.getSnapshot().isAttract).toBe(true);

    sim.startRun('2026-12-25-00');
    const humanSnap = sim.getSnapshot();
    expect(humanSnap.phase).toBe('playing');
    expect(humanSnap.isAttract).toBe(false);
    expect(humanSnap.round).toBe(1);
    expect(humanSnap.ghostTracks).toHaveLength(0);
    expect(humanSnap.history).toHaveLength(0);
  });

  it('exposes engine renderAlpha for monotonic 144Hz/60Hz/120Hz motion and zeroes on reset', () => {
    const sim = new MirrorBreachSimulation('2026-12-18-01');
    const startX = sim.getSnapshot().playerPos.x;
    const positions144: number[] = [];
    for (let i = 0; i < 24; i++) {
      const snap = sim.stepFrame(1 / 144, { moveX: 1, moveY: 0 });
      positions144.push(interpolatePos(snap.prevPlayerPos, snap.playerPos, snap.renderAlpha).x);
    }
    for (let i = 1; i < positions144.length; i++) {
      expect(positions144[i]!).toBeGreaterThanOrEqual(positions144[i - 1]!);
    }
    // After initial startup tick (frame 2 onward), every 144Hz frame advances by 320/144 px
    const expectedStep144 = PLAYER_SPEED_PX_S / 144;
    for (let i = 2; i < positions144.length; i++) {
      expect(positions144[i]! - positions144[i - 1]!).toBeCloseTo(expectedStep144, 5);
    }
    expect(positions144[positions144.length - 1]!).toBeGreaterThan(startX);

    for (const hz of [60, 120]) {
      sim.startRun('2026-12-18-01');
      expect(sim.getSnapshot().renderAlpha).toBe(0);
      let prevX = sim.getSnapshot().playerPos.x;
      for (let i = 0; i < 12; i++) {
        const snap = sim.stepFrame(1 / hz, { moveX: 1, moveY: 0 });
        const interpX = interpolatePos(snap.prevPlayerPos, snap.playerPos, snap.renderAlpha).x;
        expect(interpX).toBeGreaterThanOrEqual(prevX);
        prevX = interpX;
      }
      expect(sim.getSnapshot().renderAlpha).toBeCloseTo(0, 8);
    }

    sim.startAttractMode('2026-12-18-01');
    expect(sim.getSnapshot().renderAlpha).toBe(0);
  });

  it('enforces a monotonic 60s wall-clock hard cap with 6-tick max step and fresh restart deadline', () => {
    let clockMs = 1000;
    const sim = new MirrorBreachSimulation('2026-12-18-01', () => clockMs);
    expect(RUN_HARD_CAP_S).toBe(60);

    // 10Hz with a 5s stall mid-run: no single frame advances more than 6 ticks (0.05s)
    let prevElapsed = 0;
    for (let i = 0; i < 6; i++) {
      clockMs += i === 3 ? 5000 : 100;
      const snap = sim.stepFrame(i === 3 ? 5.0 : 0.1, { moveX: -1, moveY: 0 });
      expect(snap.totalTimeElapsedS - prevElapsed).toBeLessThanOrEqual(MAX_FRAME_DT + 1e-9);
      prevElapsed = snap.totalTimeElapsedS;
    }

    // Advance clock to exact deadline (60s from start = 61000ms)
    clockMs = 61000;
    const cappedSnap = sim.stepFrame(1 / 60, { moveX: -1, moveY: 0 });
    expect(cappedSnap.phase).toBe('caught');
    expect(cappedSnap.totalTimeElapsedS - prevElapsed).toBe(0);

    // Restart grants a fresh 60s deadline from the current clock
    sim.startRun('2026-12-18-01');
    clockMs += 59900;
    expect(sim.stepFrame(1 / 60, { moveX: 0, moveY: 0 }).phase).toBe('playing');
    clockMs += 100;
    expect(sim.stepFrame(1 / 60, { moveX: 0, moveY: 0 }).phase).toBe('caught');
  });

  it('settles a late Round 4 full-breach bonus once at the 60s hard cap matching uninterrupted payout', () => {
    // Baseline uninterrupted payout
    const baseline = new MirrorBreachSimulation('2026-12-18-05');
    for (let round = 1; round <= 4; round++) {
      clearCurrentRound(baseline);
      advanceThroughRewind(baseline);
    }
    const detTicks = Math.ceil((DETONATION_DURATION_S + 0.1) / FIXED_DT);
    let baselineFinal = baseline.getSnapshot();
    for (let i = 0; i < detTicks; i++) {
      baselineFinal = baseline.stepFrame(FIXED_DT, { moveX: 0, moveY: 0 });
    }
    expect(baselineFinal.phase).toBe('summary');

    // Late R4 clear: reaches hitstop before 60s, then wall clock crosses 60s during hitstop
    let clockMs = 0;
    const capped = new MirrorBreachSimulation('2026-12-18-05', () => clockMs);
    for (let round = 1; round <= 3; round++) {
      clearCurrentRound(capped);
      advanceThroughRewind(capped);
      clockMs += 18000;
    }
    const { snap: r4Clear } = clearCurrentRound(capped);
    expect(r4Clear.phase).toBe('hitstop');
    clockMs = 60000;
    const summarySnap = capped.stepFrame(1 / 60, { moveX: 0, moveY: 0 });
    expect(summarySnap.phase).toBe('summary');
    expect(summarySnap.detonationProgress).toBe(1);
    expect(summarySnap.bankedScore).toBe(baselineFinal.bankedScore);
    expect(summarySnap.events.filter((e) => e.type === 'full_breach')).toHaveLength(1);

    // Subsequent frames past the deadline must not double-pay
    clockMs = 61000;
    const afterSnap = capped.stepFrame(1 / 60, { moveX: 0, moveY: 0 });
    expect(afterSnap.bankedScore).toBe(baselineFinal.bankedScore);
    expect(afterSnap.events).toHaveLength(0);
  });

  it('clears stale round banners when completing a round quickly so rewind banner is visible', () => {
    const sim = new MirrorBreachSimulation('2026-12-18-01');
    clearCurrentRound(sim);
    advanceThroughRewind(sim);
    const { snap: r2Clear } = clearCurrentRound(sim);
    expect(r2Clear.phase).toBe('hitstop');
    expect(r2Clear.bannerText).toBeNull();
  });

  it.each(Array.from({ length: 24 }, (_, h) => `2026-12-25-${String(h).padStart(2, '0')}`))(
    'recovers attract demo for %s to clear, rewind, and reach ghost_live within 30s',
    (seedKey) => {
      const sim = new MirrorBreachSimulation(seedKey);
      sim.startAttractMode(seedKey);
      let snap = sim.getSnapshot();
      let sawClear = false;
      let sawRewind = false;
      let sawGhostLive = false;

      let caughtCount = 0;
      let coreCount = 0;
      for (let frame = 0; frame < 1800; frame++) {
        snap = sim.stepFrame(1 / 60, computeAttractInput(snap));
        if (snap.phase === 'rewinding') sawRewind = true;
        for (const ev of snap.events) {
          if (ev.type === 'round_clear') sawClear = true;
          if (ev.type === 'ghost_live') sawGhostLive = true;
          if (ev.type === 'player_caught') caughtCount += 1;
          if (ev.type === 'core_pickup') coreCount += 1;
        }
        if (sawClear && sawRewind && sawGhostLive) break;
      }

      const diag = `seed=${seedKey} caught=${caughtCount} cores=${coreCount} coreCollected=${snap.coreCollected} pos=(${Math.round(snap.playerPos.x)},${Math.round(snap.playerPos.y)}) core=(${snap.arena.coreSpawn.x},${snap.arena.coreSpawn.y}) turretCenter=${snap.turret.sweepCenterDeg} t=${snap.totalTimeElapsedS.toFixed(2)} rem=${snap.roundTimeRemainingS.toFixed(2)} wps=${snap.demoWaypoints?.length ?? 0}`;
      expect(sawClear, diag).toBe(true);
      expect(sawRewind, diag).toBe(true);
      expect(sawGhostLive, diag).toBe(true);

      // Manual start opens the exact requested hourly vault with zero demo recovery state
      sim.startRun(seedKey);
      const human = sim.getSnapshot();
      expect(human.phase).toBe('playing');
      expect(human.isAttract).toBe(false);
      expect(human.seedKey).toBe(seedKey);
      expect(human.round).toBe(1);
      expect(human.demoWaypoints).toBeUndefined();
    },
  );
});
