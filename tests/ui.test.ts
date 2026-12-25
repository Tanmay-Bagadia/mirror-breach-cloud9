import { describe, expect, it } from 'vitest';
import type { RoundHistoryEntry } from '../src/engine/types';
import {
  buildResultShareUrl,
  computeProjectedRank,
  computeRankDeltaText,
  formatRunStoryGrid,
  insertLeaderboardEntry,
  LEADERBOARD_LIMIT,
  loadLeaderboard,
  qualifiesForTop5,
  sanitizeInitials,
  saveLeaderboard,
  SEED_DEMO_LEADERBOARD,
  type LeaderboardEntry,
  type StorageLike,
} from '../src/ui/leaderboard';
import { encodeQrMatrix } from '../src/ui/qr';

class MemoryStorage implements StorageLike {
  private readonly map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

function assertFinderPattern(matrix: readonly (readonly boolean[])[], top: number, left: number): void {
  for (let r = 0; r < 7; r++) {
    for (let c = 0; c < 7; c++) {
      const expected = r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4);
      expect(matrix[top + r]?.[left + c]).toBe(expected);
    }
  }
}

describe('booth leaderboard & share helpers', () => {
  it('pre-seeds 5 sorted realistic booth scores per hourly seed and persists per seed', () => {
    const storage = new MemoryStorage();
    const seedA = loadLeaderboard('2026-12-25-09', storage);
    expect(seedA).toHaveLength(LEADERBOARD_LIMIT);
    expect(seedA.map((e) => e.score)).toEqual(SEED_DEMO_LEADERBOARD.map((e) => e.score));
    for (let i = 1; i < seedA.length; i++) {
      expect(seedA[i - 1]!.score).toBeGreaterThanOrEqual(seedA[i]!.score);
    }

    const custom: LeaderboardEntry = {
      initials: sanitizeInitials('a9!z'),
      score: 15500,
      fullBreach: true,
      roundsCleared: 4,
      grazes: 7,
      totalTimeS: 26.2,
      seedKey: '2026-12-25-09',
      timestamp: 99,
    };
    expect(custom.initials).toBe('A9Z');
    const updated = insertLeaderboardEntry(seedA, custom);
    expect(updated).toHaveLength(LEADERBOARD_LIMIT);
    expect(updated[0]?.initials).toBe('A9Z');
    saveLeaderboard('2026-12-25-09', updated, storage);

    expect(loadLeaderboard('2026-12-25-09', storage)[0]?.score).toBe(15500);
    // Different hourly seed remains untouched.
    expect(loadLeaderboard('2026-12-25-10', storage)[0]?.score).toBe(SEED_DEMO_LEADERBOARD[0]!.score);
  });

  it('computes rank delta strings and top-5 qualification accurately', () => {
    const board = SEED_DEMO_LEADERBOARD;
    expect(computeRankDeltaText(15000, board)).toBe('NEW #1 BOOTH RECORD!');
    expect(computeProjectedRank(15000, board)).toBe(1);
    expect(computeRankDeltaText(9000, board)).toBe('Only 420 pts behind #3!');
    expect(computeProjectedRank(9000, board)).toBe(4);
    expect(computeRankDeltaText(11850, board)).toBe('TIED FOR #2 BOOTH RECORD!');
    expect(computeRankDeltaText(4000, board)).toBe('Only 320 pts behind #5!');

    expect(qualifiesForTop5(4321, board)).toBe(true);
    expect(qualifiesForTop5(4320, board)).toBe(false);
    expect(qualifiesForTop5(0, board)).toBe(false);
  });

  it('formats an exact 5-line emoji Run-Story Grid and share URL', () => {
    const history: RoundHistoryEntry[] = [
      { round: 1, cleared: true, secondsRemaining: 7.4, grazes: 2, shardsCollected: 1, bankedScore: 2800 },
      { round: 2, cleared: true, secondsRemaining: 5.1, grazes: 1, shardsCollected: 0, bankedScore: 2200 },
      { round: 3, cleared: false, secondsRemaining: 0, grazes: 0, shardsCollected: 0, bankedScore: 0 },
    ];
    const grid = formatRunStoryGrid(history, '2026-12-25-09', 5000, 32.5, false);
    const lines = grid.split('\n');
    expect(lines).toHaveLength(5);
    expect(lines[0]).toContain('2026-12-25-09');
    expect(lines[0]).toContain('5,000pts');
    expect(lines[0]).toContain('32.5s');
    expect(lines[0]).toContain('⚡3');
    expect(lines[1]).toContain('🟩');
    expect(lines[1]).toContain('◆');
    expect(lines[1]).toContain('⚡2');
    expect(lines[1]).toContain('7.4s');
    expect(lines[3]).toContain('🟥');
    expect(lines[4]).toContain('⬛');

    const fullGrid = formatRunStoryGrid(
      [...history.slice(0, 2), { round: 3, cleared: true, secondsRemaining: 4.0, grazes: 2, shardsCollected: 1, bankedScore: 2600 }, { round: 4, cleared: true, secondsRemaining: 3.2, grazes: 1, shardsCollected: 2, bankedScore: 3400 }],
      '2026-12-25-09',
      22000,
      36.3,
      true,
    );
    expect(fullGrid.split('\n')).toHaveLength(5);
    expect(fullGrid).toContain('BREACH x2');

    const url = buildResultShareUrl('https://mirror-breach.pages.dev/play?old=1#hash', {
      initials: 'C9X',
      score: 14200,
      fullBreach: true,
      roundsCleared: 4,
      grazes: 6,
      totalTimeS: 28.4,
      seedKey: '2026-12-25-09',
      timestamp: 10,
    });
    const parsed = new URL(url);
    expect(parsed.searchParams.get('seed')).toBe('2026-12-25-09');
    expect(parsed.searchParams.get('score')).toBe('14200');
    expect(parsed.searchParams.get('rounds')).toBe('4');
    expect(parsed.searchParams.get('grazes')).toBe('6');
  });
});

describe('zero-dependency QR encoder', () => {
  it.each([
    'https://mirror-breach.pages.dev/?seed=2026-12-25-09&score=14200&rounds=4&grazes=6',
    'http://localhost:5173/?seed=2026-12-25-09&score=9000&rounds=3&grazes=2',
  ])('encodes a structurally valid deterministic QR matrix for %s', (payload) => {
    const matrix = encodeQrMatrix(payload);
    const repeat = encodeQrMatrix(payload);
    expect(matrix).toEqual(repeat);

    const size = matrix.length;
    expect(size).toBeGreaterThanOrEqual(21);
    expect((size - 21) % 4).toBe(0);
    for (const row of matrix) {
      expect(row).toHaveLength(size);
    }

    // All three 7x7 finder patterns
    assertFinderPattern(matrix, 0, 0);
    assertFinderPattern(matrix, 0, size - 7);
    assertFinderPattern(matrix, size - 7, 0);

    // White separators along finder borders
    for (let i = 0; i < 8; i++) {
      expect(matrix[7]?.[i]).toBe(false);
      expect(matrix[i]?.[7]).toBe(false);
      expect(matrix[7]?.[size - 1 - i]).toBe(false);
      expect(matrix[i]?.[size - 8]).toBe(false);
      expect(matrix[size - 8]?.[i]).toBe(false);
      expect(matrix[size - 1 - i]?.[7]).toBe(false);
    }

    // Alternating timing patterns on row 6 and col 6
    for (let i = 8; i < size - 8; i++) {
      const expected = i % 2 === 0;
      expect(matrix[6]?.[i]).toBe(expected);
      expect(matrix[i]?.[6]).toBe(expected);
    }

    // Fixed dark module and balanced non-empty data fill
    expect(matrix[size - 8]?.[8]).toBe(true);
    let darkCount = 0;
    for (const row of matrix) {
      for (const cell of row) {
        if (cell) darkCount += 1;
      }
    }
    const ratio = darkCount / (size * size);
    expect(ratio).toBeGreaterThan(0.2);
    expect(ratio).toBeLessThan(0.8);
  });
});
