import { WORLD_HEIGHT, WORLD_WIDTH, type GhostTuple, type Rect, type Vec2 } from '../engine/types';
import { displayTenths } from '../time';
import { hexToRgba, PALETTE } from './palette';

export const RIBBON_CAPACITY = 20;
export const GHOST_PILL_FONT_PX = 16;
export const GHOST_PILL_HEIGHT_PX = 24;
export const GHOST_PILL_PAD_X = 12;
export const GHOST_PILL_MARGIN_PX = 4;
export const GHOST_PILL_CROWD_DIST_PX = 120;

export type FeedbackTier = 'small' | 'medium' | 'large' | 'breach';

export interface FeedbackTierSpec {
  readonly trauma: number;
  readonly hitStopS: number;
  readonly particles: number;
}

export const FEEDBACK_TIERS: Readonly<Record<FeedbackTier, FeedbackTierSpec>> = {
  small: { trauma: 0.16, hitStopS: 0, particles: 4 },
  medium: { trauma: 0.42, hitStopS: 0.045, particles: 10 },
  large: { trauma: 0.85, hitStopS: 0.045, particles: 24 },
  breach: { trauma: 0.25, hitStopS: 0.03, particles: 8 },
};

export function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const u = Math.max(0, Math.min(1, t)) - 1;
  return 1 + c3 * u * u * u + c1 * u * u;
}

export function easeOutCubic(t: number): number {
  const u = 1 - Math.max(0, Math.min(1, t));
  return 1 - u * u * u;
}

export interface TraumaSample {
  readonly trauma: number;
  readonly offsetX: number;
  readonly offsetY: number;
  readonly roll: number;
}

/**
 * Summed-sine trauma^2 camera shake decayed strictly on real wall-clock time (unscaledDt).
 * Snaps cleanly to exact rest (0, 0, 0) once trauma reaches 0.
 */
export class TraumaCamera {
  trauma = 0;
  offsetX = 0;
  offsetY = 0;
  roll = 0;
  private phase = 0;

  constructor(
    private readonly decay = 1.6,
    private readonly maxOffsetX = 12,
    private readonly maxOffsetY = 8,
    private readonly maxRollRad = 0.014,
    private readonly strength = 1.0,
  ) {}

  addTrauma(amount: number): void {
    if (!Number.isFinite(amount) || amount <= 0) return;
    this.trauma = Math.min(1, this.trauma + amount);
  }

  triggerTier(tier: FeedbackTier): void {
    this.addTrauma(FEEDBACK_TIERS[tier].trauma);
  }

  step(unscaledDtS: number): TraumaSample {
    const dt = Math.max(0, Number.isFinite(unscaledDtS) ? unscaledDtS : 0);
    if (this.trauma <= 0) {
      this.offsetX = 0;
      this.offsetY = 0;
      this.roll = 0;
      return { trauma: 0, offsetX: 0, offsetY: 0, roll: 0 };
    }

    this.trauma = Math.max(0, this.trauma - this.decay * dt);
    if (this.trauma <= 0) {
      this.offsetX = 0;
      this.offsetY = 0;
      this.roll = 0;
      return { trauma: 0, offsetX: 0, offsetY: 0, roll: 0 };
    }

    const shake = this.trauma * this.trauma * this.strength;
    this.phase += dt * 34;
    this.offsetX =
      this.maxOffsetX * (0.65 * Math.sin(this.phase * 1.7) + 0.35 * Math.sin(this.phase * 3.1)) * shake;
    this.offsetY =
      this.maxOffsetY * (0.65 * Math.sin(this.phase * 2.3) + 0.35 * Math.sin(this.phase * 2.9)) * shake;
    this.roll = this.maxRollRad * Math.sin(this.phase * 1.3) * shake;
    return {
      trauma: this.trauma,
      offsetX: this.offsetX,
      offsetY: this.offsetY,
      roll: this.roll,
    };
  }

  reset(): void {
    this.trauma = 0;
    this.offsetX = 0;
    this.offsetY = 0;
    this.roll = 0;
    this.phase = 0;
  }
}

/**
 * Single owner for visual hit-stop time scale. Overlapping hit-stops share one deadline
 * and restore the exact pre-hit speed when the longest freeze expires.
 */
export class HitStopController {
  private untilMs = 0;
  private previousScale = 1;
  private currentScale = 1;

  get timeScale(): number {
    return this.currentScale;
  }

  get isActive(): boolean {
    return this.untilMs > 0;
  }

  trigger(durationS: number, nowMs: number, slowScale = 0): void {
    if (!Number.isFinite(durationS) || durationS <= 0 || !Number.isFinite(nowMs)) return;
    if (this.untilMs === 0) {
      this.previousScale = this.currentScale;
    }
    const deadlineMs = nowMs + durationS * 1000;
    this.untilMs = Math.max(this.untilMs, deadlineMs);
    this.currentScale = Math.min(this.currentScale, Math.max(0, slowScale));
  }

  update(nowMs: number): number {
    if (this.untilMs > 0 && nowMs >= this.untilMs) {
      this.currentScale = this.previousScale;
      this.untilMs = 0;
    }
    return this.currentScale;
  }

  reset(restScale = 1): void {
    this.untilMs = 0;
    this.previousScale = restScale;
    this.currentScale = restScale;
  }
}

/** Velocity-aligned squash-and-stretch visual tween that always snaps cleanly back to (1, 1). */
export class SquashStretchTween {
  scaleX = 1;
  scaleY = 1;
  angleRad = 0;
  private startX = 1;
  private startY = 1;
  private elapsedS = 0;
  private durationS = 0;

  trigger(stretchX: number, squashY: number, angleRad: number, durationS = 0.2): void {
    this.startX = stretchX;
    this.startY = squashY;
    this.scaleX = stretchX;
    this.scaleY = squashY;
    this.angleRad = angleRad;
    this.elapsedS = 0;
    this.durationS = Math.max(0.01, durationS);
  }

  step(unscaledDtS: number): { scaleX: number; scaleY: number; angleRad: number } {
    if (this.durationS <= 0) {
      this.scaleX = 1;
      this.scaleY = 1;
      return { scaleX: 1, scaleY: 1, angleRad: this.angleRad };
    }
    const dt = Math.max(0, Number.isFinite(unscaledDtS) ? unscaledDtS : 0);
    this.elapsedS += dt;
    if (this.elapsedS >= this.durationS) {
      this.durationS = 0;
      this.elapsedS = 0;
      this.scaleX = 1;
      this.scaleY = 1;
      return { scaleX: 1, scaleY: 1, angleRad: this.angleRad };
    }
    const eased = easeOutBack(this.elapsedS / this.durationS);
    this.scaleX = this.startX + (1 - this.startX) * eased;
    this.scaleY = this.startY + (1 - this.startY) * eased;
    return { scaleX: this.scaleX, scaleY: this.scaleY, angleRad: this.angleRad };
  }

  reset(): void {
    this.scaleX = 1;
    this.scaleY = 1;
    this.startX = 1;
    this.startY = 1;
    this.elapsedS = 0;
    this.durationS = 0;
    this.angleRad = 0;
  }
}

export interface GhostPillInput {
  readonly id: string;
  readonly roundOrigin: number;
  readonly pos: Vec2;
  readonly status?: string;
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

    const text = ghost.status ?? (crowded ? `G0${ghost.roundOrigin}` : `GHOST 0${ghost.roundOrigin}`);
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
  const ticks = displayTenths(secondsRemaining);
  const whole = Math.floor(ticks / 10);
  const tenths = ticks % 10;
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
    colorHex: string = PALETTE.blue,
    outlineHex: string = PALETTE.blueOutline,
  ): void {
    if (this.count < 2) return;
    const start = this.count < RIBBON_CAPACITY ? 0 : this.writeIdx;
    const denom = this.count - 1;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Crisp outer #0A2538 backing stroke for daylight figure-ground separation
    for (let i = 1; i < this.count; i++) {
      const prevSlot = (start + i - 1) % RIBBON_CAPACITY;
      const curSlot = (start + i) % RIBBON_CAPACITY;
      const t = i / denom;
      ctx.strokeStyle = hexToRgba(outlineHex, t * 0.52);
      ctx.lineWidth = 2.5 + t * 8.5;
      ctx.beginPath();
      ctx.moveTo(this.xs[prevSlot] ?? 0, this.ys[prevSlot] ?? 0);
      ctx.lineTo(this.xs[curSlot] ?? 0, this.ys[curSlot] ?? 0);
      ctx.stroke();
    }

    // Inner Cloud9 Electric Blue core stroke
    for (let i = 1; i < this.count; i++) {
      const prevSlot = (start + i - 1) % RIBBON_CAPACITY;
      const curSlot = (start + i) % RIBBON_CAPACITY;
      const t = i / denom;
      ctx.strokeStyle = hexToRgba(colorHex, 0.25 + t * 0.7);
      ctx.lineWidth = 1.2 + t * 5.8;
      ctx.beginPath();
      ctx.moveTo(this.xs[prevSlot] ?? 0, this.ys[prevSlot] ?? 0);
      ctx.lineTo(this.xs[curSlot] ?? 0, this.ys[curSlot] ?? 0);
      ctx.stroke();
    }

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

interface AfterimageGhost {
  active: boolean;
  x: number;
  y: number;
  angleDeg: number;
  dashAngleRad: number;
  life: number;
  maxLife: number;
}

export class AfterimagePool {
  private readonly pool: AfterimageGhost[];
  private cursor = 0;

  constructor(private readonly capacity = 12) {
    this.pool = Array.from({ length: capacity }, () => ({
      active: false,
      x: 0,
      y: 0,
      angleDeg: 0,
      dashAngleRad: 0,
      life: 0,
      maxLife: 1,
    }));
  }

  clear(): void {
    for (const a of this.pool) a.active = false;
  }

  spawn(x: number, y: number, angleDeg: number, dashAngleRad: number, lifeS = 0.16): void {
    const a = this.pool[this.cursor]!;
    this.cursor = (this.cursor + 1) % this.capacity;
    a.active = true;
    a.x = x;
    a.y = y;
    a.angleDeg = angleDeg;
    a.dashAngleRad = dashAngleRad;
    a.life = lifeS;
    a.maxLife = lifeS;
  }

  step(unscaledDtS: number): void {
    const dt = Math.max(0, Math.min(0.05, unscaledDtS));
    for (const a of this.pool) {
      if (!a.active) continue;
      a.life -= dt;
      if (a.life <= 0) a.active = false;
    }
  }

  draw(ctx: CanvasRenderingContext2D, radius: number): void {
    for (const a of this.pool) {
      if (!a.active) continue;
      const t = Math.max(0, a.life / a.maxLife);
      ctx.save();
      ctx.globalAlpha = t * 0.42;
      ctx.translate(a.x, a.y);
      ctx.rotate(a.dashAngleRad);
      ctx.scale(1.28, 0.78);
      ctx.rotate((a.angleDeg * Math.PI) / 180 - a.dashAngleRad);

      ctx.beginPath();
      ctx.moveTo(radius + 3, 0);
      ctx.lineTo(0, -radius * 0.85);
      ctx.lineTo(-radius + 2, 0);
      ctx.lineTo(0, radius * 0.85);
      ctx.closePath();
      ctx.fillStyle = PALETTE.blue;
      ctx.fill();
      ctx.strokeStyle = PALETTE.blueOutline;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }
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
      p.size = 2.4 + this.rand() * 3.0;
      p.color = color;
    }
  }

  step(dtS: number): void {
    const dt = Math.max(0, Math.min(0.05, dtS));
    const drag = Math.exp(-3.8 * dt);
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

  draw(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.lineCap = 'square';
    for (const p of this.pool) {
      if (!p.active) continue;
      const t = Math.max(0, p.life / p.maxLife);
      const tailX = p.x - p.vx * 0.036;
      const tailY = p.y - p.vy * 0.036;

      // Crisp dark ink casing for daylight pop
      ctx.strokeStyle = hexToRgba(PALETTE.ink, t * 0.72);
      ctx.lineWidth = p.size + 2;
      ctx.beginPath();
      ctx.moveTo(tailX, tailY);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();

      ctx.strokeStyle = hexToRgba(p.color, Math.min(1, t * 1.25));
      ctx.lineWidth = p.size;
      ctx.beginPath();
      ctx.moveTo(tailX, tailY);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    }
    ctx.restore();
  }
}

interface ExpandingRing {
  active: boolean;
  x: number;
  y: number;
  life: number;
  maxLife: number;
}

export class ExpandingRingPool {
  private readonly pool: ExpandingRing[];
  private cursor = 0;

  constructor(private readonly capacity: number = 6) {
    this.pool = Array.from({ length: capacity }, () => ({ active: false, x: 0, y: 0, life: 0, maxLife: 1 }));
  }

  clear(): void {
    for (const ring of this.pool) ring.active = false;
  }

  spawn(x: number, y: number): void {
    const ring = this.pool[this.cursor]!;
    this.cursor = (this.cursor + 1) % this.capacity;
    ring.active = true;
    ring.x = x;
    ring.y = y;
    ring.life = 0.42;
    ring.maxLife = ring.life;
  }

  step(dtS: number): void {
    const dt = Math.max(0, Math.min(0.05, dtS));
    for (const ring of this.pool) {
      if (!ring.active) continue;
      ring.life -= dt;
      if (ring.life <= 0) ring.active = false;
    }
  }

  draw(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    for (const ring of this.pool) {
      if (!ring.active) continue;
      const progress = 1 - ring.life / ring.maxLife;
      ctx.globalAlpha = 1 - progress;
      ctx.strokeStyle = '#F0B429';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, 12 + progress * 40, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }
}

interface FloatingPopup {
  active: boolean;
  x: number;
  startY: number;
  y: number;
  text: string;
  bgColor: string;
  textColor: string;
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
      startY: 0,
      y: 0,
      text: '',
      bgColor: PALETTE.gold,
      textColor: PALETTE.ink,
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

  spawn(
    x: number,
    y: number,
    text: string,
    bgColor: string,
    lifeS: number = 0.78,
    textColor: string = PALETTE.ink,
  ): void {
    const p = this.pool[this.cursor]!;
    this.cursor = (this.cursor + 1) % this.capacity;
    p.active = true;
    p.x = Math.max(84, Math.min(WORLD_WIDTH - 84, x));
    p.startY = Math.max(40, Math.min(WORLD_HEIGHT - 40, y));
    p.y = p.startY;
    p.text = text;
    p.bgColor = bgColor;
    p.textColor = textColor;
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
      const progress = 1 - p.life / p.maxLife;
      p.y = p.startY - easeOutCubic(progress) * 44;
    }
  }

  draw(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 14px ui-monospace, SFMono-Regular, Menlo, monospace';
    for (const p of this.pool) {
      if (!p.active) continue;
      const age = p.maxLife - p.life;
      const popT = Math.min(1, age / 0.16);
      const scale = 0.45 + 0.55 * easeOutBack(popT);
      const remaining = Math.max(0, p.life / p.maxLife);
      const alpha = remaining < 0.35 ? remaining / 0.35 : 1;

      const textW = ctx.measureText(p.text).width;
      const w = textW + 18;
      const h = 26;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(p.x, p.y);
      ctx.scale(scale, scale);

      // Hard-edge offset brutalist shadow
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(-w / 2 + 2.5, -h / 2 + 2.5, w, h);

      ctx.fillStyle = p.bgColor;
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 2;
      ctx.strokeRect(-w / 2, -h / 2, w, h);

      ctx.fillStyle = p.textColor;
      ctx.fillText(p.text, 0, 0.5);
      ctx.restore();
    }
    ctx.restore();
  }
}