import { describe, expect, it } from 'vitest';
import {
  castRayToSegments,
  computeVisibilityCone,
  hasLineOfSight,
  normalizeAngleDeg,
  normalizeAngleRad,
  rectToSegments,
  shortestAngleDiffRad,
} from '../src/engine/raycast';
import { CONE_RANGE_PX, VISUAL_CONE_DEG, type Rect } from '../src/engine/types';

describe('2D ray-cast visibility polygon', () => {
  it('normalizes angles across ±π and ±180° wraparound boundaries', () => {
    expect(normalizeAngleDeg(181)).toBeCloseTo(-179, 5);
    expect(normalizeAngleDeg(-181)).toBeCloseTo(179, 5);
    expect(normalizeAngleDeg(360)).toBeCloseTo(0, 5);
    expect(normalizeAngleRad(Math.PI + 0.25)).toBeCloseTo(-Math.PI + 0.25, 5);
    expect(shortestAngleDiffRad((178 * Math.PI) / 180, (-179 * Math.PI) / 180)).toBeCloseTo(
      (3 * Math.PI) / 180,
      5,
    );
  });

  it('sorts visibility rays identically for equivalent headings across the ±π seam', () => {
    const origin = { x: 640, y: 360 };
    const pillars: Rect[] = [{ x: 280, y: 300, w: 60, h: 120 }];
    const positiveSeam = computeVisibilityCone(origin, 179, VISUAL_CONE_DEG, CONE_RANGE_PX, pillars);
    const negativeSeam = computeVisibilityCone(origin, -181, VISUAL_CONE_DEG, CONE_RANGE_PX, pillars);

    expect(negativeSeam).toHaveLength(positiveSeam.length);
    for (let i = 0; i < positiveSeam.length; i++) {
      expect(negativeSeam[i]!.x).toBeCloseTo(positiveSeam[i]!.x, 6);
      expect(negativeSeam[i]!.y).toBeCloseTo(positiveSeam[i]!.y, 6);
    }
  });

  it('extends unobstructed 60° cone rays to rangePx', () => {
    const origin = { x: 400, y: 360 };
    const poly = computeVisibilityCone(origin, 0, VISUAL_CONE_DEG, CONE_RANGE_PX, []);
    expect(poly[0]).toEqual(origin);
    expect(poly.length).toBeGreaterThanOrEqual(3);

    for (let i = 1; i < poly.length; i++) {
      const pt = poly[i]!;
      const d = Math.hypot(pt.x - origin.x, pt.y - origin.y);
      expect(d).toBeCloseTo(CONE_RANGE_PX, 2);
      const angleDeg = (Math.atan2(pt.y - origin.y, pt.x - origin.x) * 180) / Math.PI;
      expect(Math.abs(angleDeg)).toBeLessThanOrEqual(VISUAL_CONE_DEG / 2 + 0.01);
    }
  });

  it('strictly terminates laser cone rays at an occluding cover pillar with zero bleed', () => {
    const origin = { x: 200, y: 360 };
    const pillar: Rect = { x: 320, y: 200, w: 60, h: 320 };
    const poly = computeVisibilityCone(origin, 0, VISUAL_CONE_DEG, CONE_RANGE_PX, [pillar]);

    for (let i = 1; i < poly.length; i++) {
      const pt = poly[i]!;
      expect(pt.x).toBeLessThanOrEqual(pillar.x + 1e-3);
    }
    const maxHitX = Math.max(...poly.slice(1).map((p) => p.x));
    expect(maxHitX).toBeCloseTo(pillar.x, 3);
  });

  it('blocks line of sight behind a pillar and through boundary-aligned pillar corners', () => {
    const pillar: Rect = { x: 300, y: 300, w: 80, h: 120 };
    expect(hasLineOfSight({ x: 200, y: 360 }, { x: 460, y: 360 }, [pillar])).toBe(false);
    // Collinear along top edge of pillar (y = 300)
    expect(hasLineOfSight({ x: 200, y: 300 }, { x: 460, y: 300 }, [pillar])).toBe(false);
    // Clear sightline passing completely above pillar
    expect(hasLineOfSight({ x: 200, y: 260 }, { x: 460, y: 260 }, [pillar])).toBe(true);
  });

  it('blocks a ray that only touches a cover pillar corner', () => {
    const origin = { x: 100, y: 300 };
    const target = { x: 300, y: 100 };
    const pillar: Rect = { x: 160, y: 240, w: 40, h: 40 };

    expect(hasLineOfSight(origin, target, [pillar])).toBe(false);
  });

  it('clips ray-cast segment hits at the pillar corner ±0.0001 rad transition', () => {
    const origin = { x: 200, y: 360 };
    const pillar: Rect = { x: 320, y: 300, w: 60, h: 55 };
    const poly = computeVisibilityCone(origin, 0, VISUAL_CONE_DEG, CONE_RANGE_PX, [pillar]);
    const blocked = poly.slice(1).some((p) => Math.abs(p.x - pillar.x) < 1e-2 && p.y >= pillar.y && p.y <= pillar.y + pillar.h);
    const pastCorner = poly.slice(1).some((p) => p.x > pillar.x + pillar.w + 50);
    expect(blocked).toBe(true);
    expect(pastCorner).toBe(true);

    // Ensure no vertex lies strictly inside the pillar rectangle
    for (const p of poly.slice(1)) {
      const strictlyInside =
        p.x > pillar.x + 1e-3 &&
        p.x < pillar.x + pillar.w - 1e-3 &&
        p.y > pillar.y + 1e-3 &&
        p.y < pillar.y + pillar.h - 1e-3;
      expect(strictlyInside).toBe(false);
    }

    const hit = castRayToSegments(origin, 0, 500, rectToSegments({ x: 320, y: 300, w: 60, h: 120 }));
    expect(hit.x).toBeCloseTo(320, 4);
    expect(hit.y).toBeCloseTo(360, 4);
  });
});
