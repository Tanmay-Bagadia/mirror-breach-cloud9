import { SoundEngine } from './audio/synth';
import { getHourlySeedKey } from './engine/rng';
import { computeAttractInput, MirrorBreachSimulation } from './engine/simulation';
import {
  ATTRACT_IDLE_S,
  MAX_FRAME_DT,
  type EngineSnapshot,
  type InputState,
} from './engine/types';
import { watchDevicePixelRatio } from './render/bootstrap';
import { HitStopController } from './render/effects';
import { CanvasRenderer } from './render/renderer';
import { InactivityTracker, maybeRefreshAttractSeed } from './ui/booth';
import { HudOverlay } from './ui/hud';
import {
  loadLeaderboard,
  parseSharedResult,
  type LeaderboardEntry,
} from './ui/leaderboard';
import { ProofCardOverlay } from './ui/proofCard';

const canvas = document.getElementById('game');
const hudRoot = document.getElementById('hud-root');
const stageRoot = document.getElementById('game-stage');

if (!(canvas instanceof HTMLCanvasElement)) {
  throw new Error('Missing #game canvas element');
}
if (!hudRoot || !stageRoot) {
  throw new Error('Missing HUD or stage root elements');
}

const initialSharedResult = parseSharedResult(window.location.search);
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

const handleResize = (): void => {
  const width = stageRoot.clientWidth || window.innerWidth;
  const height = stageRoot.clientHeight || window.innerHeight;
  renderer.resize(width, height, window.devicePixelRatio || 1);
};

function syncLeaderboard(seedKey: string): void {
  if (seedKey !== currentSeedKey) {
    currentSeedKey = seedKey;
    currentBoard = loadLeaderboard(seedKey);
  }
}

const heldKeys = new Set<string>();
let dashQueued = false;
const idle = new InactivityTracker(ATTRACT_IDLE_S * 1000, performance.now());
let lastWallMs = performance.now();

const proofCard = new ProofCardOverlay(stageRoot, {
  onRetry: () => {
    instantRestart();
  },
  onLeaderboardUpdated: (seedKey, board) => {
    currentSeedKey = seedKey;
    currentBoard = board;
    hud.update(sim.getSnapshot(), currentBoard, sound.isMuted(), proofCard.isSharedResult());
  },
});

const hud = new HudOverlay(hudRoot, stageRoot, {
  onToggleMute: () => {
    sound.unlock();
    sound.toggleMute();
    hud.update(sim.getSnapshot(), currentBoard, sound.isMuted(), proofCard.isSharedResult());
  },
  onStartFromAttract: () => {
    sound.unlock();
    instantRestart();
  },
});

handleResize();
window.addEventListener('resize', handleResize);
watchDevicePixelRatio(handleResize);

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
  return { moveX, moveY, dash: dashQueued };
}

function instantRestart(): void {
  proofCard.hide();
  const seedKey = getHourlySeedKey();
  sim.startRun(seedKey);
  hitStop.reset(1);
  renderer.resetEffects();
  sound.resetRunState();
  const snap = sim.getSnapshot();
  syncLeaderboard(snap.seedKey);
  lastPhase = snap.phase;
  heldKeys.clear();
  dashQueued = false;
  idle.reset(performance.now());
  hud.update(snap, currentBoard, sound.isMuted(), proofCard.isSharedResult());
}

window.addEventListener('keydown', (event: KeyboardEvent) => {
  sound.unlock();
  idle.touch(performance.now());

  if (proofCard.isTypingInitials()) {
    return;
  }
  const target = event.target as (EventTarget & { matches?: (selectors: string) => boolean }) | null;
  if (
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
    hud.update(sim.getSnapshot(), currentBoard, sound.isMuted(), proofCard.isSharedResult());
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
      instantRestart();
    }
    return;
  }

  if (event.code === 'KeyR' && !event.repeat) {
    instantRestart();
    return;
  }

  const snap = sim.getSnapshot();
  if (snap.isAttract) {
    if (!event.repeat && !event.metaKey && !event.ctrlKey && !event.altKey) {
      instantRestart();
      if (MOVEMENT_CODES.has(event.code)) {
        heldKeys.add(event.code);
      }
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

window.addEventListener('blur', () => {
  heldKeys.clear();
  dashQueued = false;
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
  if (!proofCard.isSharedResult() && sim.getSnapshot().isAttract) {
    instantRestart();
  }
});

function tick(_rafNowMs: number): void {
  const wallNowMs = performance.now();
  const rawDtS = (wallNowMs - lastWallMs) / 1000;
  lastWallMs = wallNowMs;
  const unscaledDtS = Math.max(0, Math.min(MAX_FRAME_DT, Number.isFinite(rawDtS) ? rawDtS : 0));

  let currentSnap = sim.getSnapshot();
  const prevSeedKey = currentSnap.seedKey;
  currentSnap = maybeRefreshAttractSeed(sim, currentSnap, getHourlySeedKey());
  if (currentSnap.seedKey !== prevSeedKey) {
    hitStop.reset(1);
    renderer.resetEffects();
    sound.resetRunState();
    syncLeaderboard(currentSnap.seedKey);
  }

  if (!currentSnap.isAttract) {
    const isExempt =
      heldKeys.size > 0 ||
      proofCard.isSharedResult() ||
      currentSnap.phase === 'hitstop' ||
      currentSnap.phase === 'rewinding' ||
      currentSnap.phase === 'detonating';
    if (idle.isExpired(wallNowMs, isExempt)) {
      const seedKey = getHourlySeedKey();
      proofCard.hide();
      sim.startAttractMode(seedKey);
      hitStop.reset(1);
      renderer.resetEffects();
      sound.resetRunState();
      currentSnap = sim.getSnapshot();
      syncLeaderboard(currentSnap.seedKey);
      lastPhase = currentSnap.phase;
      idle.reset(wallNowMs);
    }
  }

  const timeScale = hitStop.update(wallNowMs);
  const simDtS = unscaledDtS * timeScale;
  const input = currentSnap.isAttract ? computeAttractInput(currentSnap) : readPlayerInput();

  const nextSnap = sim.stepFrame(simDtS, input);
  syncLeaderboard(nextSnap.seedKey);
  if (
    dashQueued &&
    (nextSnap.isDashing || nextSnap.dashCooldownRemainingS > 0 || nextSnap.phase !== 'playing')
  ) {
    dashQueued = false;
  }

  if (!nextSnap.isAttract) {
    sound.consumeEvents(nextSnap.events);
  }
  sound.updateLoopState({
    round: nextSnap.round,
    active: !nextSnap.isAttract && nextSnap.phase === 'playing',
    lockOnProgress: nextSnap.lockOnProgress,
  });

  if (!proofCard.isSharedResult()) {
    const isEndPhase = nextSnap.phase === 'summary' || nextSnap.phase === 'caught';
    if (isEndPhase && lastPhase !== nextSnap.phase) {
      proofCard.show(nextSnap, currentBoard);
      idle.reset(wallNowMs);
    } else if (!isEndPhase && proofCard.isVisible()) {
      proofCard.hide();
    }
  }
  lastPhase = nextSnap.phase;

  renderer.render(nextSnap, nextSnap.renderAlpha, unscaledDtS);
  hud.update(nextSnap, currentBoard, sound.isMuted(), proofCard.isSharedResult());

  requestAnimationFrame(tick);
}

if (initialSharedResult) {
  proofCard.showSharedResult(initialSharedResult);
}
hud.update(sim.getSnapshot(), currentBoard, sound.isMuted(), proofCard.isSharedResult());
requestAnimationFrame(tick);
