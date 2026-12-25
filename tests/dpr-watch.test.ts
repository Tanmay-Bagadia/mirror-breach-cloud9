import { afterEach, describe, expect, it, vi } from 'vitest';
import { watchDevicePixelRatio } from '../src/render/bootstrap';

interface FakeMediaQuery {
  readonly media: MediaQueryList;
  readonly query: string;
  dispatchChange: () => void;
}

function createMediaQuery(query: string): FakeMediaQuery {
  const listeners = new Set<EventListener>();
  const media = {
    addEventListener: (_type: string, listener: EventListener): void => {
      listeners.add(listener);
    },
    removeEventListener: (_type: string, listener: EventListener): void => {
      listeners.delete(listener);
    },
  } as unknown as MediaQueryList;

  return {
    media,
    query,
    dispatchChange: () => {
      for (const listener of [...listeners]) listener.call(media, new Event('change'));
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('device pixel ratio watcher', () => {
  it('resizes on density changes and watches the new density', () => {
    let devicePixelRatio = 2;
    const queries: FakeMediaQuery[] = [];
    vi.stubGlobal('window', {
      get devicePixelRatio() {
        return devicePixelRatio;
      },
      matchMedia: (query: string) => {
        const media = createMediaQuery(query);
        queries.push(media);
        return media.media;
      },
    });
    const onChange = vi.fn();

    const stopWatching = watchDevicePixelRatio(onChange);
    expect(queries[0]!.query).toBe('(resolution: 2dppx)');

    devicePixelRatio = 1.5;
    queries[0]!.dispatchChange();
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(queries[1]!.query).toBe('(resolution: 1.5dppx)');

    devicePixelRatio = 1;
    queries[1]!.dispatchChange();
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(queries[2]!.query).toBe('(resolution: 1dppx)');

    stopWatching();
    queries[2]!.dispatchChange();
    expect(onChange).toHaveBeenCalledTimes(2);
  });
});