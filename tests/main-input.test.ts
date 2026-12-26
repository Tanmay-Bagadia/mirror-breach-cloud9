import { expect, it, vi } from 'vitest';
import type { EngineSnapshot, InputState } from '../src/engine/types';

async function setupHarness(options: {
  stageWidth?: number;
  stageHeight?: number;
  frameWidth?: number;
  frameHeight?: number;
  dpr?: number;
  viewportWidth?: number;
  pointerCoarse?: boolean;
  forceEndPhase?: boolean;
} = {}) {
  await vi.resetModules();
  const rendered = { snapshot: null as EngineSnapshot | null };
  const resizeCalls: Array<[number, number, number]> = [];
  let nowMs = 0;
  let notifyFrameResize: (() => void) | undefined;
  let startFromAttract: (() => void) | undefined;
  let retry: (() => void) | undefined;
  let sharedResult = false;
  let proofVisible = false;
  let checkInVisible = false;
  let onCheckInConfirm: ((session: { sessionId: string; callsign: string; seedKey: string }) => void) | undefined;
  let onCheckInCancel: (() => void) | undefined;
  let onNewPlayer: (() => void) | undefined;
  let submitCheckInExternalCalls = 0;
  let lastHudCallsign: string | null = null;
  let lastHudCheckInVisible: boolean | undefined;
  const audioCalls = { toggles: 0, resets: 0, lastLoopActive: false };
  const windowListeners = new Map<string, (event: KeyboardEvent) => void>();
  const documentListeners = new Map<string, () => void>();
  const canvasListeners = new Map<string, () => void>();
  const stageListeners = new Map<string, (event: unknown) => void>();
  const frames: FrameRequestCallback[] = [];
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const setGlobal = (name: string, value: unknown): void => {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  };

  class TestCanvas {
    clientWidth = 960;
    clientHeight = 640;
    addEventListener(type: string, listener: () => void): void {
      canvasListeners.set(type, listener);
    }
  }

  class TestResizeObserver {
    constructor(callback: ResizeObserverCallback) {
      notifyFrameResize = () => callback([], this as unknown as ResizeObserver);
    }
    observe(): void {}
    disconnect(): void {}
  }

  const canvas = new TestCanvas();
  const stage = {
    clientWidth: options.stageWidth ?? 960,
    clientHeight: options.stageHeight ?? 640,
    addEventListener: (type: string, listener: (event: unknown) => void) => {
      stageListeners.set(type, listener);
    },
  };
  const frame = {
    clientWidth: options.frameWidth ?? 960,
    clientHeight: options.frameHeight ?? 640,
  };
  const documentStub = {
    hidden: false,
    addEventListener: (type: string, listener: () => void) => documentListeners.set(type, listener),
    activeElement: null as { matches: (selector: string) => boolean; blur: () => void } | null,
    getElementById: (id: string) => {
      if (id === 'game') return canvas;
      if (id === 'game-stage') return stage;
      if (id === 'arena-frame') return frame;
      return { addEventListener(): void {} };
    },
  };
  const restricted = Boolean(options.pointerCoarse) || (options.viewportWidth ?? 960) <= 640;
  const windowStub = {
    location: { href: 'http://localhost:5173/', search: '' },
    devicePixelRatio: options.dpr ?? 1,
    innerWidth: options.viewportWidth ?? 960,
    innerHeight: 640,
    matchMedia: (query: string) => ({
      matches: query === '(pointer: coarse), (max-width: 640px)' && restricted,
    }),
    addEventListener: (type: string, listener: (event: KeyboardEvent) => void) => {
      windowListeners.set(type, listener);
    },
  };

  setGlobal('document', documentStub);
  const pads: (Partial<Gamepad> | null)[] = [null];
  setGlobal('navigator', { getGamepads: () => pads });
  setGlobal('window', windowStub);
  setGlobal('HTMLCanvasElement', TestCanvas);
  setGlobal('ResizeObserver', TestResizeObserver);
  setGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.push(callback);
    return frames.length;
  });
  const nowSpy = vi.spyOn(performance, 'now').mockImplementation(() => nowMs);

  if (options.forceEndPhase) {
    vi.doMock('../src/engine/simulation', async () => {
      const actual = await vi.importActual<typeof import('../src/engine/simulation')>('../src/engine/simulation');
      class EndPhaseSimulation extends actual.MirrorBreachSimulation {
        private testEndPhase = false;

        override stepFrame(dtS: number, input: InputState): EngineSnapshot {
          const snapshot = super.stepFrame(dtS, input);
          if (!snapshot.isAttract) this.testEndPhase = true;
          return this.testEndPhase && !snapshot.isAttract ? { ...snapshot, phase: 'caught' } : snapshot;
        }

        override getSnapshot(): EngineSnapshot {
          const snapshot = super.getSnapshot();
          return this.testEndPhase && !snapshot.isAttract ? { ...snapshot, phase: 'caught' } : snapshot;
        }
      }
      return { ...actual, MirrorBreachSimulation: EndPhaseSimulation };
    });
  }

  vi.doMock('../src/audio/synth', () => ({
    SoundEngine: class {
      unlock(): void {}
      isMuted(): boolean { return false; }
      toggleMute(): void { audioCalls.toggles += 1; }
      resetRunState(): void { audioCalls.resets += 1; }
      consumeEvents(): void {}
      updateLoopState(state: { active: boolean }): void { audioCalls.lastLoopActive = state.active; }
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
      resize(width: number, height: number, dpr: number): void { resizeCalls.push([width, height, dpr]); }
      resetEffects(): void {}
      render(snapshot: EngineSnapshot): void { rendered.snapshot = snapshot; }
    },
  }));
  vi.doMock('../src/ui/hud', () => ({
    HudOverlay: class {
      constructor(_topRoot: unknown, _stageRoot: unknown, callbacks: { onStartFromAttract: () => void }) {
        startFromAttract = callbacks.onStartFromAttract;
      }
      update(
        _s: unknown,
        _b: unknown,
        _m: unknown,
        _sh: unknown,
        _gp: unknown,
        callsign: string | null = null,
        checkInVisibleArg?: boolean,
      ): void {
        lastHudCallsign = callsign;
        lastHudCheckInVisible = checkInVisibleArg;
      }
    },
  }));
  vi.doMock('../src/ui/checkIn', () => ({
    CheckInOverlay: class {
      constructor(_stageRoot: unknown, callbacks: {
        onConfirm: (session: { sessionId: string; callsign: string; seedKey: string }) => void;
        onCancel: () => void;
      }) {
        onCheckInConfirm = callbacks.onConfirm;
        onCheckInCancel = callbacks.onCancel;
      }
      open(): void { checkInVisible = true; }
      updateSeed(): void {}
      hide(): void { checkInVisible = false; }
      isVisible(): boolean { return checkInVisible; }
      isTyping(): boolean { return checkInVisible; }
      submitFromExternal(): boolean {
        if (!checkInVisible) return false;
        submitCheckInExternalCalls += 1;
        checkInVisible = false;
        onCheckInConfirm?.({
          sessionId: 'sess-pad',
          callsign: 'P01',
          seedKey: rendered.snapshot?.seedKey ?? getUtcHourKey(),
        });
        return true;
      }
    },
  }));
  vi.doMock('../src/ui/proofCard', () => ({
    ProofCardOverlay: class {
      constructor(_stageRoot: unknown, callbacks: { onRetry: () => void; onNewPlayer?: () => void }) {
        retry = callbacks.onRetry;
        onNewPlayer = callbacks.onNewPlayer;
      }
      isSharedResult(): boolean { return sharedResult; }
      isVisible(): boolean { return proofVisible || sharedResult; }
      hide(): void { sharedResult = false; proofVisible = false; }
      show(): void { proofVisible = true; }
      showSharedResult(): void { sharedResult = true; }
    },
  }));

  function getUtcHourKey(): string {
    const d = new Date();
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}-${String(d.getUTCHours()).padStart(2, '0')}`;
  }

  const cleanup = async (): Promise<void> => {
    nowSpy.mockRestore();
    for (const [name, descriptor] of [...originals].reverse()) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
    for (const path of [
      '../src/audio/synth',
      '../src/engine/simulation',
      '../src/render/bootstrap',
      '../src/render/effects',
      '../src/render/renderer',
      '../src/ui/checkIn',
      '../src/ui/hud',
      '../src/ui/proofCard',
    ]) {
      vi.doUnmock(path);
    }
    await vi.resetModules();
  };

  return {
    cleanup,
    windowStub,
    documentStub,
    setHidden: (hidden: boolean) => {
      documentStub.hidden = hidden;
      documentListeners.get('visibilitychange')?.();
    },
    padFrame: (axes: number[], pressed: number[] = []) => {
      pads[1] = {
        connected: true, axes,
        buttons: Array.from({ length: 16 }, (_, i) => ({
          pressed: pressed.includes(i), touched: false, value: Number(pressed.includes(i)),
        })),
      };
      nowMs += 16;
      frames.shift()?.(nowMs);
      return rendered.snapshot!;
    },
    canvasPointerDown: () => canvasListeners.get('pointerdown')?.(),
    frame,
    frames,
    notifyFrameResize: () => notifyFrameResize?.(),
    retry: () => retry?.(),
    rendered,
    resizeCalls,
    setSharedResult: (value: boolean) => { sharedResult = value; },
    setProofVisible: (value: boolean) => { proofVisible = value; },
    setNow: (value: number) => { nowMs = value; },
    audioCalls,
    isProofVisible: () => proofVisible,
    isCheckInVisible: () => checkInVisible,
    confirmCheckIn: (callsign = 'ACE', seedKey?: string) => {
      checkInVisible = false;
      onCheckInConfirm?.({ sessionId: `sess-${callsign}`, callsign, seedKey: seedKey ?? getUtcHourKey() });
    },
    cancelCheckIn: () => {
      checkInVisible = false;
      onCheckInCancel?.();
    },
    clickNewPlayer: () => onNewPlayer?.(),
    getSubmitCheckInExternalCalls: () => submitCheckInExternalCalls,
    getLastHudCallsign: () => lastHudCallsign,
    getLastHudCheckInVisible: () => lastHudCheckInVisible,
    stageListeners,
    startFromAttract: () => startFromAttract?.(),
    windowListeners,
  };
}

it('boots the board route without starting a game or listening for player input', async () => {
  const h = await setupHarness();
  const mountBoard = vi.fn();
  try {
    h.windowStub.location.search = '?mode=board';
    vi.doMock('../src/ui/board', () => ({ mountBoard }));
    await import('../src/entry');
    expect(mountBoard).toHaveBeenCalledOnce();
    expect(h.frames).toHaveLength(0);
    expect(h.windowListeners.has('keydown')).toBe(false);
  } finally {
    vi.doUnmock('../src/ui/board');
    await h.cleanup();
  }
});

it('releases audio focus on movement so the next Space dashes', async () => {
  const h = await setupHarness();
  try {
    await import('../src/main');
    const button = { matches: (s: string) => s.includes('button'), blur: vi.fn() };
    const press = (code: string, target?: unknown) => h.windowListeners.get('keydown')!({
      code, target, preventDefault() {},
    } as unknown as KeyboardEvent);
    press('Space');
    expect(h.isCheckInVisible()).toBe(true);
    h.confirmCheckIn('ACE');
    // Wait past the 0.2s Check-In bleed guard so live movement and dash are accepted.
    for (let ms = 50; ms <= 200; ms += 50) {
      h.setNow(ms);
      h.frames.shift()?.(ms);
    }
    press('ArrowRight', button);
    expect(button.blur).toHaveBeenCalledOnce();
    press('Space');
    h.setNow(216);
    h.frames.shift()?.(216);
    expect(h.rendered.snapshot?.launchCountdownRemainingS).toBe(0);
    expect(h.rendered.snapshot?.isDashing).toBe(true);
    expect(h.rendered.snapshot!.playerPos.x).toBeGreaterThan(110);
    expect(h.getLastHudCallsign()).toBe('ACE');
  } finally {
    await h.cleanup();
  }
});

it.each([0, 5, 7])('opens check-in and starts on pad button %i without dashing until a fresh press', async (button) => {
  const h = await setupHarness();
  try {
    await import('../src/main');
    const attract = h.padFrame([], [button]);
    expect(attract.isAttract).toBe(true);
    expect(h.isCheckInVisible()).toBe(true);
    h.padFrame([]);
    const start = h.padFrame([], [button]);
    expect(h.getSubmitCheckInExternalCalls()).toBe(1);
    expect(start).toMatchObject({ round: 1, ghosts: [], isAttract: false, isDashing: false });
    expect(start.launchCountdownRemainingS).toBeGreaterThan(1.0);
    expect(start.launchCountdownRemainingS).toBeLessThanOrEqual(1.2);
    expect(h.audioCalls.lastLoopActive).toBe(false);
    // Advance past the 0.2s bleed guard while keeping button held (must not dash).
    for (let i = 0; i < 14; i += 1) {
      expect(h.padFrame([], [button]).isDashing).toBe(false);
    }
    h.padFrame([]);
    const audio = { matches: (s: string) => s.includes('button'), blur: vi.fn() };
    h.documentStub.activeElement = audio;
    expect(h.padFrame([], [button]).isDashing).toBe(true);
    expect(h.audioCalls.lastLoopActive).toBe(true);
    expect(audio.blur).toHaveBeenCalledOnce();
  } finally {
    await h.cleanup();
  }
});

it.each([3, 9])('resets only on a rising edge of pad button %i keeping the active session', async (button) => {
  const h = await setupHarness();
  try {
    await import('../src/main');
    h.padFrame([], [0]);
    expect(h.isCheckInVisible()).toBe(true);
    h.padFrame([]);
    h.padFrame([], [button]);
    expect(h.audioCalls.resets).toBe(1);
    expect(h.getLastHudCallsign()).toBe('P01');
    h.padFrame([], [button]);
    expect(h.audioCalls.resets).toBe(1);
    h.padFrame([]);
    h.padFrame([], [button]);
    expect(h.audioCalls.resets).toBe(2);
    expect(h.getLastHudCallsign()).toBe('P01');
  } finally {
    await h.cleanup();
  }
});

it('ignores stick drift through 0.22, then opens check-in and moves with stick or D-pad', async () => {
  const h = await setupHarness();
  try {
    await import('../src/main');
    expect(h.padFrame([0.22, 0]).isAttract).toBe(true);
    expect(h.isCheckInVisible()).toBe(false);
    expect(h.padFrame([0.23, 0]).isAttract).toBe(true);
    expect(h.isCheckInVisible()).toBe(true);
    h.confirmCheckIn('PAD');
    // Advance past the 0.2s bleed guard before testing live stick/D-pad motion.
    for (let i = 0; i < 14; i += 1) {
      h.padFrame([]);
    }
    const { x, y } = h.padFrame([0.23, 0]).playerPos;
    expect(x).toBeGreaterThan(110);
    expect(y).toBe(140);
    const upLeft = h.padFrame([], [12, 14]).playerPos;
    expect(upLeft.x).toBeLessThan(x);
    expect(upLeft.y).toBeLessThan(y);
    const { x: left, y: top } = upLeft;
    const downRight = h.padFrame([], [13, 15]).playerPos;
    expect(downRight.x).toBeGreaterThan(left);
    expect(downRight.y).toBeGreaterThan(top);
  } finally {
    await h.cleanup();
  }
});

it('does not start a run behind a snapshot or on a touch-only kiosk', async () => {
  for (const pointerCoarse of [true, false]) {
    const h = await setupHarness({ pointerCoarse });
    try {
      await import('../src/main');
      h.setSharedResult(!pointerCoarse);
      expect(h.padFrame([1, 0], [0, 9]).isAttract).toBe(true);
    } finally {
      await h.cleanup();
    }
  }
});

it('opens check-in from Attract with Space and starts Round 1 cleanly on confirm without dashing', async () => {
  const harness = await setupHarness();
  try {
    await import('../src/main');
    const keydown = harness.windowListeners.get('keydown');
    expect(keydown).toBeDefined();
    keydown!({
      code: 'Tab', key: 'Tab', repeat: false, metaKey: false, ctrlKey: false, altKey: false,
      preventDefault: () => {},
    } as KeyboardEvent);
    harness.setNow(10);
    harness.frames.shift()?.(10);
    expect(harness.rendered.snapshot?.isAttract).toBe(true);
    expect(harness.isCheckInVisible()).toBe(false);

    keydown!({
      code: 'Space', key: ' ',
      target: { matches: (selector: string) => selector.includes('button') },
      repeat: false, metaKey: false, ctrlKey: false, altKey: false,
      preventDefault: () => {},
    } as unknown as KeyboardEvent);
    harness.setNow(20);
    harness.frames.shift()?.(20);
    expect(harness.rendered.snapshot?.isAttract).toBe(true);
    expect(harness.isCheckInVisible()).toBe(false);

    keydown!({
      code: 'Space', key: ' ', repeat: false, metaKey: false, ctrlKey: false, altKey: false,
      preventDefault: () => {},
    } as KeyboardEvent);
    expect(harness.isCheckInVisible()).toBe(true);
    expect(harness.rendered.snapshot?.isAttract).toBe(true);
    harness.confirmCheckIn('ACE');
    harness.setNow(30);
    harness.frames.shift()?.(30);
    expect(harness.rendered.snapshot?.phase).toBe('playing');
    expect(harness.rendered.snapshot?.isAttract).toBe(false);
    expect(harness.rendered.snapshot).toMatchObject({ round: 1, ghosts: [] });
    expect(harness.rendered.snapshot?.isDashing).toBe(false);
    expect(harness.rendered.snapshot?.events.some((event) => event.type === 'dash_start')).toBe(false);
  } finally {
    await harness.cleanup();
  }
});

it('sizes the canvas from the arena frame on initial layout and row changes', async () => {
  const harness = await setupHarness({
    stageWidth: 1280,
    stageHeight: 582,
    frameWidth: 1280,
    frameHeight: 512,
    dpr: 2,
  });
  try {
    await import('../src/main');
    expect(harness.resizeCalls).toEqual([[1280, 512, 2]]);

    harness.frame.clientHeight = 582;
    harness.notifyFrameResize();
    harness.setNow(16);
    harness.frames.shift()?.(16);
    expect(harness.resizeCalls).toEqual([[1280, 512, 2], [1280, 582, 2]]);

    harness.notifyFrameResize();
    harness.setNow(32);
    harness.frames.shift()?.(32);
    expect(harness.resizeCalls).toHaveLength(2);

    harness.frame.clientHeight = 0;
    harness.notifyFrameResize();
    harness.setNow(48);
    harness.frames.shift()?.(48);
    expect(harness.resizeCalls).toHaveLength(2);
  } finally {
    await harness.cleanup();
  }
});

it.each([
  { width: 390, coarse: false },
  { width: 640, coarse: false },
  { width: 1280, coarse: true },
])('blocks both attract pointer paths on restricted screens ($width, coarse=$coarse)', async ({ width, coarse }) => {
  const ctaHarness = await setupHarness({ viewportWidth: width, pointerCoarse: coarse });
  try {
    await import('../src/main');
    ctaHarness.startFromAttract();
    ctaHarness.setNow(16);
    ctaHarness.frames.shift()?.(16);
    expect(ctaHarness.rendered.snapshot?.isAttract).toBe(true);
  } finally {
    await ctaHarness.cleanup();
  }

  const canvasHarness = await setupHarness({ viewportWidth: width, pointerCoarse: coarse });
  try {
    await import('../src/main');
    canvasHarness.canvasPointerDown();
    canvasHarness.setNow(16);
    canvasHarness.frames.shift()?.(16);
    expect(canvasHarness.rendered.snapshot?.isAttract).toBe(true);

    canvasHarness.setSharedResult(true);
    canvasHarness.retry();
    canvasHarness.setNow(32);
    canvasHarness.frames.shift()?.(32);
    expect(canvasHarness.rendered.snapshot?.isAttract).toBe(true);
    expect(canvasHarness.rendered.snapshot?.phase).not.toBe('playing');
  } finally {
    await canvasHarness.cleanup();
  }
});

it('leaves focused Space and Enter native in active play', async () => {
  const harness = await setupHarness();
  try {
    await import('../src/main');
    const keydown = harness.windowListeners.get('keydown')!;
    const sendKey = (code: string, key: string, target?: unknown): boolean => {
      let prevented = false;
      keydown({
        code,
        key,
        target,
        repeat: false,
        metaKey: false,
        ctrlKey: false,
        altKey: false,
        preventDefault: () => { prevented = true; },
      } as unknown as KeyboardEvent);
      return prevented;
    };

    sendKey('Space', ' ');
    harness.confirmCheckIn('ACE');
    harness.frames.shift()?.(0);
    expect(harness.rendered.snapshot?.phase).toBe('playing');
    const resetsBefore = harness.audioCalls.resets;
    const buttonTarget = { matches: (selector: string) => selector.includes('button'), blur: vi.fn() };
    expect(sendKey('Space', ' ', buttonTarget)).toBe(false);
    expect(sendKey('Enter', 'Enter', buttonTarget)).toBe(false);
    expect(sendKey('KeyM', 'm', buttonTarget)).toBe(false);
    expect(harness.audioCalls.resets).toBe(resetsBefore);
    expect(harness.audioCalls.toggles).toBe(0);
    expect(harness.rendered.snapshot?.events.some((event) => event.type === 'dash_start')).toBe(false);

    expect(buttonTarget.blur).not.toHaveBeenCalled();
    sendKey('KeyR', 'r', buttonTarget);
    expect(buttonTarget.blur).toHaveBeenCalledOnce();
    expect(harness.audioCalls.resets).toBe(resetsBefore + 1);
    harness.setNow(10);
    harness.frames.shift()?.(10);
    expect(harness.rendered.snapshot?.round).toBe(1);

    harness.clickNewPlayer();
    expect(harness.isCheckInVisible()).toBe(true);
    expect(harness.getLastHudCallsign()).toBeNull();
    expect(sendKey('KeyR', 'r')).toBe(false);
    sendKey('KeyM', 'm');
    expect(harness.audioCalls.resets).toBe(resetsBefore + 1);
    expect(harness.audioCalls.toggles).toBe(0);
  } finally {
    await harness.cleanup();
  }
});

it('routes Space to Phase Dash after R resets from a focused audio button', async () => {
  const harness = await setupHarness();
  try {
    await import('../src/main');
    const keydown = harness.windowListeners.get('keydown')!;
    let focused = true;
    const button = {
      matches: (selector: string) => selector.includes('button'),
      blur: () => { focused = false; },
    };
    const press = (code: string) => keydown({
      code, target: focused ? button : null, preventDefault: () => {},
    } as unknown as KeyboardEvent);

    press('KeyR');
    expect(harness.isCheckInVisible()).toBe(true);
    harness.confirmCheckIn('ACE');
    focused = false;
    // Dash pressed during the 0.2s bleed guard is dropped cleanly.
    press('Space');
    for (let ms = 50; ms <= 200; ms += 50) {
      harness.setNow(ms);
      harness.frames.shift()?.(ms);
    }
    expect(harness.rendered.snapshot?.isDashing).toBe(false);
    expect(harness.rendered.snapshot?.launchCountdownRemainingS).toBeCloseTo(1.0, 6);
    press('Space');
    harness.setNow(210);
    harness.frames.shift()?.(210);
    expect(harness.rendered.snapshot?.launchCountdownRemainingS).toBe(0);
    expect(harness.rendered.snapshot?.isDashing).toBe(true);
    expect(harness.audioCalls.toggles).toBe(0);
  } finally {
    await harness.cleanup();
  }
});

it('applies proof grace only to an open run card and clears active session on return to attract', async () => {
  const harness = await setupHarness({ forceEndPhase: true });
  try {
    await import('../src/main');
    harness.windowListeners.get('keydown')!({
      code: 'Space', key: ' ', repeat: false, metaKey: false, ctrlKey: false, altKey: false,
      preventDefault: () => {},
    } as KeyboardEvent);
    harness.confirmCheckIn('ACE');
    harness.frames.shift()?.(0);
    expect(harness.isProofVisible()).toBe(true);
    expect(harness.getLastHudCallsign()).toBe('ACE');

    harness.setNow(12_000);
    harness.frames.shift()?.(12_000);
    expect(harness.rendered.snapshot?.isAttract).toBe(false);
    harness.setNow(39_999);
    harness.frames.shift()?.(39_999);
    expect(harness.rendered.snapshot?.isAttract).toBe(false);
    harness.setNow(40_000);
    harness.frames.shift()?.(40_000);
    expect(harness.rendered.snapshot?.isAttract).toBe(true);
    expect(harness.getLastHudCallsign()).toBeNull();
  } finally {
    await harness.cleanup();
  }
});

it.each([false, true])('resumes after 90s hidden without lost time or stale input (hidden frame: %s)', async (hiddenFrame) => {
  const h = await setupHarness();
  try {
    await import('../src/main');
    h.startFromAttract();
    h.confirmCheckIn('ACE');
    // Advance past the 1.2s launch countdown so active round timer is running.
    for (let ms = 50; ms <= 1_200; ms += 50) {
      h.setNow(ms);
      h.frames.shift()?.(ms);
    }
    const before = h.padFrame([]);
    for (const code of ['KeyD', 'Space']) {
      h.windowListeners.get('keydown')!({ code, preventDefault() {} } as KeyboardEvent);
    }
    h.setHidden(true);
    if (hiddenFrame) {
      h.setNow(46_216);
      h.frames.shift()?.(46_216);
      expect(h.rendered.snapshot?.totalTimeElapsedS).toBe(before.totalTimeElapsedS);
    }
    h.setNow(91_216);
    h.setHidden(false);
    const after = h.padFrame([]);
    expect(after.phase).toBe('playing');
    expect(after.roundTimeRemainingS).toBeCloseTo(before.roundTimeRemainingS - 2 / 120, 6);
    expect(after.playerPos).toEqual(before.playerPos);
    expect(after.isDashing).toBe(false);
    expect(h.padFrame([1, 0]).playerPos.x).toBeGreaterThan(before.playerPos.x);
  } finally {
    await h.cleanup();
  }
});

it('lets an idle run expire at 15s and shows proof for 40s before returning to the demo', async () => {
  const h = await setupHarness();
  try {
    await import('../src/main');
    h.startFromAttract();
    h.confirmCheckIn('ACE');
    const frame = (ms: number) => {
      h.setNow(ms);
      h.frames.shift()?.(ms);
      return h.rendered.snapshot!;
    };
    for (let ms = 50; ms < 16_200; ms += 50) {
      expect(frame(ms).phase).toBe('playing');
    }
    expect(frame(16_200).phase).toBe('caught');
    expect(h.isProofVisible()).toBe(true);
    expect(frame(56_199).phase).toBe('caught');
    expect(frame(56_200).isAttract).toBe(true);
    expect(h.isProofVisible()).toBe(false);
    expect(h.getLastHudCallsign()).toBeNull();
  } finally {
    await h.cleanup();
  }
});

it.each([3, 9])('restarts with pad button %i keeping the same active callsign', async (button) => {
  const h = await setupHarness();
  try {
    await import('../src/main');
    h.startFromAttract();
    h.confirmCheckIn('ACE');
    for (let ms = 50; ms <= 16_200; ms += 50) {
      h.setNow(ms);
      h.frames.shift()?.(ms);
    }
    expect(h.isProofVisible()).toBe(true);
    const restarted = h.padFrame([], [button]);
    expect(restarted.phase).toBe('playing');
    expect(restarted.launchCountdownRemainingS).toBe(0);
    expect(h.isProofVisible()).toBe(false);
    expect(h.getLastHudCallsign()).toBe('ACE');
  } finally {
    await h.cleanup();
  }
});

it('times out an abandoned proof card even with a stale movement key', async () => {
  const h = await setupHarness({ forceEndPhase: true });
  try {
    await import('../src/main');
    h.windowListeners.get('keydown')!({ code: 'KeyD', preventDefault() {} } as KeyboardEvent);
    h.confirmCheckIn('ACE');
    h.frames.shift()?.(0);
    expect(h.isProofVisible()).toBe(true);
    h.setNow(40_000);
    h.frames.shift()?.(40_000);
    expect(h.rendered.snapshot?.isAttract).toBe(true);
    expect(h.isProofVisible()).toBe(false);
    expect(h.getLastHudCallsign()).toBeNull();
  } finally {
    await h.cleanup();
  }
});

it('clears an abandoned check-in overlay after 40s idle', async () => {
  const harness = await setupHarness();
  try {
    await import('../src/main');
    harness.startFromAttract();
    expect(harness.isCheckInVisible()).toBe(true);
    harness.setNow(39_999);
    harness.frames.shift()?.(39_999);
    expect(harness.isCheckInVisible()).toBe(true);
    harness.setNow(40_000);
    harness.frames.shift()?.(40_000);
    expect(harness.isCheckInVisible()).toBe(false);
    expect(harness.rendered.snapshot?.isAttract).toBe(true);
  } finally {
    await harness.cleanup();
  }
});

it.each([
  { width: 641, coarse: false },
  { width: 1280, coarse: false },
])('allows both attract pointer paths to open check-in on desktop screens ($width, coarse=$coarse)', async ({ width, coarse }) => {
  const ctaHarness = await setupHarness({ viewportWidth: width, pointerCoarse: coarse });
  try {
    await import('../src/main');
    ctaHarness.startFromAttract();
    expect(ctaHarness.isCheckInVisible()).toBe(true);
    ctaHarness.confirmCheckIn('ACE');
    ctaHarness.setNow(16);
    ctaHarness.frames.shift()?.(16);
    expect(ctaHarness.rendered.snapshot?.phase).toBe('playing');
    expect(ctaHarness.rendered.snapshot?.isAttract).toBe(false);
    expect(ctaHarness.rendered.snapshot?.events.some((event) => event.type === 'dash_start')).toBe(false);
  } finally {
    await ctaHarness.cleanup();
  }

  const canvasHarness = await setupHarness({ viewportWidth: width, pointerCoarse: coarse });
  try {
    await import('../src/main');
    canvasHarness.canvasPointerDown();
    expect(canvasHarness.isCheckInVisible()).toBe(true);
    canvasHarness.confirmCheckIn('BOT');
    canvasHarness.setNow(16);
    canvasHarness.frames.shift()?.(16);
    expect(canvasHarness.rendered.snapshot?.phase).toBe('playing');
    expect(canvasHarness.rendered.snapshot?.isAttract).toBe(false);
    expect(canvasHarness.rendered.snapshot?.events.some((event) => event.type === 'dash_start')).toBe(false);
  } finally {
    await canvasHarness.cleanup();
  }
});

it('freezes round timer and 60s booth cap when blurred or hidden for 5000ms mid-run', async () => {
  const h = await setupHarness();
  try {
    await import('../src/main');
    h.startFromAttract();
    expect(h.getLastHudCheckInVisible()).toBe(true);
    h.confirmCheckIn('ACE');
    expect(h.getLastHudCheckInVisible()).toBe(false);

    // Advance past the 1.2s launch countdown so active round timer and 60s cap are running.
    for (let ms = 50; ms <= 1_200; ms += 50) {
      h.setNow(ms);
      h.frames.shift()?.(ms);
    }
    h.setNow(1_216);
    h.frames.shift()?.(1_216);
    const beforeBlur = h.rendered.snapshot!;
    expect(beforeBlur.phase).toBe('playing');

    // Blur without hiding tab for 5000ms, firing intermediate frames.
    h.windowListeners.get('blur')?.({} as unknown as KeyboardEvent);
    h.setNow(3_716);
    h.frames.shift()?.(3_716);
    h.setNow(6_216);
    h.frames.shift()?.(6_216);
    h.windowListeners.get('focus')?.({} as unknown as KeyboardEvent);
    h.frames.shift()?.(6_216);
    const afterBlur = h.rendered.snapshot!;
    expect(afterBlur.phase).toBe('playing');
    expect(afterBlur.roundTimeRemainingS).toBe(beforeBlur.roundTimeRemainingS);
    expect(afterBlur.totalTimeElapsedS).toBe(beforeBlur.totalTimeElapsedS);
    expect(afterBlur.playerPos).toEqual(beforeBlur.playerPos);

    // Hide tab for 5000ms, then resume cleanly without burning time or teleporting.
    h.setHidden(true);
    h.setNow(8_716);
    h.frames.shift()?.(8_716);
    h.setNow(11_216);
    h.setHidden(false);
    h.frames.shift()?.(11_216);
    const afterHide = h.rendered.snapshot!;
    expect(afterHide.phase).toBe('playing');
    expect(afterHide.roundTimeRemainingS).toBe(beforeBlur.roundTimeRemainingS);
    expect(afterHide.totalTimeElapsedS).toBe(beforeBlur.totalTimeElapsedS);
    expect(afterHide.playerPos).toEqual(beforeBlur.playerPos);

    // Long 65s blur must not trip the 60s booth cap on resume.
    h.windowListeners.get('blur')?.({} as unknown as KeyboardEvent);
    h.setNow(76_216);
    h.frames.shift()?.(76_216);
    h.windowListeners.get('focus')?.({} as unknown as KeyboardEvent);
    h.frames.shift()?.(76_216);
    const afterLongBlur = h.rendered.snapshot!;
    expect(afterLongBlur.phase).toBe('playing');
    expect(afterLongBlur.roundTimeRemainingS).toBe(beforeBlur.roundTimeRemainingS);
  } finally {
    await h.cleanup();
  }
});