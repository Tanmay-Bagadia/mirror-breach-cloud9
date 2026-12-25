import { hashSeedKey, mulberry32 } from '../engine/rng';
import { WORLD_HEIGHT, WORLD_WIDTH, type Rect, type Vec2 } from '../engine/types';
import { hexToRgba, PALETTE } from './palette';

export const BLOOM_SCALE = 0.5;
export const BLOOM_WIDTH = Math.round(WORLD_WIDTH * BLOOM_SCALE);
export const BLOOM_HEIGHT = Math.round(WORLD_HEIGHT * BLOOM_SCALE);
export const GRAIN_TILE_SIZE = 128;
export const HATCH_TILE_SIZE = 24;
export const EXTRUDE_SCALE = 1.045;
export const SHADOW_OFFSET_X = 11;
export const SHADOW_OFFSET_Y = 13;

const MONO_FONT = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

export interface SpriteAtlas {
  readonly grainCanvas: HTMLCanvasElement;
  readonly grainPattern: CanvasPattern | null;
  readonly grazeHatchPattern: CanvasPattern | null;
  readonly lethalHatchPattern: CanvasPattern | null;
  readonly backdropCanvas: HTMLCanvasElement;
  readonly backdropCtx: CanvasRenderingContext2D;
  readonly pillarsCanvas: HTMLCanvasElement;
  readonly pillarsCtx: CanvasRenderingContext2D;
  readonly shadowScratchCanvas: HTMLCanvasElement;
  readonly shadowScratchCtx: CanvasRenderingContext2D;
  readonly frameCanvas: HTMLCanvasElement;
  readonly frameCtx: CanvasRenderingContext2D;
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

/** Projects a base vertex outward from the arena center by EXTRUDE_SCALE (1.045x). */
export function projectExtrudedVertex(
  x: number,
  y: number,
  scale = EXTRUDE_SCALE,
  centerX = WORLD_WIDTH / 2,
  centerY = WORLD_HEIGHT / 2,
): Vec2 {
  return {
    x: centerX + (x - centerX) * scale,
    y: centerY + (y - centerY) * scale,
  };
}

/** Startup-baked 128x128 deterministic matte paper/concrete grain tile. */
function bakePaperGrainTile(): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(GRAIN_TILE_SIZE, GRAIN_TILE_SIZE);
  const rng = mulberry32(hashSeedKey('mirror-breach#paper-grain-128'));

  // Fine mineral tooth & subtle warm/cool speckles (tile-safe)
  for (let i = 0; i < 1650; i++) {
    const x = Math.floor(rng() * GRAIN_TILE_SIZE);
    const y = Math.floor(rng() * GRAIN_TILE_SIZE);
    const pick = rng();
    if (pick < 0.45) {
      ctx.fillStyle = `rgba(20, 23, 29, ${(0.018 + rng() * 0.032).toFixed(3)})`;
    } else if (pick < 0.78) {
      ctx.fillStyle = `rgba(148, 138, 122, ${(0.03 + rng() * 0.055).toFixed(3)})`;
    } else {
      ctx.fillStyle = `rgba(255, 255, 255, ${(0.08 + rng() * 0.14).toFixed(3)})`;
    }
    const sz = rng() > 0.86 ? 2 : 1;
    ctx.fillRect(x, y, sz, sz);
  }

  // Subtle architectural concrete micro-pores
  for (let i = 0; i < 28; i++) {
    const x = rng() * GRAIN_TILE_SIZE;
    const y = rng() * GRAIN_TILE_SIZE;
    const r = 0.7 + rng() * 1.1;
    ctx.fillStyle = `rgba(24, 27, 34, ${(0.028 + rng() * 0.025).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Wrapped faint paper fibers
  ctx.lineWidth = 0.75;
  for (let i = 0; i < 36; i++) {
    const x = rng() * GRAIN_TILE_SIZE;
    const y = rng() * GRAIN_TILE_SIZE;
    const ang = rng() * Math.PI * 2;
    const len = 4 + rng() * 9;
    const ex = x + Math.cos(ang) * len;
    const ey = y + Math.sin(ang) * len;
    ctx.strokeStyle =
      rng() > 0.4
        ? `rgba(130, 121, 106, ${(0.035 + rng() * 0.035).toFixed(3)})`
        : `rgba(255, 255, 255, ${(0.08 + rng() * 0.08).toFixed(3)})`;
    for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        if (
          x + ox * GRAIN_TILE_SIZE < -len ||
          x + ox * GRAIN_TILE_SIZE > GRAIN_TILE_SIZE + len ||
          y + oy * GRAIN_TILE_SIZE < -len ||
          y + oy * GRAIN_TILE_SIZE > GRAIN_TILE_SIZE + len
        ) {
          continue;
        }
        ctx.beginPath();
        ctx.moveTo(x + ox * GRAIN_TILE_SIZE, y + oy * GRAIN_TILE_SIZE);
        ctx.lineTo(ex + ox * GRAIN_TILE_SIZE, ey + oy * GRAIN_TILE_SIZE);
        ctx.stroke();
      }
    }
  }

  return canvas;
}

/** Startup-baked seamless 45-degree diagonal hazard-hatch tile. */
function bakeHazardHatchTile(stripeAlpha: number, bgAlpha: number, lineWidth: number): HTMLCanvasElement {
  const { canvas, ctx } = createCanvas(HATCH_TILE_SIZE, HATCH_TILE_SIZE);
  ctx.fillStyle = hexToRgba(PALETTE.crimson, bgAlpha);
  ctx.fillRect(0, 0, HATCH_TILE_SIZE, HATCH_TILE_SIZE);

  ctx.strokeStyle = hexToRgba(PALETTE.crimson, stripeAlpha);
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'butt';
  const step = HATCH_TILE_SIZE / 2;
  ctx.beginPath();
  for (let d = -HATCH_TILE_SIZE; d <= HATCH_TILE_SIZE * 2; d += step) {
    ctx.moveTo(d, HATCH_TILE_SIZE + 4);
    ctx.lineTo(d + HATCH_TILE_SIZE + 8, -4);
  }
  ctx.stroke();
  return canvas;
}

export function createSpriteAtlas(): SpriteAtlas {
  const backdrop = createCanvas(WORLD_WIDTH, WORLD_HEIGHT);
  const pillars = createCanvas(WORLD_WIDTH, WORLD_HEIGHT);
  const shadowScratch = createCanvas(WORLD_WIDTH, WORLD_HEIGHT);
  const frame = createCanvas(WORLD_WIDTH, WORLD_HEIGHT);
  const grainCanvas = bakePaperGrainTile();
  const grazeHatchCanvas = bakeHazardHatchTile(0.18, 0.055, 2.4);
  const lethalHatchCanvas = bakeHazardHatchTile(0.38, 0.14, 4.2);

  return {
    grainCanvas,
    grainPattern: backdrop.ctx.createPattern(grainCanvas, 'repeat'),
    grazeHatchPattern: backdrop.ctx.createPattern(grazeHatchCanvas, 'repeat'),
    lethalHatchPattern: backdrop.ctx.createPattern(lethalHatchCanvas, 'repeat'),
    backdropCanvas: backdrop.canvas,
    backdropCtx: backdrop.ctx,
    pillarsCanvas: pillars.canvas,
    pillarsCtx: pillars.ctx,
    shadowScratchCanvas: shadowScratch.canvas,
    shadowScratchCtx: shadowScratch.ctx,
    frameCanvas: frame.canvas,
    frameCtx: frame.ctx,
    bakedSeedKey: null,
  };
}

function drawCastShadowHull(
  ctx: CanvasRenderingContext2D,
  rect: Rect,
  ox = SHADOW_OFFSET_X,
  oy = SHADOW_OFFSET_Y,
): void {
  const { x, y, w, h } = rect;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w + ox, y + oy);
  ctx.lineTo(x + w + ox, y + h + oy);
  ctx.lineTo(x + ox, y + h + oy);
  ctx.lineTo(x, y + h);
  ctx.closePath();
  ctx.fill();
}

function drawPerimeterWallsAndShadows(
  shadowCtx: CanvasRenderingContext2D,
  pillarsCtx: CanvasRenderingContext2D,
): void {
  const t = 6;
  // Crisp inner cast shadow along top and left perimeter walls (directional light from top-left)
  shadowCtx.fillRect(0, t, WORLD_WIDTH, 10);
  shadowCtx.fillRect(t, 0, 10, WORLD_HEIGHT);

  // Outer perimeter vault curbs
  pillarsCtx.save();
  pillarsCtx.fillStyle = PALETTE.wall;
  pillarsCtx.fillRect(0, 0, WORLD_WIDTH, t);
  pillarsCtx.fillRect(0, WORLD_HEIGHT - t, WORLD_WIDTH, t);
  pillarsCtx.fillRect(0, 0, t, WORLD_HEIGHT);
  pillarsCtx.fillRect(WORLD_WIDTH - t, 0, t, WORLD_HEIGHT);

  // Lit/shaded inner bevel edges on perimeter frame
  pillarsCtx.fillStyle = PALETTE.wallSide;
  pillarsCtx.fillRect(t - 1, WORLD_HEIGHT - t, WORLD_WIDTH - t * 2 + 2, 2);
  pillarsCtx.fillRect(WORLD_WIDTH - t, t - 1, 2, WORLD_HEIGHT - t * 2 + 2);
  pillarsCtx.fillStyle = PALETTE.wallRoof;
  pillarsCtx.fillRect(0, 0, WORLD_WIDTH, 2);
  pillarsCtx.fillRect(0, WORLD_HEIGHT - 2, WORLD_WIDTH, 2);
  pillarsCtx.fillRect(0, 0, 2, WORLD_HEIGHT);
  pillarsCtx.fillRect(WORLD_WIDTH - 2, 0, 2, WORLD_HEIGHT);

  // Subtle architectural drafting ruler ticks along perimeter rim
  pillarsCtx.strokeStyle = hexToRgba(PALETTE.paper, 0.36);
  pillarsCtx.lineWidth = 1;
  pillarsCtx.beginPath();
  for (let x = 80; x < WORLD_WIDTH; x += 80) {
    pillarsCtx.moveTo(x + 0.5, 0);
    pillarsCtx.lineTo(x + 0.5, 5);
    pillarsCtx.moveTo(x + 0.5, WORLD_HEIGHT - 5);
    pillarsCtx.lineTo(x + 0.5, WORLD_HEIGHT);
  }
  for (let y = 80; y < WORLD_HEIGHT; y += 80) {
    pillarsCtx.moveTo(0, y + 0.5);
    pillarsCtx.lineTo(5, y + 0.5);
    pillarsCtx.moveTo(WORLD_WIDTH - 5, y + 0.5);
    pillarsCtx.lineTo(WORLD_WIDTH, y + 0.5);
  }
  pillarsCtx.stroke();
  pillarsCtx.restore();
}

function drawExtrudedPillar(ctx: CanvasRenderingContext2D, pillar: Rect): void {
  const { x, y, w, h } = pillar;
  const b0: Vec2 = { x, y };
  const b1: Vec2 = { x: x + w, y };
  const b2: Vec2 = { x: x + w, y: y + h };
  const b3: Vec2 = { x, y: y + h };

  const t0 = projectExtrudedVertex(b0.x, b0.y);
  const t1 = projectExtrudedVertex(b1.x, b1.y);
  const t2 = projectExtrudedVertex(b2.x, b2.y);
  const t3 = projectExtrudedVertex(b3.x, b3.y);

  ctx.save();
  // Base charcoal footprint so zero hairline seams appear between faces
  ctx.fillStyle = PALETTE.wall;
  ctx.fillRect(x, y, w, h);

  // 4 extruded side faces (lit north/west #2A2F3A, shaded south/east #1F242E)
  const faces: ReadonlyArray<{
    pts: readonly [Vec2, Vec2, Vec2, Vec2];
    fill: string;
  }> = [
    { pts: [b0, b1, t1, t0], fill: PALETTE.wallSide }, // North
    { pts: [b3, b0, t0, t3], fill: PALETTE.wallSide }, // West
    { pts: [b1, b2, t2, t1], fill: PALETTE.wallShade }, // East
    { pts: [b2, b3, t3, t2], fill: PALETTE.wallShade }, // South
  ];

  ctx.strokeStyle = PALETTE.wallRoof;
  ctx.lineWidth = 1;
  for (const face of faces) {
    ctx.beginPath();
    ctx.moveTo(face.pts[0].x, face.pts[0].y);
    ctx.lineTo(face.pts[1].x, face.pts[1].y);
    ctx.lineTo(face.pts[2].x, face.pts[2].y);
    ctx.lineTo(face.pts[3].x, face.pts[3].y);
    ctx.closePath();
    ctx.fillStyle = face.fill;
    ctx.fill();
    ctx.stroke();
  }

  // Projected roof face (#14171D)
  ctx.beginPath();
  ctx.moveTo(t0.x, t0.y);
  ctx.lineTo(t1.x, t1.y);
  ctx.lineTo(t2.x, t2.y);
  ctx.lineTo(t3.x, t3.y);
  ctx.closePath();
  ctx.fillStyle = PALETTE.wallRoof;
  ctx.fill();

  // Crisp subtle edge rim + top-left sunlit chamfer line
  ctx.strokeStyle = PALETTE.wallSide;
  ctx.lineWidth = 1.25;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(t3.x, t3.y);
  ctx.lineTo(t0.x, t0.y);
  ctx.lineTo(t1.x, t1.y);
  ctx.strokeStyle = hexToRgba(PALETTE.floor, 0.24);
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Subtle inset architectural roof seam for tactile scale-model depth
  const rcx = (t0.x + t1.x + t2.x + t3.x) * 0.25;
  const rcy = (t0.y + t1.y + t2.y + t3.y) * 0.25;
  const insetRatio = 0.8;
  ctx.beginPath();
  ctx.moveTo(rcx + (t0.x - rcx) * insetRatio, rcy + (t0.y - rcy) * insetRatio);
  ctx.lineTo(rcx + (t1.x - rcx) * insetRatio, rcy + (t1.y - rcy) * insetRatio);
  ctx.lineTo(rcx + (t2.x - rcx) * insetRatio, rcy + (t2.y - rcy) * insetRatio);
  ctx.lineTo(rcx + (t3.x - rcx) * insetRatio, rcy + (t3.y - rcy) * insetRatio);
  ctx.closePath();
  ctx.strokeStyle = hexToRgba(PALETTE.wallSide, 0.72);
  ctx.lineWidth = 1;
  ctx.stroke();

  // Small crisp corner miter cross inside roof
  ctx.strokeStyle = hexToRgba(PALETTE.floor, 0.12);
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(t0.x, t0.y);
  ctx.lineTo(rcx + (t0.x - rcx) * insetRatio, rcy + (t0.y - rcy) * insetRatio);
  ctx.moveTo(t1.x, t1.y);
  ctx.lineTo(rcx + (t1.x - rcx) * insetRatio, rcy + (t1.y - rcy) * insetRatio);
  ctx.moveTo(t2.x, t2.y);
  ctx.lineTo(rcx + (t2.x - rcx) * insetRatio, rcy + (t2.y - rcy) * insetRatio);
  ctx.moveTo(t3.x, t3.y);
  ctx.lineTo(rcx + (t3.x - rcx) * insetRatio, rcy + (t3.y - rcy) * insetRatio);
  ctx.stroke();

  ctx.restore();
}

export function bakeArenaBackdrop(
  atlas: SpriteAtlas,
  seedKey: string,
  pillars: readonly Rect[],
): void {
  if (atlas.bakedSeedKey === seedKey) return;
  atlas.bakedSeedKey = seedKey;

  const ctx = atlas.backdropCtx;
  const pillarsCtx = atlas.pillarsCtx;
  const shadowCtx = atlas.shadowScratchCtx;

  ctx.clearRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
  pillarsCtx.clearRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
  shadowCtx.clearRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

  // 1. Warm matte alabaster concrete base
  ctx.fillStyle = PALETTE.floor;
  ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

  // 2. Startup-baked 128x128 deterministic paper/concrete grain pattern
  if (atlas.grainPattern) {
    ctx.fillStyle = atlas.grainPattern;
    ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
  }

  // 3. Crisp architectural drafting grid (#DDD7CC minor, #C9C2B4 major)
  ctx.strokeStyle = PALETTE.grid;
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

  ctx.strokeStyle = PALETTE.gridMajor;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 160; x < WORLD_WIDTH; x += 160) {
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, WORLD_HEIGHT);
  }
  for (let y = 160; y < WORLD_HEIGHT; y += 160) {
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(WORLD_WIDTH, y + 0.5);
  }
  ctx.stroke();

  // Subtle architectural registration crosshairs at major intersections
  ctx.strokeStyle = hexToRgba(PALETTE.ink, 0.22);
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (let x = 160; x < WORLD_WIDTH; x += 160) {
    for (let y = 160; y < WORLD_HEIGHT; y += 160) {
      ctx.moveTo(x - 6, y + 0.5);
      ctx.lineTo(x + 7, y + 0.5);
      ctx.moveTo(x + 0.5, y - 6);
      ctx.lineTo(x + 0.5, y + 7);
    }
  }
  ctx.stroke();

  // Subtle blueprint sheet annotations in outer floor margins
  ctx.save();
  ctx.fillStyle = hexToRgba(PALETTE.ink, 0.26);
  ctx.font = `700 10px ${MONO_FONT}`;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillText(`PLAN // ${seedKey}`, 20, 14);
  ctx.textAlign = 'right';
  ctx.fillText('1:1 ARCHITECTURAL VAULT  [1280×720]', WORLD_WIDTH - 20, 14);
  ctx.textBaseline = 'bottom';
  ctx.textAlign = 'left';
  ctx.fillText('ELEV +4.5% EXTRUSION', 20, WORLD_HEIGHT - 12);
  ctx.textAlign = 'right';
  ctx.fillText('DAYLIGHT SPEC // C9', WORLD_WIDTH - 20, WORLD_HEIGHT - 12);
  ctx.restore();

  // 4. Unified hard-edge offset cast shadows (composited once at 0.16 so overlaps stay uniform)
  shadowCtx.fillStyle = PALETTE.wall;
  drawPerimeterWallsAndShadows(shadowCtx, pillarsCtx);
  for (const pillar of pillars) {
    drawCastShadowHull(shadowCtx, pillar);
  }
  ctx.save();
  ctx.globalAlpha = 0.16;
  ctx.drawImage(atlas.shadowScratchCanvas, 0, 0);
  ctx.restore();

  // 5. Sort pillars farthest-to-nearest from arena nadir so 2.5D roofs overlap properly
  const cx = WORLD_WIDTH / 2;
  const cy = WORLD_HEIGHT / 2;
  const sorted = [...pillars].sort((a, b) => {
    const da = Math.hypot(a.x + a.w / 2 - cx, a.y + a.h / 2 - cy);
    const db = Math.hypot(b.x + b.w / 2 - cx, b.y + b.h / 2 - cy);
    return db - da;
  });

  for (const pillar of sorted) {
    drawExtrudedPillar(pillarsCtx, pillar);
  }
}
