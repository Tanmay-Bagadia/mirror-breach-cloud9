import { hashSeedKey, mulberry32 } from '../engine/rng';
import { WORLD_HEIGHT, WORLD_WIDTH, type Rect } from '../engine/types';
import { hexToRgba, PALETTE } from './palette';

export const BLOOM_SCALE = 0.5;
export const BLOOM_WIDTH = Math.round(WORLD_WIDTH * BLOOM_SCALE);
export const BLOOM_HEIGHT = Math.round(WORLD_HEIGHT * BLOOM_SCALE);
export const GLOW_SPRITE_SIZE = 128;

export interface GlowSpriteAtlas {
  readonly cyanOrb: HTMLCanvasElement;
  readonly crimsonOrb: HTMLCanvasElement;
  readonly goldOrb: HTMLCanvasElement;
  readonly whiteFlash: HTMLCanvasElement;
  readonly bloomCanvas: HTMLCanvasElement;
  readonly bloomCtx: CanvasRenderingContext2D;
  readonly backdropCanvas: HTMLCanvasElement;
  readonly backdropCtx: CanvasRenderingContext2D;
  readonly backdropBloomCanvas: HTMLCanvasElement;
  readonly backdropBloomCtx: CanvasRenderingContext2D;
  bakedSeedKey: string | null;
}

function createCanvas(width: number, height: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to create offscreen 2D context');
  }
  return { canvas, ctx };
}

function bakeRadialGlow(colorHex: string, coreRadiusRatio: number): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(GLOW_SPRITE_SIZE, GLOW_SPRITE_SIZE);
  const half = GLOW_SPRITE_SIZE / 2;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, hexToRgba(PALETTE.white, 0.92));
  grad.addColorStop(coreRadiusRatio, hexToRgba(colorHex, 0.72));
  grad.addColorStop(0.45, hexToRgba(colorHex, 0.25));
  grad.addColorStop(1, hexToRgba(colorHex, 0));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, GLOW_SPRITE_SIZE, GLOW_SPRITE_SIZE);
  return canvas;
}

export function createGlowSpriteAtlas(): GlowSpriteAtlas {
  const bloom = createCanvas(BLOOM_WIDTH, BLOOM_HEIGHT);
  bloom.ctx.setTransform(BLOOM_SCALE, 0, 0, BLOOM_SCALE, 0, 0);

  const backdrop = createCanvas(WORLD_WIDTH, WORLD_HEIGHT);
  const backdropBloom = createCanvas(BLOOM_WIDTH, BLOOM_HEIGHT);
  backdropBloom.ctx.setTransform(BLOOM_SCALE, 0, 0, BLOOM_SCALE, 0, 0);

  return {
    cyanOrb: bakeRadialGlow(PALETTE.cyan, 0.14),
    crimsonOrb: bakeRadialGlow(PALETTE.crimson, 0.16),
    goldOrb: bakeRadialGlow(PALETTE.gold, 0.16),
    whiteFlash: bakeRadialGlow(PALETTE.white, 0.2),
    bloomCanvas: bloom.canvas,
    bloomCtx: bloom.ctx,
    backdropCanvas: backdrop.canvas,
    backdropCtx: backdrop.ctx,
    backdropBloomCanvas: backdropBloom.canvas,
    backdropBloomCtx: backdropBloom.ctx,
    bakedSeedKey: null,
  };
}

function drawCircuitTraces(ctx: CanvasRenderingContext2D, seedKey: string): void {
  const rng = mulberry32(hashSeedKey(`${seedKey}#pcb`));
  ctx.save();
  ctx.lineWidth = 1.5;

  // Deterministic PCB elbow traces along left/right margins and outer corners
  for (let i = 0; i < 20; i++) {
    const leftSide = i % 2 === 0;
    const startX = leftSide ? 24 : WORLD_WIDTH - 24;
    const startY = 100 + Math.floor(rng() * (WORLD_HEIGHT - 160));
    const segA = 32 + rng() * 90;
    const dirY = rng() > 0.5 ? 1 : -1;
    const diag = 22 + rng() * 34;
    const segB = 26 + rng() * 70;
    const dirX = leftSide ? 1 : -1;

    const x1 = startX + dirX * segA;
    const x2 = x1 + dirX * diag;
    const y2 = startY + dirY * diag;
    const x3 = x2 + dirX * segB;

    const isAccent = i % 5 === 0;
    ctx.strokeStyle = isAccent ? hexToRgba(PALETTE.cyan, 0.22) : hexToRgba(PALETTE.grid, 0.95);
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.lineTo(x1, startY);
    ctx.lineTo(x2, y2);
    ctx.lineTo(x3, y2);
    ctx.stroke();

    ctx.fillStyle = isAccent ? hexToRgba(PALETTE.gold, 0.35) : hexToRgba(PALETTE.cyan, 0.24);
    ctx.beginPath();
    ctx.arc(x3, y2, isAccent ? 3.2 : 2.3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawArenaFrame(ctx: CanvasRenderingContext2D, bloomCtx: CanvasRenderingContext2D): void {
  const pad = 18;
  const top = pad;
  const right = WORLD_WIDTH - pad;
  const bottom = WORLD_HEIGHT - pad;
  const cut = 18;

  const traceFrame = (c: CanvasRenderingContext2D): void => {
    c.beginPath();
    c.moveTo(pad + cut, top);
    c.lineTo(right - cut, top);
    c.lineTo(right, top + cut);
    c.lineTo(right, bottom - cut);
    c.lineTo(right - cut, bottom);
    c.lineTo(pad + cut, bottom);
    c.lineTo(pad, bottom - cut);
    c.lineTo(pad, top + cut);
    c.closePath();
  };

  ctx.save();
  traceFrame(ctx);
  ctx.strokeStyle = hexToRgba(PALETTE.cyan, 0.38);
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();

  bloomCtx.save();
  traceFrame(bloomCtx);
  bloomCtx.strokeStyle = hexToRgba(PALETTE.cyan, 0.22);
  bloomCtx.lineWidth = 3;
  bloomCtx.stroke();
  bloomCtx.restore();
}

function drawBeveledPillar(
  ctx: CanvasRenderingContext2D,
  bloomCtx: CanvasRenderingContext2D,
  pillar: Rect,
  accentHex: string,
): void {
  const { x, y, w, h } = pillar;
  const inset = 6;
  const cap = Math.min(12, Math.min(w, h) * 0.28);

  // Dark translucent recessed body
  ctx.save();
  ctx.fillStyle = hexToRgba(PALETTE.floor, 0.88);
  ctx.fillRect(x, y, w, h);

  // Subtle tinted inner fill
  ctx.fillStyle = hexToRgba(accentHex, 0.08);
  ctx.fillRect(x, y, w, h);

  // Diagonal 45° blueprint hatching inside recessed core
  ctx.save();
  ctx.beginPath();
  ctx.rect(x + inset, y + inset, Math.max(0, w - inset * 2), Math.max(0, h - inset * 2));
  ctx.clip();
  ctx.strokeStyle = hexToRgba(accentHex, 0.18);
  ctx.lineWidth = 1.2;
  const span = w + h;
  ctx.beginPath();
  for (let d = -h; d < span; d += 9) {
    ctx.moveTo(x + d, y);
    ctx.lineTo(x + d - h, y + h);
  }
  ctx.stroke();
  ctx.restore();

  // Inner frame + outer beveled rim
  ctx.strokeStyle = hexToRgba(accentHex, 0.35);
  ctx.lineWidth = 1;
  ctx.strokeRect(x + inset, y + inset, Math.max(0, w - inset * 2), Math.max(0, h - inset * 2));

  ctx.strokeStyle = hexToRgba(accentHex, 0.88);
  ctx.lineWidth = 2;
  ctx.strokeRect(x + 1, y + 1, Math.max(0, w - 2), Math.max(0, h - 2));

  // Corner armor brackets matching concept reference
  ctx.strokeStyle = hexToRgba(PALETTE.white, 0.55);
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  // TL
  ctx.moveTo(x - 1, y + cap);
  ctx.lineTo(x - 1, y - 1);
  ctx.lineTo(x + cap, y - 1);
  // TR
  ctx.moveTo(x + w - cap, y - 1);
  ctx.lineTo(x + w + 1, y - 1);
  ctx.lineTo(x + w + 1, y + cap);
  // BR
  ctx.moveTo(x + w + 1, y + h - cap);
  ctx.lineTo(x + w + 1, y + h + 1);
  ctx.lineTo(x + w - cap, y + h + 1);
  // BL
  ctx.moveTo(x + cap, y + h + 1);
  ctx.lineTo(x - 1, y + h + 1);
  ctx.lineTo(x - 1, y + h - cap);
  ctx.stroke();
  ctx.restore();

  // Static offscreen bloom rim (zero per-frame cost)
  bloomCtx.save();
  bloomCtx.strokeStyle = hexToRgba(accentHex, 0.55);
  bloomCtx.lineWidth = 4;
  bloomCtx.strokeRect(x, y, w, h);
  bloomCtx.restore();
}

export function bakeArenaBackdrop(
  atlas: GlowSpriteAtlas,
  seedKey: string,
  pillars: readonly Rect[],
): void {
  if (atlas.bakedSeedKey === seedKey) return;
  atlas.bakedSeedKey = seedKey;

  const ctx = atlas.backdropCtx;
  const bloomCtx = atlas.backdropBloomCtx;

  ctx.clearRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
  bloomCtx.clearRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

  // Obsidian floor with subtle center spotlight depth
  ctx.fillStyle = PALETTE.floor;
  ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
  const floorGrad = ctx.createRadialGradient(
    WORLD_WIDTH / 2,
    WORLD_HEIGHT / 2 + 24,
    80,
    WORLD_WIDTH / 2,
    WORLD_HEIGHT / 2,
    WORLD_WIDTH * 0.62,
  );
  floorGrad.addColorStop(0, hexToRgba(PALETTE.grid, 0.34));
  floorGrad.addColorStop(1, hexToRgba(PALETTE.floor, 0));
  ctx.fillStyle = floorGrad;
  ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

  // Minor blueprint grid (40px)
  ctx.strokeStyle = hexToRgba(PALETTE.grid, 0.55);
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x <= WORLD_WIDTH; x += 40) {
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, WORLD_HEIGHT);
  }
  for (let y = 0; y <= WORLD_HEIGHT; y += 40) {
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(WORLD_WIDTH, y + 0.5);
  }
  ctx.stroke();

  // Major blueprint crosshairs (160px)
  ctx.strokeStyle = hexToRgba(PALETTE.cyan, 0.22);
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (let x = 80; x < WORLD_WIDTH; x += 160) {
    for (let y = 120; y < WORLD_HEIGHT; y += 160) {
      ctx.moveTo(x - 6, y);
      ctx.lineTo(x + 6, y);
      ctx.moveTo(x, y - 6);
      ctx.lineTo(x, y + 6);
    }
  }
  ctx.stroke();

  drawCircuitTraces(ctx, seedKey);
  drawArenaFrame(ctx, bloomCtx);

  // Beveled cover pillars (alternating cyan / gold rims like target frame)
  for (let i = 0; i < pillars.length; i++) {
    const pillar = pillars[i]!;
    const accent = i % 2 === 0 ? PALETTE.cyan : PALETTE.gold;
    drawBeveledPillar(ctx, bloomCtx, pillar, accent);
  }
}
