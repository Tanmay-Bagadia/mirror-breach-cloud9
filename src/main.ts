import { createCanvasBootstrap } from './render/bootstrap';

const canvas = document.getElementById('game');
if (!(canvas instanceof HTMLCanvasElement)) {
  throw new Error('Missing #game canvas element');
}

createCanvasBootstrap(canvas);
