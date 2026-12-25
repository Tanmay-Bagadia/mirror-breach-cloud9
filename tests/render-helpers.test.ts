import { describe, expect, it } from 'vitest';
import { hexToRgba, PALETTE } from '../src/render/palette';
import {
  DampedSpring,
  FloatingPopupPool,
  formatRoundTimer,
  GHOST_PILL_FONT_PX,
  interpolatePos,
  layoutGhostLabelPills,
  MotionRibbon,
  ParticlePool,
  RIBBON_CAPACITY,
  sampleRewindPath,
} from '../src/render/effects';
import { BLOOM_HEIGHT, BLOOM_SCALE, BLOOM_WIDTH } from '../src/render/sprites';
import { WORLD_HEIGHT, WORLD_WIDTH } from '../src/engine/types';

describe('render palette and pure-math helpers', () => {
  it('locks the 4-color palette and half-resolution bloom dimensions', () => {
    expect(PALETTE.floor).toBe('#070B14');
    expect(PALETTE.grid).toBe('#132038');
    expect(PALETTE.cyan).toBe('#22D3EE');
    expect(PALETTE.crimson).toBe('#F43F5E');
    expect(PALETTE.gold).toBe('#F59E0B');
    expect(hexToRgba(PALETTE.cyan, 0.5)).toBe('rgba(34, 211, 238, 0.5)');
    expect(BLOOM_SCALE).toBe(0.5);
    expect(BLOOM_WIDTH).toBe(WORLD_WIDTH / 2);
    expect(BLOOM_HEIGHT).toBe(WORLD_HEIGHT / 2);
  });

  it('interpolates positions cleanly across alpha in [0, 1]', () => {
    expect(interpolatePos({ x: 100, y: 200 }, { x: 200, y: 400 }, 0)).toEqual({ x: 100, y: 200 });
    expect(interpolatePos({ x: 100, y: 200 }, { x: 200, y: 400 }, 0.25)).toEqual({ x: 125, y: 250 });
    expect(interpolatePos({ x: 100, y: 200 }, { x: 200, y: 400 }, 1.5)).toEqual({ x: 200, y: 400 });
  });

  it('maintains a fixed 20-slot ring buffer in MotionRibbon without growing', () => {
    const ribbon = new MotionRibbon();
    expect(ribbon.length).toBe(0);
    for (let i = 0; i < 35; i++) {
      ribbon.push(i * 10, i * 2);
    }
    expect(ribbon.length).toBe(RIBBON_CAPACITY);
    const oldest = ribbon.getPoint(0);
    const newest = ribbon.getPoint(ribbon.length - 1);
    expect(oldest).toEqual({ x: 150, y: 30 });
    expect(newest).toEqual({ x: 340, y: 68 });
    ribbon.clear();
    expect(ribbon.length).toBe(0);
  });

  it('converges DampedSpring smoothly back to rest after an impulse', () => {
    const spring = new DampedSpring(220, 18);
    spring.impulse(120);
    let maxAbs = 0;
    for (let i = 0; i < 180; i++) {
      spring.step(1 / 60);
      maxAbs = Math.max(maxAbs, Math.abs(spring.value));
    }
    expect(maxAbs).toBeGreaterThan(0);
    expect(Math.abs(spring.value)).toBeLessThan(0.05);
  });

  it('caps and expires particles and floating popups cleanly', () => {
    const particles = new ParticlePool(160);
    particles.spawnBurst(400, 300, 200, PALETTE.gold, 80, 0.4);
    expect(particles.activeCount).toBe(160);
    for (let i = 0; i < 36; i++) particles.step(1 / 60);
    expect(particles.activeCount).toBe(0);

    const popups = new FloatingPopupPool(12);
    popups.spawn(400, 300, 'GRAZE +x1', PALETTE.gold, 0.6);
    expect(popups.activeCount).toBe(1);
    for (let i = 0; i < 45; i++) popups.step(1 / 60);
    expect(popups.activeCount).toBe(0);
  });

  it('rewinds path head index safely from tail to origin over [0, 1]', () => {
    const path = [
      [10, 20, 0],
      [50, 20, 0],
      [90, 20, 0],
    ] as const;
    const start = sampleRewindPath(path, 0);
    const mid = sampleRewindPath(path, 0.5);
    const end = sampleRewindPath(path, 1);
    expect(start.pos).toEqual({ x: 90, y: 20 });
    expect(mid.pos).toEqual({ x: 50, y: 20 });
    expect(end.pos).toEqual({ x: 10, y: 20 });
    expect(start.headIndex).toBe(2);
    expect(end.headIndex).toBe(0);
    expect(sampleRewindPath([], 0.5).headIndex).toBe(0);
  });

  it('formats round timer cleanly with tenths of a second', () => {
    expect(formatRoundTimer(15)).toBe('00:15.0');
    expect(formatRoundTimer(9.42)).toBe('00:09.4');
    expect(formatRoundTimer(-1)).toBe('00:00.0');
  });

  it('clamps, flips, compacts, and separates ghost name pills on crossing and edge routes', () => {
    const ghosts = [
      { id: 'ghost-1', roundOrigin: 1, pos: { x: 600, y: 400 } },
      { id: 'ghost-2', roundOrigin: 2, pos: { x: 610, y: 404 } },
      { id: 'ghost-3', roundOrigin: 3, pos: { x: 20, y: 700 } },
    ];
    const pills = layoutGhostLabelPills(
      ghosts,
      { x: 1100, y: 120 },
      (text) => text.length * 10,
      WORLD_WIDTH,
      WORLD_HEIGHT,
    );

    expect(GHOST_PILL_FONT_PX).toBeGreaterThanOrEqual(16);
    expect(pills).toHaveLength(3);
    // Crossing ghosts switch to compact IDs; uncrowded edge ghost keeps full label and flips above.
    expect(pills[0]?.compact).toBe(true);
    expect(pills[0]?.text).toBe('G01');
    expect(pills[1]?.compact).toBe(true);
    expect(pills[1]?.text).toBe('G02');
    expect(pills[2]?.compact).toBe(false);
    expect(pills[2]?.text).toBe('GHOST 03');
    expect(pills[2]!.y + pills[2]!.h).toBeLessThanOrEqual(700);

    for (const pill of pills) {
      expect(pill.x).toBeGreaterThanOrEqual(0);
      expect(pill.y).toBeGreaterThanOrEqual(0);
      expect(pill.x + pill.w).toBeLessThanOrEqual(WORLD_WIDTH);
      expect(pill.y + pill.h).toBeLessThanOrEqual(WORLD_HEIGHT);
    }

    for (let i = 0; i < pills.length; i++) {
      for (let j = i + 1; j < pills.length; j++) {
        const a = pills[i]!;
        const b = pills[j]!;
        const overlaps =
          a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
        expect(overlaps, `${a.id} overlaps ${b.id}`).toBe(false);
      }
    }
  });
});
