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

export function sanitizeInitials(raw: string): string {
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3);
  return cleaned.padEnd(3, '_').replace(/_/g, '') || 'YOU';
}

export function seedDefaultBoard(seedKey: string): LeaderboardEntry[] {
  return SEED_DEMO_LEADERBOARD.map((entry) => ({
    ...entry,
    seedKey,
  }));
}

export function sortLeaderboard(entries: readonly LeaderboardEntry[]): LeaderboardEntry[] {
  return [...entries]
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.roundsCleared !== a.roundsCleared) return b.roundsCleared - a.roundsCleared;
      if (a.totalTimeS !== b.totalTimeS) return a.totalTimeS - b.totalTimeS;
      return a.timestamp - b.timestamp;
    })
    .slice(0, LEADERBOARD_LIMIT);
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

function isValidEntry(value: unknown): value is LeaderboardEntry {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v['initials'] === 'string' &&
    typeof v['score'] === 'number' &&
    Number.isFinite(v['score']) &&
    typeof v['fullBreach'] === 'boolean' &&
    typeof v['roundsCleared'] === 'number' &&
    typeof v['grazes'] === 'number' &&
    typeof v['totalTimeS'] === 'number' &&
    typeof v['seedKey'] === 'string' &&
    typeof v['timestamp'] === 'number'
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
    const valid = parsed.filter(isValidEntry);
    if (valid.length === 0) return seedDefaultBoard(seedKey);
    if (valid.length < LEADERBOARD_LIMIT) {
      const merged = [...valid, ...seedDefaultBoard(seedKey)].slice(0, LEADERBOARD_LIMIT * 2);
      return sortLeaderboard(merged);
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
): void {
  const store = resolveStorage(storage);
  if (!store) return;
  try {
    store.setItem(`${STORAGE_PREFIX}${seedKey}`, JSON.stringify(sortLeaderboard(board)));
  } catch {
    // Ignore quota or private-browsing storage errors.
  }
}

export function qualifiesForTop5(score: number, board: readonly LeaderboardEntry[]): boolean {
  if (score <= 0) return false;
  const sorted = sortLeaderboard(board);
  if (sorted.length < LEADERBOARD_LIMIT) return true;
  const fifth = sorted[LEADERBOARD_LIMIT - 1];
  return fifth === undefined ? true : score > fifth.score;
}

export function insertLeaderboardEntry(
  board: readonly LeaderboardEntry[],
  entry: LeaderboardEntry,
): LeaderboardEntry[] {
  return sortLeaderboard([...board, entry]);
}

export function computeProjectedRank(score: number, board: readonly LeaderboardEntry[]): number {
  const sorted = sortLeaderboard(board);
  for (let i = 0; i < sorted.length; i++) {
    if (score > sorted[i]!.score) return i + 1;
  }
  return sorted.length + 1;
}

export function computeRankDeltaText(score: number, board: readonly LeaderboardEntry[]): string {
  const sorted = sortLeaderboard(board);
  const first = sorted[0];
  if (!first || score > first.score) {
    return 'NEW #1 BOOTH RECORD!';
  }

  for (let i = 0; i < sorted.length; i++) {
    const entry = sorted[i]!;
    if (score === entry.score) {
      return `TIED FOR #${i + 1} BOOTH RECORD!`;
    }
    if (score > entry.score) {
      const above = sorted[i - 1]!;
      const diff = Math.max(1, Math.round(above.score - score));
      return `Only ${diff.toLocaleString('en-US')} pts behind #${i}!`;
    }
  }

  const lowest = sorted[sorted.length - 1]!;
  const diff = Math.max(1, Math.round(lowest.score - score));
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
