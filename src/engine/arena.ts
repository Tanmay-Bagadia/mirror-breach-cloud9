import { hashSeedKey, mulberry32 } from './rng';
import {
  WORLD_HEIGHT,
  WORLD_WIDTH,
  type ArenaLayout,
  type Rect,
  type RoundNumber,
  type Vec2,
} from './types';

export const CORNER_ROTATION: Record<RoundNumber, { spawn: Vec2; exit: Vec2 }> = {
  1: { spawn: { x: 110, y: 140 }, exit: { x: 1170, y: 620 } },
  2: { spawn: { x: 110, y: 620 }, exit: { x: 1170, y: 140 } },
  3: { spawn: { x: 1170, y: 140 }, exit: { x: 110, y: 620 } },
  4: { spawn: { x: 1170, y: 620 }, exit: { x: 110, y: 140 } },
};

const PILLAR_TEMPLATES: readonly (readonly Rect[])[] = [
  // Twin vaults with wide center arena and side flanks
  [
    { x: 300, y: 185, w: 48, h: 130 },
    { x: 932, y: 185, w: 48, h: 130 },
    { x: 300, y: 405, w: 48, h: 130 },
    { x: 932, y: 405, w: 48, h: 130 },
    { x: 520, y: 205, w: 240, h: 40 },
    { x: 520, y: 475, w: 240, h: 40 },
  ],
  // Crossbar gallery
  [
    { x: 380, y: 240, w: 46, h: 240 },
    { x: 854, y: 240, w: 46, h: 240 },
    { x: 560, y: 155, w: 160, h: 38 },
    { x: 560, y: 527, w: 160, h: 38 },
  ],
  // Staggered monoliths
  [
    { x: 270, y: 280, w: 110, h: 46 },
    { x: 900, y: 394, w: 110, h: 46 },
    { x: 470, y: 190, w: 44, h: 145 },
    { x: 766, y: 385, w: 44, h: 145 },
    { x: 505, y: 495, w: 135, h: 42 },
    { x: 640, y: 183, w: 135, h: 42 },
  ],
  // Diamond pillars
  [
    { x: 420, y: 180, w: 72, h: 72 },
    { x: 788, y: 180, w: 72, h: 72 },
    { x: 420, y: 468, w: 72, h: 72 },
    { x: 788, y: 468, w: 72, h: 72 },
    { x: 255, y: 325, w: 68, h: 70 },
    { x: 957, y: 325, w: 68, h: 70 },
  ],
];

const INNER_MIN_X = WORLD_WIDTH * 0.2;
const INNER_MAX_X = WORLD_WIDTH * 0.8;
const INNER_MIN_Y = WORLD_HEIGHT * 0.2;
const INNER_MAX_Y = WORLD_HEIGHT * 0.8;
const BFS_CELL_PX = 40;
const TURRET_CENTER: Vec2 = { x: WORLD_WIDTH / 2, y: WORLD_HEIGHT / 2 };

function pointHitsInflatedRect(p: Vec2, r: Rect, pad: number): boolean {
  return (
    p.x >= r.x - pad &&
    p.x <= r.x + r.w + pad &&
    p.y >= r.y - pad &&
    p.y <= r.y + r.h + pad
  );
}

function isPointClear(p: Vec2, pillars: readonly Rect[], clearance: number): boolean {
  for (const r of pillars) {
    if (pointHitsInflatedRect(p, r, clearance)) return false;
  }
  return true;
}

function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function sampleInteriorPoint(
  rng: () => number,
  pillars: readonly Rect[],
  minClearance: number,
  avoidPoints: readonly { pos: Vec2; minDist: number }[],
  fallback: Vec2,
): Vec2 {
  for (let i = 0; i < 80; i++) {
    const candidate: Vec2 = {
      x: Math.round(INNER_MIN_X + rng() * (INNER_MAX_X - INNER_MIN_X)),
      y: Math.round(INNER_MIN_Y + rng() * (INNER_MAX_Y - INNER_MIN_Y)),
    };
    if (!isPointClear(candidate, pillars, minClearance)) continue;
    let tooClose = false;
    for (const avoid of avoidPoints) {
      if (dist(candidate, avoid.pos) < avoid.minDist) {
        tooClose = true;
        break;
      }
    }
    if (!tooClose) return candidate;
  }
  return fallback;
}

function findFallbackPoint(
  pillars: readonly Rect[],
  minClearance: number,
  avoidPoints: readonly { pos: Vec2; minDist: number }[],
): Vec2 {
  const cols = Math.ceil(WORLD_WIDTH / BFS_CELL_PX);
  const rows = Math.ceil(WORLD_HEIGHT / BFS_CELL_PX);
  for (let cy = 0; cy < rows; cy++) {
    const y = cy * BFS_CELL_PX + BFS_CELL_PX / 2;
    if (y < INNER_MIN_Y || y > INNER_MAX_Y) continue;
    for (let cx = 0; cx < cols; cx++) {
      const p = { x: cx * BFS_CELL_PX + BFS_CELL_PX / 2, y };
      if (p.x < INNER_MIN_X || p.x > INNER_MAX_X || !isPointClear(p, pillars, minClearance)) continue;
      if (avoidPoints.some((avoid) => dist(p, avoid.pos) < avoid.minDist)) continue;
      return p;
    }
  }
  throw new Error('No valid fallback spawn point for curated arena template');
}

function sampleSightlinePoint(
  rng: () => number,
  pillars: readonly Rect[],
  minClearance: number,
  avoidPoints: readonly { pos: Vec2; minDist: number }[],
  fallback: Vec2,
): Vec2 {
  const isValid = (candidate: Vec2): boolean => {
    if (
      candidate.x < INNER_MIN_X ||
      candidate.x > INNER_MAX_X ||
      candidate.y < INNER_MIN_Y ||
      candidate.y > INNER_MAX_Y
    ) {
      return false;
    }
    if (!isPointClear(candidate, pillars, minClearance)) return false;
    for (const avoid of avoidPoints) {
      if (dist(candidate, avoid.pos) < avoid.minDist) return false;
    }
    return true;
  };

  for (let i = 0; i < 64; i++) {
    const pillar = pillars[Math.floor(rng() * pillars.length)]!;
    const offset = 40 + rng() * 28;
    const face = Math.floor(rng() * 4);
    const t = rng();
    const raw: Vec2 =
      face === 0
        ? { x: pillar.x - offset, y: pillar.y + t * pillar.h }
        : face === 1
          ? { x: pillar.x + pillar.w + offset, y: pillar.y + t * pillar.h }
          : face === 2
            ? { x: pillar.x + t * pillar.w, y: pillar.y - offset }
            : { x: pillar.x + t * pillar.w, y: pillar.y + pillar.h + offset };
    const candidate: Vec2 = { x: Math.round(raw.x), y: Math.round(raw.y) };
    if (dist(candidate, TURRET_CENTER) <= 340 && isValid(candidate)) {
      return candidate;
    }
  }

  return sampleInteriorPoint(rng, pillars, minClearance, avoidPoints, fallback);
}

export function isArenaReachable(layout: ArenaLayout, clearancePx = 18): boolean {
  const cols = Math.ceil(WORLD_WIDTH / BFS_CELL_PX);
  const rows = Math.ceil(WORLD_HEIGHT / BFS_CELL_PX);
  const blocked = new Uint8Array(cols * rows);

  for (let cy = 0; cy < rows; cy++) {
    const py = cy * BFS_CELL_PX + BFS_CELL_PX / 2;
    for (let cx = 0; cx < cols; cx++) {
      const px = cx * BFS_CELL_PX + BFS_CELL_PX / 2;
      if (!isPointClear({ x: px, y: py }, layout.pillars, clearancePx)) {
        blocked[cy * cols + cx] = 1;
      }
    }
  }

  const toCell = (p: Vec2): number | null => {
    const cx = Math.floor(p.x / BFS_CELL_PX);
    const cy = Math.floor(p.y / BFS_CELL_PX);
    if (cx < 0 || cx >= cols || cy < 0 || cy >= rows) return null;
    const idx = cy * cols + cx;
    return blocked[idx] === 1 ? null : idx;
  };

  const startIdx = toCell(layout.spawn);
  if (startIdx === null) return false;

  const targets = [
    layout.coreSpawn,
    layout.shardSpawns[0],
    layout.shardSpawns[1],
    layout.shardSpawns[2],
    layout.exit,
  ];
  const targetIndices: number[] = [];
  for (const t of targets) {
    const idx = toCell(t);
    if (idx === null) return false;
    targetIndices.push(idx);
  }

  const visited = new Uint8Array(cols * rows);
  const queue = new Int32Array(cols * rows);
  let head = 0;
  let tail = 0;
  visited[startIdx] = 1;
  queue[tail++] = startIdx;

  while (head < tail) {
    const current = queue[head++]!;
    const cx = current % cols;
    const cy = Math.floor(current / cols);

    const neighbors = [
      cx > 0 ? current - 1 : -1,
      cx + 1 < cols ? current + 1 : -1,
      cy > 0 ? current - cols : -1,
      cy + 1 < rows ? current + cols : -1,
    ];
    for (const next of neighbors) {
      if (next >= 0 && visited[next] === 0 && blocked[next] === 0) {
        visited[next] = 1;
        queue[tail++] = next;
      }
    }
  }

  for (const idx of targetIndices) {
    if (visited[idx] === 0) return false;
  }
  return true;
}

export function generateArena(seedKey: string, round: RoundNumber): ArenaLayout {
  // Vault geometry (pillars + turret) depends only on seedKey so ghosts never clip moving walls
  const vaultRng = mulberry32(hashSeedKey(seedKey));
  const templateBaseIdx = Math.floor(vaultRng() * PILLAR_TEMPLATES.length);
  const turretSweepCenterDeg = Math.round(vaultRng() * 4) * 90;

  const { spawn, exit } = CORNER_ROTATION[round];
  const roundRng = mulberry32(hashSeedKey(`${seedKey}#r${round}`));
  const pillars = PILLAR_TEMPLATES[templateBaseIdx]!;

  for (let attempt = 0; attempt < 80; attempt++) {
    const coreSpawn = sampleInteriorPoint(
      roundRng,
      pillars,
      36,
      [
        { pos: TURRET_CENTER, minDist: 95 },
        { pos: spawn, minDist: 160 },
        { pos: exit, minDist: 160 },
      ],
      { x: 640, y: 265 },
    );

    const shardA = sampleSightlinePoint(
      roundRng,
      pillars,
      32,
      [
        { pos: TURRET_CENTER, minDist: 100 },
        { pos: spawn, minDist: 120 },
        { pos: exit, minDist: 120 },
        { pos: coreSpawn, minDist: 100 },
      ],
      { x: 460, y: 360 },
    );

    const shardB = sampleSightlinePoint(
      roundRng,
      pillars,
      32,
      [
        { pos: TURRET_CENTER, minDist: 100 },
        { pos: spawn, minDist: 120 },
        { pos: exit, minDist: 120 },
        { pos: coreSpawn, minDist: 100 },
        { pos: shardA, minDist: 110 },
      ],
      { x: 820, y: 360 },
    );

    const shardC = sampleSightlinePoint(
      roundRng,
      pillars,
      32,
      [
        { pos: TURRET_CENTER, minDist: 100 },
        { pos: spawn, minDist: 120 },
        { pos: exit, minDist: 120 },
        { pos: coreSpawn, minDist: 100 },
        { pos: shardA, minDist: 110 },
        { pos: shardB, minDist: 110 },
      ],
      { x: 640, y: 540 },
    );

    const layout: ArenaLayout = {
      seedKey,
      round,
      spawn,
      exit,
      pillars,
      coreSpawn,
      shardSpawns: [shardA, shardB, shardC],
      turretOrigin: TURRET_CENTER,
      turretSweepCenterDeg,
    };

    if (isArenaReachable(layout)) {
      return layout;
    }
  }

  const coreSpawn = findFallbackPoint(pillars, 36, [
    { pos: TURRET_CENTER, minDist: 95 },
    { pos: spawn, minDist: 160 },
    { pos: exit, minDist: 160 },
  ]);
  const shardA = findFallbackPoint(pillars, 32, [
    { pos: TURRET_CENTER, minDist: 100 },
    { pos: spawn, minDist: 120 },
    { pos: exit, minDist: 120 },
    { pos: coreSpawn, minDist: 100 },
  ]);
  const shardB = findFallbackPoint(pillars, 32, [
    { pos: TURRET_CENTER, minDist: 100 },
    { pos: spawn, minDist: 120 },
    { pos: exit, minDist: 120 },
    { pos: coreSpawn, minDist: 100 },
    { pos: shardA, minDist: 110 },
  ]);
  const shardC = findFallbackPoint(pillars, 32, [
    { pos: TURRET_CENTER, minDist: 100 },
    { pos: spawn, minDist: 120 },
    { pos: exit, minDist: 120 },
    { pos: coreSpawn, minDist: 100 },
    { pos: shardA, minDist: 110 },
    { pos: shardB, minDist: 110 },
  ]);
  const fallback: ArenaLayout = {
    seedKey,
    round,
    spawn,
    exit,
    pillars,
    coreSpawn,
    shardSpawns: [shardA, shardB, shardC],
    turretOrigin: TURRET_CENTER,
    turretSweepCenterDeg,
  };
  if (!isArenaReachable(fallback)) {
    throw new Error('Could not generate a reachable layout for curated arena template');
  }
  return fallback;
}
