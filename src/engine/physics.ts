import { hasLineOfSight, shortestAngleDiffRad } from './raycast';
import {
  BASE_CORE_POINTS,
  GRAZE_MARGIN_PX,
  LETHAL_CONE_DEG,
  PLAYER_HURTBOX_SCALE,
  PLAYER_SPEED_PX_S,
  PLAYER_VISUAL_RADIUS,
  VISUAL_CONE_DEG,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  type InputState,
  type Rect,
  type Vec2,
} from './types';

export type ConeHitResult = 'none' | 'graze' | 'lethal';

const WORLD_MARGIN_PX = 20;
const ANGLE_EPS_RAD = 1e-12;
const LETHAL_HALF_RAD = ((LETHAL_CONE_DEG * 0.5) * Math.PI) / 180;
const VISUAL_HALF_RAD = ((VISUAL_CONE_DEG * 0.5) * Math.PI) / 180;
const PLAYER_HURTBOX_RADIUS = PLAYER_VISUAL_RADIUS * PLAYER_HURTBOX_SCALE;

function distanceToConeEdge(dx: number, dy: number, edgeAngleRad: number, rangePx: number): number {
  const ux = Math.cos(edgeAngleRad);
  const uy = Math.sin(edgeAngleRad);
  const proj = Math.max(0, Math.min(rangePx, dx * ux + dy * uy));
  return Math.hypot(dx - proj * ux, dy - proj * uy);
}

export function classifyConeHit(
  origin: Vec2,
  facingDeg: number,
  rangePx: number,
  playerPos: Vec2,
  pillars: readonly Rect[],
): ConeHitResult {
  const dx = playerPos.x - origin.x;
  const dy = playerPos.y - origin.y;
  const dist = Math.hypot(dx, dy);

  if (dist > rangePx + PLAYER_HURTBOX_RADIUS + GRAZE_MARGIN_PX) {
    return 'none';
  }
  if (!hasLineOfSight(origin, playerPos, pillars)) {
    return 'none';
  }
  if (dist <= PLAYER_HURTBOX_RADIUS) {
    return 'lethal';
  }

  const facingRad = (facingDeg * Math.PI) / 180;
  const angleToPlayer = Math.atan2(dy, dx);
  const relAngleAbs = Math.abs(shortestAngleDiffRad(facingRad, angleToPlayer));

  if (dist <= rangePx + PLAYER_HURTBOX_RADIUS && relAngleAbs <= LETHAL_HALF_RAD + ANGLE_EPS_RAD) {
    return 'lethal';
  }
  if (dist <= rangePx + PLAYER_HURTBOX_RADIUS && relAngleAbs <= VISUAL_HALF_RAD + ANGLE_EPS_RAD) {
    return 'graze';
  }

  const dPosEdge = distanceToConeEdge(dx, dy, facingRad + VISUAL_HALF_RAD, rangePx);
  const dNegEdge = distanceToConeEdge(dx, dy, facingRad - VISUAL_HALF_RAD, rangePx);
  if (dPosEdge <= GRAZE_MARGIN_PX || dNegEdge <= GRAZE_MARGIN_PX) {
    return 'graze';
  }
  if (dist <= rangePx + PLAYER_HURTBOX_RADIUS + GRAZE_MARGIN_PX && relAngleAbs <= VISUAL_HALF_RAD + ANGLE_EPS_RAD) {
    return 'graze';
  }
  return 'none';
}

function pushCircleOutOfRect(x: number, y: number, r: number, rect: Rect): Vec2 {
  const nearestX = Math.max(rect.x, Math.min(rect.x + rect.w, x));
  const nearestY = Math.max(rect.y, Math.min(rect.y + rect.h, y));
  const dx = x - nearestX;
  const dy = y - nearestY;
  const distSq = dx * dx + dy * dy;

  if (distSq >= r * r) {
    return { x, y };
  }

  if (distSq > 1e-8) {
    const d = Math.sqrt(distSq);
    const push = r - d;
    return {
      x: x + (dx / d) * push,
      y: y + (dy / d) * push,
    };
  }

  // Center is inside rect: push out along the shallowest axis
  const left = x - rect.x;
  const right = rect.x + rect.w - x;
  const top = y - rect.y;
  const bottom = rect.y + rect.h - y;
  const minPen = Math.min(left, right, top, bottom);
  if (minPen === left) return { x: rect.x - r, y };
  if (minPen === right) return { x: rect.x + rect.w + r, y };
  if (minPen === top) return { x, y: rect.y - r };
  return { x, y: rect.y + rect.h + r };
}

export function movePlayerWithPillars(
  pos: Vec2,
  input: InputState,
  dtS: number,
  pillars: readonly Rect[],
  currentAngleDeg = 0,
  speedMult = 1,
): { pos: Vec2; angleDeg: number } {
  const rawX = Number.isFinite(input.moveX) ? input.moveX : 0;
  const rawY = Number.isFinite(input.moveY) ? input.moveY : 0;
  const mag = Math.hypot(rawX, rawY);
  const scale = mag > 1 ? 1 / mag : 1;
  const vx = rawX * scale;
  const vy = rawY * scale;
  const speed = PLAYER_SPEED_PX_S * (Number.isFinite(speedMult) ? Math.max(0, speedMult) : 1);

  let nextPos: Vec2 = {
    x: pos.x + vx * speed * dtS,
    y: pos.y + vy * speed * dtS,
  };

  for (const pillar of pillars) {
    nextPos = pushCircleOutOfRect(nextPos.x, nextPos.y, PLAYER_VISUAL_RADIUS, pillar);
  }

  nextPos = {
    x: Math.max(WORLD_MARGIN_PX, Math.min(WORLD_WIDTH - WORLD_MARGIN_PX, nextPos.x)),
    y: Math.max(WORLD_MARGIN_PX, Math.min(WORLD_HEIGHT - WORLD_MARGIN_PX, nextPos.y)),
  };

  const angleDeg =
    mag > 1e-4 ? (Math.atan2(vy, vx) * 180) / Math.PI : currentAngleDeg;
  return { pos: nextPos, angleDeg };
}

export function computeRoundScore(comboMult: number, secondsRemaining: number): number {
  return Math.round(BASE_CORE_POINTS * comboMult * (1 + 0.15 * Math.max(0, secondsRemaining)));
}
