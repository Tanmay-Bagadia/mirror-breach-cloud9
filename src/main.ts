import { SoundEngine } from './audio/synth';
import { computeAttractInput, MirrorBreachSimulation } from './engine/simulation';
import {
  ATTRACT_IDLE_S,
  FIXED_DT,
  MAX_FRAME_DT,
  type InputState,
} from './engine/types';
import { watchDevicePixelRatio } from './render/bootstrap';
import { CanvasRenderer } from './render/renderer';

const canvas = document.getElementById('game');
if (!(canvas instanceof HTMLCanvasElement)) {
  throw new Error('Missing #game canvas element');
}

const sim = new MirrorBreachSimulation();
sim.startAttractMode();

const sound = new SoundEngine();

const renderer = new CanvasRenderer(canvas, { showCanvasHud: true });
const handleResize = (): void => {
  renderer.resize(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1);
};
handleResize();
window.addEventListener('resize', handleResize);
watchDevicePixelRatio(handleResize);

const heldKeys = new Set<string>();
let idleElapsedS = 0;
let accumulator = 0;
let lastTimestamp = performance.now();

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
  sim.startRun();
  renderer.resetEffects();
  sound.resetRunState();
  accumulator = 0;
  idleElapsedS = 0;
}

window.addEventListener('keydown', (event: KeyboardEvent) => {
  sound.unlock();
  if (MOVEMENT_CODES.has(event.code) || event.code === 'Space') {
    event.preventDefault();
  }
  idleElapsedS = 0;

  if (event.code === 'KeyM' && !event.repeat) {
    sound.toggleMute();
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
  if (phase === 'attract' || phase === 'caught' || phase === 'summary') {
    instantRestart();
  }
});

function tick(nowMs: number): void {
  const rawDtS = (nowMs - lastTimestamp) / 1000;
  lastTimestamp = nowMs;
  const frameDtS = Math.max(0, Math.min(MAX_FRAME_DT, Number.isFinite(rawDtS) ? rawDtS : 0));

  const currentSnap = sim.getSnapshot();
  const hasInput = heldKeys.size > 0;
  if (hasInput || currentSnap.phase === 'hitstop' || currentSnap.phase === 'rewinding' || currentSnap.phase === 'detonating') {
    idleElapsedS = 0;
  } else if (currentSnap.phase !== 'attract') {
    idleElapsedS += frameDtS;
    if (idleElapsedS >= ATTRACT_IDLE_S) {
      sim.startAttractMode();
      renderer.resetEffects();
      idleElapsedS = 0;
    }
  }

  const input =
    sim.getSnapshot().phase === 'attract'
      ? computeAttractInput(sim.getSnapshot())
      : readPlayerInput();

  const nextSnap = sim.stepFrame(frameDtS, input);
  if (nextSnap.phase !== 'attract') {
    sound.consumeEvents(nextSnap.events);
  }
  accumulator = (accumulator + frameDtS) % FIXED_DT;
  const alpha = Math.max(0, Math.min(1, accumulator / FIXED_DT));
  renderer.render(nextSnap, alpha, frameDtS);

  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);
