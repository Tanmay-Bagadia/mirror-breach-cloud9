import { describe, expect, it } from 'vitest';
import {
  allocateNextBoothCallsign,
  CALLSIGN_BLOCKED_MSG,
  CALLSIGN_INVALID_MSG,
  CALLSIGN_TAKEN_MSG,
  claimCallsign,
  createActiveSession,
  isCallsignBlocked,
  loadClaimedCallsigns,
  loadLeaderboard,
  PERSONAL_BEST_KEPT_MSG,
  saveLeaderboard,
  submitSessionScore,
  validateCallsign,
  type LeaderboardEntry,
  type StorageLike,
} from '../src/ui/leaderboard';

class MemoryStorage implements StorageLike {
  private readonly map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

function makeEntry(overrides: Partial<LeaderboardEntry> & { initials: string; score: number; seedKey: string }): LeaderboardEntry {
  return {
    fullBreach: false,
    roundsCleared: 1,
    grazes: 1,
    totalTimeS: 10,
    timestamp: 100,
    ...overrides,
  };
}

describe('session-locked callsigns and anti-spoofing', () => {
  const seed = '2026-12-26-15';
  const nextSeed = '2026-12-26-16';

  it('rejects stale claims even when both tabs prevalidated the same tag', () => {
    const store = new MemoryStorage();
    for (const tag of ['ACE', 'P01']) {
      expect(validateCallsign(tag, seed, store).ok).toBe(true);
      expect(validateCallsign(tag, seed, store).ok).toBe(true);
      expect(claimCallsign(seed, tag, store)).toBe(true);
      expect(claimCallsign(seed, tag, store)).toBe(false);
    }
    expect(allocateNextBoothCallsign(seed, store)).toBe('P02');
  });

  it('auto-assigns P01..P99 skipping claimed callsigns per hourly seed', () => {
    const store = new MemoryStorage();
    expect(allocateNextBoothCallsign(seed, store)).toBe('P01');
    expect(claimCallsign(seed, 'P01', store)).toBe(true);
    expect(allocateNextBoothCallsign(seed, store)).toBe('P02');
    // Different hourly seed starts fresh at P01.
    expect(allocateNextBoothCallsign(nextSeed, store)).toBe('P01');
    // Extra in-memory claimed set also skips cleanly (for QuotaExceededError fallback).
    expect(allocateNextBoothCallsign(seed, store, new Set(['P02']))).toBe('P03');
  });

  it('treats legacy leaderboard entries without sessionId and claimed set as taken', () => {
    const store = new MemoryStorage();
    saveLeaderboard(seed, [makeEntry({ initials: 'ACE', score: 5000, seedKey: seed })], store);
    expect(loadClaimedCallsigns(seed, store).has('ACE')).toBe(true);

    const taken = validateCallsign('ace', seed, store);
    expect(taken).toEqual({ ok: false, reason: 'taken', message: CALLSIGN_TAKEN_MSG });

    // Next hourly seed allows ACE again.
    expect(validateCallsign('ACE', nextSeed, store)).toEqual({ ok: true, callsign: 'ACE' });
  });

  it('blocks offensive 3-letter callsigns and rejects invalid lengths/characters', () => {
    const store = new MemoryStorage();
    for (const bad of ['ASS', 'fck', 'FUK', 'KKK', 'SHT', 'WTF', 'CNT', 'NIG']) {
      expect(isCallsignBlocked(bad), bad).toBe(true);
      expect(validateCallsign(bad, seed, store), bad).toEqual({
        ok: false,
        reason: 'blocked',
        message: CALLSIGN_BLOCKED_MSG,
      });
    }
    expect(validateCallsign('A1', seed, store)).toEqual({
      ok: false,
      reason: 'invalid',
      message: CALLSIGN_INVALID_MSG,
    });
    expect(validateCallsign('ACE', seed, store)).toEqual({ ok: true, callsign: 'ACE' });
  });

  it('handles QuotaExceededError gracefully when claiming callsigns', () => {
    const failingStore: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    expect(claimCallsign(seed, 'ACE', failingStore)).toBe(false);
    expect(validateCallsign('ACE', seed, failingStore, new Set(['ACE']))).toEqual({
      ok: false,
      reason: 'taken',
      message: CALLSIGN_TAKEN_MSG,
    });
  });

  it('deduplicates by callsign and upgrades/preserves Personal Best for the active session', () => {
    const store = new MemoryStorage();
    const session = createActiveSession('ACE', seed);
    expect(session.callsign).toBe('ACE');
    expect(session.seedKey).toBe(seed);
    expect(session.sessionId.length).toBeGreaterThan(4);

    // Run 1: saved_new
    const r1 = submitSessionScore(
      session,
      makeEntry({ initials: 'ACE', score: 2400, seedKey: seed, timestamp: 10 }),
      loadLeaderboard(seed, store),
      store,
    );
    expect(r1).toMatchObject({ status: 'saved_new', persisted: true, isNewLeader: true, rank: 1 });
    expect(r1.board).toHaveLength(1);
    expect(r1.board[0]?.sessionId).toBe(session.sessionId);

    // Run 2 (higher score): upgrades existing row in place -> still 1 ACE row
    const r2 = submitSessionScore(
      session,
      makeEntry({ initials: 'ACE', score: 4800, seedKey: seed, timestamp: 20, roundsCleared: 2 }),
      loadLeaderboard(seed, store),
      store,
    );
    expect(r2).toMatchObject({ status: 'saved_pb', persisted: true, isNewLeader: true, rank: 1 });
    expect(r2.board).toHaveLength(1);
    expect(r2.board[0]?.score).toBe(4800);

    // Run 3 (lower score): keeps existing higher row and reports kept_pb
    const r3 = submitSessionScore(
      session,
      makeEntry({ initials: 'ACE', score: 1200, seedKey: seed, timestamp: 30 }),
      loadLeaderboard(seed, store),
      store,
    );
    expect(r3).toMatchObject({ status: 'kept_pb', rank: 1, isNewLeader: false });
    expect(r3.board).toHaveLength(1);
    expect(r3.board[0]?.score).toBe(4800);
    expect(PERSONAL_BEST_KEPT_MSG).toBe('PERSONAL BEST KEPT');

    // A different session cannot overwrite ACE's row even if scoring higher.
    const impostor = createActiveSession('ACE', seed);
    const r4 = submitSessionScore(
      impostor,
      makeEntry({ initials: 'ACE', score: 9999, seedKey: seed, timestamp: 40 }),
      loadLeaderboard(seed, store),
      store,
    );
    expect(r4.status).toBe('kept_pb');
    expect(r4.board).toHaveLength(1);
    expect(r4.board[0]?.score).toBe(4800);
  });

  it('deduplicates duplicate callsigns if raw storage was tampered with', () => {
    const store = new MemoryStorage();
    store.setItem(
      `mirror-breach:lb:${seed}`,
      JSON.stringify([
        makeEntry({ initials: 'ACE', score: 2000, seedKey: seed, timestamp: 1 }),
        makeEntry({ initials: 'ACE', score: 5000, seedKey: seed, timestamp: 2 }),
        makeEntry({ initials: 'BOT', score: 3000, seedKey: seed, timestamp: 3 }),
      ]),
    );
    const loaded = loadLeaderboard(seed, store);
    expect(loaded.map((e) => [e.initials, e.score])).toEqual([
      ['ACE', 5000],
      ['BOT', 3000],
    ]);
  });
});
