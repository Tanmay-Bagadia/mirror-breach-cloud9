import { describe, expect, it } from 'vitest';
import { CORNER_ROTATION } from '../src/engine/arena';
import { MirrorBreachSimulation } from '../src/engine/simulation';
import { FIXED_DT, type RoundNumber } from '../src/engine/types';
import { findWaypointInput } from './helpers/navigate';

const ROUNDS: readonly RoundNumber[] = [1, 2, 3, 4];

describe('4-corner spawn and exit rotation', () => {
  it('matches exact non-overlapping corner coordinates for Rounds 1-4', () => {
    expect(CORNER_ROTATION[1]).toEqual({ spawn: { x: 110, y: 140 }, exit: { x: 1170, y: 620 } });
    expect(CORNER_ROTATION[2]).toEqual({ spawn: { x: 110, y: 620 }, exit: { x: 1170, y: 140 } });
    expect(CORNER_ROTATION[3]).toEqual({ spawn: { x: 1170, y: 140 }, exit: { x: 110, y: 620 } });
    expect(CORNER_ROTATION[4]).toEqual({ spawn: { x: 1170, y: 620 }, exit: { x: 110, y: 140 } });

    const spawns = new Set(ROUNDS.map((r) => `${CORNER_ROTATION[r].spawn.x},${CORNER_ROTATION[r].spawn.y}`));
    const exits = new Set(ROUNDS.map((r) => `${CORNER_ROTATION[r].exit.x},${CORNER_ROTATION[r].exit.y}`));
    expect(spawns.size).toBe(4);
    expect(exits.size).toBe(4);

    for (const r of ROUNDS) {
      const { spawn, exit } = CORNER_ROTATION[r];
      expect(Math.hypot(exit.x - spawn.x, exit.y - spawn.y)).toBeGreaterThanOrEqual(900);
    }
  });

  it('keeps Round 1 ghost as a harmless wireframe for 1.2s warm-up at the start of Round 2', () => {
    const sim = new MirrorBreachSimulation('2026-12-18-01');
    let snap = sim.getSnapshot();

    // First sweep straight down the left edge (x=110 -> y=620) so Round 1 ghost crosses Round 2's spawn lane early
    for (let i = 0; i < 180; i++) {
      snap = sim.stepFrame(FIXED_DT, { moveX: 0, moveY: 1 });
    }
    // Collect core then reach Round 1 exit
    for (let i = 0; i < 1400 && snap.phase === 'playing'; i++) {
      const goal = snap.coreCollected ? snap.arena.exit : snap.arena.coreSpawn;
      snap = sim.stepFrame(FIXED_DT, findWaypointInput(snap, goal));
    }
    expect(snap.phase).toBe('hitstop');

    // Step through 0.045s hitstop + 0.6s rewind to reach Round 2
    for (let i = 0; i < 100 && snap.phase !== 'playing'; i++) {
      snap = sim.stepFrame(FIXED_DT, { moveX: 0, moveY: 0 });
    }
    expect(snap.round).toBe(2);
    expect(snap.phase).toBe('playing');
    expect(snap.ghosts).toHaveLength(1);
    expect(snap.ghosts[0]!.isWarmingUp).toBe(true);

    // Move straight up into the oncoming Round 1 ghost during warm-up (1.15s = 138 ticks)
    let sawGhostLive = false;
    for (let i = 0; i < 138; i++) {
      snap = sim.stepFrame(FIXED_DT, { moveX: 0, moveY: -1 });
      expect(snap.phase).toBe('playing');
      expect(snap.ghosts[0]!.isWarmingUp).toBe(true);
      if (snap.events.some((e) => e.type === 'ghost_live')) sawGhostLive = true;
    }
    expect(sawGhostLive).toBe(false);

    // Step past 1.2s total elapsed so ghost snaps live
    for (let i = 0; i < 12; i++) {
      snap = sim.stepFrame(FIXED_DT, { moveX: 0, moveY: 0 });
      if (snap.events.some((e) => e.type === 'ghost_live')) sawGhostLive = true;
    }
    expect(sawGhostLive).toBe(true);
    expect(snap.ghosts[0]!.isWarmingUp).toBe(false);
  });
});
