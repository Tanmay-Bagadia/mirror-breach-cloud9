import { describe, expect, it } from 'vitest';
import {
  classifyConeHit,
  computeRoundScore,
  movePlayerWithPillars,
} from '../src/engine/physics';
import {
  BASE_CORE_POINTS,
  CONE_RANGE_PX,
  PLAYER_HURTBOX_SCALE,
  PLAYER_VISUAL_RADIUS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  type Rect,
} from '../src/engine/types';

function pointAt(origin: { x: number; y: number }, angleDeg: number, dist: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return { x: origin.x + Math.cos(rad) * dist, y: origin.y + Math.sin(rad) * dist };
}

describe('forgiving hitboxes, graze fringe, and kinematics', () => {
  const origin = { x: 400, y: 360 };

  it('uses 75% player hurtbox scale (12px effective radius)', () => {
    expect(PLAYER_VISUAL_RADIUS * PLAYER_HURTBOX_SCALE).toBe(12);
  });

  it('classifies center beam (0°) inside range as lethal', () => {
    expect(classifyConeHit(origin, 0, CONE_RANGE_PX, pointAt(origin, 0, 200), [])).toBe('lethal');
    expect(classifyConeHit(origin, 0, CONE_RANGE_PX, pointAt(origin, 20.5, 200), [])).toBe('lethal');
  });

  it('classifies outer 18° visual fringe (21° < |θ| <= 30°) as graze, never lethal', () => {
    expect(classifyConeHit(origin, 0, CONE_RANGE_PX, pointAt(origin, 25, 200), [])).toBe('graze');
    expect(classifyConeHit(origin, 0, CONE_RANGE_PX, pointAt(origin, -25, 100), [])).toBe('graze');
  });

  it('classifies passing within 12px outside the 60° cone edge as graze', () => {
    // Point 8px perpendicular outside the +30° boundary at distance 200
    const edgeRad = (30 * Math.PI) / 180;
    const base = pointAt(origin, 30, 200);
    const outside8px = {
      x: base.x - Math.sin(edgeRad) * 8,
      y: base.y + Math.cos(edgeRad) * 8,
    };
    const outside18px = {
      x: base.x - Math.sin(edgeRad) * 18,
      y: base.y + Math.cos(edgeRad) * 18,
    };
    expect(classifyConeHit(origin, 0, CONE_RANGE_PX, outside8px, [])).toBe('graze');
    expect(classifyConeHit(origin, 0, CONE_RANGE_PX, outside18px, [])).toBe('none');
  });

  it('never registers lethal or graze when a cover pillar occludes the player', () => {
    const pillar: Rect = { x: 480, y: 310, w: 40, h: 100 };
    expect(classifyConeHit(origin, 0, CONE_RANGE_PX, pointAt(origin, 0, 220), [pillar])).toBe('none');
    expect(classifyConeHit(origin, 0, CONE_RANGE_PX, pointAt(origin, 25, 220), [pillar])).toBe('none');
  });

  it('cannot kill a player whose sightline touches only a pillar corner', () => {
    const beamOrigin = { x: 100, y: 300 };
    const player = { x: 300, y: 100 };
    const pillar: Rect = { x: 160, y: 240, w: 40, h: 40 };

    expect(classifyConeHit(beamOrigin, -45, CONE_RANGE_PX, player, [pillar])).toBe('none');
  });

  it('handles ±180° wraparound angle differences cleanly', () => {
    expect(classifyConeHit(origin, 178, CONE_RANGE_PX, pointAt(origin, -179, 180), [])).toBe('lethal');
    expect(classifyConeHit(origin, 178, CONE_RANGE_PX, pointAt(origin, -158, 180), [])).toBe('graze');
  });

  it('classifies identical headings across the ±180° seam with the same cone boundaries', () => {
    const cases = [
      [-179, 'lethal'],
      [-158, 'graze'],
      [-151, 'graze'],
    ] as const;
    for (const [angle, expected] of cases) {
      const player = pointAt(origin, angle, 180);
      const positiveSeam = classifyConeHit(origin, 179, CONE_RANGE_PX, player, []);
      const negativeSeam = classifyConeHit(origin, -181, CONE_RANGE_PX, player, []);
      expect(positiveSeam).toBe(expected);
      expect(negativeSeam).toBe(expected);
    }
  });

  it('classifies exact 21° lethal boundary consistently across headings and ±360° equivalents', () => {
    const eastTarget = { x: 580, y: 360 };
    const southTarget = { x: 400, y: 540 };
    const eastBlocker: Rect = { x: 470, y: 340, w: 30, h: 40 };
    const southBlocker: Rect = { x: 380, y: 430, w: 40, h: 30 };

    const exactCases: Array<[number, { x: number; y: number }]> = [
      [-21, eastTarget],
      [21, eastTarget],
      [-21 + 360, eastTarget],
      [-21 - 360, eastTarget],
      [69, southTarget],
      [111, southTarget],
      [69 + 360, southTarget],
      [69 - 360, southTarget],
    ];
    for (const [facingDeg, target] of exactCases) {
      expect(classifyConeHit(origin, facingDeg, CONE_RANGE_PX, target, []), `facing=${facingDeg}`).toBe('lethal');
    }

    expect(classifyConeHit(origin, -21.000001, CONE_RANGE_PX, eastTarget, [])).toBe('graze');
    expect(classifyConeHit(origin, 21.000001, CONE_RANGE_PX, eastTarget, [])).toBe('graze');
    expect(classifyConeHit(origin, 68.999999, CONE_RANGE_PX, southTarget, [])).toBe('graze');
    expect(classifyConeHit(origin, 111.000001, CONE_RANGE_PX, southTarget, [])).toBe('graze');

    expect(classifyConeHit(origin, -21, CONE_RANGE_PX, eastTarget, [eastBlocker])).toBe('none');
    expect(classifyConeHit(origin, 69, CONE_RANGE_PX, southTarget, [southBlocker])).toBe('none');
  });

  it('normalizes diagonal movement, clamps world bounds, and slides around pillars', () => {
    const straight = movePlayerWithPillars({ x: 500, y: 360 }, { moveX: 1, moveY: 0 }, 0.1, []);
    const diag = movePlayerWithPillars({ x: 500, y: 360 }, { moveX: 1, moveY: 1 }, 0.1, []);
    expect(Math.hypot(diag.pos.x - 500, diag.pos.y - 360)).toBeCloseTo(
      Math.hypot(straight.pos.x - 500, straight.pos.y - 360),
      4,
    );

    const clamped = movePlayerWithPillars(
      { x: WORLD_WIDTH - 22, y: WORLD_HEIGHT - 22 },
      { moveX: 1, moveY: 1 },
      0.5,
      [],
    );
    expect(clamped.pos.x).toBeLessThanOrEqual(WORLD_WIDTH - 20);
    expect(clamped.pos.y).toBeLessThanOrEqual(WORLD_HEIGHT - 20);

    const pillar: Rect = { x: 520, y: 300, w: 60, h: 120 };
    const pushed = movePlayerWithPillars({ x: 510, y: 360 }, { moveX: 1, moveY: 0 }, 0.1, [pillar]);
    expect(pushed.pos.x).toBeLessThanOrEqual(pillar.x - PLAYER_VISUAL_RADIUS + 0.01);
  });

  it('computes banked round score with speed multiplier formula', () => {
    expect(computeRoundScore(1, 0)).toBe(BASE_CORE_POINTS);
    expect(computeRoundScore(3, 10)).toBe(Math.round(BASE_CORE_POINTS * 3 * (1 + 0.15 * 10)));
    expect(computeRoundScore(2, -5)).toBe(BASE_CORE_POINTS * 2);
  });
});
