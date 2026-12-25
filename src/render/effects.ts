import { WORLD_HEIGHT, WORLD_WIDTH, type GhostTuple, type Rect, type Vec2 } from '../engine/types';
import { hexToRgba, PALETTE } from './palette';

export const RIBBON_CAPACITY = 20;
export const GHOST_PILL_FONT_PX = 16;
export const GHOST_PILL_HEIGHT_PX = 24;
export const GHOST_PILL_PAD_X = 12;
export const GHOST_PILL_MARGIN_PX = 4;
export const GHOST_PILL_CROWD_DIST_PX = 120;

export interface GhostPillInput {
  readonly id: string;
  readonly roundOrigin: number;
  readonly pos: Vec2;
}

export interface GhostPillLayout {
  readonly id: string;
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly compact: boolean;
}

function rectsOverlap(a: Rect, b: Rect, gap = 2): boolean {
  return (
    a.x < b.x + b.w + gap &&
    a.x + a.w + gap > b.x &&
    a.y < b.y + b.h + gap &&
    a.y + a.h + gap > b.y
  );
}

function clampPillRect(x: number, y: number, w: number, h: number, worldW: number, worldH: number): Rect {
  const maxX = Math.max(GHOST_PILL_MARGIN_PX, worldW - GHOST_PILL_MARGIN_PX - w);
  const maxY = Math.max(GHOST_PILL_MARGIN_PX, worldH - GHOST_PILL_MARGIN_PX - h);
  return {
    x: Math.max(GHOST_PILL_MARGIN_PX, Math.min(maxX, x)),
    y: Math.max(GHOST_PILL_MARGIN_PX, Math.min(maxY, y)),
    w,
    h,
  };
}

/** Places ghost label pills inside bounds, flipped near bottom, and disjoint from each other/player. */
export function layoutGhostLabelPills(
  ghosts: readonly GhostPillInput[],
  playerPos: Vec2,
  measureTextWidth: (text: string) => number,
  worldW = WORLD_WIDTH,
  worldH = WORLD_HEIGHT,
): GhostPillLayout[] {
  const placed: Rect[] = [];
  const layouts: GhostPillLayout[] = [];
  const playerBox: Rect = {
    x: playerPos.x - 22,
    y: playerPos.y - 22,
    w: 44,
    h: 44,
  };

  for (let i = 0; i < ghosts.length; i++) {
    const ghost = ghosts[i]!;
    const { x, y } = ghost.pos;

    let crowded = Math.hypot(x - playerPos.x, y - playerPos.y) < GHOST_PILL_CROWD_DIST_PX;
    if (!crowded) {
      for (let j = 0; j < ghosts.length; j++) {
        if (i === j) continue;
        const other = ghosts[j]!;
        if (Math.hypot(x - other.pos.x, y - other.pos.y) < GHOST_PILL_CROWD_DIST_PX) {
          crowded = true;
          break;
        }
      }
    }

    const text = crowded ? `G0${ghost.roundOrigin}` : `GHOST 0${ghost.roundOrigin}`;
    const w = Math.min(worldW - GHOST_PILL_MARGIN_PX * 2, Math.ceil(measureTextWidth(text)) + GHOST_PILL_PAD_X);
    const h = GHOST_PILL_HEIGHT_PX;
    const stepY = h + 4;
    const anchorOffset = 22;

    const belowY = y + anchorOffset;
    const aboveY = y - anchorOffset - h;
    const flipFirst = belowY + h > worldH - GHOST_PILL_MARGIN_PX;

    const candidates: Rect[] = [];
    const pushCand = (cx: number, cy: number): void => {
      candidates.push(clampPillRect(cx, cy, w, h, worldW, worldH));
    };

    if (flipFirst) {
      pushCand(x - w / 2, aboveY);
      pushCand(x - w / 2, belowY);
    } else {
      pushCand(x - w / 2, belowY);
      pushCand(x - w / 2, aboveY);
    }
    pushCand(x + anchorOffset, y - h / 2);
    pushCand(x - anchorOffset - w, y - h / 2);
    for (let step = 1; step <= 4; step++) {
      pushCand(x - w / 2, aboveY - step * stepY);
      pushCand(x - w / 2, belowY + step * stepY);
      pushCand(x + anchorOffset + step * 16, y - h / 2 - step * stepY);
      pushCand(x - anchorOffset - w - step * 16, y - h / 2 + step * stepY);
    }

    let chosen: Rect | null = null;
    for (const cand of candidates) {
      if (!rectsOverlap(cand, playerBox) && placed.every((p) => !rectsOverlap(cand, p))) {
        chosen = cand;
        break;
      }
    }
    if (!chosen) {
      for (const cand of candidates) {
        if (placed.every((p) => !rectsOverlap(cand, p))) {
          chosen = cand;
          break;
        }
      }
    }
    if (!chosen) {
      // Guaranteed disjoint fallback scan inside the canvas.
      for (let sy = GHOST_PILL_MARGIN_PX; sy <= worldH - GHOST_PILL_MARGIN_PX - h; sy += stepY) {
        const probe = clampPillRect(x - w / 2, sy, w, h, worldW, worldH);
        if (placed.every((p) => !rectsOverlap(probe, p))) {
          chosen = probe;
          break;
        }
      }
    }
    const finalRect = chosen ?? candidates[0]!;
    placed.push(finalRect);
    layouts.push({
      id: ghost.id,
      text,
      x: finalRect.x,
      y: finalRect.y,
      w: finalRect.w,
      h: finalRect.h,
      compact: crowded,
    });
  }

  return layouts;
}

export function interpolatePos(prev: Vec2, next: Vec2, alpha: number): Vec2 {
  const t = Math.max(0, Math.min(1, alpha));
  return {
    x: prev.x + (next.x - prev.x) * t,
    y: prev.y + (next.y - prev.y) * t,
  };
}

export function formatRoundTimer(secondsRemaining: number): string {
  const clamped = Math.max(0, Number.isFinite(secondsRemaining) ? secondsRemaining : 0);
  const whole = Math.floor(clamped);
  const tenths = Math.floor((clamped - whole) * 10 + 1e-6);
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export interface RewindHeadSample {
  readonly pos: Vec2;
  readonly angleDeg: number;
  readonly headIndex: number;
}

export function sampleRewindPath(path: readonly GhostTuple[], progress: number): RewindHeadSample {
  const count = path.length;
  if (count === 0) {
    return { pos: { x: 0, y: 0 }, angleDeg: 0, headIndex: 0 };
  }
  if (count === 1) {
    const only = path[0]!;
    return { pos: { x: only[0], y: only[1] }, angleDeg: only[2], headIndex: 0 };
  }
  const t = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 0));
  const maxIdx = count - 1;
  const cursor = maxIdx * (1 - t);
  const i0 = Math.max(0, Math.min(maxIdx, Math.floor(cursor)));
  const i1 = Math.max(0, Math.min(maxIdx, i0 + 1));
  const frac = cursor - i0;
  const f0 = path[i0]!;
  const f1 = path[i1]!;
  return {
    pos: {
      x: f0[0] + (f1[0] - f0[0]) * frac,
      y: f0[1] + (f1[1] - f0[1]) * frac,
    },
    angleDeg: f0[2] + (f1[2] - f0[2]) * frac,
    headIndex: Math.round(cursor),
  };
}

export class MotionRibbon {
  private readonly xs = new Float32Array(RIBBON_CAPACITY);
  private readonly ys = new Float32Array(RIBBON_CAPACITY);
  private writeIdx = 0;
  private count = 0;

  get length(): number {
    return this.count;
  }

  push(x: number, y: number): void {
    this.xs[this.writeIdx] = x;
    this.ys[this.writeIdx] = y;
    this.writeIdx = (this.writeIdx + 1) % RIBBON_CAPACITY;
    if (this.count < RIBBON_CAPACITY) {
      this.count++;
    }
  }

  clear(): void {
    this.writeIdx = 0;
    this.count = 0;
  }

  getPoint(orderIdx: number): Vec2 {
    const start = this.count < RIBBON_CAPACITY ? 0 : this.writeIdx;
    const slot = (start + orderIdx) % RIBBON_CAPACITY;
    return { x: this.xs[slot] ?? 0, y: this.ys[slot] ?? 0 };
  }

  draw(
    ctx: CanvasRenderingContext2D,
    bloomCtx: CanvasRenderingContext2D,
    colorHex: string = PALETTE.cyan,
  ): void {
    if (this.count < 2) return;
    const start = this.count < RIBBON_CAPACITY ? 0 : this.writeIdx;
    const denom = this.count - 1;

    ctx.save();
    ctx.lineCap = 'round';
    bloomCtx.save();
    bloomCtx.lineCap = 'round';

    for (let i = 1; i < this.count; i++) {
      const prevSlot = (start + i - 1) % RIBBON_CAPACITY;
      const curSlot = (start + i) % RIBBON_CAPACITY;
      const x0 = this.xs[prevSlot] ?? 0;
      const y0 = this.ys[prevSlot] ?? 0;
      const x1 = this.xs[curSlot] ?? 0;
      const y1 = this.ys[curSlot] ?? 0;
      const t = i / denom; // 0 (oldest) -> 1 (newest)

      const width = 1 + t * 7; // 1px -> 8px
      const alpha = t * 0.9;

      ctx.strokeStyle = hexToRgba(colorHex, alpha);
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();

      bloomCtx.strokeStyle = hexToRgba(colorHex, alpha * 0.72);
      bloomCtx.lineWidth = width * 1.65;
      bloomCtx.beginPath();
      bloomCtx.moveTo(x0, y0);
      bloomCtx.lineTo(x1, y1);
      bloomCtx.stroke();
    }

    bloomCtx.restore();
    ctx.restore();
  }
}

export class DampedSpring {
  value = 0;
  private velocity = 0;

  constructor(
    private readonly stiffness: number = 220,
    private readonly damping: number = 18,
  ) {}

  impulse(v: number): void {
    this.velocity += v;
  }

  reset(): void {
    this.value = 0;
    this.velocity = 0;
  }

  step(dtS: number): number {
    const dt = Math.max(0, Math.min(0.05, dtS));
    const force = -this.stiffness * this.value - this.damping * this.velocity;
    this.velocity += force * dt;
    this.value += this.velocity * dt;
    if (Math.abs(this.value) < 0.001 && Math.abs(this.velocity) < 0.001) {
      this.value = 0;
      this.velocity = 0;
    }
    return this.value;
  }
}

interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

export class ParticlePool {
  private readonly pool: Particle[];
  private cursor = 0;
  private rngState = 0x51a7c3d1;

  constructor(private readonly capacity: number = 160) {
    this.pool = Array.from({ length: capacity }, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      life: 0,
      maxLife: 1,
      size: 2,
      color: PALETTE.gold,
    }));
  }

  get activeCount(): number {
    let n = 0;
    for (const p of this.pool) {
      if (p.active) n++;
    }
    return n;
  }

  clear(): void {
    for (const p of this.pool) {
      p.active = false;
    }
  }

  private rand(): number {
    let x = this.rngState | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rngState = x;
    return ((x >>> 0) % 10000) / 10000;
  }

  spawnBurst(
    x: number,
    y: number,
    count: number,
    color: string,
    speedPxS: number,
    lifeS: number,
  ): void {
    for (let i = 0; i < count; i++) {
      const p = this.pool[this.cursor]!;
      this.cursor = (this.cursor + 1) % this.capacity;
      const angle = this.rand() * Math.PI * 2;
      const speed = speedPxS * (0.35 + this.rand() * 0.85);
      p.active = true;
      p.x = x;
      p.y = y;
      p.vx = Math.cos(angle) * speed;
      p.vy = Math.sin(angle) * speed;
      p.life = lifeS * (0.65 + this.rand() * 0.45);
      p.maxLife = p.life;
      p.size = 1.6 + this.rand() * 2.4;
      p.color = color;
    }
  }

  step(dtS: number): void {
    const dt = Math.max(0, Math.min(0.05, dtS));
    const drag = Math.exp(-3.4 * dt);
    for (const p of this.pool) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= drag;
      p.vy *= drag;
    }
  }

  draw(ctx: CanvasRenderingContext2D, bloomCtx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.lineCap = 'round';
    bloomCtx.save();
    bloomCtx.lineCap = 'round';

    for (const p of this.pool) {
      if (!p.active) continue;
      const t = Math.max(0, p.life / p.maxLife);
      const tailX = p.x - p.vx * 0.032;
      const tailY = p.y - p.vy * 0.032;

      ctx.strokeStyle = hexToRgba(p.color, t * 0.95);
      ctx.lineWidth = p.size;
      ctx.beginPath();
      ctx.moveTo(tailX, tailY);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();

      bloomCtx.strokeStyle = hexToRgba(p.color, t * 0.65);
      bloomCtx.lineWidth = p.size * 2;
      bloomCtx.beginPath();
      bloomCtx.moveTo(tailX, tailY);
      bloomCtx.lineTo(p.x, p.y);
      bloomCtx.stroke();
    }

    bloomCtx.restore();
    ctx.restore();
  }
}

interface FloatingPopup {
  active: boolean;
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

export class FloatingPopupPool {
  private readonly pool: FloatingPopup[];
  private cursor = 0;

  constructor(private readonly capacity: number = 12) {
    this.pool = Array.from({ length: capacity }, () => ({
      active: false,
      x: 0,
      y: 0,
      text: '',
      color: PALETTE.gold,
      life: 0,
      maxLife: 1,
    }));
  }

  get activeCount(): number {
    let n = 0;
    for (const p of this.pool) {
      if (p.active) n++;
    }
    return n;
  }

  clear(): void {
    for (const p of this.pool) {
      p.active = false;
    }
  }

  spawn(x: number, y: number, text: string, color: string, lifeS: number = 0.7): void {
    const p = this.pool[this.cursor]!;
    this.cursor = (this.cursor + 1) % this.capacity;
    p.active = true;
    p.x = x;
    p.y = y;
    p.text = text;
    p.color = color;
    p.life = lifeS;
    p.maxLife = lifeS;
  }

  step(dtS: number): void {
    const dt = Math.max(0, Math.min(0.05, dtS));
    for (const p of this.pool) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.y -= 34 * dt;
    }
  }

  draw(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 18px ui-monospace, SFMono-Regular, Menlo, monospace';
    for (const p of this.pool) {
      if (!p.active) continue;
      const t = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = hexToRgba(PALETTE.floor, t * 0.75);
      ctx.fillText(p.text, p.x + 1, p.y + 1);
      ctx.fillStyle = hexToRgba(p.color, Math.min(1, t * 1.4));
      ctx.fillText(p.text, p.x, p.y);
    }
    ctx.restore();
  }
}
