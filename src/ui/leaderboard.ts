import {
  MAX_GHOST_FRAMES,
  ROUND_DURATION_S,
  TOTAL_ROUNDS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  type GhostTrack,
  type RoundHistoryEntry,
  type RoundNumber,
} from '../engine/types';
import { formatSeconds } from '../time';

export interface LeaderboardEntry {
  readonly initials: string;
  readonly score: number;
  readonly fullBreach: boolean;
  readonly roundsCleared: number;
  readonly grazes: number;
  readonly totalTimeS: number;
  readonly seedKey: string;
  readonly timestamp: number;
  readonly sessionId?: string;
}

export interface ActiveSession {
  readonly sessionId: string;
  readonly callsign: string;
  readonly seedKey: string;
}

export type CallsignValidationError = 'invalid' | 'blocked' | 'taken' | 'full';
export type CallsignValidationResult =
  | { readonly ok: true; readonly callsign: string }
  | { readonly ok: false; readonly reason: CallsignValidationError; readonly message: string };

export type SubmitResultStatus = 'saved_new' | 'saved_pb' | 'kept_pb' | 'not_top5' | 'zero_score';
export interface SubmitSessionScoreResult {
  readonly status: SubmitResultStatus;
  readonly board: LeaderboardEntry[];
  readonly entry: LeaderboardEntry;
  readonly persisted: boolean;
  readonly isNewLeader: boolean;
  readonly rank: number | null;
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
  readonly callsign?: string;
}

export interface RivalRun {
  readonly initials: string;
  readonly score: number;
  readonly tracks: readonly GhostTrack[];
}

const SEED_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})-(\d{2})$/;
const INITIALS_RE = /^[A-Z0-9]{3}$/;
const UINT_RE = /^\d+$/;
const MAX_SHARED_SCORE = 1_000_000;
const MAX_SHARED_GRAZES = 999;
const MAX_RIVAL_PAYLOAD_CHARS = 15_000;

export const LEADERBOARD_LIMIT = 5;
export const EMPTY_LEADERBOARD_TEXT = 'NO BREACHES YET — CLAIM #1';
export const CALLSIGN_TAKEN_MSG = 'CALLSIGN TAKEN — PICK ANOTHER';
export const CALLSIGN_BLOCKED_MSG = 'CALLSIGN BLOCKED — PICK ANOTHER';
export const CALLSIGN_INVALID_MSG = 'ENTER 3 CHARACTERS (A–Z, 0–9)';
export const CALLSIGN_FULL_MSG = 'AUTO IDS FULL — ENTER 3 CHARS';
export const PERSONAL_BEST_KEPT_MSG = 'PERSONAL BEST KEPT';
const STORAGE_PREFIX = 'mirror-breach:lb:';
export const CLAIMED_STORAGE_PREFIX = 'mirror-breach:claimed:';
const RIVAL_STORAGE_PREFIX = 'mirror-breach:rival:';

const BLOCKED_CALLSIGNS = new Set([
  'ASS', 'A55', 'COK', 'CNT', 'CUM', 'DIC', 'DIK', 'FAG', 'FCK',
  'FUC', 'FUK', 'FUQ', 'FUX', 'GAY', 'JIZ', 'KKK', 'KYS', 'NGR',
  'NIG', 'PIS', 'SEX', 'SHT', 'STD', 'TIT', 'VAG', 'WTF',
]);

export function isCallsignBlocked(raw: string): boolean {
  return BLOCKED_CALLSIGNS.has(cleanInitialsInput(raw));
}

export function createActiveSession(callsign: string, seedKey: string): ActiveSession {
  const randomId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return {
    sessionId: randomId,
    callsign: cleanInitialsInput(callsign),
    seedKey,
  };
}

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

export function compareLeaderboardEntries(a: LeaderboardEntry, b: LeaderboardEntry): number {
  if (b.score !== a.score) return b.score - a.score;
  if (b.roundsCleared !== a.roundsCleared) return b.roundsCleared - a.roundsCleared;
  if (a.totalTimeS !== b.totalTimeS) return a.totalTimeS - b.totalTimeS;
  return a.timestamp - b.timestamp;
}

export function sortLeaderboard(entries: readonly LeaderboardEntry[]): LeaderboardEntry[] {
  const sorted = [...entries].sort(compareLeaderboardEntries);
  const seen = new Set<string>();
  const deduped: LeaderboardEntry[] = [];
  for (const entry of sorted) {
    if (seen.has(entry.initials)) continue;
    seen.add(entry.initials);
    deduped.push(entry);
    if (deduped.length >= LEADERBOARD_LIMIT) break;
  }
  return deduped;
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
  const sessionId = v['sessionId'];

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
    timestamp >= 0 &&
    (sessionId === undefined || (typeof sessionId === 'string' && sessionId.length > 0 && sessionId.length <= 64))
  );
}

export function loadLeaderboard(seedKey: string, storage?: StorageLike | null): LeaderboardEntry[] {
  const store = resolveStorage(storage);
  if (!store) return [];

  try {
    const raw = store.getItem(`${STORAGE_PREFIX}${seedKey}`);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid = parsed.filter((item): item is LeaderboardEntry => isValidEntryForSeed(item, seedKey));
    return sortLeaderboard(valid);
  } catch {
    return [];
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

export function loadClaimedCallsigns(
  seedKey: string,
  storage?: StorageLike | null,
  extraClaimed?: ReadonlySet<string>,
): Set<string> {
  const claimed = new Set<string>();
  const store = resolveStorage(storage);
  if (store) {
    try {
      const raw = store.getItem(`${CLAIMED_STORAGE_PREFIX}${seedKey}`);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (typeof item === 'string' && INITIALS_RE.test(item)) claimed.add(item);
          }
        }
      }
    } catch {
      // Ignore corrupt or blocked claimed storage; leaderboard rows still guard callsigns.
    }
  }
  for (const entry of loadLeaderboard(seedKey, storage)) {
    claimed.add(entry.initials);
  }
  if (extraClaimed) {
    for (const tag of extraClaimed) {
      if (INITIALS_RE.test(tag)) claimed.add(tag);
    }
  }
  return claimed;
}

export function claimCallsign(
  seedKey: string,
  callsign: string,
  storage?: StorageLike | null,
): boolean {
  const valid = parseExactInitials(callsign);
  if (!valid || isCallsignBlocked(valid)) return false;
  const store = resolveStorage(storage);
  if (!store) return false;
  try {
    const existing = new Set<string>();
    const raw = store.getItem(`${CLAIMED_STORAGE_PREFIX}${seedKey}`);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (typeof item === 'string' && INITIALS_RE.test(item)) existing.add(item);
        }
      }
    }
    if (existing.has(valid) || loadLeaderboard(seedKey, store).some(row => row.initials === valid)) return false;
    existing.add(valid);
    store.setItem(`${CLAIMED_STORAGE_PREFIX}${seedKey}`, JSON.stringify([...existing]));
    return true;
  } catch {
    return false;
  }
}

export function validateCallsign(
  raw: string,
  seedKey: string,
  storage?: StorageLike | null,
  extraClaimed?: ReadonlySet<string>,
): CallsignValidationResult {
  const callsign = parseExactInitials(raw);
  if (!callsign) {
    return { ok: false, reason: 'invalid', message: CALLSIGN_INVALID_MSG };
  }
  if (isCallsignBlocked(callsign)) {
    return { ok: false, reason: 'blocked', message: CALLSIGN_BLOCKED_MSG };
  }
  if (loadClaimedCallsigns(seedKey, storage, extraClaimed).has(callsign)) {
    return { ok: false, reason: 'taken', message: CALLSIGN_TAKEN_MSG };
  }
  return { ok: true, callsign };
}

export function allocateNextBoothCallsign(
  seedKey: string,
  storage?: StorageLike | null,
  extraClaimed?: ReadonlySet<string>,
): string | null {
  const claimed = loadClaimedCallsigns(seedKey, storage, extraClaimed);
  for (let i = 1; i <= 99; i++) {
    const tag = `P${String(i).padStart(2, '0')}`;
    if (!claimed.has(tag) && !BLOCKED_CALLSIGNS.has(tag)) return tag;
  }
  return null;
}

export function submitSessionScore(
  session: ActiveSession,
  entry: LeaderboardEntry,
  board: readonly LeaderboardEntry[],
  storage?: StorageLike | null,
): SubmitSessionScoreResult {
  const candidate: LeaderboardEntry = {
    ...entry,
    initials: session.callsign,
    seedKey: session.seedKey,
    sessionId: session.sessionId,
  };
  const current = sortLeaderboard(board);
  const existingIdx = current.findIndex((row) => row.initials === session.callsign);

  if (existingIdx !== -1) {
    const existing = current[existingIdx]!;
    if (existing.sessionId !== session.sessionId) {
      return {
        status: 'kept_pb',
        board: current,
        entry: existing,
        persisted: true,
        isNewLeader: false,
        rank: existingIdx + 1,
      };
    }
    if (compareLeaderboardEntries(candidate, existing) < 0) {
      const replaced = current.map((row, idx) => (idx === existingIdx ? candidate : row));
      const nextBoard = sortLeaderboard(replaced);
      const persisted = saveLeaderboard(session.seedKey, nextBoard, storage);
      const rank = nextBoard.findIndex((row) => row.initials === session.callsign) + 1;
      return {
        status: 'saved_pb',
        board: nextBoard,
        entry: candidate,
        persisted,
        isNewLeader: nextBoard[0]?.initials === session.callsign,
        rank: rank > 0 ? rank : null,
      };
    }
    return {
      status: 'kept_pb',
      board: current,
      entry: existing,
      persisted: true,
      isNewLeader: false,
      rank: existingIdx + 1,
    };
  }

  if (candidate.score <= 0) {
    return {
      status: 'zero_score',
      board: current,
      entry: candidate,
      persisted: false,
      isNewLeader: false,
      rank: null,
    };
  }

  if (!qualifiesForTop5(candidate, current)) {
    return {
      status: 'not_top5',
      board: current,
      entry: candidate,
      persisted: false,
      isNewLeader: false,
      rank: null,
    };
  }

  const nextBoard = sortLeaderboard([...current, candidate]);
  const persisted = saveLeaderboard(session.seedKey, nextBoard, storage);
  const rank = nextBoard.findIndex((row) => row.initials === session.callsign) + 1;
  return {
    status: 'saved_new',
    board: nextBoard,
    entry: candidate,
    persisted,
    isNewLeader: nextBoard[0]?.initials === session.callsign,
    rank: rank > 0 ? rank : null,
  };
}

function isValidRivalTrack(value: unknown, index: number): value is GhostTrack {
  if (!value || typeof value !== 'object') return false;
  const track = value as Record<string, unknown>;
  const frames = track['frames'];
  return (
    track['roundOrigin'] === index + 1 &&
    typeof track['durationS'] === 'number' &&
    Number.isFinite(track['durationS']) &&
    track['durationS'] >= 0 &&
    track['durationS'] <= ROUND_DURATION_S &&
    Array.isArray(frames) &&
    frames.length > 0 &&
    frames.length <= MAX_GHOST_FRAMES &&
    frames.every((frame) =>
      Array.isArray(frame) &&
      frame.length === 3 &&
      frame.every((n) => Number.isInteger(n) && Number.isFinite(n)) &&
      frame[0] >= -WORLD_WIDTH && frame[0] <= WORLD_WIDTH * 2 &&
      frame[1] >= -WORLD_HEIGHT && frame[1] <= WORLD_HEIGHT * 2 &&
      frame[2] >= -720 && frame[2] <= 720
    )
  );
}

function isValidRivalRun(value: unknown): value is RivalRun {
  if (!value || typeof value !== 'object') return false;
  const run = value as Record<string, unknown>;
  const tracks = run['tracks'];
  return (
    Object.keys(run).sort().join(',') === 'initials,score,tracks' &&
    typeof run['initials'] === 'string' &&
    INITIALS_RE.test(run['initials']) &&
    typeof run['score'] === 'number' &&
    Number.isInteger(run['score']) &&
    run['score'] >= 0 &&
    run['score'] <= MAX_SHARED_SCORE &&
    Array.isArray(tracks) &&
    tracks.length <= TOTAL_ROUNDS &&
    tracks.every((track, index) => isValidRivalTrack(track, index))
  );
}

export function loadRivalRun(seedKey: string, storage?: StorageLike | null): RivalRun | null {
  const store = resolveStorage(storage);
  if (!store || !SEED_KEY_RE.test(seedKey)) return null;
  try {
    const raw = store.getItem(`${RIVAL_STORAGE_PREFIX}${seedKey}`);
    if (!raw || raw.length >= MAX_RIVAL_PAYLOAD_CHARS) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isValidRivalRun(parsed)) return null;
    return {
      initials: parsed.initials,
      score: parsed.score,
      tracks: parsed.tracks.map(({ roundOrigin, durationS, frames }) => ({
        roundOrigin,
        durationS,
        frames,
      })),
    };
  } catch {
    return null;
  }
}

export function saveRivalRun(seedKey: string, rival: RivalRun, storage?: StorageLike | null): boolean {
  const store = resolveStorage(storage);
  if (!store || !SEED_KEY_RE.test(seedKey) || !isValidRivalRun(rival)) return false;
  const compact: RivalRun = {
    initials: rival.initials,
    score: rival.score,
    tracks: rival.tracks.map(({ roundOrigin, durationS, frames }) => ({
      roundOrigin,
      durationS,
      frames: frames.filter((_, index) => index % 2 === 0),
    })),
  };
  const payload = JSON.stringify(compact);
  if (payload.length >= MAX_RIVAL_PAYLOAD_CHARS) return false;
  try {
    store.setItem(`${RIVAL_STORAGE_PREFIX}${seedKey}`, payload);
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
  if (!first) {
    return entry.score > 0 ? 'NEW #1 BOOTH RECORD!' : EMPTY_LEADERBOARD_TEXT;
  }
  if (entry.score > first.score) {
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
  endReason: 'CLEAR' | 'TIME EXPIRED' | 'TIME CAP' | 'CAUGHT',
): string {
  const byRound = new Map<RoundNumber, RoundHistoryEntry>();
  for (const entry of history) {
    byRound.set(entry.round, entry);
  }

  const totalGrazes = history.reduce((sum, entry) => sum + entry.grazes, 0);
  const lines: string[] = [
    `MIRROR BREACH ${seedKey} ${totalScore.toLocaleString('en-US')}pts ${endReason} (${formatSeconds(totalTimeS, true)}s / ⚡${totalGrazes})`,
  ];

  for (let r = 1; r <= TOTAL_ROUNDS; r++) {
    const round = r as RoundNumber;
    const rec = byRound.get(round);
    if (!rec) {
      lines.push(`R${round} ⬛ -- · --`);
      continue;
    }
    const statusIcon = rec.cleared ? '🟩' : '🟥';
    const diamonds = Math.min(3, rec.shardsCollected) + Number(rec.cleared);
    const grazeText = `⚡${rec.grazes}`;
    const timeText = `${formatSeconds(rec.secondsRemaining)}s left`;
    lines.push(`R${round} ${statusIcon} ${'◆'.repeat(diamonds) || '◇'} ${grazeText} ${timeText}`);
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
  const rawCallsign = params.get('callsign');
  const upperCallsign = rawCallsign?.toUpperCase() ?? null;
  const callsign =
    upperCallsign && INITIALS_RE.test(upperCallsign) && !isCallsignBlocked(upperCallsign)
      ? upperCallsign
      : undefined;
  return {
    seedKey: seed,
    score,
    roundsCleared,
    grazes,
    ...(callsign ? { callsign } : {}),
  };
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
    const ipv4 = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(host);
    if (ipv4) {
      const octets = ipv4.slice(1).map(Number);
      const [first, second] = octets;
      if (
        first === 10 ||
        (first === 172 && second! >= 16 && second! <= 31) ||
        (first === 192 && second === 168) ||
        (first === 169 && second === 254)
      ) {
        return null;
      }
    }
    if (host.startsWith('[') && host.endsWith(']')) {
      const firstHextet = Number.parseInt(host.slice(1, -1).split(':', 1)[0] ?? '', 16);
      if ((firstHextet & 0xfe00) === 0xfc00 || (firstHextet & 0xffc0) === 0xfe80) return null;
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

export function buildResultShareUrl(
  baseUrl: string,
  entry: LeaderboardEntry,
  includeCallsign = true,
): string {
  const cleanBase = baseUrl.split('?')[0]?.split('#')[0] || 'https://mirror-breach.app/';
  const params = new URLSearchParams({
    seed: entry.seedKey,
    score: String(Math.round(entry.score)),
    rounds: String(entry.roundsCleared),
    grazes: String(entry.grazes),
  });
  if (includeCallsign) {
    const callsign = parseExactInitials(entry.initials);
    if (callsign && !isCallsignBlocked(callsign)) {
      params.set('callsign', callsign);
    }
  }
  return `${cleanBase}?${params.toString()}`;
}
