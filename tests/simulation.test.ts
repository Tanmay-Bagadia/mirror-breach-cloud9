import { describe, expect, it } from 'vitest';
import { generateArena } from '../src/engine/arena';
import { samplePingPongFrame } from '../src/engine/ghost';
import { computeAttractInput, MirrorBreachSimulation } from '../src/engine/simulation';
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
  HITSTOP_S,
  LOCK_ON_DURATION_S,
  MAX_COMBO_MULT,
  MAX_FRAME_DT,
  PHASE_GRAZE_POINTS,
  PLAYER_SPEED_PX_S,
  PLAYER_VISUAL_RADIUS,
  REWIND_DURATION_S,
  ROUND_DURATION_S,
  RUN_HARD_CAP_S,
  SHARD_PICKUP_POINTS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  type EngineSnapshot,
  type SimulationEvent,
} from '../src/engine/types';
import { interpolatePos } from '../src/render/effects';
import { findWaypointInput } from './helpers/navigate';

function clearCurrentRound(sim: MirrorBreachSimulation): { snap: EngineSnapshot; events: SimulationEvent[] } {
  const events: SimulationEvent[] = [];
  let snap = sim.getSnapshot();
  for (let i = 0; i < 1800 && (snap.phase === 'playing' || snap.phase === 'attract'); i++) {
    if (snap.coreCollected) sim['turret'].pos = { x: -1000, y: -1000 };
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

function fringeRun() {
  const sim = new MirrorBreachSimulation('2026-12-18-01');
  const turret = sim['turret'];
  turret.pos = { x: 20, y: 140 };
  turret.sweepAmpDeg = 0;
  turret.sweepCenterDeg = 25;
  const step = (moveX = 0) => sim.stepFrame(FIXED_DT, { moveX, moveY: 0 });
  return { sim, turret, step };
}

function ghostDashRun(playerPos: { x: number; y: number }, ghostAngleDeg = 0) {
  const sim = new MirrorBreachSimulation('2026-12-18-01');
  sim['isAttract'] = true;
  sim['ghostTracks'] = [{ roundOrigin: 1, durationS: 15, frames: [[300, 300, ghostAngleDeg]] }];
  sim['setupRound'](2);
  sim['playerPos'] = playerPos;
  sim['prevPlayerPos'] = playerPos;
  sim['comboMult'] = 3;
  sim['turret'].pos = { x: -1000, y: -1000 };
  return sim;
}

function dashAcrossGhost(sim: MirrorBreachSimulation, moveX: number) {
  let snap = sim.getSnapshot();
  const events: SimulationEvent[] = [];
  for (let i = 0; i < 18; i++) {
    snap = sim.stepFrame(FIXED_DT, { moveX, moveY: 0, dash: i === 0 });
    events.push(...snap.events);
    if (snap.events.some((event) => event.type === 'shatter')) break;
    if (i > 0 && !snap.isDashing) break;
  }
  return { snap, events };
}

describe('Shatter Dash', () => {
  it('shatters a live ghost from behind, refunds Dash, awards points and disables its cone for 2.5s', () => {
    const sim = ghostDashRun({ x: 245, y: 300 });
    const { snap, events } = dashAcrossGhost(sim, 1);
    const shatter = events.find((event) => event.type === 'shatter');

    expect(shatter).toMatchObject({ type: 'shatter', sourceId: 'ghost-1', points: 1200, combo: 4 });
    expect(snap.bankedScore).toBe(1200);
    expect(snap.comboMult).toBe(4);
    expect(snap.dashCooldownRemainingS).toBe(0);
    expect(snap.ghosts[0]!.ghostDisabledRemainingS).toBeCloseTo(2.5);

    sim['dashRemainingS'] = 0;
    sim['playerPos'] = { x: 400, y: 300 };
    for (let i = 0; i < 299; i++) {
      const disabled = sim.stepFrame(FIXED_DT, { moveX: 0, moveY: 0 });
      expect(disabled.phase).toBe('playing');
      expect(disabled.lockOnProgress).toBe(0);
    }
    expect(sim.getSnapshot().ghosts[0]!.ghostDisabledRemainingS).toBeGreaterThan(0);
    const ghost = sim.getSnapshot().ghosts[0]!;
    const ghostRad = (ghost.angleDeg * Math.PI) / 180;
    sim['playerPos'] = { x: ghost.pos.x + Math.cos(ghostRad) * 100, y: ghost.pos.y + Math.sin(ghostRad) * 100 };
    const expired = sim.stepFrame(FIXED_DT, { moveX: 0, moveY: 0 });
    expect(expired.ghosts[0]!.ghostDisabledRemainingS).toBe(0);
    expect(expired.lockOnProgress).toBeGreaterThan(0);
  });

  it('does not shatter a head-on frontal dash and preserves normal phase graze', () => {
    const sim = ghostDashRun({ x: 355, y: 300 });
    const { snap, events } = dashAcrossGhost(sim, -1);

    expect(events.some((event) => event.type === 'shatter')).toBe(false);
    expect(events.some((event) => event.type === 'phase_graze')).toBe(true);
    expect(snap.comboMult).toBe(3);
    expect(snap.bankedScore).toBe(1050);
    expect(snap.ghosts[0]!.shatteredThisRound).toBe(false);
  });

  it('never shatters the same ghost twice in one round after its cone recovers', () => {
    const sim = ghostDashRun({ x: 245, y: 300 });
    const first = dashAcrossGhost(sim, 1);
    expect(first.events.filter((event) => event.type === 'shatter')).toHaveLength(1);

    sim['dashRemainingS'] = 0;
    sim['playerPos'] = { x: 245, y: 300 };
    for (let i = 0; i < 300; i++) sim.stepFrame(FIXED_DT, { moveX: 0, moveY: 0 });
    expect(sim.getSnapshot().ghosts[0]!.ghostDisabledRemainingS).toBe(0);

    const second = dashAcrossGhost(sim, 1);
    expect(second.events.filter((event) => event.type === 'shatter')).toHaveLength(0);
    expect(second.snap.ghosts[0]!.shatteredThisRound).toBe(true);
  });
});

describe('combo activity', () => {
  it('stays at x1 for an entire motionless 15s round in the fringe', () => {
    const { sim, step } = fringeRun();
    for (let tick = 0; tick < ROUND_DURATION_S / FIXED_DT; tick++) {
      expect(step().comboMult).toBe(1);
    }
    expect(sim.getSnapshot().history[0]).toMatchObject({ cleared: false, grazes: 0 });
  });

  it('requires actual speed above 40px/s, not movement input against a wall', () => {
    const { sim, turret, step } = fringeRun();
    sim['playerPos'] = { x: 20, y: 140 };
    turret.pos = { x: 110, y: 140 };
    turret.sweepCenterDeg = 155;
    expect(step(-1).comboMult).toBe(1);
    expect(step(40 / PLAYER_SPEED_PX_S).comboMult).toBe(1);
    expect(step(41 / PLAYER_SPEED_PX_S).comboMult).toBe(2);
  });

  it('requires a fringe exit and movement to re-graze even after cooldown', () => {
    const { turret, step } = fringeRun();
    expect(step(1).comboMult).toBe(2);
    for (let i = 0; i < 60; i++) expect(step(i % 2 ? 1 : -1).comboMult).toBe(2);
    turret.sweepCenterDeg = 90;
    step();
    turret.sweepCenterDeg = 25;
    expect(step().comboMult).toBe(2);
    expect(step(1).comboMult).toBe(3);
  });

  it('decays every 3.2 active seconds, preserving the remaining interval through rewind', () => {
    const { sim, step } = fringeRun();
    sim['collectibles'][1]!.pos = sim.getSnapshot().playerPos;
    expect(step(1).comboMult).toBe(3);
    for (let i = 0; i < 239; i++) step();
    sim['coreCollected'] = true;
    sim['playerPos'] = sim.getSnapshot().arena.exit;
    expect(step().phase).toBe('hitstop');
    expect(advanceThroughRewind(sim).snap.comboMult).toBe(3);
    sim['activeGhosts'] = [];
    for (let i = 0; i < 143; i++) expect(step().comboMult).toBe(3);
    expect(step().comboMult).toBe(2);
    for (let i = 0; i < 383; i++) expect(step().comboMult).toBe(2);
    expect(step().comboMult).toBe(1);
  });

  it.each(['core', 'shard', 'graze', 'phase_graze', 'shatter'] as const)('refreshes decay on %s at x8', (action) => {
    const { sim, step } = fringeRun();
    sim['comboMult'] = MAX_COMBO_MULT;
    for (let i = 0; i < 300; i++) step();
    if (action === 'shatter' || action === 'phase_graze') {
      sim['emitComboEvent']({ type: action, sourceId: 'ghost-1', pos: sim.getSnapshot().playerPos, points: 0, combo: 8 });
    } else {
      if (action !== 'graze') sim['collectibles'].find((c) => c.kind === action)!.pos = sim.getSnapshot().playerPos;
      expect(step(action === 'graze' ? 1 : 0).events.length).toBeGreaterThan(0);
    }
    if (action === 'core') sim['turret'].pos = { x: -1000, y: -1000 };
    for (let i = 0; i < 383; i++) expect(step().comboMult).toBe(8);
    expect(step().comboMult).toBe(7);
  });
});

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

  it('opens attract in R2 with a live deterministic GHOST 01 replay and an unclaimed core', () => {
    const key = '2026-12-25-00';
    const sim = new MirrorBreachSimulation(key);
    sim.startAttractMode();
    const first = sim.getSnapshot();
    expect(first).toMatchObject({ phase: 'attract', isAttract: true, round: 2, coreCollected: false });
    expect(first.arena).toEqual(generateArena(key, 2));
    expect(first.collectibles.find((c) => c.kind === 'core')).toMatchObject({
      collected: false, pos: first.arena.coreSpawn,
    });
    expect(first.ghostTracks).toHaveLength(1);
    const track = first.ghostTracks[0]!;
    expect(track.roundOrigin).toBe(1);
    expect(track.durationS).toBeGreaterThan(0);
    expect(first.ghosts).toHaveLength(1);
    const ghost = first.ghosts[0]!;
    expect(ghost).toMatchObject({ id: 'ghost-1', roundOrigin: 1, isWarmingUp: false, warmupRemainingS: 0 });
    expect(ghost.conePolygon.length).toBeGreaterThan(2);
    expect(ghost.pos).not.toEqual(first.playerPos);

    const next = sim.stepFrame(MAX_FRAME_DT, computeAttractInput(first));
    expect(next.ghosts[0]).toMatchObject({
      isWarmingUp: false, warmupRemainingS: 0, pos: samplePingPongFrame(track, MAX_FRAME_DT).pos,
    });
    expect(next.ghosts[0]!.pos).not.toEqual(ghost.pos);
    const { coreSpawn } = first.arena;
    const coreDistance = (s: EngineSnapshot) => Math.hypot(s.playerPos.x - coreSpawn.x, s.playerPos.y - coreSpawn.y);
    expect(coreDistance(next)).toBeLessThan(coreDistance(first));
    sim.startAttractMode(key);
    expect(sim.getSnapshot()).toEqual(first);
    sim.startRun();
    expect(sim.getSnapshot()).toEqual(new MirrorBreachSimulation(key).getSnapshot());
  });

  it('restores a live R2 demo after timeout, then picks up the visible core and exits', () => {
    const sim = new MirrorBreachSimulation('2026-12-25-00');
    sim.startAttractMode();
    for (let i = 0; i < ROUND_DURATION_S / MAX_FRAME_DT; i++) {
      sim.stepFrame(MAX_FRAME_DT, { moveX: 0, moveY: 0 });
    }
    let snap = sim.getSnapshot();
    expect(snap).toMatchObject({ round: 2, phase: 'attract', totalTimeElapsedS: 0, coreCollected: false });
    expect(snap.ghosts).toMatchObject([{ roundOrigin: 1, isWarmingUp: false }]);
    const core = snap.arena.coreSpawn;
    const events: SimulationEvent[] = [];
    for (let i = 0; i < ROUND_DURATION_S * 60 && snap.phase === 'attract'; i++) {
      snap = sim.stepFrame(1 / 60, computeAttractInput(snap));
      events.push(...snap.events);
    }
    expect(events).toContainEqual(expect.objectContaining({ type: 'core_pickup', pos: core }));
    expect(events).toContainEqual(expect.objectContaining({ type: 'round_clear', round: 2 }));
    expect(snap.phase).toBe('hitstop');
    expect(snap.rewindPath).toEqual(snap.ghostTracks[1]!.frames);
  });

  it('clears R2–R4 without stalls, clipping or death loops across 24 hourly demos', { timeout: 60000 }, () => {
    const failures: string[] = [];
    for (let hour = 0; hour < 24; hour++) {
      const seed = `2026-12-26-${String(hour).padStart(2, '0')}`;
      const sim = new MirrorBreachSimulation(seed);
      sim.startAttractMode();
      let snap = sim.getSnapshot();
      let still = 0;
      let clears: number[] = [];
      let cycles = 0;
      for (let tick = 0; tick < 60 / FIXED_DT; tick++) {
        const prev = snap;
        snap = sim.stepFrame(FIXED_DT, computeAttractInput(prev));
        for (const e of snap.events) if (e.type === 'round_clear') clears.push(e.round);
        if (snap.totalTimeElapsedS < prev.totalTimeElapsedS) {
          if (clears.join() === '2,3,4') cycles++;
          else failures.push(`${seed} R${prev.round} reset at ${prev.roundTimeRemainingS.toFixed(2)}s`);
          clears = [];
        }
        const { x, y } = snap.playerPos;
        const r = PLAYER_VISUAL_RADIUS - 1e-6;
        const clipped = x < r || y < r || x > WORLD_WIDTH - r || y > WORLD_HEIGHT - r ||
          snap.arena.pillars.some(p => Math.hypot(Math.max(p.x - x, 0, x - p.x - p.w),
            Math.max(p.y - y, 0, y - p.y - p.h)) < r);
        still = snap.phase === 'attract' && Math.hypot(x - prev.playerPos.x, y - prev.playerPos.y) < 0.05
          ? still + 1 : 0;
        if (clipped || still * FIXED_DT >= 1) {
          failures.push(`${seed} R${snap.round} ${clipped ? 'clipped' : 'stalled'}`);
          break;
        }
      }
      if (!cycles) failures.push(`${seed} never completed R2–R4`);
    }
    expect(failures).toEqual([]);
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

  it('allows four 14.9s clears plus transitions without hitting the active time cap', () => {
    let ticks = 0;
    const sim = new MirrorBreachSimulation('2026-12-18-05', () => ticks * FIXED_DT * 1000);
    const step = () => {
      ticks++;
      return sim.stepFrame(FIXED_DT, { moveX: 0, moveY: 0 });
    };
    let snap = sim.getSnapshot();
    for (let round = 1; round <= 4; round++) {
      sim['activeGhosts'] = [];
      sim['turret'].pos = { x: -1000, y: -1000 };
      for (let i = 1; i < 14.9 / FIXED_DT; i++) step();
      sim['coreCollected'] = true;
      sim['playerPos'] = snap.arena.exit;
      snap = step();
      while (snap.phase === 'hitstop' || snap.phase === 'rewinding' || snap.phase === 'detonating') {
        snap = step();
      }
    }
    expect(snap.phase, snap.bannerText ?? '').toBe('summary');
    expect(snap.totalTimeElapsedS).toBeCloseTo(59.6);
    expect(snap.history.filter((entry) => entry.cleared)).toHaveLength(4);
  });

  it('excludes zero-time frames from active play', () => {
    let clockMs = 0;
    const sim = new MirrorBreachSimulation('2026-12-18-05', () => clockMs);
    clockMs = 60000;
    sim.stepFrame(0, { moveX: 0, moveY: 0 });
    expect(sim.stepFrame(FIXED_DT, { moveX: 0, moveY: 0 }).phase).toBe('playing');
  });

  it('plays the entire late Round 4 finale once, matching uninterrupted payout', () => {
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
    expect(capped.stepFrame(1 / 60, { moveX: 0, moveY: 0 }).phase).toBe('hitstop');
    let summarySnap = advanceThroughRewind(capped).snap;
    expect(summarySnap.phase).toBe('detonating');
    const events = [...summarySnap.events];
    for (let i = 0; i < detTicks; i++) {
      clockMs += FIXED_DT * 1000;
      summarySnap = capped.stepFrame(FIXED_DT, { moveX: 0, moveY: 0 });
      events.push(...summarySnap.events);
    }
    expect(summarySnap.phase).toBe('summary');
    expect(summarySnap.detonationProgress).toBe(1);
    expect(summarySnap.bankedScore).toBe(baselineFinal.bankedScore);
    expect(events.filter((e) => e.type === 'full_breach')).toHaveLength(1);

    // Subsequent frames past the deadline must not double-pay
    clockMs += 1000;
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

  it.each([
    ...Array.from({ length: 24 }, (_, h) => `2026-12-25-${String(h).padStart(2, '0')}`),
    '2026-12-09-00',
    '2026-12-14-05',
  ])(
    'recovers attract demo for %s to clear, rewind, and reach ghost_live within 30s',
    (seedKey) => {
      const sim = new MirrorBreachSimulation(seedKey);
      sim.startAttractMode(seedKey);
      let snap = sim.getSnapshot();
      expect(snap.round).toBe(2);
      const track = snap.ghostTracks[0]!;
      for (const [x, y] of track.frames) {
        for (const r of snap.arena.pillars) {
          const dx = Math.max(r.x - x, 0, x - r.x - r.w);
          const dy = Math.max(r.y - y, 0, y - r.y - r.h);
          if (Math.hypot(dx, dy) < PLAYER_VISUAL_RADIUS) throw new Error(`ghost clips pillar at ${x},${y}`);
        }
      }
      let sawClear = false;
      let sawRewind = false;
      let sawGhostLive = false;

      let caughtCount = 0;
      let coreCount = 0;
      for (let frame = 0; frame < 1800; frame++) {
        snap = sim.stepFrame(1 / 60, computeAttractInput(snap));
        if (snap.phase === 'rewinding') sawRewind = true;
        for (const ev of snap.events) {
          if (ev.type === 'round_clear' && ev.round === 2) sawClear = true;
          if (ev.type === 'ghost_live') sawGhostLive = true;
          if (ev.type === 'player_caught') caughtCount += 1;
          if (ev.type === 'core_pickup') coreCount += 1;
        }
        if (sawClear && sawRewind && sawGhostLive) break;
      }

      const diag = `seed=${seedKey} caught=${caughtCount} cores=${coreCount} coreCollected=${snap.coreCollected} pos=(${Math.round(snap.playerPos.x)},${Math.round(snap.playerPos.y)}) core=(${snap.arena.coreSpawn.x},${snap.arena.coreSpawn.y}) turretCenter=${snap.turret.sweepCenterDeg} t=${snap.totalTimeElapsedS.toFixed(2)} rem=${snap.roundTimeRemainingS.toFixed(2)} wps=${snap.demoWaypoints?.length ?? 0}`;
      expect(coreCount, diag).toBeGreaterThan(0);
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

function moveIntoLethalTurretConeEdge(sim: MirrorBreachSimulation, radiusPx = 344): EngineSnapshot {
  let snap = sim.getSnapshot();
  for (let i = 0; i < 900 && snap.phase === 'playing'; i++) {
    const rad = (snap.turret.angleDeg * Math.PI) / 180;
    const target = {
      x: snap.turret.pos.x + Math.cos(rad) * radiusPx,
      y: snap.turret.pos.y + Math.sin(rad) * radiusPx,
    };
    const next = sim.stepFrame(FIXED_DT, findWaypointInput(snap, target, false));
    snap = next;
    if (snap.lockOnProgress > 0) return snap;
  }
  return snap;
}

function escapeRadiallyOut(sim: MirrorBreachSimulation): { snap: EngineSnapshot; closeCalls: number } {
  let snap = sim.getSnapshot();
  let closeCalls = 0;
  for (let i = 0; i < 12 && snap.phase === 'playing'; i++) {
    const dx = snap.playerPos.x - snap.turret.pos.x;
    const dy = snap.playerPos.y - snap.turret.pos.y;
    const len = Math.max(1, Math.hypot(dx, dy));
    snap = sim.stepFrame(FIXED_DT, { moveX: dx / len, moveY: dy / len });
    closeCalls += snap.events.filter((e) => e.type === 'close_call').length;
    if (snap.lockOnProgress === 0) break;
  }
  return { snap, closeCalls };
}

describe('phase dash, lock-on grace window, close call, and risk shards', () => {
  it('resets dash cooldown and combo decay on shard pickup while preserving shard scoring', () => {
    const sim = new MirrorBreachSimulation('2026-12-18-01');
    sim['activeGhosts'] = [];
    sim['turret'].pos = { x: -1000, y: -1000 };
    sim['playerPos'] = sim.getSnapshot().arena.spawn;
    sim['collectibles'][1]!.pos = sim['playerPos'];
    sim['comboMult'] = 3;
    sim['dashCooldownRemainingS'] = 1;
    sim['nextComboDecayS'] = sim['totalTimeElapsedS'] + 0.1;

    const snap = sim.stepFrame(FIXED_DT, { moveX: 0, moveY: 0 });
    const shardEvent = snap.events.find((event) => event.type === 'shard_pickup');

    expect(snap.dashCooldownRemainingS).toBe(0);
    expect(sim['nextComboDecayS']).toBeCloseTo(snap.totalTimeElapsedS + COMBO_DECAY_S);
    expect(snap.bankedScore).toBe(SHARD_PICKUP_POINTS * 3);
    expect(snap.comboMult).toBe(4);
    expect(shardEvent).toMatchObject({ type: 'shard_pickup', pos: snap.playerPos, points: SHARD_PICKUP_POINTS * 3 });
  });

  it('dashes for ~120ms at 2.4x speed, enforces 2.5s cooldown, and exposes snapshot progress', () => {
    const sim = new MirrorBreachSimulation('2026-12-18-01');
    const start = sim.getSnapshot();
    expect(start.isDashing).toBe(false);
    expect(start.dashCooldownProgress).toBe(1);
    expect(start.dashCooldownRemainingS).toBe(0);

    const startX = start.playerPos.x;
    const firstTick = sim.stepFrame(FIXED_DT, { moveX: 1, moveY: 0, dash: true });
    expect(firstTick.isDashing).toBe(true);
    expect(firstTick.dashCooldownRemainingS).toBeGreaterThan(2.4);
    expect(firstTick.dashCooldownProgress).toBeLessThan(0.05);
    expect(firstTick.events.some((e) => e.type === 'dash_start')).toBe(true);
    expect(firstTick.playerPos.x - startX).toBeCloseTo(PLAYER_SPEED_PX_S * DASH_SPEED_MULT * FIXED_DT, 4);

    // Step across dash window and verify dash ends cleanly around 120ms.
    let dashTicks = 1;
    let snap = firstTick;
    for (let i = 0; i < 30; i++) {
      snap = sim.stepFrame(FIXED_DT, { moveX: 1, moveY: 0, dash: true });
      if (snap.isDashing) dashTicks += 1;
    }
    const dashTimeS = dashTicks * FIXED_DT;
    expect(dashTimeS).toBeGreaterThanOrEqual(DASH_DURATION_S - FIXED_DT);
    expect(dashTimeS).toBeLessThanOrEqual(DASH_DURATION_S + FIXED_DT);
    expect(snap.isDashing).toBe(false);
    expect(snap.dashCooldownProgress).toBeGreaterThan(0);
    expect(snap.dashCooldownProgress).toBeLessThan(0.2);

    // Re-triggering while on cooldown must not start a second dash.
    const blocked = sim.stepFrame(FIXED_DT, { moveX: 0, moveY: 1, dash: true });
    expect(blocked.isDashing).toBe(false);

    // After full 2.5s cooldown elapses, dash is ready again.
    const remainingTicks = Math.ceil(DASH_COOLDOWN_S / FIXED_DT);
    for (let i = 0; i < remainingTicks; i++) {
      snap = sim.stepFrame(FIXED_DT, { moveX: 0, moveY: 0 });
    }
    expect(snap.dashCooldownRemainingS).toBe(0);
    expect(snap.dashCooldownProgress).toBe(1);
    const secondDash = sim.stepFrame(FIXED_DT, { moveX: -1, moveY: 0, dash: true });
    expect(secondDash.isDashing).toBe(true);
  });

  it('replays recorded dash velocity and dash state on Round 2 ghost', () => {
    const sim = new MirrorBreachSimulation('2026-12-18-01');
    // Dash straight right at the very start of Round 1.
    let snap = sim.stepFrame(FIXED_DT, { moveX: 1, moveY: 0, dash: true });
    for (let i = 0; i < 12; i++) {
      snap = sim.stepFrame(FIXED_DT, { moveX: 1, moveY: 0 });
    }
    clearCurrentRound(sim);
    advanceThroughRewind(sim);

    const r2 = sim.getSnapshot();
    expect(r2.round).toBe(2);
    expect(r2.ghostTracks[0]?.dashFrames?.some(Boolean)).toBe(true);

    // Step through Round 2 start without touching hazards and confirm ghost replays dash state & velocity.
    let sawGhostDash = false;
    let maxGhostSpeed = 0;
    for (let i = 0; i < 60; i++) {
      const next = sim.stepFrame(FIXED_DT, { moveX: 0, moveY: 0 });
      const ghost = next.ghosts[0]!;
      const speed = Math.hypot(ghost.pos.x - ghost.prevPos.x, ghost.pos.y - ghost.prevPos.y) / FIXED_DT;
      if (ghost.isDashing) {
        sawGhostDash = true;
        maxGhostSpeed = Math.max(maxGhostSpeed, speed);
      }
    }
    expect(sawGhostDash).toBe(true);
    expect(maxGhostSpeed).toBeGreaterThan(PLAYER_SPEED_PX_S * 2.0);
  });

  it('grants laser-cone invulnerability during dash and awards PHASE GRAZE once per dash across ghost cone', () => {
    const sim = new MirrorBreachSimulation('2026-12-18-01');
    // Hold at spawn for 5.0s in Round 1 so the Round 2 ghost stays stationary while we dash across its cone.
    for (let i = 0; i < 600; i++) {
      sim.stepFrame(FIXED_DT, { moveX: 0, moveY: 0 });
    }
    clearCurrentRound(sim);
    advanceThroughRewind(sim);

    // Move up near the stationary Round 2 ghost while waiting for its 1.2s warmup to finish.
    let snap = sim.getSnapshot();
    for (let i = 0; i < 420 && snap.phase === 'playing'; i++) {
      const g = snap.ghosts[0]!;
      const rad = (g.angleDeg * Math.PI) / 180;
      const sidePt = {
        x: g.pos.x + Math.cos(rad) * 110 - Math.sin(rad) * 75,
        y: g.pos.y + Math.sin(rad) * 110 + Math.cos(rad) * 75,
      };
      if (!g.isWarmingUp && Math.hypot(snap.playerPos.x - sidePt.x, snap.playerPos.y - sidePt.y) < 35) {
        break;
      }
      snap = sim.stepFrame(FIXED_DT, findWaypointInput(snap, sidePt, true));
    }
    expect(snap.phase).toBe('playing');
    expect(snap.ghosts[0]!.isWarmingUp).toBe(false);

    // Dash straight across the live ghost cone centerline.
    const gNow = snap.ghosts[0]!;
    const gRad = (gNow.angleDeg * Math.PI) / 180;
    const crossPt = {
      x: gNow.pos.x + Math.cos(gRad) * 110 + Math.sin(gRad) * 75,
      y: gNow.pos.y + Math.sin(gRad) * 110 - Math.cos(gRad) * 75,
    };
    const aimX = crossPt.x - snap.playerPos.x;
    const aimY = crossPt.y - snap.playerPos.y;
    const aimLen = Math.max(1, Math.hypot(aimX, aimY));
    const scoreBefore = snap.bankedScore;
    const comboBefore = snap.comboMult;
    let phaseGrazes = 0;
    for (let i = 0; i < 16; i++) {
      snap = sim.stepFrame(FIXED_DT, { moveX: aimX / aimLen, moveY: aimY / aimLen, dash: i === 0 });
      if (snap.isDashing) {
        expect(snap.lockOnProgress).toBe(0);
      }
      expect(snap.phase).toBe('playing');
      phaseGrazes += snap.events.filter((e) => e.type === 'phase_graze').length;
    }
    expect(
      phaseGrazes,
      `player=(${snap.playerPos.x.toFixed(1)},${snap.playerPos.y.toFixed(1)}) ghost=(${gNow.pos.x.toFixed(1)},${gNow.pos.y.toFixed(1)}) ang=${gNow.angleDeg.toFixed(1)} warmup=${gNow.isWarmingUp} dash=${snap.isDashing} cd=${snap.dashCooldownRemainingS.toFixed(2)}`,
    ).toBe(1);
    expect(snap.bankedScore - scoreBefore).toBe(PHASE_GRAZE_POINTS * comboBefore);
  });

  it('pays exactly 500 × combo for repeated turret escapes and re-arms next round', () => {
    const { sim, step } = fringeRun();
    const escape = () => {
      const turret = sim['turret'];
      turret.pos = { x: 20, y: sim.getSnapshot().playerPos.y };
      turret.sweepAmpDeg = 0;
      turret.sweepCenterDeg = 0;
      for (let i = 0; i < 6; i++) step();
      turret.sweepCenterDeg = 90;
      return step();
    };
    sim['comboMult'] = 3;
    expect(escape().bankedScore).toBe(1500);
    for (let i = 0; i < 130; i++) step();
    expect(escape().bankedScore).toBe(1500);
    expect(escape().events).not.toContainEqual(expect.objectContaining({ type: 'close_call' }));
    sim['coreCollected'] = true;
    sim['playerPos'] = sim.getSnapshot().arena.exit;
    step();
    const next = advanceThroughRewind(sim).snap;
    expect(next.round).toBe(2);
    expect(escape().bankedScore - next.bankedScore).toBe(1500);
  });

  it('allows separate close calls from two ghosts within one second', () => {
    const { sim, step } = fringeRun();
    sim['ghostTracks'] = ([1, 2] as const).map((roundOrigin) => ({
      roundOrigin, durationS: 5, frames: [[roundOrigin * 100, 100, 90]],
    }));
    sim['setupRound'](3);
    for (let i = 0; i < 150; i++) step();
    const escape = (x: number) => {
      sim['playerPos'] = { x, y: 100 };
      for (let i = 0; i < 6; i++) step();
      sim['playerPos'] = { x: 110, y: 620 };
      return step().bankedScore;
    };
    expect(escape(100)).toBe(500);
    expect(escape(200)).toBe(1000);
    expect(escape(100)).toBe(1000);
  });

  it('allows 120ms lock-on grace and pays CLOSE CALL only on the first qualifying escape', () => {
    const sim = new MirrorBreachSimulation('2026-12-18-01');
    // Move into lethal turret cone until lock-on starts.
    let snap = moveIntoLethalTurretConeEdge(sim);
    expect(snap.phase).toBe('playing');
    expect(snap.lockOnProgress).toBeGreaterThan(0);
    expect(snap.lockOnProgress).toBeLessThan(1);

    // Stay in cone (tracking centerline): must remain alive before 120ms and catch at 1.0.
    const maxTicks = Math.ceil((LOCK_ON_DURATION_S + 0.05) / FIXED_DT);
    let ticksUntilCaught = 0;
    while (snap.phase === 'playing' && ticksUntilCaught < maxTicks) {
      const tRad = (snap.turret.angleDeg * Math.PI) / 180;
      const center = {
        x: snap.turret.pos.x + Math.cos(tRad) * 180,
        y: snap.turret.pos.y + Math.sin(tRad) * 180,
      };
      snap = sim.stepFrame(FIXED_DT, findWaypointInput(snap, center, false));
      ticksUntilCaught += 1;
    }
    expect(snap.phase).toBe('caught');
    expect(snap.lockOnProgress).toBe(1);
    expect(ticksUntilCaught).toBeGreaterThanOrEqual(12);

    // Escaping BEFORE 0.35 lock-on cancels capture without awarding CLOSE CALL.
    const simEarly = new MirrorBreachSimulation('2026-12-18-01');
    let se = simEarly.getSnapshot();
    const safeOutside = { x: se.turret.pos.x - 360, y: se.turret.pos.y - 240 };
    for (let i = 0; i < 600 && se.phase === 'playing'; i++) {
      if (Math.hypot(se.playerPos.x - safeOutside.x, se.playerPos.y - safeOutside.y) < 12) break;
      se = simEarly.stepFrame(FIXED_DT, findWaypointInput(se, safeOutside, true));
    }
    se = moveIntoLethalTurretConeEdge(simEarly, 350);
    expect(se.lockOnProgress).toBeGreaterThan(0);
    expect(se.lockOnProgress).toBeLessThan(CLOSE_CALL_MIN_PROGRESS);
    const earlyScore = se.bankedScore;
    const earlyExit = escapeRadiallyOut(simEarly);
    expect(earlyExit.closeCalls).toBe(0);
    expect(earlyExit.snap.lockOnProgress).toBe(0);
    expect(earlyExit.snap.bankedScore).toBe(earlyScore);

    // Verify CLOSE CALL reward when escaping after >= 0.35 lock-on.
    const sim2 = new MirrorBreachSimulation('2026-12-18-01');
    let s2 = moveIntoLethalTurretConeEdge(sim2);
    for (let i = 0; i < 10 && s2.lockOnProgress < CLOSE_CALL_MIN_PROGRESS; i++) {
      s2 = sim2.stepFrame(FIXED_DT, { moveX: 0, moveY: 0 });
    }
    expect(s2.lockOnProgress).toBeGreaterThanOrEqual(CLOSE_CALL_MIN_PROGRESS);
    expect(s2.lockOnProgress).toBeLessThan(1);
    expect(s2.phase).toBe('playing');

    const scoreBefore = s2.bankedScore;
    const comboBefore = s2.comboMult;
    const firstExit = escapeRadiallyOut(sim2);
    s2 = firstExit.snap;
    expect(
      firstExit.closeCalls,
      `pos=(${s2.playerPos.x.toFixed(1)},${s2.playerPos.y.toFixed(1)}) turret=(${s2.turret.pos.x},${s2.turret.pos.y}) ang=${s2.turret.angleDeg.toFixed(1)} lock=${s2.lockOnProgress.toFixed(2)} phase=${s2.phase} dist=${Math.hypot(s2.playerPos.x - s2.turret.pos.x, s2.playerPos.y - s2.turret.pos.y).toFixed(1)}`,
    ).toBe(1);
    expect(s2.lockOnProgress).toBe(0);
    expect(s2.bankedScore - scoreBefore).toBe(CLOSE_CALL_POINTS * comboBefore);

    // Re-enter and escape again immediately: must NOT re-trigger CLOSE CALL.
    const escapedStart = s2.totalTimeElapsedS;
    s2 = moveIntoLethalTurretConeEdge(sim2);
    for (let i = 0; i < 10 && s2.lockOnProgress < CLOSE_CALL_MIN_PROGRESS; i++) {
      s2 = sim2.stepFrame(FIXED_DT, { moveX: 0, moveY: 0 });
    }
    const farmedExit = escapeRadiallyOut(sim2);
    s2 = farmedExit.snap;
    expect(s2.totalTimeElapsedS - escapedStart).toBeLessThan(1);
    expect(farmedExit.closeCalls).toBe(0);

    // Even after the former 1.0s cooldown, the turret cannot pay again.
    while (s2.totalTimeElapsedS - escapedStart <= 1.05 && s2.phase === 'playing') {
      const tRad = (s2.turret.angleDeg * Math.PI) / 180;
      const safePt = {
        x: s2.turret.pos.x - Math.cos(tRad) * 200,
        y: s2.turret.pos.y - Math.sin(tRad) * 200,
      };
      s2 = sim2.stepFrame(FIXED_DT, findWaypointInput(s2, safePt, true));
    }
    s2 = moveIntoLethalTurretConeEdge(sim2);
    for (let i = 0; i < 10 && s2.lockOnProgress < CLOSE_CALL_MIN_PROGRESS; i++) {
      s2 = sim2.stepFrame(FIXED_DT, { moveX: 0, moveY: 0 });
    }
    const secondExit = escapeRadiallyOut(sim2);
    expect(secondExit.closeCalls).toBe(0);
  });

  it('spawns 3 optional Risk Shards awarding +300 x mult and capping combo at x8', () => {
    const sim = new MirrorBreachSimulation('2026-12-18-01');
    const initial = sim.getSnapshot();
    const shards = initial.collectibles.filter((c) => c.kind === 'shard');
    expect(shards).toHaveLength(3);

    // Collect all 3 shards and confirm each awards +300 * current combo and increments combo.
    let snap = initial;
    let totalShardScore = 0;
    for (const shard of shards) {
      const beforeScore = snap.bankedScore;
      const beforeCombo = snap.comboMult;
      let picked = false;
      for (let i = 0; i < 600 && snap.phase === 'playing' && !picked; i++) {
        snap = sim.stepFrame(FIXED_DT, findWaypointInput(snap, shard.pos, true));
        const ev = snap.events.find((e) => e.type === 'shard_pickup');
        if (ev) {
          picked = true;
          expect(snap.comboMult).toBe(Math.min(MAX_COMBO_MULT, beforeCombo + 1));
          const expected = SHARD_PICKUP_POINTS * beforeCombo;
          totalShardScore += expected;
          expect(snap.bankedScore - beforeScore).toBeGreaterThanOrEqual(expected);
        }
      }
      expect(picked, `failed to reach ${shard.id}`).toBe(true);
    }
    expect(totalShardScore).toBeGreaterThan(0);

    // Keep grazing near turret fringe to confirm combo never exceeds x8.
    for (let i = 0; i < 1200 && snap.phase === 'playing'; i++) {
      const t = snap.turret;
      const fringeRad = ((t.angleDeg + 25.5) * Math.PI) / 180;
      const target = { x: t.pos.x + Math.cos(fringeRad) * 260, y: t.pos.y + Math.sin(fringeRad) * 260 };
      snap = sim.stepFrame(FIXED_DT, findWaypointInput(snap, target, false));
      expect(snap.comboMult).toBeLessThanOrEqual(MAX_COMBO_MULT);
    }
  });
});

describe('hourly #1 rival ghost', () => {
  it('stays cosmetic and cannot kill, graze, shatter or score when overlapping the player', () => {
    const sim = new MirrorBreachSimulation('2026-12-18-01');
    const spawn = sim.getSnapshot().arena.spawn;
    sim.startRun('2026-12-18-01', {
      initials: 'ACE',
      tracks: [{ roundOrigin: 1, durationS: 15, frames: [[spawn.x, spawn.y, 0]] }],
    });
    sim['turret'].pos = { x: -1000, y: -1000 };
    sim['collectibles'] = [];

    let snap = sim.getSnapshot();
    const events: SimulationEvent[] = [];
    for (let i = 0; i < 180; i++) {
      snap = sim.stepFrame(FIXED_DT, { moveX: 0, moveY: 0, dash: i === 0 });
      events.push(...snap.events);
    }

    expect(snap.rivalGhost).toMatchObject({ initials: 'ACE' });
    expect(snap.phase).toBe('playing');
    expect(snap.lockOnProgress).toBe(0);
    expect(snap.bankedScore).toBe(0);
    expect(events.some((event) => ['player_caught', 'graze', 'phase_graze', 'close_call', 'shatter'].includes(event.type))).toBe(false);

    sim.startAttractMode('2026-12-18-01');
    expect(sim.getSnapshot().rivalGhost).toBeNull();
  });

  it('finishes at the exit and fades instead of ping-ponging after the rival track ends', () => {
    const sim = new MirrorBreachSimulation('2026-12-18-01');
    sim.startRun('2026-12-18-01', {
      initials: 'ACE',
      tracks: [{ roundOrigin: 1, durationS: 0.5, frames: [[200, 200, 0], [400, 200, 0]] }],
    });
    sim['turret'].pos = { x: -1000, y: -1000 };
    sim['activeGhosts'] = [];
    sim['collectibles'] = [];

    let snap = sim.getSnapshot();
    for (let i = 0; i < 62; i++) snap = sim.stepFrame(FIXED_DT, { moveX: 0, moveY: 0 });

    expect(snap.rivalGhost).toMatchObject({ initials: 'ACE', finished: true, pos: snap.arena.exit });
    for (let i = 0; i < 92; i++) snap = sim.stepFrame(FIXED_DT, { moveX: 0, moveY: 0 });
    expect(snap.rivalGhost).toBeNull();
  });

  it('announces a faster round clear than the rival track', () => {
    const sim = new MirrorBreachSimulation('2026-12-18-01');
    sim.startRun('2026-12-18-01', {
      initials: 'ACE',
      tracks: [{ roundOrigin: 1, durationS: 15, frames: [[300, 300, 0]] }],
    });
    sim['turret'].pos = { x: -1000, y: -1000 };
    sim['activeGhosts'] = [];

    const { events } = clearCurrentRound(sim);
    expect(events.some((event) => event.type === 'rival_ahead')).toBe(true);
  });
});

describe('Core breach state', () => {
  it('reverses and accelerates the turret sweep continuously on Core pickup', () => {
    const sim = new MirrorBreachSimulation('2026-12-18-01');
    sim['activeGhosts'] = [];
    sim['turret'].pos = { x: -1000, y: -1000 };
    let snap = sim.getSnapshot();
    for (let i = 0; i < 60; i++) {
      snap = sim.stepFrame(FIXED_DT, { moveX: 0, moveY: 0 });
    }
    const angleBeforePickup = snap.turret.angleDeg;
    sim['collectibles'][0]!.pos = snap.playerPos;

    const pickup = sim.stepFrame(FIXED_DT, { moveX: 0, moveY: 0 });
    const angleAtPickup = pickup.turret.angleDeg;
    const velocityBefore = angleAtPickup - angleBeforePickup;
    const next = sim.stepFrame(FIXED_DT, { moveX: 0, moveY: 0 });
    const velocityAfter = next.turret.angleDeg - angleAtPickup;

    expect(pickup.events.some((event) => event.type === 'core_pickup')).toBe(true);
    expect(velocityBefore).toBeGreaterThan(0);
    expect(Math.abs(velocityBefore)).toBeLessThan(5);
    expect(pickup.turret.sweepHz).toBeCloseTo(0.36);
    expect(pickup.turret.sweepAmpDeg).toBe(75);
    expect(velocityAfter).toBeLessThan(0);
    expect(Math.abs(velocityAfter)).toBeLessThan(5);
  });

  it('keeps the attract demo leg two clear after the post-Core turret escalation', () => {
    const sim = new MirrorBreachSimulation('2026-12-25-00');
    sim.startAttractMode('2026-12-25-00');
    let snap = sim.getSnapshot();
    let sawCorePickup = false;
    let sawRoundClear = false;
    for (let frame = 0; frame < 1800 && !sawRoundClear; frame++) {
      snap = sim.stepFrame(1 / 60, computeAttractInput(snap));
      if (snap.events.some((event) => event.type === 'core_pickup')) {
        sawCorePickup = true;
        expect(snap.turret.sweepHz).toBeCloseTo(0.36);
      }
      if (snap.events.some((event) => event.type === 'round_clear' && event.round === 2)) {
        sawRoundClear = true;
      }
    }
    expect(sawCorePickup).toBe(true);
    expect(sawRoundClear).toBe(true);
  });
});
