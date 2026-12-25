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
  parseSharedResult,
  qualifiesForTop5,
  resolveShareBaseUrl,
  sanitizeInitials,
  saveLeaderboard,
  SEED_DEMO_LEADERBOARD,
  type LeaderboardEntry,
  type StorageLike,
} from '../src/ui/leaderboard';
import { InactivityTracker } from '../src/ui/booth';
import { computePenalty, encodeQrMatrix } from '../src/ui/qr';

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

  it('expires abandoned initials after monotonic 12s inactivity while honoring real activity and exemptions', () => {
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
});
