import { TOTAL_ROUNDS, type RoundHistoryEntry, type RoundNumber } from '../engine/types';

export interface LeaderboardEntry {
  readonly initials: string;
  readonly score: number;
  readonly fullBreach: boolean;
  readonly roundsCleared: number;
  readonly grazes: number;
  readonly totalTimeS: number;
  readonly seedKey: string;
  readonly timestamp: number;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface SharedResult {
  readonly seedKey: string;
  readonly score: number;
  readonly roundsCleared: number;
  readonly grazes: number;
}

const SEED_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})-(\d{2})$/;
const INITIALS_RE = /^[A-Z0-9]{3}$/;
const UINT_RE = /^\d+$/;
const MAX_SHARED_SCORE = 1_000_000;
const MAX_SHARED_GRAZES = 999;

export const LEADERBOARD_LIMIT = 5;
const STORAGE_PREFIX = 'mirror-breach:lb:';

export const SEED_DEMO_LEADERBOARD: readonly LeaderboardEntry[] = [
  {
    initials: 'C9X',
    score: 14200,
    fullBreach: true,
    roundsCleared: 4,
    grazes: 6,
    totalTimeS: 28.4,
    seedKey: 'DEMO',
    timestamp: 1,
  },
  {
    initials: 'BLZ',
    score: 11850,
    fullBreach: true,
    roundsCleared: 4,
    grazes: 4,
    totalTimeS: 33.9,
    seedKey: 'DEMO',
    timestamp: 2,
  },
  {
    initials: 'VEX',
    score: 9420,
    fullBreach: true,
    roundsCleared: 4,
    grazes: 2,
    totalTimeS: 39.2,
    seedKey: 'DEMO',
    timestamp: 3,
  },
  {
    initials: 'KAI',
    score: 6840,
    fullBreach: false,
    roundsCleared: 3,
    grazes: 3,
    totalTimeS: 34.7,
    seedKey: 'DEMO',
    timestamp: 4,
  },
  {
    initials: 'NRD',
    score: 4320,
    fullBreach: false,
    roundsCleared: 2,
    grazes: 1,
    totalTimeS: 22.1,
    seedKey: 'DEMO',
    timestamp: 5,
  },
];

export function cleanInitialsInput(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3);
}

export function parseExactInitials(raw: string): string | null {
  const cleaned = cleanInitialsInput(raw);
  return INITIALS_RE.test(cleaned) ? cleaned : null;
}

export function sanitizeInitials(raw: string): string {
  return cleanInitialsInput(raw) || 'YOU';
}

export function seedDefaultBoard(seedKey: string): LeaderboardEntry[] {
  return SEED_DEMO_LEADERBOARD.map((entry) => ({
    ...entry,
    seedKey,
  }));
}

export function compareLeaderboardEntries(a: LeaderboardEntry, b: LeaderboardEntry): number {
  if (b.score !== a.score) return b.score - a.score;
  if (b.roundsCleared !== a.roundsCleared) return b.roundsCleared - a.roundsCleared;
  if (a.totalTimeS !== b.totalTimeS) return a.totalTimeS - b.totalTimeS;
  return a.timestamp - b.timestamp;
}

export function sortLeaderboard(entries: readonly LeaderboardEntry[]): LeaderboardEntry[] {
  return [...entries].sort(compareLeaderboardEntries).slice(0, LEADERBOARD_LIMIT);
}

function toCandidateEntry(candidate: LeaderboardEntry | number): LeaderboardEntry {
  if (typeof candidate !== 'number') return candidate;
  return {
    initials: 'YOU',
    score: candidate,
    fullBreach: false,
    roundsCleared: 0,
    grazes: 0,
    totalTimeS: Number.POSITIVE_INFINITY,
    seedKey: '',
    timestamp: Number.POSITIVE_INFINITY,
  };
}

function resolveStorage(explicit?: StorageLike | null): StorageLike | null {
  if (explicit !== undefined) return explicit;
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function isValidEntryForSeed(value: unknown, expectedSeedKey: string): value is LeaderboardEntry {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  const initials = v['initials'];
  const score = v['score'];
  const fullBreach = v['fullBreach'];
  const roundsCleared = v['roundsCleared'];
  const grazes = v['grazes'];
  const totalTimeS = v['totalTimeS'];
  const seedKey = v['seedKey'];
  const timestamp = v['timestamp'];

  return (
    typeof seedKey === 'string' &&
    seedKey === expectedSeedKey &&
    typeof initials === 'string' &&
    INITIALS_RE.test(initials) &&
    typeof score === 'number' &&
    Number.isFinite(score) &&
    score >= 0 &&
    score <= MAX_SHARED_SCORE &&
    typeof fullBreach === 'boolean' &&
    typeof roundsCleared === 'number' &&
    Number.isInteger(roundsCleared) &&
    roundsCleared >= 0 &&
    roundsCleared <= TOTAL_ROUNDS &&
    (!fullBreach || roundsCleared === TOTAL_ROUNDS) &&
    typeof grazes === 'number' &&
    Number.isInteger(grazes) &&
    grazes >= 0 &&
    grazes <= MAX_SHARED_GRAZES &&
    typeof totalTimeS === 'number' &&
    Number.isFinite(totalTimeS) &&
    totalTimeS >= 0 &&
    typeof timestamp === 'number' &&
    Number.isFinite(timestamp) &&
    timestamp >= 0
  );
}

function isSameEntry(a: LeaderboardEntry, b: LeaderboardEntry): boolean {
  return (
    a.initials === b.initials &&
    a.score === b.score &&
    a.fullBreach === b.fullBreach &&
    a.roundsCleared === b.roundsCleared &&
    a.grazes === b.grazes &&
    a.totalTimeS === b.totalTimeS &&
    a.seedKey === b.seedKey &&
    a.timestamp === b.timestamp
  );
}

export function loadLeaderboard(seedKey: string, storage?: StorageLike | null): LeaderboardEntry[] {
  const store = resolveStorage(storage);
  if (!store) return seedDefaultBoard(seedKey);

  try {
    const raw = store.getItem(`${STORAGE_PREFIX}${seedKey}`);
    if (!raw) return seedDefaultBoard(seedKey);
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return seedDefaultBoard(seedKey);
    const valid = parsed.filter((item): item is LeaderboardEntry => isValidEntryForSeed(item, seedKey));
    if (valid.length === 0) return seedDefaultBoard(seedKey);
    if (valid.length < LEADERBOARD_LIMIT) {
      const vacant = LEADERBOARD_LIMIT - valid.length;
      const absentDemoRows = seedDefaultBoard(seedKey).filter(
        (demo) => !valid.some((existing) => isSameEntry(existing, demo)),
      );
      return sortLeaderboard([...valid, ...absentDemoRows.slice(0, vacant)]);
    }
    return sortLeaderboard(valid);
  } catch {
    return seedDefaultBoard(seedKey);
  }
}

export function saveLeaderboard(
  seedKey: string,
  board: readonly LeaderboardEntry[],
  storage?: StorageLike | null,
): boolean {
  const store = resolveStorage(storage);
  if (!store) return false;
  try {
    store.setItem(`${STORAGE_PREFIX}${seedKey}`, JSON.stringify(sortLeaderboard(board)));
    return true;
  } catch {
    return false;
  }
}

export function qualifiesForTop5(
  candidate: LeaderboardEntry | number,
  board: readonly LeaderboardEntry[],
): boolean {
  const entry = toCandidateEntry(candidate);
  if (entry.score <= 0) return false;
  return computeProjectedRank(entry, board) <= LEADERBOARD_LIMIT;
}

export function insertLeaderboardEntry(
  board: readonly LeaderboardEntry[],
  entry: LeaderboardEntry,
): LeaderboardEntry[] {
  return sortLeaderboard([...board, entry]);
}

export function computeProjectedRank(
  candidate: LeaderboardEntry | number,
  board: readonly LeaderboardEntry[],
): number {
  const entry = toCandidateEntry(candidate);
  const sorted = sortLeaderboard(board);
  for (let i = 0; i < sorted.length; i++) {
    if (compareLeaderboardEntries(entry, sorted[i]!) < 0) return i + 1;
  }
  return sorted.length + 1;
}

export function computeRankDeltaText(
  candidate: LeaderboardEntry | number,
  board: readonly LeaderboardEntry[],
): string {
  const entry = toCandidateEntry(candidate);
  const sorted = sortLeaderboard(board);
  const first = sorted[0];
  if (!first || entry.score > first.score) {
    return 'NEW #1 BOOTH RECORD!';
  }

  const projectedRank = computeProjectedRank(entry, sorted);
  for (let i = 0; i < sorted.length; i++) {
    const existing = sorted[i]!;
    if (entry.score === existing.score) {
      if (typeof candidate === 'number' || projectedRank <= i + 1) {
        return `TIED FOR #${i + 1} BOOTH RECORD!`;
      }
      return `TIED #${i + 1} SCORE — LOST TIEBREAK`;
    }
    if (entry.score > existing.score) {
      const above = sorted[i - 1]!;
      const diff = Math.max(1, Math.round(above.score - entry.score));
      return `Only ${diff.toLocaleString('en-US')} pts behind #${i}!`;
    }
  }

  const lowest = sorted[sorted.length - 1]!;
  const diff = Math.max(1, Math.round(lowest.score - entry.score));
  return `Only ${diff.toLocaleString('en-US')} pts behind #${sorted.length}!`;
}

export function summarizeRunHistory(history: readonly RoundHistoryEntry[]): {
  roundsCleared: number;
  grazes: number;
} {
  let roundsCleared = 0;
  let grazes = 0;
  for (const item of history) {
    if (item.cleared) roundsCleared += 1;
    grazes += item.grazes;
  }
  return { roundsCleared, grazes };
}

export function formatRunStoryGrid(
  history: readonly RoundHistoryEntry[],
  seedKey: string,
  totalScore: number,
  totalTimeS: number,
  fullBreach: boolean,
): string {
  const byRound = new Map<RoundNumber, RoundHistoryEntry>();
  for (const entry of history) {
    byRound.set(entry.round, entry);
  }

  const totalGrazes = history.reduce((sum, entry) => sum + entry.grazes, 0);
  const statusTag = fullBreach ? 'BREACH x2' : 'CAUGHT';
  const lines: string[] = [
    `MIRROR BREACH ${seedKey} ${totalScore.toLocaleString('en-US')}pts ${statusTag} (${totalTimeS.toFixed(1)}s ⚡${totalGrazes})`,
  ];

  for (let r = 1; r <= TOTAL_ROUNDS; r++) {
    const round = r as RoundNumber;
    const rec = byRound.get(round);
    if (!rec) {
      lines.push(`R${round} ⬛ -- · --`);
      continue;
    }
    const statusIcon = rec.cleared ? '🟩' : '🟥';
    const shards = rec.shardsCollected > 0 ? '◆'.repeat(Math.min(2, rec.shardsCollected)) : '◇';
    const grazeText = `⚡${rec.grazes}`;
    const timeText = `${Math.max(0, rec.secondsRemaining).toFixed(1)}s`;
    lines.push(`R${round} ${statusIcon} ${shards} ${grazeText} ${timeText}`);
  }

  return lines.join('\n');
}

function isValidSeedKey(seed: string): boolean {
  const match = SEED_KEY_RE.exec(seed);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour < 0 || hour > 23) return false;
  const probe = new Date(Date.UTC(year, month - 1, day, hour));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day &&
    probe.getUTCHours() === hour
  );
}

function parseBoundedInt(raw: string | null, min: number, max: number): number | null {
  if (raw === null || !UINT_RE.test(raw)) return null;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) return null;
  return value;
}

export function parseSharedResult(search: string): SharedResult | null {
  const params = new URLSearchParams(search);
  const seed = params.get('seed');
  if (!seed || !isValidSeedKey(seed)) return null;
  const score = parseBoundedInt(params.get('score'), 0, MAX_SHARED_SCORE);
  const roundsCleared = parseBoundedInt(params.get('rounds'), 0, TOTAL_ROUNDS);
  const grazes = parseBoundedInt(params.get('grazes'), 0, MAX_SHARED_GRAZES);
  if (score === null || roundsCleared === null || grazes === null) return null;
  return { seedKey: seed, score, roundsCleared, grazes };
}

function normalizePublicShareBase(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    const host = url.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '[::1]' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      /^127\.\d+\.\d+\.\d+$/.test(host)
    ) {
      return null;
    }
    return `${url.origin}${url.pathname}`;
  } catch {
    return null;
  }
}

export function resolveShareBaseUrl(currentHref: string, configuredBase?: string): string | null {
  const trimmed = configuredBase?.trim();
  if (trimmed) {
    return normalizePublicShareBase(trimmed);
  }
  return normalizePublicShareBase(currentHref);
}

export function buildResultShareUrl(baseUrl: string, entry: LeaderboardEntry): string {
  const cleanBase = baseUrl.split('?')[0]?.split('#')[0] || 'https://mirror-breach.app/';
  const params = new URLSearchParams({
    seed: entry.seedKey,
    score: String(Math.round(entry.score)),
    rounds: String(entry.roundsCleared),
    grazes: String(entry.grazes),
  });
  return `${cleanBase}?${params.toString()}`;
}
