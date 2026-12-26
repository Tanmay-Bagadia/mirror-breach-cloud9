import { describe, expect, it, vi } from 'vitest';
import type { EngineSnapshot, RoundHistoryEntry } from '../src/engine/types';
import { generateArena } from '../src/engine/arena';
import {
  buildResultShareUrl,
  cleanInitialsInput,
  computeProjectedRank,
  computeRankDeltaText,
  EMPTY_LEADERBOARD_TEXT,
  formatRunStoryGrid,
  insertLeaderboardEntry,
  LEADERBOARD_LIMIT,
  loadLeaderboard,
  parseExactInitials,
  parseSharedResult,
  qualifiesForTop5,
  resolveShareBaseUrl,
  loadRivalRun,
  saveRivalRun,
  sanitizeInitials,
  saveLeaderboard,
  type LeaderboardEntry,
  type StorageLike,
} from '../src/ui/leaderboard';
import { InactivityTracker } from '../src/ui/booth';
import { CheckInOverlay } from '../src/ui/checkIn';
import { HudOverlay } from '../src/ui/hud';
import { ProofCardOverlay } from '../src/ui/proofCard';
import { computePenalty, drawQrToCanvas, encodeQrMatrix } from '../src/ui/qr';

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

function makeFixtureBoard(seedKey: string): LeaderboardEntry[] {
  return [
    { initials: 'AAA', score: 14200, fullBreach: true, roundsCleared: 4, grazes: 6, totalTimeS: 28.4, seedKey, timestamp: 1 },
    { initials: 'BBB', score: 11850, fullBreach: true, roundsCleared: 4, grazes: 4, totalTimeS: 33.9, seedKey, timestamp: 2 },
    { initials: 'CCC', score: 9420, fullBreach: true, roundsCleared: 4, grazes: 2, totalTimeS: 39.2, seedKey, timestamp: 3 },
    { initials: 'DDD', score: 6840, fullBreach: false, roundsCleared: 3, grazes: 3, totalTimeS: 34.7, seedKey, timestamp: 4 },
    { initials: 'EEE', score: 4320, fullBreach: false, roundsCleared: 2, grazes: 1, totalTimeS: 22.1, seedKey, timestamp: 5 },
  ];
}

describe('booth leaderboard & share helpers', () => {
  it('starts every hourly vault empty with zero hardcoded filler rows and persists per seed', () => {
    const storage = new MemoryStorage();
    const seedA = loadLeaderboard('2026-12-25-09', storage);
    expect(seedA).toEqual([]);
    expect(loadLeaderboard('2026-12-25-09', null)).toEqual([]);

    // First completed run automatically qualifies for #1 on an empty board.
    expect(qualifiesForTop5(1, seedA)).toBe(true);
    expect(computeProjectedRank(1, seedA)).toBe(1);
    expect(computeRankDeltaText(1, seedA)).toBe('NEW #1 BOOTH RECORD!');
    expect(computeRankDeltaText(0, seedA)).toBe(EMPTY_LEADERBOARD_TEXT);
    expect(qualifiesForTop5(0, seedA)).toBe(false);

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
    expect(updated).toHaveLength(1);
    expect(updated[0]?.initials).toBe('A9Z');
    saveLeaderboard('2026-12-25-09', updated, storage);

    expect(loadLeaderboard('2026-12-25-09', storage)[0]?.score).toBe(15500);
    // Different hourly seed remains completely empty.
    expect(loadLeaderboard('2026-12-25-10', storage)).toEqual([]);
  });

  it('stores only compact rival data under its seed key and ignores missing or corrupt replay data', () => {
    const storage = new MemoryStorage();
    const seedKey = '2026-12-25-09';
    const tracks = [1, 2, 3, 4].map((round) => ({
      roundOrigin: round as 1 | 2 | 3 | 4,
      durationS: 15,
      frames: Array.from({ length: 451 }, (_, i) => [i % 1280, i % 720, i % 360] as const),
      dashFrames: Array.from({ length: 451 }, (_, i) => i % 2 === 0),
    }));

    expect(typeof loadRivalRun).toBe('function');
    expect(typeof saveRivalRun).toBe('function');
    expect(loadRivalRun(seedKey, storage)).toBeNull();
    expect(saveRivalRun(seedKey, { initials: 'ACE', score: 12000, tracks }, storage)).toBe(true);
    const raw = storage.getItem(`mirror-breach:rival:${seedKey}`)!;
    const saved = JSON.parse(raw) as { initials: string; score: number; tracks: Array<Record<string, unknown> & { frames: unknown[] }> };
    expect(raw.length).toBeLessThan(15_000);
    expect(Object.keys(saved).sort()).toEqual(['initials', 'score', 'tracks']);
    expect(saved.tracks).toHaveLength(4);
    expect(saved.tracks[0]?.frames).toHaveLength(226);
    expect(saved.tracks[0]).not.toHaveProperty('dashFrames');
    expect(loadRivalRun(seedKey, storage)).toMatchObject({ initials: 'ACE', score: 12000 });
    const deniedStorage: StorageLike = {
      getItem: () => { throw new Error('denied'); },
      setItem: () => { throw new Error('denied'); },
    };
    expect(loadRivalRun(seedKey, deniedStorage)).toBeNull();

    storage.setItem(`mirror-breach:rival:${seedKey}`, '{corrupt');
    expect(loadRivalRun(seedKey, storage)).toBeNull();
    storage.setItem(`mirror-breach:rival:${seedKey}`, `${JSON.stringify({ initials: 'ACE', score: 1, tracks: [] })}${' '.repeat(15_000)}`);
    expect(loadRivalRun(seedKey, storage)).toBeNull();
  });

  it('computes rank delta strings and top-5 qualification accurately', () => {
    const board = makeFixtureBoard('2026-12-25-09');
    expect(computeRankDeltaText(15000, board)).toBe('NEW #1 BOOTH RECORD!');
    expect(computeProjectedRank(15000, board)).toBe(1);
    expect(computeRankDeltaText(9000, board)).toBe('Only 420 pts behind #3!');
    expect(computeProjectedRank(9000, board)).toBe(4);
    expect(computeRankDeltaText(11850, board)).toBe('TIED FOR #2 BOOTH RECORD!');
    expect(computeRankDeltaText(4000, board)).toBe('Only 320 pts behind #5!');

    expect(qualifiesForTop5(4321, board)).toBe(true);
    expect(qualifiesForTop5(4320, board)).toBe(false);
    expect(qualifiesForTop5(0, board)).toBe(false);

    // Complete-entry tiebreak parity across preview, qualification, delta, and insertion.
    const seeded = makeFixtureBoard('2026-12-25-09');
    const fifth = seeded[4]!;
    const cases: Array<{ label: string; entry: LeaderboardEntry; expectIn: boolean; expectRank: number }> = [
      {
        label: 'faster tie beats #5',
        entry: { ...fifth, initials: 'XYZ', totalTimeS: 20.0, timestamp: 999 },
        expectIn: true,
        expectRank: 5,
      },
      {
        label: 'slower tie loses to #5',
        entry: { ...fifth, initials: 'SLW', totalTimeS: 25.0, timestamp: 999 },
        expectIn: false,
        expectRank: 6,
      },
      {
        label: 'more rounds beats #5',
        entry: { ...fifth, initials: 'RND', roundsCleared: 3, totalTimeS: 30.0, timestamp: 999 },
        expectIn: true,
        expectRank: 5,
      },
      {
        label: 'exact tie with earlier timestamp beats #5',
        entry: { ...fifth, initials: 'EAR', timestamp: 1 },
        expectIn: true,
        expectRank: 5,
      },
      {
        label: 'exact tie with later timestamp loses to #5',
        entry: { ...fifth, initials: 'LTE', timestamp: 999 },
        expectIn: false,
        expectRank: 6,
      },
    ];
    for (const tc of cases) {
      const projected = computeProjectedRank(tc.entry, seeded);
      const qualifies = qualifiesForTop5(tc.entry, seeded);
      const inserted = insertLeaderboardEntry(seeded, tc.entry);
      const idx = inserted.findIndex((e) => e.initials === tc.entry.initials);
      expect(projected, tc.label).toBe(tc.expectRank);
      expect(qualifies, tc.label).toBe(tc.expectIn);
      expect(idx !== -1, tc.label).toBe(tc.expectIn);
      if (tc.expectIn) {
        expect(idx + 1, tc.label).toBe(tc.expectRank);
      } else {
        expect(computeRankDeltaText(tc.entry, seeded), tc.label).toContain('LOST TIEBREAK');
      }
    }
  });

  it('validates stored rows per seed without padding demo fillers and reports save success', () => {
    const seedA = '2026-12-25-09';
    const seedB = '2026-12-25-10';
    const fixture = makeFixtureBoard(seedA);
    const store = new MemoryStorage();

    // Foreign seed + invalid roundsCleared/initials/types are rejected completely -> empty vault.
    store.setItem(
      `mirror-breach:lb:${seedA}`,
      JSON.stringify([
        { ...fixture[0]!, seedKey: seedB, roundsCleared: 77 },
        { ...fixture[0]!, seedKey: seedA, initials: 'a!' },
        { ...fixture[0]!, seedKey: seedA, totalTimeS: -2 },
        { ...fixture[0]!, seedKey: seedA, grazes: 1.5 },
      ]),
    );
    expect(loadLeaderboard(seedA, store)).toEqual([]);

    // Partial board keeps only stored real entries (no filler padding).
    store.setItem(`mirror-breach:lb:${seedA}`, JSON.stringify(fixture.slice(0, 2)));
    const partial = loadLeaderboard(seedA, store);
    expect(partial).toHaveLength(2);
    expect(partial.map((e) => e.initials)).toEqual(['AAA', 'BBB']);

    // Malformed JSON and throwing reads safely fall back to empty array.
    store.setItem(`mirror-breach:lb:${seedA}`, '{not-json');
    expect(loadLeaderboard(seedA, store)).toEqual([]);
    const deniedStorage: StorageLike = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(loadLeaderboard(seedA, deniedStorage)).toEqual([]);
    expect(saveLeaderboard(seedA, fixture, deniedStorage)).toBe(false);

    // Valid write returns true and reloads cleanly capped to LEADERBOARD_LIMIT.
    expect(saveLeaderboard(seedA, fixture, store)).toBe(true);
    expect(loadLeaderboard(seedA, store)).toHaveLength(LEADERBOARD_LIMIT);
    expect(loadLeaderboard(seedA, store).map((e) => e.initials)).toEqual(['AAA', 'BBB', 'CCC', 'DDD', 'EEE']);
    expect(parseExactInitials('')).toBeNull();
    expect(parseExactInitials('!')).toBeNull();
    expect(parseExactInitials('A')).toBeNull();
    expect(parseExactInitials('AL')).toBeNull();
    expect(parseExactInitials('rm9')).toBe('RM9');
    expect(cleanInitialsInput('r!m9z')).toBe('RM9');
  });

  it('formats an exact 5-line emoji Run-Story Grid and share URL', () => {
    const history: RoundHistoryEntry[] = [
      { round: 1, cleared: true, secondsRemaining: 7.4, grazes: 2, shardsCollected: 1, bankedScore: 2800 },
      { round: 2, cleared: true, secondsRemaining: 5.1, grazes: 1, shardsCollected: 0, bankedScore: 2200 },
      { round: 3, cleared: false, secondsRemaining: 0, grazes: 0, shardsCollected: 0, bankedScore: 0 },
    ];
    const grid = formatRunStoryGrid(history, '2026-12-25-09', 5000, 32.5, 'TIME EXPIRED');
    const lines = grid.split('\n');
    expect(lines).toHaveLength(5);
    expect(lines[0]).toContain('2026-12-25-09');
    expect(lines[0]).toContain('5,000pts');
    expect(lines[0]).toContain('32.5s');
    expect(lines[0]).toContain('⚡3');
    expect(lines[0]).toContain('TIME EXPIRED');
    expect(lines[1]).toContain('🟩');
    expect(lines[1]).toContain('◆');
    expect(lines[1]).toContain('⚡2');
    expect(lines[1]).toContain('7.4s');
    expect(lines[3]).toContain('🟥');
    expect(lines[4]).toContain('⬛');

    const fullGrid = formatRunStoryGrid(
      [...history.slice(0, 2), { round: 3, cleared: true, secondsRemaining: 4.0, grazes: 2, shardsCollected: 1, bankedScore: 2600 }, { round: 4, cleared: true, secondsRemaining: 3.2, grazes: 1, shardsCollected: 3, bankedScore: 3400 }],
      '2026-12-25-09',
      22000,
      36.3,
      'CLEAR',
    );
    expect(fullGrid.split('\n')).toHaveLength(5);
    expect(fullGrid).toContain('CLEAR');
    expect(fullGrid).toContain('◆◆◆');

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
    expect(parsed.searchParams.get('callsign')).toBe('C9X');
  });

  it('keeps elapsed summary atomic and marks per-round seconds left', () => {
    const history: RoundHistoryEntry[] = [
      { round: 1, cleared: false, secondsRemaining: 10.4, grazes: 0, shardsCollected: 0, bankedScore: 0 },
    ];
    const grid = formatRunStoryGrid(history, '2026-12-25-09', 4320, 4.6, 'CAUGHT');
    const lines = grid.split('\n');
    expect(lines).toHaveLength(5);
    expect(lines[0]).toMatch(/\(4\.6s \/ ⚡0\)$/);
    expect(lines[1]).toBe('R1 🟥 ◇ ⚡0 10.4s left');
    expect(lines.slice(2)).toEqual(['R2 ⬛ -- · --', 'R3 ⬛ -- · --', 'R4 ⬛ -- · --']);
    expect(formatRunStoryGrid(
      [{ ...history[0]!, secondsRemaining: 0 }], '2026-12-25-09', 4320, 4.6, 'CAUGHT',
    ).split('\n')[1]).toBe('R1 🟥 ◇ ⚡0 0.0s left');
    expect(formatRunStoryGrid(
      [{ ...history[0]!, secondsRemaining: -3 }], '2026-12-25-09', 4320, 4.6, 'CAUGHT',
    ).split('\n')[1]).toBe('R1 🟥 ◇ ⚡0 0.0s left');
  });

  it.each(['CLEAR', 'TIME EXPIRED', 'TIME CAP', 'CAUGHT'] as const)(
    'uses %s as the Run-Story Grid end reason',
    (status) => {
      const header = formatRunStoryGrid([], '2026-12-25-09', 0, 0, status).split('\n')[0];
      expect(header).toContain(` ${status} `);
    },
  );
});

describe('zero-dependency QR encoder', () => {
  function independentPenalty(matrix: readonly (readonly boolean[])[]): number {
    const size = matrix.length;
    let penalty = 0;
    const linePenalty = (line: readonly boolean[]): void => {
      let run = 1;
      for (let i = 1; i < size; i++) {
        if (line[i] === line[i - 1]) run += 1;
        else {
          if (run >= 5) penalty += 3 + (run - 5);
          run = 1;
        }
      }
      if (run >= 5) penalty += 3 + (run - 5);

      const at = (idx: number): boolean => (idx >= 0 && idx < size ? (line[idx] ?? false) : false);
      for (let i = 0; i <= size - 7; i++) {
        const isFinderCore =
          at(i) && !at(i + 1) && at(i + 2) && at(i + 3) && at(i + 4) && !at(i + 5) && at(i + 6);
        if (!isFinderCore) continue;
        const leftLight = !at(i - 4) && !at(i - 3) && !at(i - 2) && !at(i - 1);
        const rightLight = !at(i + 7) && !at(i + 8) && !at(i + 9) && !at(i + 10);
        if (leftLight) penalty += 40;
        if (rightLight) penalty += 40;
      }
    };

    for (let r = 0; r < size; r++) linePenalty(matrix[r]!);
    for (let c = 0; c < size; c++) linePenalty(matrix.map((row) => row[c]!));
    for (let r = 0; r < size - 1; r++) {
      for (let c = 0; c < size - 1; c++) {
        const v = matrix[r]![c];
        if (v === matrix[r]![c + 1] && v === matrix[r + 1]![c] && v === matrix[r + 1]![c + 1]) {
          penalty += 3;
        }
      }
    }
    let dark = 0;
    for (const row of matrix) for (const cell of row) if (cell) dark += 1;
    penalty += Math.floor(Math.abs((dark * 100) / (size * size) - 50) / 5) * 10;
    return penalty;
  }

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

  it('scores ISO Rule 3 finder-like patterns horizontally, vertically, reversed, at borders, and skips near misses', () => {
    const makeBlank = (n = 21): boolean[][] =>
      Array.from({ length: n }, () => new Array<boolean>(n).fill(false));
    const paint = (m: boolean[][], row: number, col: number, bits: string, vertical = false): void => {
      for (let i = 0; i < bits.length; i++) {
        m[vertical ? row + i : row]![vertical ? col : col + i] = bits[i] === '1';
      }
    };

    // Horizontal forward (00001011101) and reversed (10111010000) interior
    const hFwd = makeBlank();
    paint(hFwd, 5, 4, '1011101'); // surrounded by 4+ light cells on both sides -> +80
    expect(computePenalty(hFwd)).toBe(independentPenalty(hFwd));

    const hRev = makeBlank();
    paint(hRev, 5, 1, '111101011101'); // blocked left (1), 4+ light right -> +40
    expect(computePenalty(hRev)).toBe(independentPenalty(hRev));

    // Vertical forward and reversed + border quiet zone
    const vBorder = makeBlank();
    paint(vBorder, 0, 7, '10111011', true); // quiet zone above supplies 4 light modules -> +40
    expect(computePenalty(vBorder)).toBe(independentPenalty(vBorder));

    const hBorderRight = makeBlank();
    paint(hBorderRight, 9, 13, '11011101'); // quiet zone right supplies 4 light modules -> +40
    expect(computePenalty(hBorderRight)).toBe(independentPenalty(hBorderRight));

    // Near miss: dark cap at distance 4 on both sides (only 3 light modules each)
    const nearMiss = makeBlank();
    paint(nearMiss, 10, 3, '100010111010001');
    expect(computePenalty(nearMiss)).toBe(independentPenalty(nearMiss));
    expect(computePenalty(nearMiss) - computePenalty(makeBlank())).toBeLessThan(40);
  });

  it('selects the minimum Rule 1-4 penalty mask and round-trips the target share URL', () => {
    const url = 'https://mirror-breach.pages.dev/?seed=2026-12-25-09&score=9000&rounds=4&grazes=6';
    const matrix = encodeQrMatrix(url);
    const size = matrix.length;

    const readFormatMask = (m: readonly (readonly boolean[])[]): number => {
      let fmt = 0;
      for (let i = 0; i <= 5; i++) fmt = (fmt << 1) | (m[8]![i] ? 1 : 0);
      fmt = (fmt << 1) | (m[8]![7] ? 1 : 0);
      fmt = (fmt << 1) | (m[8]![8] ? 1 : 0);
      fmt = (fmt << 1) | (m[7]![8] ? 1 : 0);
      for (let i = 5; i >= 0; i--) fmt = (fmt << 1) | (m[i]![8] ? 1 : 0);
      return (fmt ^ 0x5412) >>> 10 & 0b111;
    };

    const maskBit = (mask: number, row: number, col: number): boolean => {
      switch (mask) {
        case 0: return (row + col) % 2 === 0;
        case 1: return row % 2 === 0;
        case 2: return col % 3 === 0;
        case 3: return (row + col) % 3 === 0;
        case 4: return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
        case 5: return ((row * col) % 2) + ((row * col) % 3) === 0;
        case 6: return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0;
        default: return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0;
      }
    };

    const bchRem = (value: number, gen: number, genBits: number): number => {
      let rem = value << (genBits - 1);
      for (let bit = 17; bit >= genBits - 1; bit--) {
        if ((rem >>> bit) & 1) rem ^= gen << (bit - (genBits - 1));
      }
      return rem;
    };
    const writeFormat = (m: boolean[][], mask: number): void => {
      const data = (0b01 << 3) | mask;
      const fmt = ((data << 10) | bchRem(data, 0x537, 11)) ^ 0x5412;
      const b = (i: number): boolean => ((fmt >>> i) & 1) === 1;
      for (let i = 0; i <= 5; i++) m[8]![i] = b(14 - i);
      m[8]![7] = b(8);
      m[8]![8] = b(7);
      m[7]![8] = b(6);
      for (let i = 0; i <= 5; i++) m[5 - i]![8] = b(5 - i);
      for (let i = 0; i <= 6; i++) m[size - 1 - i]![8] = b(14 - i);
      for (let i = 0; i <= 7; i++) m[8]![size - 8 + i] = b(7 - i);
    };

    // Version 5 (37x37) function mask (finders, separators, timing, alignment [6,30], format, dark cell)
    const isFunc = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
    const markRect = (r0: number, c0: number, r1: number, c1: number): void => {
      for (let r = Math.max(0, r0); r <= Math.min(size - 1, r1); r++) {
        for (let c = Math.max(0, c0); c <= Math.min(size - 1, c1); c++) isFunc[r]![c] = true;
      }
    };
    markRect(0, 0, 8, 8);
    markRect(0, size - 8, 8, size - 1);
    markRect(size - 8, 0, size - 1, 8);
    for (let i = 0; i < size; i++) {
      isFunc[6]![i] = true;
      isFunc[i]![6] = true;
    }
    const alignPos = size - 7 - 2; // Version 5 alignment center at 30
    markRect(alignPos, alignPos, alignPos + 4, alignPos + 4);

    const selectedMask = readFormatMask(matrix);
    const base = matrix.map((row, r) =>
      row.map((cell, c) => (!isFunc[r]![c] && maskBit(selectedMask, r, c) ? !cell : cell)),
    );

    const scores = Array.from({ length: 8 }, (_, m) => {
      const cand = base.map((row, r) =>
        row.map((cell, c) => (!isFunc[r]![c] && maskBit(m, r, c) ? !cell : cell)),
      );
      writeFormat(cand, m);
      return independentPenalty(cand);
    });
    const minScore = Math.min(...scores);
    expect(scores[selectedMask]).toBe(minScore);

    // Confirm the winning mask differs when Rule 3 is omitted (regression guard for #5)
    const selectedWithoutRule3 = (() => {
      const withoutR3 = (m: readonly (readonly boolean[])[]): number => {
        let p = 0;
        for (let r = 0; r < size; r++) {
          let run = 1;
          for (let c = 1; c < size; c++) {
            if (m[r]![c] === m[r]![c - 1]) run += 1;
            else {
              if (run >= 5) p += 3 + (run - 5);
              run = 1;
            }
          }
          if (run >= 5) p += 3 + (run - 5);
        }
        for (let c = 0; c < size; c++) {
          let run = 1;
          for (let r = 1; r < size; r++) {
            if (m[r]![c] === m[r - 1]![c]) run += 1;
            else {
              if (run >= 5) p += 3 + (run - 5);
              run = 1;
            }
          }
          if (run >= 5) p += 3 + (run - 5);
        }
        for (let r = 0; r < size - 1; r++) {
          for (let c = 0; c < size - 1; c++) {
            const v = m[r]![c];
            if (v === m[r]![c + 1] && v === m[r + 1]![c] && v === m[r + 1]![c + 1]) p += 3;
          }
        }
        let dark = 0;
        for (const row of m) for (const cell of row) if (cell) dark += 1;
        p += Math.floor(Math.abs((dark * 100) / (size * size) - 50) / 5) * 10;
        return p;
      };
      let best = 0;
      let bestP = Number.POSITIVE_INFINITY;
      for (let m = 0; m < 8; m++) {
        const cand = base.map((row, r) =>
          row.map((cell, c) => (!isFunc[r]![c] && maskBit(m, r, c) ? !cell : cell)),
        );
        writeFormat(cand, m);
        const p = withoutR3(cand);
        if (p < bestP) {
          bestP = p;
          best = m;
        }
      }
      return best;
    })();
    expect(selectedMask).not.toBe(selectedWithoutRule3);

    // Independent byte-mode bitstream readback for Version 5 L (108 single-block data bytes)
    const bits: number[] = [];
    let upward = true;
    for (let rightCol = size - 1; rightCol >= 1; rightCol -= 2) {
      if (rightCol === 6) rightCol -= 1;
      for (let step = 0; step < size; step++) {
        const r = upward ? size - 1 - step : step;
        for (let dx = 0; dx < 2; dx++) {
          const c = rightCol - dx;
          if (!isFunc[r]![c]) bits.push(base[r]![c] ? 1 : 0);
        }
      }
      upward = !upward;
    }
    const readBits = (offset: number, len: number): number => {
      let v = 0;
      for (let i = 0; i < len; i++) v = (v << 1) | bits[offset + i]!;
      return v;
    };
    expect(readBits(0, 4)).toBe(0b0100); // Byte mode
    const byteLen = readBits(4, 8);
    const decoded = new Uint8Array(byteLen);
    for (let i = 0; i < byteLen; i++) decoded[i] = readBits(12 + i * 8, 8);
    expect(new TextDecoder().decode(decoded)).toBe(url);
  });
});

describe('shared result parsing, share base resolution, and inactivity tracker', () => {
  it('parses valid shared query params and rejects missing or out-of-range fields', () => {
    expect(parseSharedResult('?seed=2026-12-25-09&score=14200&rounds=4&grazes=6')).toEqual({
      seedKey: '2026-12-25-09',
      score: 14200,
      roundsCleared: 4,
      grazes: 6,
    });
    expect(parseSharedResult('?seed=2026-12-25-09&score=14200&rounds=4&grazes=6&callsign=c9x')).toEqual({
      seedKey: '2026-12-25-09',
      score: 14200,
      roundsCleared: 4,
      grazes: 6,
      callsign: 'C9X',
    });
    expect(parseSharedResult('?seed=2026-12-25-09&score=14200&rounds=4&grazes=6&callsign=BAD!')).toEqual({
      seedKey: '2026-12-25-09',
      score: 14200,
      roundsCleared: 4,
      grazes: 6,
    });
    expect(parseSharedResult('?seed=2026-12-25-09&score=14200&rounds=4&grazes=6&callsign=FCK')).toEqual({
      seedKey: '2026-12-25-09',
      score: 14200,
      roundsCleared: 4,
      grazes: 6,
    });
    expect(parseSharedResult('?seed=2026-12-25-09&score=14200&rounds=4')).toBeNull();
    expect(parseSharedResult('?seed=2026-12-25-09&score=14200&rounds=5&grazes=6')).toBeNull();
    expect(parseSharedResult('?seed=2026-12-25-09&score=-10&rounds=2&grazes=1')).toBeNull();
    expect(parseSharedResult('?seed=2026-12-25-09&score=12.5&rounds=2&grazes=1')).toBeNull();
    expect(parseSharedResult('?seed=2026-13-25-09&score=100&rounds=1&grazes=0')).toBeNull();
    expect(parseSharedResult('?seed=2026-12-25-09&score=100&rounds=1&grazes=-1')).toBeNull();
  });

  it('resolves public path-preserving share bases and suppresses unreachable local URLs', () => {
    expect(resolveShareBaseUrl('http://localhost:5173/?seed=2026-12-25-09')).toBeNull();
    expect(resolveShareBaseUrl('http://127.0.0.1:4173/')).toBeNull();
    expect(resolveShareBaseUrl('http://[::1]:5173/')).toBeNull();
    expect(resolveShareBaseUrl('file:///Users/test/dist/index.html')).toBeNull();
    expect(
      resolveShareBaseUrl('http://localhost:5173/', 'https://example.github.io/mirror-breach-cloud9/'),
    ).toBe('https://example.github.io/mirror-breach-cloud9/');
    expect(resolveShareBaseUrl('https://mirror-breach.pages.dev/play?old=1#hash')).toBe(
      'https://mirror-breach.pages.dev/play',
    );
    expect(resolveShareBaseUrl('http://localhost:5173/', 'http://127.0.0.1:5173/')).toBeNull();
  });

  it('rejects private share bases but keeps public subpaths', () => {
    for (const host of [
      '10.0.0.2',
      '172.16.1.1',
      '172.31.255.254',
      '192.168.1.9',
      '169.254.1.2',
      '[fd00::1]',
      '[fe80::1]',
    ]) {
      expect(resolveShareBaseUrl(`https://${host}/mirror-breach/`)).toBeNull();
    }
    expect(resolveShareBaseUrl('https://172.15.1.1/mirror-breach/')).toBe('https://172.15.1.1/mirror-breach/');
    expect(resolveShareBaseUrl('https://172.32.1.1/mirror-breach/')).toBe('https://172.32.1.1/mirror-breach/');
    expect(resolveShareBaseUrl('http://localhost:5173/', 'https://example.github.io/mirror-breach-cloud9/'))
      .toBe('https://example.github.io/mirror-breach-cloud9/');
    expect(resolveShareBaseUrl('https://public.example/', 'https://192.168.1.9/mirror-breach/')).toBeNull();
    expect(resolveShareBaseUrl('https://example.github.io/mirror-breach-cloud9/?old=1#hash'))
      .toBe('https://example.github.io/mirror-breach-cloud9/');
  });

  it('uses the 12s default inactivity boundary and honors activity/exemptions', () => {
    const tracker = new InactivityTracker(12_000, 0);
    // Real keystrokes extend deadline (t=0 -> t=11s -> t=22s)
    tracker.touch(11_000);
    expect(tracker.isExpired(22_000, false)).toBe(false);
    expect(tracker.isExpired(23_100, false)).toBe(true);

    // Clicking COPY at 11s resets deadline
    tracker.reset(0);
    tracker.touch(11_000);
    expect(tracker.isExpired(22_999, false)).toBe(false);
    expect(tracker.isExpired(23_000, false)).toBe(true);

    // Single 13s wall-clock gap between frames expires immediately
    tracker.reset(1_000);
    expect(tracker.isExpired(14_000, false)).toBe(true);

    // Exempt transitions/held keys/shared view keep deadline pushed forward
    tracker.reset(0);
    expect(tracker.isExpired(20_000, true)).toBe(false);
    expect(tracker.isExpired(31_999, false)).toBe(false);
    expect(tracker.isExpired(32_000, false)).toBe(true);
  });

  it('uses a 40s override without changing the 12s default', () => {
    const tracker = new InactivityTracker(12_000, 0);
    expect(tracker.isExpired(39_999, false, 40_000)).toBe(false);
    expect(tracker.isExpired(40_000, false, 40_000)).toBe(true);

    tracker.touch(11_000);
    expect(tracker.isExpired(50_999, false, 40_000)).toBe(false);
    expect(tracker.isExpired(51_000, false, 40_000)).toBe(true);

    expect(tracker.isExpired(60_000, true, 40_000)).toBe(false);
    expect(tracker.isExpired(99_999, false, 40_000)).toBe(false);
    expect(tracker.isExpired(100_000, false, 40_000)).toBe(true);

    tracker.reset(0);
    expect(tracker.isExpired(11_999, false)).toBe(false);
    expect(tracker.isExpired(12_000, false)).toBe(true);
  });
});

interface FakeElement {
  tagName: string;
  className: string;
  hidden: boolean;
  disabled: boolean;
  value: string;
  textContent: string;
  dataset: Record<string, string>;
  style: Record<string, string>;
  children: FakeElement[];
  parentNode: FakeElement | null;
  _textContent: string;
  width: number;
  height: number;
  offsetWidth: number;
  classList: {
    add: (name: string) => void;
    remove: (name: string) => void;
    contains: (name: string) => boolean;
  };
  focused: boolean;
  listeners: Map<string, Array<(ev: unknown) => void>>;
  _innerHTML: string;
  innerHTML: string;
  appendChild: (child: FakeElement) => FakeElement;
  append: (...children: FakeElement[]) => void;
  addEventListener: (type: string, cb: (ev: unknown) => void) => void;
  dispatch: (type: string, ev?: Record<string, unknown>) => void;
  setAttribute: (k: string, v: string) => void;
  removeChild: (child: FakeElement) => FakeElement;
  querySelector: (selector: string) => FakeElement | null;
  focus: () => void;
  blur: () => void;
  select: () => void;
  getContext: (kind: string) => unknown;
}

function makeFakeDom() {
  const byClass = new Map<string, FakeElement>();
  const classes = new WeakMap<FakeElement, Set<string>>();
  let activeElement: FakeElement | null = null;
  let fillRectCalls: Array<{ x: number; y: number; w: number; h: number; fill: string }> = [];
  let clearRectCalls = 0;
  let ctxAvailable = true;
  let execCommandResult = false;
  let selectedText = '';

  const makeEl = (tagName: string, className = ''): FakeElement => {
    const cls = new Set(className.split(/\s+/).filter(Boolean));
    const listeners = new Map<string, Array<(ev: unknown) => void>>();
    const el: FakeElement = {
      tagName: tagName.toUpperCase(),
      className,
      hidden: false,
      disabled: false,
      value: '',
      _textContent: '',
      get textContent() {
        return el.children.length ? el.children.map((child) => child.textContent).join('') : el._textContent;
      },
      set textContent(value: string) {
        el._textContent = value;
        el.children = [];
      },
      dataset: {},
      style: {},
      children: [],
      parentNode: null,
      width: 212,
      height: 212,
      offsetWidth: 0,
      focused: false,
      listeners,
      _innerHTML: '',
      get innerHTML() {
        return el._innerHTML;
      },
      set innerHTML(val: string) {
        el._innerHTML = val;
        if (val === '') {
          el.children = [];
          el._textContent = '';
          return;
        }
        el._textContent = '';
        const re = /class="([^"]+)"/g;
        let match: RegExpExecArray | null;
        while ((match = re.exec(val)) !== null) {
          const names = match[1]!.split(/\s+/).filter(Boolean);
          const child = makeEl('div', match[1]!);
          for (const n of names) byClass.set(`.${n}`, child);
          el.children.push(child);
        }
      },
      classList: {
        add: (name: string) => {
          cls.add(name);
        },
        remove: (name: string) => {
          cls.delete(name);
        },
        contains: (name: string) => cls.has(name),
      },
      appendChild: (child: FakeElement) => {
        el.children.push(child);
        child.parentNode = el;
        for (const n of child.className.split(/\s+/).filter(Boolean)) {
          byClass.set(`.${n}`, child);
        }
        return child;
      },
      append: (...nodes: FakeElement[]) => {
        for (const n of nodes) el.appendChild(n);
      },
      addEventListener: (type: string, cb: (ev: unknown) => void) => {
        const list = listeners.get(type) ?? [];
        list.push(cb);
        listeners.set(type, list);
      },
      dispatch: (type: string, ev: Record<string, unknown> = {}) => {
        for (const cb of listeners.get(type) ?? []) {
          cb({ preventDefault: () => {}, ...ev });
        }
      },
      setAttribute: () => {},
      removeChild: (child: FakeElement) => {
        el.children = el.children.filter((item) => item !== child);
        child.parentNode = null;
        return child;
      },
      querySelector: (selector: string) => byClass.get(selector) ?? null,
      focus: () => {
        el.focused = true;
        activeElement = el;
      },
      blur: () => {
        el.focused = false;
        if (activeElement === el) activeElement = null;
      },
      select: () => {
        selectedText = el.value;
        el.focus();
      },
      getContext: () => {
        if (!ctxAvailable) return null;
        const fakeCtx = {
          fillStyle: '#000',
          clearRect: () => {
            clearRectCalls += 1;
          },
          fillRect(x: number, y: number, w: number, h: number) {
            fillRectCalls.push({ x, y, w, h, fill: String(fakeCtx.fillStyle) });
          },
        };
        return fakeCtx;
      },
    };
    classes.set(el, cls);
    return el;
  };

  const body = makeEl('body');
  const doc = {
    body,
    createElement: (tag: string) => makeEl(tag),
    createTextNode: (text: string) => {
      const node = makeEl('#text');
      node.textContent = text;
      return node;
    },
    execCommand: () => execCommandResult,
    get activeElement() {
      return activeElement;
    },
  };

  return {
    doc,
    makeEl,
    byClass,
    getFillRects: () => fillRectCalls,
    resetFillRects: () => {
      fillRectCalls = [];
    },
    getClearRectCalls: () => clearRectCalls,
    setCtxAvailable: (ok: boolean) => {
      ctxAvailable = ok;
    },
    getActive: () => activeElement,
    getBodyChildren: () => body.children,
    getSelectedText: () => selectedText,
    setExecCommandResult: (value: boolean) => { execCommandResult = value; },
  };
}

function makeSnapshot(overrides: Partial<EngineSnapshot>): EngineSnapshot {
  const seedKey = overrides.seedKey ?? '2026-12-25-09';
  const round = overrides.round ?? 1;
  const arena = generateArena(seedKey, round);
  return {
    phase: 'playing',
    isAttract: false,
    renderAlpha: 0,
    seedKey,
    round,
    launchCountdownRemainingS: 0,
    roundTimeRemainingS: 12,
    totalTimeElapsedS: 10,
    bankedScore: 15000,
    comboMult: 2,
    playerPos: arena.spawn,
    prevPlayerPos: arena.spawn,
    playerAngleDeg: 0,
    coreCollected: false,
    arena,
    collectibles: [],
    ghosts: [],
    ghostTracks: [],
    turret: {
      id: 'central-turret',
      pos: arena.turretOrigin,
      angleDeg: 0,
      sweepCenterDeg: 0,
      sweepAmpDeg: 50,
      sweepHz: 0.25,
      grazeCooldownS: 0,
      conePolygon: [],
    },
    rewindProgress: 0,
    rewindPath: [],
    detonationProgress: 0,
    isDashing: false,
    dashDir: { x: 1, y: 0 },
    dashCooldownRemainingS: 0,
    dashCooldownProgress: 1,
    lockOnProgress: 0,
    bannerText: null,
    history: [{ round: 1, cleared: true, secondsRemaining: 10, grazes: 1, shardsCollected: 0, bankedScore: 15000 }],
    events: [],
    ...overrides,
  };
}

describe('QR sizing stability, proof card validation, and HUD messaging', () => {
  it.each([[10.58, '10.6', '4.4'], [10.45, '10.5', '4.5'], [10.5, '10.5', '4.5']] as const)(
    'quantizes the frozen clock and Proof Card together at %ss', (remaining, left, elapsed) => {
      const dom = makeFakeDom();
      vi.stubGlobal('document', dom.doc);
      try {
        const root = document.createElement('div');
        const hud = new HudOverlay(root, root, { onToggleMute: vi.fn(), onStartFromAttract: vi.fn() });
        const card = new ProofCardOverlay(root, { onRetry: vi.fn(), onLeaderboardUpdated: vi.fn() });
        const snap = makeSnapshot({
          phase: 'caught', roundTimeRemainingS: remaining, totalTimeElapsedS: 15 - remaining,
          history: [{ round: 1, cleared: false, secondsRemaining: remaining, grazes: 0, shardsCollected: 0, bankedScore: 0 }],
        });
        hud.update(snap, [], false);
        card.show(snap, []);
        expect(dom.byClass.get('.hud-timer-value')?.textContent).toBe(`00:${left}`);
        expect(dom.byClass.get('.proof-story')?.textContent).toContain(`${left}s left`);
        expect(dom.byClass.get('.proof-stats')?.textContent).toContain(`${elapsed}s elapsed`);
        expect(dom.byClass.get('.proof-story')?.textContent).toContain(`(${elapsed}s /`);
      } finally {
        vi.unstubAllGlobals();
      }
    },
  );

  it('shows controller readiness only while connected and fills demo pace immediately at or above the record', () => {
    const dom = makeFakeDom();
    vi.stubGlobal('document', dom.doc);
    try {
      const root = document.createElement('div');
      const hud = new HudOverlay(root, root, { onToggleMute: vi.fn(), onStartFromAttract: vi.fn() });
      const board = makeFixtureBoard('2026-12-25-09');
      for (const score of [7100, 14200, 15000]) {
        const connected = score === 14200;
        hud.update(makeSnapshot({ isAttract: true, round: 2, bankedScore: score }), board, false, false, connected);
        const fill = dom.byClass.get('.hud-pace-fill')!;
        expect(fill.style.width).toBe(score < 14200 ? '50.0%' : '100.0%');
        expect(fill.dataset.full).toBe(String(score >= 14200));
        expect(dom.byClass.get('.hud-gamepad')?.hidden).toBe(!connected);
        expect(dom.byClass.get('.hud-round-meta')?.textContent).toContain('R2/4');
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('labels the live hourly leader as the pacer without changing attract-mode copy', () => {
    const dom = makeFakeDom();
    vi.stubGlobal('document', dom.doc);
    try {
      const root = document.createElement('div');
      const hud = new HudOverlay(root, root, { onToggleMute: vi.fn(), onStartFromAttract: vi.fn() });
      const arena = generateArena('2026-12-25-09', 1);
      const rivalGhost = {
        initials: 'ACE',
        pos: arena.spawn,
        track: { roundOrigin: 1 as const, durationS: 15, frames: [[110, 140, 0] as const] },
        elapsedS: 2,
        alpha: 1,
        finished: false,
      };

      hud.update(makeSnapshot({ rivalGhost }), [], false);
      expect(dom.byClass.get('.hud-pace-title')?.textContent).toBe('PACING #1 ACE');
      hud.update(makeSnapshot({ isAttract: true, phase: 'attract', rivalGhost }), [], false);
      expect(dom.byClass.get('.hud-pace-title')?.textContent).toBe('DEMO PACE');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('dismisses the read-only snapshot to watch the demo without requesting play', () => {
    const dom = makeFakeDom();
    vi.stubGlobal('document', dom.doc);
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true, addEventListener: vi.fn() }) });
    try {
      const retry = vi.fn();
      const card = new ProofCardOverlay(document.createElement('div'), { onRetry: retry, onLeaderboardUpdated: vi.fn() });
      card.showSharedResult({ seedKey: '2026-12-25-09', score: 300, roundsCleared: 0, grazes: 1 });
      const watch = dom.byClass.get('.proof-watch-btn');
      expect(watch?.hidden).toBe(false);
      watch!.dispatch('click');
      expect(card.isVisible()).toBe(false);
      expect(card.isSharedResult()).toBe(false);
      expect(retry).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('keeps constant integer backing size and 4-module quiet zone across 20 V5/V4 alternations and clears on error', () => {
    const dom = makeFakeDom();
    const canvas = dom.makeEl('canvas');
    canvas.width = 212;
    canvas.height = 212;
    const v5Url = 'https://mirror-breach.pages.dev/?seed=2026-12-25-09&score=14200&rounds=4&grazes=6';
    const v4Url = 'https://mirror-breach.pages.dev/?seed=2026-12-25-09&score=0&rounds=0&grazes=0';

    const widthsByVersion = new Map<string, number>();
    for (let i = 0; i < 20; i++) {
      const isV5 = i % 2 === 0;
      const url = isV5 ? v5Url : v4Url;
      dom.resetFillRects();
      const matrix = drawQrToCanvas(canvas as unknown as HTMLCanvasElement, url, '#070B14', '#F8FAFC', 4);
      const totalModules = matrix.length + 8;
      const modulePx = canvas.width / totalModules;
      expect(Number.isInteger(modulePx)).toBe(true);
      const key = isV5 ? 'V5' : 'V4';
      const seen = widthsByVersion.get(key);
      if (seen === undefined) widthsByVersion.set(key, canvas.width);
      else expect(canvas.width).toBe(seen);

      const darkRects = dom.getFillRects().slice(1);
      const qzPx = 4 * modulePx;
      for (const r of darkRects) {
        expect(r.x).toBeGreaterThanOrEqual(qzPx);
        expect(r.y).toBeGreaterThanOrEqual(qzPx);
        expect(r.x + r.w).toBeLessThanOrEqual(canvas.width - qzPx);
        expect(r.y + r.h).toBeLessThanOrEqual(canvas.height - qzPx);
      }
      expect(canvas.hidden).toBe(false);
    }

    // Overcapacity 272-byte ASCII payload clears and hides instead of leaving a stale QR.
    const clearsBefore = dom.getClearRectCalls();
    expect(() => drawQrToCanvas(canvas as unknown as HTMLCanvasElement, 'A'.repeat(272))).toThrow();
    expect(dom.getClearRectCalls()).toBeGreaterThan(clearsBefore);
    expect(canvas.hidden).toBe(true);

    // Retry short URL restores crisp symbol cleanly.
    drawQrToCanvas(canvas as unknown as HTMLCanvasElement, v4Url);
    expect(canvas.hidden).toBe(false);
    expect(canvas.width).toBe(widthsByVersion.get('V4'));

    // Unavailable 2D context hides canvas and throws.
    dom.setCtxAvailable(false);
    expect(() => drawQrToCanvas(canvas as unknown as HTMLCanvasElement, v4Url)).toThrow();
    expect(canvas.hidden).toBe(true);
  });

  it('uses the single-column shared-card class only while showing a shared result', () => {
    const dom = makeFakeDom();
    const prevDoc = (globalThis as { document?: unknown }).document;
    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { document?: unknown }).document = dom.doc;
    try {
      let restricted = true;
      const mediaListeners: Array<() => void> = [];
      const media = {
        get matches() { return restricted; },
        addEventListener: (type: string, listener: () => void) => {
          if (type === 'change') mediaListeners.push(listener);
        },
      };
      (globalThis as { window?: unknown }).window = {
        location: { href: 'https://mirror-breach.app/' },
        matchMedia: (query: string) => query === '(pointer: coarse), (max-width: 640px)' ? media : { matches: false },
      };
      const card = new ProofCardOverlay(dom.makeEl('div') as unknown as HTMLElement, {
        onRetry: () => {},
        onLeaderboardUpdated: () => {},
      });
      const layout = dom.byClass.get('.proof-card')!;
      const playNote = dom.byClass.get('.proof-play-note');
      const retryBtn = dom.byClass.get('.proof-retry-btn')!;
      card.showSharedResult({ seedKey: '2026-12-25-09', score: 4320, roundsCleared: 2, grazes: 1 });
      expect(layout.classList.contains('proof-card--shared')).toBe(true);
      expect(playNote).toBeDefined();
      expect(playNote?.textContent).toContain('desktop or booth keyboard');
      expect(playNote?.hidden).toBe(false);
      expect(retryBtn.hidden).toBe(true);
      expect(retryBtn.disabled).toBe(true);

      restricted = false;
      for (const listener of mediaListeners) listener();
      expect(playNote?.hidden).toBe(true);
      expect(retryBtn.hidden).toBe(false);
      expect(retryBtn.disabled).toBe(false);
      expect(retryBtn.innerHTML).toBe('PLAY NOW');

      card.show(makeSnapshot({}), []);
      expect(layout.classList.contains('proof-card--shared')).toBe(false);
      expect(playNote?.hidden).toBe(true);
      expect(retryBtn.hidden).toBe(false);
      expect(retryBtn.disabled).toBe(false);
      expect(retryBtn.innerHTML).toContain('RETRY');
    } finally {
      if (prevWindow === undefined) delete (globalThis as { window?: unknown }).window;
      else (globalThis as { window?: unknown }).window = prevWindow;
      if (prevDoc === undefined) delete (globalThis as { document?: unknown }).document;
      else (globalThis as { document?: unknown }).document = prevDoc;
    }
  });

  it('copies the exact QR payload and keeps story copy independent', async () => {
    const dom = makeFakeDom();
    vi.useFakeTimers();
    const writes: string[] = [];
    vi.stubGlobal('document', dom.doc);
    vi.stubGlobal('navigator', {
      clipboard: {
        writeText: async (text: string) => { writes.push(text); },
      },
    });
    vi.stubGlobal('window', {
      location: { href: 'https://tanmay-bagadia.github.io/mirror-breach-cloud9/' },
      matchMedia: () => ({ matches: false, addEventListener: () => {} }),
      setTimeout: (callback: TimerHandler, delay?: number) => globalThis.setTimeout(callback, delay) as unknown as number,
      clearTimeout: (timerId: number) => globalThis.clearTimeout(timerId),
    });
    const qr = await import('../src/ui/qr');
    const drawSpy = vi.spyOn(qr, 'drawQrToCanvas');
    try {
      const card = new ProofCardOverlay(dom.makeEl('div') as unknown as HTMLElement, {
        onRetry: () => {},
        onLeaderboardUpdated: () => {},
      });
      card.show(makeSnapshot({ bankedScore: 4320 }), [], { sessionId: 's1', callsign: 'AB1', seedKey: '2026-12-25-09' });
      const linkButton = dom.byClass.get('.proof-copy-link-btn');
      expect(linkButton).toBeDefined();
      if (!linkButton) return;

      const expectedUrl =
        'https://tanmay-bagadia.github.io/mirror-breach-cloud9/?seed=2026-12-25-09&score=4320&rounds=1&grazes=1&callsign=AB1';
      expect(dom.byClass.get('.proof-qr-meta')?.textContent).toBe('SCAN  •  2026-12-25-09');
      expect(drawSpy.mock.calls[0]?.[1]).toBe(expectedUrl);
      expect(linkButton.hidden).toBe(false);
      expect(linkButton.disabled).toBe(false);
      linkButton.dispatch('click');
      await Promise.resolve();
      await Promise.resolve();
      expect(writes).toEqual([expectedUrl]);
      expect(linkButton.textContent).toBe('COPIED');

      linkButton.dispatch('click');
      await Promise.resolve();
      await Promise.resolve();
      expect(writes).toEqual([expectedUrl, expectedUrl]);
      expect(drawSpy).toHaveBeenCalledTimes(1);

      const storyText = dom.byClass.get('.proof-story')!.textContent;
      expect(storyText.split('\n')).toHaveLength(5);
      vi.advanceTimersByTime(500);
      dom.byClass.get('.proof-copy-btn')!.dispatch('click');
      await Promise.resolve();
      await Promise.resolve();
      expect(writes[2]).toBe(storyText);
      expect(storyText).toContain('R1 🟩 ◆');
      expect(writes[2]).not.toBe(expectedUrl);
      vi.advanceTimersByTime(1300);
      expect(linkButton.textContent).toBe('COPY LINK');
      expect(dom.byClass.get('.proof-copy-btn')?.textContent).toBe('COPIED');
      vi.advanceTimersByTime(500);
      expect(dom.byClass.get('.proof-copy-btn')?.textContent).toBe('COPY');
    } finally {
      drawSpy.mockRestore();
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it('never copies stale links after suppression or a card transition', async () => {
    const dom = makeFakeDom();
    vi.useFakeTimers();
    vi.stubEnv('VITE_SHARE_BASE_URL', '');
    const writes: string[] = [];
    let deferWrite = false;
    const pendingWrite: { resolve?: () => void } = {};
    const location = { href: 'http://localhost:5173/' };
    vi.stubGlobal('document', dom.doc);
    vi.stubGlobal('navigator', {
      clipboard: {
        writeText: (text: string) => {
          writes.push(text);
          return deferWrite ? new Promise<void>((resolve) => { pendingWrite.resolve = resolve; }) : Promise.resolve();
        },
      },
    });
    vi.stubGlobal('window', {
      location,
      matchMedia: () => ({ matches: false, addEventListener: () => {} }),
      setTimeout: (callback: TimerHandler, delay?: number) => globalThis.setTimeout(callback, delay) as unknown as number,
      clearTimeout: (timerId: number) => globalThis.clearTimeout(timerId),
    });
    try {
      const card = new ProofCardOverlay(dom.makeEl('div') as unknown as HTMLElement, {
        onRetry: () => {},
        onLeaderboardUpdated: () => {},
      });
      const linkButton = dom.byClass.get('.proof-copy-link-btn');
      expect(linkButton).toBeDefined();
      if (!linkButton) return;
      const qrCanvas = dom.byClass.get('.proof-qr-canvas')!;
      const qrMeta = dom.byClass.get('.proof-qr-meta')!;

      card.show(makeSnapshot({}), []);
      expect(linkButton.hidden).toBe(true);
      expect(linkButton.disabled).toBe(true);
      expect(qrCanvas.hidden).toBe(true);
      expect(qrMeta.textContent).toBe('SET SHARE URL TO ENABLE SHARING');
      linkButton.dispatch('click');
      await Promise.resolve();
      expect(writes).toEqual([]);

      location.href = 'http://192.168.1.9:5173/';
      card.show(makeSnapshot({}), []);
      expect(linkButton.hidden).toBe(true);
      expect(qrCanvas.hidden).toBe(true);
      expect(qrMeta.textContent).toBe('SET SHARE URL TO ENABLE SHARING');

      location.href = 'https://mirror-breach.pages.dev/';
      card.show(makeSnapshot({}), []);
      const publicUrl = 'https://mirror-breach.pages.dev/?seed=2026-12-25-09&score=15000&rounds=1&grazes=1';
      linkButton.dispatch('click');
      await Promise.resolve();
      await Promise.resolve();
      expect(writes).toEqual([publicUrl]);

      card.showSharedResult({ seedKey: '2026-12-25-09', score: 4320, roundsCleared: 2, grazes: 1 });
      expect(linkButton.hidden).toBe(true);
      expect(linkButton.disabled).toBe(true);
      expect(qrCanvas.hidden).toBe(true);
      linkButton.dispatch('click');
      await Promise.resolve();
      expect(writes).toEqual([publicUrl]);

      card.show(makeSnapshot({}), []);
      deferWrite = true;
      linkButton.dispatch('click');
      await Promise.resolve();
      expect(pendingWrite.resolve).toBeDefined();
      card.hide();
      card.show(makeSnapshot({ bankedScore: 4200 }), []);
      expect(linkButton.textContent).toBe('COPY LINK');
      pendingWrite.resolve?.();
      await Promise.resolve();
      await Promise.resolve();
      expect(linkButton.textContent).toBe('COPY LINK');
      expect(writes).toEqual([
        publicUrl,
        publicUrl,
      ]);
      card.hide();
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });

  it('keeps COPY LINK available when QR drawing fails and cleans up failed clipboard fallback', async () => {
    const dom = makeFakeDom();
    dom.setCtxAvailable(false);
    vi.useFakeTimers();
    vi.stubEnv('VITE_SHARE_BASE_URL', '');
    const writes: string[] = [];
    let rejectWrites = false;
    const writeText = async (text: string): Promise<void> => {
      writes.push(text);
      if (rejectWrites) throw new Error('clipboard denied');
    };
    vi.stubGlobal('document', dom.doc);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    vi.stubGlobal('window', {
      location: { href: 'https://mirror-breach.pages.dev/' },
      matchMedia: () => ({ matches: false, addEventListener: () => {} }),
      setTimeout: (callback: TimerHandler, delay?: number) => globalThis.setTimeout(callback, delay) as unknown as number,
      clearTimeout: (timerId: number) => globalThis.clearTimeout(timerId),
    });
    try {
      const card = new ProofCardOverlay(dom.makeEl('div') as unknown as HTMLElement, {
        onRetry: () => {},
        onLeaderboardUpdated: () => {},
      });
      card.show(makeSnapshot({}), []);
      const linkButton = dom.byClass.get('.proof-copy-link-btn');
      expect(linkButton).toBeDefined();
      if (!linkButton) return;
      const expectedUrl = 'https://mirror-breach.pages.dev/?seed=2026-12-25-09&score=15000&rounds=1&grazes=1';
      expect(dom.byClass.get('.proof-qr-meta')?.textContent).toBe('QR UNAVAILABLE');
      expect(linkButton.hidden).toBe(false);
      expect(linkButton.disabled).toBe(false);
      linkButton.dispatch('click');
      await Promise.resolve();
      await Promise.resolve();
      expect(writes).toEqual([expectedUrl]);

      const priorFocus = dom.makeEl('button');
      priorFocus.focus();
      rejectWrites = true;
      linkButton.dispatch('click');
      await Promise.resolve();
      await Promise.resolve();
      expect(linkButton.textContent).toBe('COPY FAILED');
      expect(dom.getBodyChildren().some((child) => child.tagName === 'TEXTAREA')).toBe(false);
      expect(dom.getActive()).toBe(priorFocus);

      dom.byClass.get('.proof-copy-btn')!.dispatch('click');
      await Promise.resolve();
      await Promise.resolve();
      expect(dom.byClass.get('.proof-copy-btn')?.textContent).toBe('SELECT');
      expect(dom.getBodyChildren().some((child) => child.tagName === 'TEXTAREA')).toBe(false);
      expect(dom.getActive()).toBe(priorFocus);
      card.hide();
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });

  it('renders the elapsed summary as one span while preserving copyable story text', () => {
    const dom = makeFakeDom();
    const prevDoc = (globalThis as { document?: unknown }).document;
    (globalThis as { document?: unknown }).document = dom.doc;
    try {
      const history: RoundHistoryEntry[] = [
        { round: 1, cleared: false, secondsRemaining: 10.4, grazes: 0, shardsCollected: 0, bankedScore: 0 },
      ];
      const snapshot = makeSnapshot({
        phase: 'caught',
        bankedScore: 4320,
        totalTimeElapsedS: 4.6,
        history,
      });
      const card = new ProofCardOverlay(dom.makeEl('div') as unknown as HTMLElement, {
        onRetry: () => {},
        onLeaderboardUpdated: () => {},
      });
      card.show(snapshot, []);
      const story = dom.byClass.get('.proof-story')!;
      const summary = dom.byClass.get('.proof-story-summary');
      expect(summary).toBeDefined();
      if (!summary) return;
      expect(summary.textContent).toBe('(4.6s / ⚡0)');
      expect(story.textContent).toBe(formatRunStoryGrid(history, snapshot.seedKey, 4320, 4.6, 'CAUGHT'));
      expect(dom.byClass.get('.proof-stats')?.textContent).toContain('4.6s elapsed');
    } finally {
      if (prevDoc === undefined) delete (globalThis as { document?: unknown }).document;
      else (globalThis as { document?: unknown }).document = prevDoc;
    }
  });

  it('keeps keyboard mute focus but releases pointer focus', () => {
    const dom = makeFakeDom();
    const prevDoc = (globalThis as { document?: unknown }).document;
    (globalThis as { document?: unknown }).document = dom.doc;
    try {
      let toggles = 0;
      const hud = new HudOverlay(dom.makeEl('div') as unknown as HTMLElement, dom.makeEl('div') as unknown as HTMLElement, {
        onToggleMute: () => { toggles += 1; },
        onStartFromAttract: () => {},
      });
      const mute = dom.byClass.get('.hud-mute-btn')!;
      mute.focus();
      mute.dispatch('click', { detail: 0 });
      mute.dispatch('click', { detail: 0 });
      expect(toggles).toBe(2);
      expect(dom.getActive()).toBe(mute);

      mute.dispatch('click', { detail: 1 });
      expect(toggles).toBe(3);
      expect(dom.getActive()).toBeNull();
      void hud;
    } finally {
      if (prevDoc === undefined) delete (globalThis as { document?: unknown }).document;
      else (globalThis as { document?: unknown }).document = prevDoc;
    }
  });

  it('shows keyboard guidance and hides the Attract overlay behind shared results', () => {
    const dom = makeFakeDom();
    const prevDoc = (globalThis as { document?: unknown }).document;
    (globalThis as { document?: unknown }).document = dom.doc;
    try {
      const topRoot = dom.makeEl('div');
      const stageRoot = dom.makeEl('div');
      const hud = new HudOverlay(topRoot as unknown as HTMLElement, stageRoot as unknown as HTMLElement, {
        onToggleMute: () => {},
        onStartFromAttract: () => {},
      });
      const row: LeaderboardEntry = {
        initials: 'AAA',
        score: 300,
        fullBreach: false,
        roundsCleared: 0,
        grazes: 0,
        totalTimeS: 12,
        seedKey: '2026-12-25-09',
        timestamp: 1,
      };
      const snapshot = makeSnapshot({ isAttract: true, phase: 'attract', seedKey: row.seedKey });
      hud.update(snapshot, [row], false);

      const attract = dom.byClass.get('.attract-overlay')!;
      const cta = dom.byClass.get('.attract-cta-wrap')!;
      const note = dom.byClass.get('.attract-play-note');
      expect(note?.textContent).toBe('Playing requires a desktop or booth keyboard (WASD / arrows).');
      expect(dom.byClass.get('.attract-seed')?.textContent).toBe('2026-12-25-09');
      expect(dom.byClass.get('.hud-banner')?.textContent).toBe('PAST PATHS BECOME GHOSTS · SHARDS RESET DASH · FLANK-DASH GHOSTS TO SHATTER');
      expect(stageRoot.dataset.attract).toBe('true');
      expect(dom.byClass.get('.attract-list')?.children[0]?.children.map((cell) => cell.textContent))
        .toEqual(['#1', 'AAA', 'R0', '300']);

      hud.update(snapshot, [row], false, false, false, null, true);
      expect(attract.hidden).toBe(false);
      expect(cta.hidden).toBe(true);
      hud.update(snapshot, [row], false, false, false, null, false);
      expect(cta.hidden).toBe(false);

      hud.update(snapshot, [row], false, true);
      expect(topRoot.dataset.shared).toBe('true');
      expect(stageRoot.dataset.attract).toBe('false');
      expect(attract.hidden).toBe(true);
      expect(cta.hidden).toBe(true);
      hud.update(makeSnapshot({ isAttract: true, phase: 'rewinding', seedKey: row.seedKey }), [row], false, true);
      expect(attract.hidden).toBe(true);
      expect(cta.hidden).toBe(true);
      hud.update(snapshot, [row], false, false);
      expect(topRoot.dataset.shared).toBe('false');
      expect(stageRoot.dataset.attract).toBe('true');
      expect(attract.hidden).toBe(false);
      expect(cta.hidden).toBe(false);
    } finally {
      if (prevDoc === undefined) delete (globalThis as { document?: unknown }).document;
      else (globalThis as { document?: unknown }).document = prevDoc;
    }
  });

  it('prompts zero-point runs to collect a shard or core when the board is empty', () => {
    const dom = makeFakeDom();
    const prevDoc = (globalThis as { document?: unknown }).document;
    (globalThis as { document?: unknown }).document = dom.doc;
    try {
      const card = new ProofCardOverlay(dom.makeEl('div') as unknown as HTMLElement, {
        onRetry: () => {},
        onLeaderboardUpdated: () => {},
      });
      card.show(makeSnapshot({ phase: 'caught', bankedScore: 0, comboMult: 1 }), []);
      expect(dom.byClass.get('.proof-delta')?.textContent).toBe('GRAB A SHARD OR REACH THE CORE → EXIT TO CLAIM #1');
      card.show(makeSnapshot({ phase: 'caught', bankedScore: 0, comboMult: 3 }), []);
      expect(dom.byClass.get('.proof-delta')?.textContent).toContain('GRAZES BOOST x3');
      expect(dom.byClass.get('.proof-delta')?.textContent).toContain('SHARD +300 OR CORE → EXIT');
      expect(EMPTY_LEADERBOARD_TEXT).toBe('NO BREACHES YET — CLAIM #1');
    } finally {
      if (prevDoc === undefined) delete (globalThis as { document?: unknown }).document;
      else (globalThis as { document?: unknown }).document = prevDoc;
    }
  });

  it('serializes two Check-In tabs on the same seed and rechecks both ACE and auto P01 under lock', async () => {
    const seed = '2026-12-26-15';
    const confirmed: string[] = [];
    const queued: Array<() => void> = [];
    const locks = { request: (name: string, run: () => void) => {
      expect(name).toBe(`mirror-breach:claimed:${seed}`);
      return new Promise<void>(resolve => queued.push(() => { run(); resolve(); }));
    } };
    vi.stubGlobal('navigator', { locks });
    vi.stubGlobal('localStorage', new MemoryStorage());
    try {
      const tabs = [0, 1].map(() => {
        const dom = makeFakeDom();
        vi.stubGlobal('document', dom.doc);
        const overlay = new CheckInOverlay(document.createElement('div'), {
          onConfirm: session => confirmed.push(session.callsign), onCancel: vi.fn(),
        });
        return { overlay, input: dom.byClass.get('.checkin-input')!, error: dom.byClass.get('.checkin-error')! };
      });
      for (const value of ['ACE', '']) {
        for (const { overlay, input } of tabs) {
          overlay.open(seed);
          input.value = value;
          overlay.submitFromExternal();
        }
        expect(queued).toHaveLength(2);
        for (const run of queued.splice(0)) run();
        await Promise.resolve();
        if (value) {
          expect(confirmed).toEqual(['ACE']);
          expect(tabs[1]!.error.textContent).toBe('CALLSIGN TAKEN — PICK ANOTHER');
          expect(tabs[1]!.overlay.isVisible()).toBe(true);
        }
      }
      expect(confirmed).toEqual(['ACE', 'P01', 'P02']);
      const { overlay } = tabs[0]!;
      overlay.open(seed);
      overlay.submitFromExternal();
      overlay.hide();
      queued.shift()!();
      expect(confirmed).toHaveLength(3);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('shows both Check-In prompts and submits on Space unconditionally for empty and 1-3 char input', () => {
    const dom = makeFakeDom();
    vi.stubGlobal('document', dom.doc);
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('localStorage', new MemoryStorage());
    try {
      const onConfirm = vi.fn();
      const overlay = new CheckInOverlay(document.createElement('div'), { onConfirm, onCancel: vi.fn() });
      overlay.open('2026-12-26-15');
      expect.soft(dom.byClass.get('.checkin-backdrop')!.innerHTML).toContain('ENTER / SPACE · A / START');
      const input = dom.byClass.get('.checkin-input')!;
      const error = dom.byClass.get('.checkin-error')!;

      const preventPartial = vi.fn();
      input.value = 'WD';
      input.dispatch('keydown', { key: ' ', code: 'Space', preventDefault: preventPartial });
      expect(preventPartial).toHaveBeenCalledOnce();
      expect(onConfirm).not.toHaveBeenCalled();
      expect(error.hidden).toBe(false);
      expect(error.textContent).toBe('ENTER 3 CHARACTERS (A–Z, 0–9)');

      const preventValid = vi.fn();
      input.value = 'WAS';
      input.dispatch('keydown', { key: ' ', code: 'Space', preventDefault: preventValid });
      expect(preventValid).toHaveBeenCalledOnce();
      expect(onConfirm).toHaveBeenCalledWith(expect.objectContaining({ callsign: 'WAS' }));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('keeps Check-In open when synchronous claim storage fails', () => {
    const dom = makeFakeDom();
    vi.stubGlobal('document', dom.doc);
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } });
    try {
      const onConfirm = vi.fn();
      const overlay = new CheckInOverlay(document.createElement('div'), { onConfirm, onCancel: vi.fn() });
      for (const value of ['ACE', '']) {
        overlay.open('2026-12-26-15');
        dom.byClass.get('.checkin-input')!.value = value;
        overlay.submitFromExternal();
        expect(onConfirm).not.toHaveBeenCalled();
        expect(overlay.isVisible()).toBe(true);
        expect(dom.byClass.get('.checkin-error')!.hidden).toBe(false);
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('validates check-in callsigns, auto-saves sessions with PB dedup, and displays timeout/R4 copy accurately', () => {
    vi.stubGlobal('navigator', {});
    const dom = makeFakeDom();
    const prevDoc = (globalThis as { document?: unknown }).document;
    const prevStorage = (globalThis as { localStorage?: unknown }).localStorage;
    const mem = new MemoryStorage();
    let failWrites = false;
    (globalThis as { document?: unknown }).document = dom.doc;
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: (k: string) => mem.getItem(k),
      setItem: (k: string, v: string) => {
        if (failWrites) throw new Error('QuotaExceededError');
        mem.setItem(k, v);
      },
    };

    try {
      const topRoot = dom.makeEl('div');
      const stageRoot = dom.makeEl('div');
      let updates = 0;
      let newPlayerClicks = 0;
      const card = new ProofCardOverlay(stageRoot as unknown as HTMLElement, {
        onRetry: () => {},
        onNewPlayer: () => { newPlayerClicks += 1; },
        onLeaderboardUpdated: () => { updates += 1; },
      });
      const confirmed: Array<{ sessionId: string; callsign: string; seedKey: string }> = [];
      let cancelled = 0;
      const checkIn = new CheckInOverlay(stageRoot as unknown as HTMLElement, {
        onConfirm: (session) => { confirmed.push(session); },
        onCancel: () => { cancelled += 1; },
      });
      const board = makeFixtureBoard('2026-12-25-09');
      const checkInInput = dom.byClass.get('.checkin-input')!;
      const checkInError = dom.byClass.get('.checkin-error')!;
      const note = dom.byClass.get('.proof-saved-note')!;
      const outcome = dom.byClass.get('.proof-outcome')!;
      const stats = dom.byClass.get('.proof-stats')!;
      const story = dom.byClass.get('.proof-story')!;
      const layout = dom.byClass.get('.proof-card')!;

      // Timeout outcome and story use the engine's actual end reason.
      card.show(makeSnapshot({ phase: 'caught', round: 1, bannerText: 'TIME EXPIRED — ROUND 1' }), board);
      expect(outcome.textContent).toBe('TIME EXPIRED — ROUND 1');
      expect(stats.textContent).toContain('1 GRAZE  |');
      expect(story.textContent?.split('\n')[0]).toContain(' TIME EXPIRED ');
      card.show(makeSnapshot({ phase: 'caught', bannerText: 'TIME CAP — 60s REACHED' }), board);
      expect(story.textContent?.split('\n')[0]).toContain(' TIME CAP ');
      card.show(makeSnapshot({ phase: 'caught', bannerText: null }), board);
      expect(story.textContent?.split('\n')[0]).toContain(' CAUGHT ');
      card.show(makeSnapshot({ phase: 'summary' }), board);
      expect(story.textContent?.split('\n')[0]).toContain(' CLEAR ');

      card.showSharedResult({ seedKey: '2026-12-25-09', score: 4320, roundsCleared: 2, grazes: 1 });
      expect(layout.classList.contains('proof-card--shared')).toBe(true);
      expect(dom.byClass.get('.proof-delta')?.textContent).toBe('READ-ONLY SNAPSHOT');
      expect(stats.textContent).toContain('1 GRAZE  |');
      expect(stats.textContent).not.toContain('elapsed');
      card.showSharedResult({ seedKey: '2026-12-25-09', score: 4320, roundsCleared: 2, grazes: 1, callsign: 'C9X' });
      expect(dom.byClass.get('.proof-delta')?.textContent).toBe('AGENT C9X · READ-ONLY SNAPSHOT');
      card.show(makeSnapshot({ history: [{ ...makeSnapshot({}).history[0]!, grazes: 2 }] }), board);
      expect(layout.classList.contains('proof-card--shared')).toBe(false);
      expect(stats.textContent).toContain('2 GRAZES  |');

      // Check-in validates length, blocklist, and taken callsigns; Escape cancels cleanly.
      saveLeaderboard('2026-12-25-09', board, mem);
      checkIn.open('2026-12-25-09');
      expect(checkIn.isTyping()).toBe(true);
      checkInInput.value = 'A';
      checkInInput.dispatch('keydown', { key: 'Enter' });
      expect(confirmed).toHaveLength(0);
      expect(checkInError.hidden).toBe(false);
      checkInInput.value = 'AAA';
      checkInInput.dispatch('keydown', { key: 'Enter' });
      expect(checkInError.textContent).toContain('TAKEN');
      checkInInput.value = 'FCK';
      checkInInput.dispatch('keydown', { key: 'Enter' });
      expect(checkInError.textContent).toContain('BLOCKED');
      checkInInput.dispatch('keydown', { key: 'Escape' });
      expect(cancelled).toBe(1);

      // Empty Space/Enter triggers 1-tap auto-assigned P01.
      checkIn.open('2026-12-25-09');
      checkInInput.value = '';
      checkInInput.dispatch('keydown', { key: ' ', code: 'Space' });
      expect(confirmed).toHaveLength(1);
      expect(confirmed[0]?.callsign).toBe('P01');

      // Failed storage write preserves in-memory board and shows "Session only."
      failWrites = true;
      const session = { sessionId: 'sess-rm9', callsign: 'RM9', seedKey: '2026-12-25-09' };
      card.show(makeSnapshot({ phase: 'summary', bankedScore: 15000 }), board, session);
      expect(updates).toBe(1);
      expect(note.textContent).toContain('Session only.');
      expect(note.dataset.warning).toBe('true');

      // Successful write auto-saves, upgrades PB on higher score, keeps PB on lower score.
      failWrites = false;
      const ab1 = { sessionId: 'sess-ab1', callsign: 'AB1', seedKey: '2026-12-25-09' };
      card.show(
        makeSnapshot({
          phase: 'summary',
          round: 4,
          bankedScore: 16000,
          bannerText: 'FULL BREACH — ×2 BONUS',
          history: [1, 2, 3, 4].map((r) => ({
            round: r as 1 | 2 | 3 | 4,
            cleared: true,
            secondsRemaining: 8,
            grazes: 1,
            shardsCollected: 0,
            bankedScore: 4000,
          })),
        }),
        board,
        ab1,
      );
      expect(outcome.textContent).toBe('FULL BREACH x2');
      expect(updates).toBe(2);
      expect(note.textContent).toContain('AUTO-SAVED AB1 AS #1');
      expect(loadLeaderboard('2026-12-25-09', mem)[0]?.initials).toBe('AB1');

      const withAb1 = loadLeaderboard('2026-12-25-09', mem);
      card.show(makeSnapshot({ phase: 'caught', bankedScore: 2000 }), withAb1, ab1);
      expect(note.textContent).toContain('PERSONAL BEST KEPT');
      expect(loadLeaderboard('2026-12-25-09', mem)[0]?.score).toBe(16000);

      dom.byClass.get('.proof-new-player-btn')!.dispatch('click');
      expect(newPlayerClicks).toBe(1);

      // HUD keeps the Attract hook in the reserved strip and displays AGENT: XXX during player runs.
      const hud = new HudOverlay(topRoot as unknown as HTMLElement, stageRoot as unknown as HTMLElement, {
        onToggleMute: () => {},
        onStartFromAttract: () => {},
      });
      const bannerSlot = dom.byClass.get('.hud-banner-slot')!;
      const bannerEl = dom.byClass.get('.hud-banner')!;
      const attractCta = dom.byClass.get('.attract-cta-wrap')!;
      const attractPrompt = dom.byClass.get('.attract-prompt')!;
      const topBar = dom.byClass.get('.hud-topbar')!;
      expect(topRoot.children.includes(bannerSlot)).toBe(true);
      expect(stageRoot.children.includes(bannerEl)).toBe(false);

      hud.update(makeSnapshot({ isAttract: true, phase: 'attract' }), board, false);
      expect(topBar.dataset.mode).toBe('attract');
      expect(bannerEl.textContent).toBe('PAST PATHS BECOME GHOSTS · SHARDS RESET DASH · FLANK-DASH GHOSTS TO SHATTER');
      expect(attractPrompt.textContent).toBe('PRESS SPACE OR A MOVEMENT KEY TO BREACH');
      expect(attractCta.hidden).toBe(false);
      hud.update(makeSnapshot({ isAttract: true, phase: 'attract' }), board, false, true);
      expect(attractCta.hidden).toBe(true);
      hud.update(makeSnapshot({ isAttract: true, phase: 'attract' }), board, false, false);
      expect(attractCta.hidden).toBe(false);

      hud.update(makeSnapshot({ phase: 'playing', coreCollected: false }), board, false);
      expect(topBar.dataset.mode).toBe('player');
      expect(stageRoot.dataset.attract).toBe('false');
      expect(bannerEl.textContent).toBe('GRAB GOLD CORE → REACH EXIT');
      hud.update(makeSnapshot({ phase: 'playing', coreCollected: true }), board, false);
      expect(bannerEl.textContent).toContain('EXIT');

      for (const r of [1, 2, 3] as const) {
        hud.update(makeSnapshot({ phase: 'rewinding', round: r }), board, false);
        expect(bannerEl.textContent).toBe(`REWINDING — GHOST 0${r} LOCKED FOR R${r + 1}`);
      }
      hud.update(makeSnapshot({ phase: 'rewinding', round: 4 }), board, false);
      expect(bannerEl.textContent).toBe('REWINDING — PREPARING FINAL TALLY');
      expect(bannerEl.dataset.accent).toBe('gold');

      // Empty vault state in HUD & ProofCard shows UNCLAIMED / CLAIM #1 copy and tracks live score.
      const paceTitle = dom.byClass.get('.hud-pace-title')!;
      const paceFill = dom.byClass.get('.hud-pace-fill')!;
      const paceLabel = dom.byClass.get('.hud-pace-label')!;
      const scoreLabel = dom.byClass.get('.hud-score-label')!;
      const attractList = dom.byClass.get('.attract-list')!;
      hud.update(makeSnapshot({ isAttract: true, phase: 'attract', bankedScore: 0 }), [], false);
      expect(paceTitle.textContent).toBe('DEMO PACE');
      expect(scoreLabel.textContent).toBe('DEMO SCORE');
      expect(paceFill.style.width).toBe('0.0%');
      expect(paceFill.dataset.leading).toBe('false');
      expect(attractList.children[0]?.textContent).toBe(EMPTY_LEADERBOARD_TEXT);

      hud.update(makeSnapshot({ isAttract: true, phase: 'rewinding', bankedScore: 20000 }), board, false);
      expect(scoreLabel.textContent).toBe('DEMO SCORE');
      expect(paceTitle.textContent).toBe('DEMO PACE');
      expect(paceLabel.textContent).not.toContain('NEW #1');

      hud.update(makeSnapshot({ phase: 'playing', bankedScore: 2400 }), [], false);
      expect(scoreLabel.textContent).toBe('SCORE');
      expect(paceTitle.textContent).toBe('VAULT RECORD: UNCLAIMED');
      expect(paceFill.style.width).toBe('100.0%');
      expect(paceFill.dataset.leading).toBe('true');
      expect(paceLabel.textContent).toContain('2,400');

      const proofBoardList = dom.byClass.get('.proof-board-list')!;
      card.show(makeSnapshot({ phase: 'summary', bankedScore: 500 }), []);
      expect(proofBoardList.children[0]?.textContent).toBe(EMPTY_LEADERBOARD_TEXT);
      expect(dom.byClass.get('.hud-agent-tag')?.hidden).toBe(true);
      hud.update(makeSnapshot({ phase: 'playing', bankedScore: 2400 }), [], false, false, false, 'ACE');
      const agentTag = dom.byClass.get('.hud-agent-tag')!;
      expect(agentTag.hidden).toBe(false);
      expect(agentTag.textContent).toBe('AGENT: ACE');
      const topBarHtml = dom.byClass.get('.hud-topbar')?.innerHTML ?? '';
      const metaStart = topBarHtml.indexOf('hud-meta-row');
      const agentPos = topBarHtml.indexOf('hud-agent-tag');
      expect(agentPos).toBeGreaterThan(topBarHtml.indexOf('hud-title'));
      expect(agentPos).toBeLessThan(metaStart);

      // Dash cooldown gauge reflects active dash and cooldown charge progress.
      const dashFill = dom.byClass.get('.hud-dash-fill')!;
      hud.update(makeSnapshot({ phase: 'playing', dashCooldownProgress: 0.4, isDashing: false }), board, false);
      expect(dashFill.style.width).toBe('40.0%');
      expect(dashFill.dataset.ready).toBe('false');
      hud.update(makeSnapshot({ phase: 'playing', dashCooldownProgress: 1, isDashing: true }), board, false);
      expect(dashFill.style.width).toBe('100.0%');
      expect(dashFill.dataset.dashing).toBe('true');
    } finally {
      (globalThis as { document?: unknown }).document = prevDoc;
      (globalThis as { localStorage?: unknown }).localStorage = prevStorage;
    }
  });

  it('saves the submitted #1 replay independently so a rival quota error cannot block Top 5', () => {
    const dom = makeFakeDom();
    const prevDoc = (globalThis as { document?: unknown }).document;
    const prevStorage = (globalThis as { localStorage?: unknown }).localStorage;
    const storage = new MemoryStorage();
    let rivalWrites = 0;
    (globalThis as { document?: unknown }).document = dom.doc;
    (globalThis as { localStorage?: unknown }).localStorage = {
      getItem: (key: string) => storage.getItem(key),
      setItem: (key: string, value: string) => {
        if (key.startsWith('mirror-breach:rival:')) {
          rivalWrites += 1;
          throw new Error('QuotaExceededError');
        }
        storage.setItem(key, value);
      },
    };

    try {
      const card = new ProofCardOverlay(dom.makeEl('div') as unknown as HTMLElement, {
        onRetry: () => {},
        onLeaderboardUpdated: () => {},
      });
      const tracks = [1, 2, 3, 4].map((round) => ({
        roundOrigin: round as 1 | 2 | 3 | 4,
        durationS: 6,
        frames: [[round * 100, round * 100, 0] as const],
        dashFrames: [round % 2 === 0],
      }));
      card.show(makeSnapshot({
        phase: 'summary',
        round: 4,
        history: [1, 2, 3, 4].map((round) => ({
          round: round as 1 | 2 | 3 | 4,
          cleared: true,
          secondsRemaining: 8,
          grazes: 0,
          shardsCollected: 0,
          bankedScore: 3750,
        })),
        ghostTracks: tracks,
      }), [], { sessionId: 'sess-ace', callsign: 'ACE', seedKey: '2026-12-25-09' });

      expect(storage.getItem('mirror-breach:lb:2026-12-25-09')).not.toBeNull();
      expect(rivalWrites).toBe(1);
      expect(dom.byClass.get('.proof-saved-note')?.textContent).toContain('AUTO-SAVED ACE AS #1');
    } finally {
      if (prevDoc === undefined) delete (globalThis as { document?: unknown }).document;
      else (globalThis as { document?: unknown }).document = prevDoc;
      vi.unstubAllGlobals();
      if (prevStorage === undefined) delete (globalThis as { localStorage?: unknown }).localStorage;
      else (globalThis as { localStorage?: unknown }).localStorage = prevStorage;
    }
  });
});
