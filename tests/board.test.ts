import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountBoard, notifyBoard } from '../src/ui/board';
import { EMPTY_LEADERBOARD_TEXT, saveLeaderboard, type LeaderboardEntry } from '../src/ui/leaderboard';

const seed = '2026-12-25-23';
const nextSeed = '2026-12-26-00';
const run: LeaderboardEntry = {
  seedKey: seed, initials: 'ACE', score: 12500, timestamp: 10,
  fullBreach: true, roundsCleared: 4, grazes: 7, totalTimeS: 33,
};

function makeDisplay() {
  const hour = { textContent: '' };
  const rows = { innerHTML: '' };
  const latest = { textContent: '' };
  const elements = new Map<string, object>([
    ['.board-seed', hour], ['.board-rows', rows], ['.board-latest', latest],
  ]);
  const root = {
    innerHTML: '<canvas id="game"></canvas>',
    querySelector: (selector: string) => elements.get(selector),
  } as unknown as HTMLElement;
  return { root, hour, rows, latest };
}

function storageEvent(key: string | null): void {
  window.dispatchEvent(Object.assign(new Event('storage'), { key }));
}

describe('standalone booth board', () => {
  let display: ReturnType<typeof makeDisplay>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-25T23:59:59Z'));
    const scores = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => scores.get(key) ?? null,
      setItem: (key: string, value: string) => scores.set(key, value),
    });
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('BroadcastChannel', undefined);
    display = makeDisplay();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('replaces the game with a live five-place board without inventing scores', () => {
    mountBoard(display.root);
    expect(display.root.innerHTML).not.toContain('canvas');
    expect(display.root.innerHTML).toContain('MIRROR BREACH');
    expect(display.root.innerHTML).toContain('TOP 5 BOOTH');
    expect(display.root.innerHTML).toContain('LIVE');
    expect(display.hour.textContent).toContain(seed);
    expect(display.rows.innerHTML.match(/<tr\b/g)).toHaveLength(5);
    expect(display.latest.textContent).toBe(EMPTY_LEADERBOARD_TEXT);
  });

  it('keeps rank order but highlights the newest timestamp, not the highest or last score', () => {
    saveLeaderboard(seed, [
      { ...run, initials: 'LOW', score: 2000, timestamp: 20 },
      { ...run, initials: 'NEW', score: 4300, timestamp: 30, fullBreach: false, roundsCleared: 2 },
      run,
    ]);
    mountBoard(display.root);
    const rows = display.rows.innerHTML.split('</tr>');
    expect(rows[0]).toContain('ACE');
    expect(rows[0]).toContain('12,500');
    expect(rows[1]).toContain('NEW');
    expect(rows[1]).toContain('is-latest');
    expect(rows[2]).toContain('LOW');
    expect(display.latest.textContent).toContain('NEW');
    expect(display.latest.textContent).toContain('4,300');
  });

  it('switches vaults across UTC midnight without waiting for a save', () => {
    saveLeaderboard(seed, [run]);
    saveLeaderboard(nextSeed, [{ ...run, seedKey: nextSeed, initials: 'DAY' }]);
    mountBoard(display.root);
    expect(display.rows.innerHTML).toContain('ACE');
    vi.advanceTimersByTime(1000);
    expect(display.hour.textContent).toContain(nextSeed);
    expect(display.rows.innerHTML).not.toContain('ACE');
    expect(display.latest.textContent).toContain('DAY');
  });

  it('broadcasts only a seed hint, reloads saved scores and closes the sender', () => {
    const channels: Channel[] = [];
    class Channel {
      onmessage: ((event: MessageEvent) => void) | null = null;
      close = vi.fn();
      constructor(readonly name: string) {
        channels.push(this);
      }
      postMessage(data: unknown): void {
        for (const peer of channels) {
          if (peer !== this && peer.name === this.name) peer.onmessage?.(new MessageEvent('message', { data }));
        }
      }
    }
    vi.stubGlobal('BroadcastChannel', Channel);
    mountBoard(display.root);
    expect(channels[0]?.name).toBe('mirror-breach-booth');
    saveLeaderboard(seed, [run]);
    notifyBoard(nextSeed);
    expect(display.rows.innerHTML).not.toContain('ACE');
    notifyBoard(seed);
    expect(display.rows.innerHTML).toContain('ACE');
    expect(channels.at(-1)?.close).toHaveBeenCalledOnce();
  });

  it.each(['missing', 'blocked', 'read-only'])('syncs via storage when channels are %s', (mode) => {
    if (mode === 'blocked') {
      vi.stubGlobal('BroadcastChannel', class { constructor() { throw new Error('blocked'); } });
    } else if (mode === 'read-only') {
      vi.stubGlobal('BroadcastChannel', class {
        set onmessage(_handler: unknown) { throw new Error('blocked'); }
        close(): void {}
      });
    }
    mountBoard(display.root);
    saveLeaderboard(seed, [run]);
    expect(() => notifyBoard(seed)).not.toThrow();
    storageEvent(`mirror-breach:lb:${nextSeed}`);
    expect(display.rows.innerHTML).not.toContain('ACE');
    storageEvent(`mirror-breach:lb:${seed}`);
    expect(display.rows.innerHTML).toContain('ACE');
    vi.stubGlobal('localStorage', null);
    storageEvent(null);
    expect(display.latest.textContent).toBe(EMPTY_LEADERBOARD_TEXT);
  });

  it.each(['postMessage', 'close'])('does not break a successful save when %s fails', (method) => {
    const close = vi.fn(() => {
      if (method === 'close') throw new Error('unavailable');
    });
    vi.stubGlobal('BroadcastChannel', class {
      close = close;
      postMessage(): void {
        if (method === 'postMessage') throw new Error('unavailable');
      }
    });
    expect(() => notifyBoard(seed)).not.toThrow();
    expect(close).toHaveBeenCalledOnce();
  });
});