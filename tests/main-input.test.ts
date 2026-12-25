import { expect, it, vi } from 'vitest';
import type { EngineSnapshot } from '../src/engine/types';

it('starts a human run from Attract with Space without a first-frame dash', async () => {
  await vi.resetModules();
  const rendered = { snapshot: null as EngineSnapshot | null };
  let nowMs = 0;
  const windowListeners = new Map<string, (event: KeyboardEvent) => void>();
  const frames: FrameRequestCallback[] = [];
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const setGlobal = (name: string, value: unknown): void => {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  };

  class TestCanvas {
    clientWidth = 960;
    clientHeight = 640;
    addEventListener(): void {}
  }

  const canvas = new TestCanvas();
  const root = { clientWidth: 960, clientHeight: 640, addEventListener(): void {} };
  const documentStub = {
    getElementById: (id: string) => (id === 'game' ? canvas : root),
  };
  const windowStub = {
    location: { href: 'http://localhost:5173/', search: '' },
    devicePixelRatio: 1,
    innerWidth: 960,
    innerHeight: 640,
    addEventListener: (type: string, listener: (event: KeyboardEvent) => void) => {
      windowListeners.set(type, listener);
    },
  };

  setGlobal('document', documentStub);
  setGlobal('window', windowStub);
  setGlobal('HTMLCanvasElement', TestCanvas);
  setGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.push(callback);
    return frames.length;
  });
  const nowSpy = vi.spyOn(performance, 'now').mockImplementation(() => nowMs);

  vi.doMock('../src/audio/synth', () => ({
    SoundEngine: class {
      unlock(): void {}
      isMuted(): boolean { return false; }
      toggleMute(): void {}
      resetRunState(): void {}
      consumeEvents(): void {}
      updateLoopState(): void {}
    },
  }));
  vi.doMock('../src/render/bootstrap', () => ({ watchDevicePixelRatio: (): void => {} }));
  vi.doMock('../src/render/effects', () => ({
    HitStopController: class {
      reset(): void {}
      trigger(): void {}
      update(): number { return 1; }
    },
  }));
  vi.doMock('../src/render/renderer', () => ({
    CanvasRenderer: class {
      resize(): void {}
      resetEffects(): void {}
      render(snapshot: EngineSnapshot): void { rendered.snapshot = snapshot; }
    },
  }));
  vi.doMock('../src/ui/hud', () => ({
    HudOverlay: class {
      update(): void {}
    },
  }));
  vi.doMock('../src/ui/proofCard', () => ({
    ProofCardOverlay: class {
      isTypingInitials(): boolean { return false; }
      isSharedResult(): boolean { return false; }
      isVisible(): boolean { return false; }
      hide(): void {}
      show(): void {}
    },
  }));

  try {
    await import('../src/main');
    const keydown = windowListeners.get('keydown');
    expect(keydown).toBeDefined();
    keydown!({
      code: 'Tab',
      key: 'Tab',
      repeat: false,
      metaKey: false,
      ctrlKey: false,
      altKey: false,
      preventDefault: () => {},
    } as KeyboardEvent);
    nowMs = 10;
    frames.shift()?.(nowMs);
    expect(rendered.snapshot?.isAttract).toBe(true);

    keydown!({
      code: 'Space',
      key: ' ',
      target: { matches: (selector: string) => selector.includes('button') },
      repeat: false,
      metaKey: false,
      ctrlKey: false,
      altKey: false,
      preventDefault: () => {},
    } as unknown as KeyboardEvent);
    nowMs = 20;
    frames.shift()?.(nowMs);
    expect(rendered.snapshot?.isAttract).toBe(true);

    keydown!({
      code: 'Space',
      key: ' ',
      repeat: false,
      metaKey: false,
      ctrlKey: false,
      altKey: false,
      preventDefault: () => {},
    } as KeyboardEvent);

    nowMs = 30;
    frames.shift()?.(nowMs);
    expect(rendered.snapshot?.phase).toBe('playing');
    expect(rendered.snapshot?.isAttract).toBe(false);
    expect(rendered.snapshot?.isDashing).toBe(false);
    expect(rendered.snapshot?.events.some((event) => event.type === 'dash_start')).toBe(false);
  } finally {
    nowSpy.mockRestore();
    for (const [name, descriptor] of [...originals].reverse()) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
    for (const path of [
      '../src/audio/synth',
      '../src/render/bootstrap',
      '../src/render/effects',
      '../src/render/renderer',
      '../src/ui/hud',
      '../src/ui/proofCard',
    ]) {
      vi.doUnmock(path);
    }
    await vi.resetModules();
  }
});