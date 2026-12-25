import {
  WORLD_HEIGHT,
  WORLD_WIDTH,
  type Rect,
  type Vec2,
} from './types';

export type Segment = readonly [Vec2, Vec2];

const RAY_EPS = 0.0001;
const ARC_STEP_DEG = 5;
const WORLD_BOUNDS_RECT: Rect = { x: 0, y: 0, w: WORLD_WIDTH, h: WORLD_HEIGHT };

export function normalizeAngleRad(rad: number): number {
  let a = rad % (Math.PI * 2);
  if (a > Math.PI) a -= Math.PI * 2;
  if (a <= -Math.PI) a += Math.PI * 2;
  return a;
}

export function normalizeAngleDeg(deg: number): number {
  let a = deg % 360;
  if (a > 180) a -= 360;
  if (a <= -180) a += 360;
  return a === 0 ? 0 : a;
}

export function shortestAngleDiffRad(a: number, b: number): number {
  return normalizeAngleRad(b - a);
}

export function rectToSegments(rect: Rect): readonly Segment[] {
  const x1 = rect.x;
  const y1 = rect.y;
  const x2 = rect.x + rect.w;
  const y2 = rect.y + rect.h;
  const tl: Vec2 = { x: x1, y: y1 };
  const tr: Vec2 = { x: x2, y: y1 };
  const br: Vec2 = { x: x2, y: y2 };
  const bl: Vec2 = { x: x1, y: y2 };
  return [
    [tl, tr],
    [tr, br],
    [br, bl],
    [bl, tl],
  ];
}

export function castRayToSegments(
  origin: Vec2,
  angleRad: number,
  maxDist: number,
  segments: readonly Segment[],
): Vec2 {
  const dx = Math.cos(angleRad);
  const dy = Math.sin(angleRad);
  let bestT = maxDist;

  for (const [a, b] of segments) {
    const sx = b.x - a.x;
    const sy = b.y - a.y;
    const denom = dx * sy - dy * sx;
    if (Math.abs(denom) <= 1e-10) continue;

    const qx = a.x - origin.x;
    const qy = a.y - origin.y;
    const t = (qx * sy - qy * sx) / denom;
    const u = (qx * dy - qy * dx) / denom;

    if (t >= 0 && t < bestT && u >= -1e-9 && u <= 1 + 1e-9) {
      bestT = t;
    }
  }

  return {
    x: origin.x + dx * bestT,
    y: origin.y + dy * bestT,
  };
}

export function computeVisibilityCone(
  origin: Vec2,
  facingDeg: number,
  fovDeg: number,
  rangePx: number,
  pillars: readonly Rect[],
): readonly Vec2[] {
  const facingRad = (facingDeg * Math.PI) / 180;
  const halfFovRad = ((fovDeg * 0.5) * Math.PI) / 180;

  const segments: Segment[] = [...rectToSegments(WORLD_BOUNDS_RECT)];
  const relAngles: number[] = [-halfFovRad, halfFovRad];

  const stepRad = (ARC_STEP_DEG * Math.PI) / 180;
  for (let a = -halfFovRad + stepRad; a < halfFovRad - 1e-6; a += stepRad) {
    relAngles.push(a);
  }

  for (const pillar of pillars) {
    for (const seg of rectToSegments(pillar)) {
      segments.push(seg);
    }
    const corners: readonly Vec2[] = [
      { x: pillar.x, y: pillar.y },
      { x: pillar.x + pillar.w, y: pillar.y },
      { x: pillar.x + pillar.w, y: pillar.y + pillar.h },
      { x: pillar.x, y: pillar.y + pillar.h },
    ];
    for (const corner of corners) {
      const cornerRad = Math.atan2(corner.y - origin.y, corner.x - origin.x);
      const rel = shortestAngleDiffRad(facingRad, cornerRad);
      if (Math.abs(rel) <= halfFovRad) {
        relAngles.push(
          Math.max(-halfFovRad, rel - RAY_EPS),
          rel,
          Math.min(halfFovRad, rel + RAY_EPS),
        );
      }
    }
  }

  relAngles.sort((a, b) => a - b);

  const uniqueAngles: number[] = [];
  for (const a of relAngles) {
    const prev = uniqueAngles[uniqueAngles.length - 1];
    if (prev === undefined || Math.abs(a - prev) > 1e-7) {
      uniqueAngles.push(a);
    }
  }

  const polygon: Vec2[] = [origin];
  for (const rel of uniqueAngles) {
    polygon.push(castRayToSegments(origin, facingRad + rel, rangePx, segments));
  }
  return polygon;
}

function pointInsideRect(p: Vec2, r: Rect): boolean {
  return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
}

function segmentBlocksRay(origin: Vec2, target: Vec2, a: Vec2, b: Vec2): boolean {
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const sx = b.x - a.x;
  const sy = b.y - a.y;
  const denom = dx * sy - dy * sx;

  if (Math.abs(denom) <= 1e-10) {
    const lenSq = dx * dx + dy * dy;
    if (lenSq <= 1e-10) return false;
    const crossA = (a.x - origin.x) * dy - (a.y - origin.y) * dx;
    if (Math.abs(crossA) > 1e-6 * Math.sqrt(lenSq)) return false;
    const tA = ((a.x - origin.x) * dx + (a.y - origin.y) * dy) / lenSq;
    const tB = ((b.x - origin.x) * dx + (b.y - origin.y) * dy) / lenSq;
    return Math.min(tA, tB) < 1 - 1e-6 && Math.max(tA, tB) > 1e-6;
  }

  const qx = a.x - origin.x;
  const qy = a.y - origin.y;
  const t = (qx * sy - qy * sx) / denom;
  const u = (qx * dy - qy * dx) / denom;
  return t >= -1e-9 && t <= 1 - 1e-6 && u >= -1e-9 && u <= 1 + 1e-9;
}

export function hasLineOfSight(origin: Vec2, target: Vec2, pillars: readonly Rect[]): boolean {
  for (const pillar of pillars) {
    if (pointInsideRect(origin, pillar) || pointInsideRect(target, pillar)) {
      return false;
    }
    for (const [a, b] of rectToSegments(pillar)) {
      if (segmentBlocksRay(origin, target, a, b)) {
        return false;
      }
    }
  }
  return true;
}
