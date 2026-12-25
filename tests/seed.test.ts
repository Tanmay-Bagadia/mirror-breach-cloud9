import { afterEach, describe, expect, it, vi } from 'vitest';
import { getHourlySeedKey, hashSeedKey, mulberry32 } from '../src/engine/rng';
import { generateArena, isArenaReachable } from '../src/engine/arena';
import { MirrorBreachSimulation } from '../src/engine/simulation';
import { WORLD_HEIGHT, WORLD_WIDTH, type RoundNumber } from '../src/engine/types';
import { maybeRefreshAttractSeed } from '../src/ui/booth';
import { loadLeaderboard, saveLeaderboard, type LeaderboardEntry, type StorageLike } from '../src/ui/leaderboard';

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
        expect(layout.shardSpawns).toHaveLength(3);
        expect(isArenaReachable(layout)).toBe(true);
        for (let i = 0; i < layout.shardSpawns.length; i++) {
          const shard = layout.shardSpawns[i]!;
          expect(Math.hypot(shard.x - layout.turretOrigin.x, shard.y - layout.turretOrigin.y)).toBeGreaterThanOrEqual(95);
          expect(Math.hypot(shard.x - layout.spawn.x, shard.y - layout.spawn.y)).toBeGreaterThanOrEqual(115);
          expect(Math.hypot(shard.x - layout.exit.x, shard.y - layout.exit.y)).toBeGreaterThanOrEqual(115);
          expect(Math.hypot(shard.x - layout.coreSpawn.x, shard.y - layout.coreSpawn.y)).toBeGreaterThanOrEqual(95);
          for (const pillar of layout.pillars) {
            const inside =
              shard.x >= pillar.x - 30 &&
              shard.x <= pillar.x + pillar.w + 30 &&
              shard.y >= pillar.y - 30 &&
              shard.y <= pillar.y + pillar.h + 30;
            expect(inside, `${seedKey} r${round} shard ${i} overlaps pillar`).toBe(false);
          }
          for (let j = i + 1; j < layout.shardSpawns.length; j++) {
            const other = layout.shardSpawns[j]!;
            expect(Math.hypot(shard.x - other.x, shard.y - other.y)).toBeGreaterThanOrEqual(105);
          }
        }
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

  describe('hourly kiosk rollover across UTC boundary', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('keeps an active run and unsaved card pinned to 09 while demo and retry roll to 10', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-12-25T09:59:30Z'));

      const storeMap = new Map<string, string>();
      const storage: StorageLike = {
        getItem: (k) => storeMap.get(k) ?? null,
        setItem: (k, v) => {
          storeMap.set(k, v);
        },
      };

      const sim = new MirrorBreachSimulation(getHourlySeedKey());
      sim.startAttractMode(getHourlySeedKey());
      expect(sim.getSnapshot().seedKey).toBe('2026-12-25-09');

      // Cross 10:00Z while running attract demo -> refreshes to 2026-12-25-10
      vi.setSystemTime(new Date('2026-12-25T10:00:05Z'));
      const refreshedDemo = maybeRefreshAttractSeed(sim, sim.getSnapshot(), getHourlySeedKey());
      expect(refreshedDemo.seedKey).toBe('2026-12-25-10');
      expect(refreshedDemo.arena).toEqual(generateArena('2026-12-25-10', 2));
      expect(refreshedDemo.ghosts).toHaveLength(1);

      // Human run started at 09:59Z stays pinned across 10:00Z
      vi.setSystemTime(new Date('2026-12-25T09:59:45Z'));
      sim.startRun(getHourlySeedKey());
      vi.setSystemTime(new Date('2026-12-25T10:01:00Z'));
      const pinnedRun = maybeRefreshAttractSeed(sim, sim.getSnapshot(), getHourlySeedKey());
      expect(pinnedRun.seedKey).toBe('2026-12-25-09');

      // Unsaved card from 09 saves to mirror-breach:lb:2026-12-25-09
      const oldBoard: LeaderboardEntry[] = [
        {
          initials: 'OLD',
          score: 19999,
          fullBreach: true,
          roundsCleared: 4,
          grazes: 3,
          totalTimeS: 25.5,
          seedKey: pinnedRun.seedKey,
          timestamp: 100,
        },
      ];
      saveLeaderboard(pinnedRun.seedKey, oldBoard, storage);
      expect(storeMap.has('mirror-breach:lb:2026-12-25-09')).toBe(true);
      expect(storeMap.has('mirror-breach:lb:2026-12-25-10')).toBe(false);
      expect(loadLeaderboard('2026-12-25-09', storage)[0]?.initials).toBe('OLD');

      // Retry and idle demo entry after 10:00Z pick up 2026-12-25-10
      sim.startRun(getHourlySeedKey());
      expect(sim.getSnapshot().seedKey).toBe('2026-12-25-10');
      expect(sim.getSnapshot().arena).toEqual(new MirrorBreachSimulation('2026-12-25-10').getSnapshot().arena);
      sim.startAttractMode(getHourlySeedKey());
      expect(sim.getSnapshot().seedKey).toBe('2026-12-25-10');
    });
  });
});
