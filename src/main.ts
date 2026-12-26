import { SoundEngine } from './audio/synth';
import { getHourlySeedKey } from './engine/rng';
import { computeAttractInput, MirrorBreachSimulation } from './engine/simulation';
import {
  ATTRACT_IDLE_S,
  LAUNCH_COUNTDOWN_S,
  LAUNCH_COUNTDOWN_SKIP_GUARD_S,
  MAX_FRAME_DT,
  type EngineSnapshot,
  type InputState,
} from './engine/types';
import { GamepadInput } from './input/gamepad';
import { watchDevicePixelRatio } from './render/bootstrap';
import { HitStopController } from './render/effects';
import { CanvasRenderer } from './render/renderer';
import { InactivityTracker, maybeRefreshAttractSeed, PROOF_IDLE_MS } from './ui/booth';
import { CheckInOverlay } from './ui/checkIn';
import { HudOverlay } from './ui/hud';
import {
  loadLeaderboard,
  loadRivalRun,
  parseSharedResult,
  type ActiveSession,
  type LeaderboardEntry,
} from './ui/leaderboard';
import { ProofCardOverlay } from './ui/proofCard';

const canvas = document.getElementById('game');
const hudRoot = document.getElementById('hud-root');
const stageRoot = document.getElementById('game-stage');
const arenaFrame = document.getElementById('arena-frame');

if (!(canvas instanceof HTMLCanvasElement)) {
  throw new Error('Missing #game canvas element');
}
if (!hudRoot || !stageRoot || !arenaFrame) {
  throw new Error('Missing HUD, stage, or arena frame root elements');
}

const initialSharedResult = parseSharedResult(window.location.search);
const restrictedPointerMedia = window.matchMedia('(pointer: coarse), (max-width: 640px)');
const initialSeedKey = getHourlySeedKey();
const sim = new MirrorBreachSimulation(initialSeedKey);
sim.startAttractMode(initialSeedKey);

const sound = new SoundEngine();
let currentSeedKey = sim.getSnapshot().seedKey;
let currentBoard: LeaderboardEntry[] = loadLeaderboard(currentSeedKey);
let lastPhase: EngineSnapshot['phase'] = sim.getSnapshot().phase;

const hitStop = new HitStopController();
const renderer = new CanvasRenderer(canvas, {
  showCanvasHud: false,
  onHitStop: (durationS) => {
    hitStop.trigger(durationS, performance.now(), 0);
  },
});

let lastResize: [number, number, number] | null = null;
let resizePending = false;
const handleResize = (): void => {
  const width = arenaFrame.clientWidth;
  const height = arenaFrame.clientHeight;
  const dpr = window.devicePixelRatio || 1;
  if (width <= 0 || height <= 0) return;
  if (lastResize?.[0] === width && lastResize[1] === height && lastResize[2] === dpr) return;
  renderer.resize(width, height, dpr);
  lastResize = [width, height, dpr];
};

function syncLeaderboard(seedKey: string): void {
  if (seedKey !== currentSeedKey) {
    currentSeedKey = seedKey;
    currentBoard = loadLeaderboard(seedKey);
  }
}

const heldKeys = new Set<string>();
const gamepad = new GamepadInput();
let dashQueued = false;
let activeSession: ActiveSession | null = null;
const inMemoryClaimedBySeed = new Map<string, Set<string>>();
const idle = new InactivityTracker(ATTRACT_IDLE_S * 1000, performance.now());
let lastWallMs = performance.now();

function getExtraClaimed(seedKey: string): Set<string> {
  let set = inMemoryClaimedBySeed.get(seedKey);
  if (!set) {
    set = new Set<string>();
    inMemoryClaimedBySeed.set(seedKey, set);
  }
  return set;
}

function recordClaimed(seedKey: string, callsign: string): void {
  getExtraClaimed(seedKey).add(callsign);
}

function clearActiveSession(): void {
  activeSession = null;
}

function updateHud(snap: EngineSnapshot): void {
  hud.update(
    snap,
    currentBoard,
    sound.isMuted(),
    proofCard.isSharedResult(),
    gamepad.connected,
    activeSession?.callsign ?? null,
    checkIn.isVisible(),
  );
}

function returnToAttract(wallNowMs: number): void {
  const seedKey = getHourlySeedKey();
  proofCard.hide();
  checkIn.hide();
  clearActiveSession();
  sim.startAttractMode(seedKey);
  hitStop.reset(1);
  renderer.resetEffects();
  sound.resetRunState();
  const snap = sim.getSnapshot();
  syncLeaderboard(snap.seedKey);
  lastPhase = snap.phase;
  clearInput();
  idle.reset(wallNowMs);
  updateHud(snap);
}

const checkIn = new CheckInOverlay(stageRoot, {
  onConfirm: (session) => {
    sound.unlock();
    activeSession = session;
    recordClaimed(session.seedKey, session.callsign);
    instantRestart(true);
  },
  onCancel: () => {
    returnToAttract(performance.now());
  },
});

const proofCard = new ProofCardOverlay(stageRoot, {
  onRetry: () => {
    if (restrictedPointerMedia.matches && proofCard.isSharedResult()) return;
    if (!activeSession || proofCard.isSharedResult()) {
      openCheckIn();
      return;
    }
    instantRestart();
  },
  onNewPlayer: () => {
    if (restrictedPointerMedia.matches || proofCard.isSharedResult()) return;
    clearActiveSession();
    openCheckIn();
  },
  onLeaderboardUpdated: (seedKey, board) => {
    currentSeedKey = seedKey;
    currentBoard = board;
    updateHud(sim.getSnapshot());
  },
});

const hud = new HudOverlay(hudRoot, stageRoot, {
  onToggleMute: () => {
    sound.unlock();
    sound.toggleMute();
    updateHud(sim.getSnapshot());
  },
  onStartFromAttract: () => {
    sound.unlock();
    if (!restrictedPointerMedia.matches && !proofCard.isSharedResult() && sim.getSnapshot().isAttract) {
      openCheckIn();
    }
  },
});

const MOVEMENT_CODES = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
]);
const DASH_CODES = new Set(['Space', 'ShiftLeft', 'ShiftRight']);

function readPlayerInput(): InputState {
  let moveX = 0;
  let moveY = 0;
  if (heldKeys.has('KeyA') || heldKeys.has('ArrowLeft')) moveX -= 1;
  if (heldKeys.has('KeyD') || heldKeys.has('ArrowRight')) moveX += 1;
  if (heldKeys.has('KeyW') || heldKeys.has('ArrowUp')) moveY -= 1;
  if (heldKeys.has('KeyS') || heldKeys.has('ArrowDown')) moveY += 1;
  if (!heldKeys.size && !restrictedPointerMedia.matches) {
    moveX = gamepad.moveX;
    moveY = gamepad.moveY;
  }
  return { moveX, moveY, dash: dashQueued };
}

function openCheckIn(): void {
  if (restrictedPointerMedia.matches || proofCard.isSharedResult()) return;
  const seedKey = getHourlySeedKey();
  syncLeaderboard(seedKey);
  proofCard.hide();
  clearActiveSession();
  clearInput();
  idle.reset(performance.now());
  checkIn.open(seedKey, getExtraClaimed(seedKey));
  updateHud(sim.getSnapshot());
}

function instantRestart(launchCountdown = false): void {
  const seedKey = getHourlySeedKey();
  if (!activeSession || activeSession.seedKey !== seedKey) {
    openCheckIn();
    return;
  }
  proofCard.hide();
  checkIn.hide();
  sim.startRun(
    seedKey,
    loadRivalRun(seedKey) ?? undefined,
    launchCountdown ? { launchCountdown: true } : undefined,
  );
  hitStop.reset(1);
  renderer.resetEffects();
  sound.resetRunState();
  const snap = sim.getSnapshot();
  syncLeaderboard(snap.seedKey);
  lastPhase = snap.phase;
  clearInput();
  idle.reset(performance.now());
  updateHud(snap);
}

window.addEventListener('keydown', (event: KeyboardEvent) => {
  sound.unlock();
  idle.touch(performance.now());

  if (checkIn.isVisible()) {
    return;
  }
  const target = event.target as HTMLElement | null;
  if (
    event.code === 'KeyR' &&
    !event.repeat &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.altKey &&
    !event.shiftKey &&
    target?.matches?.('button')
  ) {
    target.blur();
    if (sim.getSnapshot().isAttract) openCheckIn();
    else instantRestart();
    return;
  }
  if (MOVEMENT_CODES.has(event.code) && target?.matches?.('button') && sim.getSnapshot().phase === 'playing') {
    target.blur();
  } else if (
    event.key === 'Tab' ||
    target?.matches?.('button, input, textarea, select, a[href], [contenteditable="true"]')
  ) {
    return;
  }

  if (MOVEMENT_CODES.has(event.code) || event.code === 'Space') {
    event.preventDefault();
  }

  if (event.code === 'KeyM' && !event.repeat) {
    sound.toggleMute();
    updateHud(sim.getSnapshot());
    return;
  }

  if (proofCard.isSharedResult()) {
    if (
      !event.repeat &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey &&
      (event.code === 'KeyR' || event.code === 'Enter' || event.code === 'Space')
    ) {
      event.preventDefault();
      openCheckIn();
    }
    return;
  }

  if (event.code === 'KeyR' && !event.repeat) {
    event.preventDefault();
    if (sim.getSnapshot().isAttract) openCheckIn();
    else instantRestart();
    return;
  }

  const snap = sim.getSnapshot();
  if (snap.isAttract) {
    if (!event.repeat && !event.metaKey && !event.ctrlKey && !event.altKey) {
      event.preventDefault();
      openCheckIn();
      return;
    }
  }

  if (MOVEMENT_CODES.has(event.code)) {
    heldKeys.add(event.code);
  }
  if (DASH_CODES.has(event.code) && !event.repeat && snap.phase === 'playing') {
    dashQueued = true;
  }
});

window.addEventListener('keyup', (event: KeyboardEvent) => {
  heldKeys.delete(event.code);
});

function clearInput(): void {
  heldKeys.clear();
  dashQueued = false;
}

let windowBlurred = false;

function rebaseClock(): void {
  lastWallMs = performance.now();
  sim.resetFrameClock();
}

window.addEventListener('blur', () => {
  windowBlurred = true;
  clearInput();
});
window.addEventListener('focus', () => {
  windowBlurred = false;
  clearInput();
  if (!document.hidden) {
    rebaseClock();
  }
});
document.addEventListener('visibilitychange', () => {
  clearInput();
  if (!document.hidden && !windowBlurred) {
    rebaseClock();
  }
});

stageRoot.addEventListener('input', () => {
  idle.touch(performance.now());
});

stageRoot.addEventListener('pointerdown', () => {
  idle.touch(performance.now());
});

hudRoot.addEventListener('pointerdown', () => {
  idle.touch(performance.now());
});

canvas.addEventListener('pointerdown', () => {
  sound.unlock();
  idle.touch(performance.now());
  if (!restrictedPointerMedia.matches && !proofCard.isSharedResult() && sim.getSnapshot().isAttract) {
    openCheckIn();
  }
});

function tick(_rafNowMs: number): void {
  if (document.hidden || windowBlurred) {
    requestAnimationFrame(tick);
    return;
  }
  const wallNowMs = performance.now();
  const rawDtS = (wallNowMs - lastWallMs) / 1000;
  lastWallMs = wallNowMs;
  const unscaledDtS = Math.max(0, Math.min(MAX_FRAME_DT, Number.isFinite(rawDtS) ? rawDtS : 0));

  let currentSnap = sim.getSnapshot();
  gamepad.poll();
  if (!restrictedPointerMedia.matches && !proofCard.isSharedResult()) {
    if (checkIn.isVisible()) {
      if (gamepad.dash || gamepad.reset) {
        sound.unlock();
        checkIn.submitFromExternal();
        currentSnap = sim.getSnapshot();
      }
    } else if (gamepad.reset || gamepad.moveX || gamepad.moveY || gamepad.dash) {
      const focused = document.activeElement as HTMLElement | null;
      if (focused?.matches('button') && (currentSnap.phase === 'playing' || currentSnap.isAttract || gamepad.reset)) {
        focused.blur();
      }
      if (currentSnap.isAttract) {
        sound.unlock();
        openCheckIn();
        currentSnap = sim.getSnapshot();
      } else if (gamepad.reset) {
        sound.unlock();
        instantRestart();
        currentSnap = sim.getSnapshot();
      } else if (currentSnap.phase === 'playing') {
        idle.touch(wallNowMs);
        if (gamepad.dash) dashQueued = true;
      }
    }
  }
  const prevSeedKey = currentSnap.seedKey;
  const liveSeedKey = getHourlySeedKey();
  currentSnap = maybeRefreshAttractSeed(sim, currentSnap, liveSeedKey);
  if (currentSnap.seedKey !== prevSeedKey) {
    hitStop.reset(1);
    renderer.resetEffects();
    sound.resetRunState();
    syncLeaderboard(currentSnap.seedKey);
    if (checkIn.isVisible()) {
      checkIn.updateSeed(currentSnap.seedKey, getExtraClaimed(currentSnap.seedKey));
    }
  }

  if (activeSession && activeSession.seedKey !== liveSeedKey) {
    const isEnded = currentSnap.phase === 'caught' || currentSnap.phase === 'summary';
    if (isEnded || currentSnap.isAttract) {
      clearActiveSession();
    }
  }

  if (checkIn.isVisible() && idle.isExpired(wallNowMs, false, PROOF_IDLE_MS)) {
    returnToAttract(wallNowMs);
    currentSnap = sim.getSnapshot();
  }

  if (!currentSnap.isAttract) {
    const runCard = proofCard.isVisible() && !proofCard.isSharedResult();
    const isExempt =
      proofCard.isSharedResult() ||
      currentSnap.phase === 'playing' ||
      currentSnap.phase === 'hitstop' ||
      currentSnap.phase === 'rewinding' ||
      currentSnap.phase === 'detonating';
    if (idle.isExpired(wallNowMs, isExempt, runCard ? PROOF_IDLE_MS : undefined)) {
      returnToAttract(wallNowMs);
      currentSnap = sim.getSnapshot();
    }
  }

  const timeScale = hitStop.update(wallNowMs);
  const simDtS = unscaledDtS * timeScale;
  const input = currentSnap.isAttract ? computeAttractInput(currentSnap) : readPlayerInput();

  const nextSnap = sim.stepFrame(simDtS, input);
  syncLeaderboard(nextSnap.seedKey);
  const inLaunchBleedGuard =
    nextSnap.launchCountdownRemainingS > LAUNCH_COUNTDOWN_S - LAUNCH_COUNTDOWN_SKIP_GUARD_S + 1e-9;
  if (
    dashQueued &&
    (nextSnap.isDashing ||
      nextSnap.dashCooldownRemainingS > 0 ||
      nextSnap.phase !== 'playing' ||
      inLaunchBleedGuard)
  ) {
    dashQueued = false;
  }

  if (!nextSnap.isAttract) {
    sound.consumeEvents(nextSnap.events);
  }
  sound.updateLoopState({
    round: nextSnap.round,
    active:
      !nextSnap.isAttract &&
      nextSnap.phase === 'playing' &&
      nextSnap.launchCountdownRemainingS <= 0,
    lockOnProgress: nextSnap.lockOnProgress,
  });

  if (!proofCard.isSharedResult()) {
    const isEndPhase = nextSnap.phase === 'summary' || nextSnap.phase === 'caught';
    if (isEndPhase && lastPhase !== nextSnap.phase) {
      proofCard.show(nextSnap, currentBoard, activeSession);
      idle.reset(wallNowMs);
    } else if (!isEndPhase && proofCard.isVisible()) {
      proofCard.hide();
    }
  }
  lastPhase = nextSnap.phase;

  if (resizePending) {
    resizePending = false;
    handleResize();
  }
  renderer.render(nextSnap, nextSnap.renderAlpha, unscaledDtS);
  updateHud(nextSnap);

  requestAnimationFrame(tick);
}

if (initialSharedResult) {
  proofCard.showSharedResult(initialSharedResult);
}
updateHud(sim.getSnapshot());
handleResize();
window.addEventListener('resize', handleResize);
watchDevicePixelRatio(handleResize);
const frameResizeObserver = new ResizeObserver(() => {
  resizePending = true;
});
frameResizeObserver.observe(arenaFrame);
requestAnimationFrame(tick);
