import { describe, expect, it } from 'vitest';
import { getHourlySeedKey, hashSeedKey, mulberry32 } from '../src/engine/rng';
import { generateArena, isArenaReachable } from '../src/engine/arena';
import { WORLD_HEIGHT, WORLD_WIDTH, type RoundNumber } from '../src/engine/types';

const ROUNDS: readonly RoundNumber[] = [1, 2, 3, 4];

describe('hourly seed PRNG and deterministic arena', () => {
  it('formats hourly seed keys as UTC YYYY-MM-DD-HH', () => {
    const key = getHourlySeedKey(new Date('2026-12-18T05:42:19.000Z'));
    expect(key).toBe('2026-12-18-05');
  });

  it('produces identical Mulberry32 sequences for the same seed key', () => {
    const a = mulberry32(hashSeedKey('2026-12-18-01'));
    const b = mulberry32(hashSeedKey('2026-12-18-01'));
    const seqA = Array.from({ length: 8 }, () => a());
    const seqB = Array.from({ length: 8 }, () => b());
    expect(seqA).toEqual(seqB);
    for (const v of seqA) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('produces identical pillars, core, shards, and turret across repeated calls', () => {
    const first = generateArena('2026-12-18-01', 1);
    const second = generateArena('2026-12-18-01', 1);
    expect(second.pillars).toEqual(first.pillars);
    expect(second.coreSpawn).toEqual(first.coreSpawn);
    expect(second.shardSpawns).toEqual(first.shardSpawns);
    expect(second.turretOrigin).toEqual(first.turretOrigin);
    expect(second.turretSweepCenterDeg).toBe(first.turretSweepCenterDeg);
  });

  it('keeps cover pillars identical across all 4 rounds of the same hourly vault', () => {
    const r1 = generateArena('2026-12-25-14', 1);
    for (const round of ROUNDS) {
      const layout = generateArena('2026-12-25-14', round);
      expect(layout.pillars).toEqual(r1.pillars);
      expect(layout.turretOrigin).toEqual(r1.turretOrigin);
    }
  });

  it('keeps seed-selected cover pillars stable across rounds for varied seeds', () => {
    for (let hour = 0; hour < 24; hour++) {
      const seedKey = `2026-12-25-${String(hour).padStart(2, '0')}`;
      const firstRound = generateArena(seedKey, 1);
      for (const round of ROUNDS.slice(1)) {
        expect(generateArena(seedKey, round).pillars, `${seedKey}, round ${round}`).toEqual(firstRound.pillars);
      }
    }
  });

  it('places core inside inner 60% box with BFS-reachable paths across 24 hourly seeds × 4 rounds', () => {
    const minX = WORLD_WIDTH * 0.2;
    const maxX = WORLD_WIDTH * 0.8;
    const minY = WORLD_HEIGHT * 0.2;
    const maxY = WORLD_HEIGHT * 0.8;

    for (let hour = 0; hour < 24; hour++) {
      const seedKey = `2026-12-18-${String(hour).padStart(2, '0')}`;
      for (const round of ROUNDS) {
        const layout = generateArena(seedKey, round);
        expect(layout.coreSpawn.x).toBeGreaterThanOrEqual(minX);
        expect(layout.coreSpawn.x).toBeLessThanOrEqual(maxX);
        expect(layout.coreSpawn.y).toBeGreaterThanOrEqual(minY);
        expect(layout.coreSpawn.y).toBeLessThanOrEqual(maxY);
        expect(layout.shardSpawns).toHaveLength(2);
        expect(isArenaReachable(layout)).toBe(true);
      }
    }
  });

  it('returns false from isArenaReachable when a wall seals off the exit', () => {
    const layout = generateArena('2026-12-18-01', 1);
    const sealed = {
      ...layout,
      pillars: [{ x: 600, y: 0, w: 60, h: WORLD_HEIGHT }],
    };
    expect(isArenaReachable(sealed)).toBe(false);
  });
});
