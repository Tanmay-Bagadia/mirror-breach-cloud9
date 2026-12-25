import { SoundEngine } from './audio/synth';
import { computeAttractInput, MirrorBreachSimulation } from './engine/simulation';
import {
  ATTRACT_IDLE_S,
  FIXED_DT,
  MAX_FRAME_DT,
  type EngineSnapshot,
  type InputState,
} from './engine/types';
import { watchDevicePixelRatio } from './render/bootstrap';
import { CanvasRenderer } from './render/renderer';
import { HudOverlay } from './ui/hud';
import { loadLeaderboard, type LeaderboardEntry } from './ui/leaderboard';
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

const sim = new MirrorBreachSimulation();
sim.startAttractMode();

const sound = new SoundEngine();
let currentSeedKey = sim.getSnapshot().seedKey;
let currentBoard: LeaderboardEntry[] = loadLeaderboard(currentSeedKey);
let lastPhase: EngineSnapshot['phase'] = sim.getSnapshot().phase;

const renderer = new CanvasRenderer(canvas, { showCanvasHud: false });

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
let idleElapsedS = 0;
let accumulator = 0;
let lastTimestamp = performance.now();

const proofCard = new ProofCardOverlay(stageRoot, {
  onRetry: () => {
    instantRestart();
  },
  onLeaderboardUpdated: (seedKey, board) => {
    currentSeedKey = seedKey;
    currentBoard = board;
    hud.update(sim.getSnapshot(), currentBoard, sound.isMuted());
  },
});

const hud = new HudOverlay(hudRoot, stageRoot, {
  onToggleMute: () => {
    sound.unlock();
    sound.toggleMute();
    hud.update(sim.getSnapshot(), currentBoard, sound.isMuted());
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

function readPlayerInput(): InputState {
  let moveX = 0;
  let moveY = 0;
  if (heldKeys.has('KeyA') || heldKeys.has('ArrowLeft')) moveX -= 1;
  if (heldKeys.has('KeyD') || heldKeys.has('ArrowRight')) moveX += 1;
  if (heldKeys.has('KeyW') || heldKeys.has('ArrowUp')) moveY -= 1;
  if (heldKeys.has('KeyS') || heldKeys.has('ArrowDown')) moveY += 1;
  return { moveX, moveY };
}

function instantRestart(): void {
  proofCard.hide();
  sim.startRun();
  renderer.resetEffects();
  sound.resetRunState();
  const snap = sim.getSnapshot();
  syncLeaderboard(snap.seedKey);
  lastPhase = snap.phase;
  heldKeys.clear();
  accumulator = 0;
  idleElapsedS = 0;
  hud.update(snap, currentBoard, sound.isMuted());
}

window.addEventListener('keydown', (event: KeyboardEvent) => {
  sound.unlock();

  if (proofCard.isTypingInitials()) {
    idleElapsedS = 0;
    return;
  }

  if (MOVEMENT_CODES.has(event.code) || event.code === 'Space') {
    event.preventDefault();
  }
  idleElapsedS = 0;

  if (event.code === 'KeyM' && !event.repeat) {
    sound.toggleMute();
    hud.update(sim.getSnapshot(), currentBoard, sound.isMuted());
    return;
  }

  if (event.code === 'KeyR' && !event.repeat) {
    instantRestart();
    return;
  }

  const snap = sim.getSnapshot();
  if (snap.phase === 'attract') {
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
});

window.addEventListener('keyup', (event: KeyboardEvent) => {
  heldKeys.delete(event.code);
});

window.addEventListener('blur', () => {
  heldKeys.clear();
});

canvas.addEventListener('pointerdown', () => {
  sound.unlock();
  idleElapsedS = 0;
  const phase = sim.getSnapshot().phase;
  if (phase === 'attract') {
    instantRestart();
  }
});

function tick(nowMs: number): void {
  const rawDtS = (nowMs - lastTimestamp) / 1000;
  lastTimestamp = nowMs;
  const frameDtS = Math.max(0, Math.min(MAX_FRAME_DT, Number.isFinite(rawDtS) ? rawDtS : 0));

  const currentSnap = sim.getSnapshot();
  const hasInput = heldKeys.size > 0;
  if (
    hasInput ||
    proofCard.isTypingInitials() ||
    currentSnap.phase === 'hitstop' ||
    currentSnap.phase === 'rewinding' ||
    currentSnap.phase === 'detonating'
  ) {
    idleElapsedS = 0;
  } else if (currentSnap.phase !== 'attract') {
    idleElapsedS += frameDtS;
    if (idleElapsedS >= ATTRACT_IDLE_S) {
      proofCard.hide();
      sim.startAttractMode();
      renderer.resetEffects();
      syncLeaderboard(sim.getSnapshot().seedKey);
      lastPhase = 'attract';
      idleElapsedS = 0;
    }
  }

  const input =
    sim.getSnapshot().phase === 'attract'
      ? computeAttractInput(sim.getSnapshot())
      : readPlayerInput();

  const nextSnap = sim.stepFrame(frameDtS, input);
  syncLeaderboard(nextSnap.seedKey);

  if (nextSnap.phase !== 'attract') {
    sound.consumeEvents(nextSnap.events);
  }

  const isEndPhase = nextSnap.phase === 'summary' || nextSnap.phase === 'caught';
  if (isEndPhase && lastPhase !== nextSnap.phase) {
    proofCard.show(nextSnap, currentBoard);
  } else if (!isEndPhase && proofCard.isVisible()) {
    proofCard.hide();
  }
  lastPhase = nextSnap.phase;

  accumulator = (accumulator + frameDtS) % FIXED_DT;
  const alpha = Math.max(0, Math.min(1, accumulator / FIXED_DT));
  renderer.render(nextSnap, alpha, frameDtS);
  hud.update(nextSnap, currentBoard, sound.isMuted());

  requestAnimationFrame(tick);
}

hud.update(sim.getSnapshot(), currentBoard, sound.isMuted());
requestAnimationFrame(tick);
