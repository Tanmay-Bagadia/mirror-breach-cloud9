import { samplePingPongFrame } from '../../src/engine/ghost';
import { classifyConeHit } from '../../src/engine/physics';
import {
  CONE_RANGE_PX,
  FIXED_DT,
  GHOST_WARMUP_S,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  type EngineSnapshot,
  type InputState,
  type Rect,
  type Vec2,
} from '../../src/engine/types';

const CELL = 40;
const DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [-1, 1],
  [1, -1],
  [-1, -1],
] as const;

function isBlocked(x: number, y: number, pillars: readonly Rect[], pad: number): boolean {
  if (x < 24 || x > WORLD_WIDTH - 24 || y < 24 || y > WORLD_HEIGHT - 24) return true;
  for (const r of pillars) {
    if (x >= r.x - pad && x <= r.x + r.w + pad && y >= r.y - pad && y <= r.y + r.h + pad) {
      return true;
    }
  }
  return false;
}

function cellHazardCost(snapshot: EngineSnapshot, x: number, y: number, horizonS: number): number {
  const { arena, turret, ghosts, ghostTracks } = snapshot;
  const roundElapsedS = 15 - snapshot.roundTimeRemainingS + horizonS;
  const phase = 2 * Math.PI * turret.sweepHz * roundElapsedS;
  const turretDeg = turret.sweepCenterDeg + turret.sweepAmpDeg * Math.sin(phase);

  let cost = 0;
  const tDist = Math.hypot(x - turret.pos.x, y - turret.pos.y);
  if (tDist < 65) return 1e6;
  const tHit = classifyConeHit(turret.pos, turretDeg, CONE_RANGE_PX + 28, { x, y }, arena.pillars);
  if (tHit === 'lethal') cost += 500;
  else if (tHit === 'graze') cost += 160;

  for (let i = 0; i < ghosts.length; i++) {
    const track = ghostTracks[i];
    if (!track) continue;
    if (roundElapsedS < GHOST_WARMUP_S) continue;
    const sample = samplePingPongFrame(track, roundElapsedS);
    const gd = Math.hypot(x - sample.pos.x, y - sample.pos.y);
    if (gd < 55) return 1e6;
    const gHit = classifyConeHit(sample.pos, sample.angleDeg, CONE_RANGE_PX + 28, { x, y }, arena.pillars);
    if (gHit === 'lethal') cost += 500;
    else if (gHit === 'graze') cost += 160;
    else if (gd < 140) cost += 20;
  }
  return cost;
}

export function findWaypointInput(snapshot: EngineSnapshot, goal: Vec2, avoidCones = true): InputState {
  const { playerPos, arena } = snapshot;
  if (Math.hypot(goal.x - playerPos.x, goal.y - playerPos.y) < 4) return { moveX: 0, moveY: 0 };

  const cols = Math.ceil(WORLD_WIDTH / CELL);
  const rows = Math.ceil(WORLD_HEIGHT / CELL);
  const toCell = (p: Vec2) => ({
    cx: Math.max(0, Math.min(cols - 1, Math.floor(p.x / CELL))),
    cy: Math.max(0, Math.min(rows - 1, Math.floor(p.y / CELL))),
  });

  const start = toCell(playerPos);
  const target = toCell(goal);
  const startIdx = start.cy * cols + start.cx;
  const targetIdx = target.cy * cols + target.cx;

  const size = cols * rows;
  const dist = new Float64Array(size).fill(Infinity);
  const travel = new Float64Array(size).fill(Infinity);
  const closed = new Uint8Array(size);
  const parent = new Int32Array(size).fill(-1);
  dist[startIdx] = 0;
  travel[startIdx] = 0;

  // Dijkstra over 576 cells (32x18) with travel-time horizon hazard scoring
  for (let iter = 0; iter < size; iter++) {
    let cur = -1;
    let bestD = Infinity;
    for (let i = 0; i < size; i++) {
      if (closed[i] === 0 && dist[i]! < bestD) {
        bestD = dist[i]!;
        cur = i;
      }
    }
    if (cur === -1 || cur === targetIdx) break;
    closed[cur] = 1;

    const cx = cur % cols;
    const cy = Math.floor(cur / cols);
    const curTravel = travel[cur]!;

    for (const [dx, dy] of DIRS) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;
      const nIdx = ny * cols + nx;
      if (closed[nIdx] === 1) continue;
      const px = nx * CELL + CELL / 2;
      const py = ny * CELL + CELL / 2;
      if (nIdx !== targetIdx && isBlocked(px, py, arena.pillars, 18)) continue;

      const edgeLen = Math.hypot(dx, dy);
      const nextTravel = curTravel + (edgeLen * CELL) / 320;
      let stepCost = edgeLen;
      if (avoidCones) {
        stepCost += cellHazardCost(snapshot, px, py, nextTravel);
        if (nextTravel < 0.35) {
          stepCost += cellHazardCost(snapshot, px, py, 0) * 0.5;
        }
      }
      const nextD = bestD + stepCost;
      if (nextD < dist[nIdx]!) {
        dist[nIdx] = nextD;
        travel[nIdx] = nextTravel;
        parent[nIdx] = cur;
      }
    }
  }

  let nextPt = goal;
  if (Number.isFinite(dist[targetIdx])) {
    let step = targetIdx;
    let prev = parent[step]!;
    while (prev !== -1 && prev !== startIdx) {
      step = prev;
      prev = parent[step]!;
    }
    nextPt = {
      x: (step % cols) * CELL + CELL / 2,
      y: Math.floor(step / cols) * CELL + CELL / 2,
    };
  }

  const vx = nextPt.x - playerPos.x;
  const vy = nextPt.y - playerPos.y;
  const len = Math.hypot(vx, vy);
  return len > 1e-3 ? { moveX: vx / len, moveY: vy / len } : { moveX: 0, moveY: 0 };
}

export function stepSeconds(
  stepFn: (dt: number, input: InputState) => EngineSnapshot,
  seconds: number,
  inputFn: (snap: EngineSnapshot) => InputState,
  initial: EngineSnapshot,
): { snapshot: EngineSnapshot; events: EngineSnapshot['events'][number][] } {
  const ticks = Math.round(seconds / FIXED_DT);
  let snap = initial;
  const events: EngineSnapshot['events'][number][] = [];
  for (let i = 0; i < ticks; i++) {
    snap = stepFn(FIXED_DT, inputFn(snap));
    events.push(...snap.events);
  }
  return { snapshot: snap, events };
}
