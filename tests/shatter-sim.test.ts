import { describe, expect, it } from 'vitest';
import { MirrorBreachSimulation } from '../src/engine/simulation';
import {
  FIXED_DT,
  PLAYER_SPEED_PX_S,
  type GhostTuple,
  type SimulationEvent,
} from '../src/engine/types';

interface ScenarioResult {
  readonly motion: 'stationary' | 'moving' | 'turning';
  readonly angleDeg: number;
  readonly offsetPx: number;
  readonly shattered: boolean;
  readonly minDistPx: number;
  readonly entryRelAngleDeg: number;
  readonly closestRelAngleDeg: number;
  readonly dashRefunded: boolean;
  readonly reason: string;
}

function makeGhostFrames(
  motion: 'stationary' | 'moving' | 'turning',
  ghostAngleDeg = 0,
): GhostTuple[] {
  const frames: GhostTuple[] = [];
  const totalFrames = 120; // 4s at 30Hz
  for (let i = 0; i < totalFrames; i++) {
    const t = i / 30;
    if (motion === 'stationary') {
      frames.push([500, 360, ghostAngleDeg]);
    } else if (motion === 'moving') {
      // Moves steadily along its facing axis at ~180px/s (realistic patrol speed).
      frames.push([Math.round(500 + t * 180), 360, ghostAngleDeg]);
    } else {
      // Turns smoothly across ±45° at 0.35 Hz while drifting slowly forward.
      const angle = Math.round(ghostAngleDeg + Math.sin(t * 2 * Math.PI * 0.35) * 45);
      frames.push([Math.round(500 + t * 90), 360, angle]);
    }
  }
  return frames;
}

function runDashScenario(
  motion: 'stationary' | 'moving' | 'turning',
  approachAngleDeg: number,
  offsetPx: number,
): ScenarioResult {
  const sim = new MirrorBreachSimulation('2026-12-18-01');
  sim['isAttract'] = true;
  sim['ghostTracks'] = [
    { roundOrigin: 1, durationS: 4, frames: makeGhostFrames(motion, 0) },
  ];
  sim['setupRound'](2);
  sim['turret'].pos = { x: -1000, y: -1000 };
  // Clear pillars near center test lane so we isolate Shatter Dash geometry.
  sim['arena'] = { ...sim.getSnapshot().arena, pillars: [] };

  const ghostAtStart = sim.getSnapshot().ghosts[0]!;
  const rad = (approachAngleDeg * Math.PI) / 180;
  // Unit vector pointing FROM ghost TO player start position.
  const dirFromGhostX = Math.cos(rad);
  const dirFromGhostY = Math.sin(rad);
  // Dash travels straight toward the ghost's starting position (inward).
  const dashDirX = -dirFromGhostX;
  const dashDirY = -dirFromGhostY;
  // Perpendicular lateral offset vector (simulates realistic human aim error).
  const perpX = -dashDirY;
  const perpY = dashDirX;

  const startDistPx = 56;
  const playerStart = {
    x: ghostAtStart.pos.x + dirFromGhostX * startDistPx + perpX * offsetPx,
    y: ghostAtStart.pos.y + dirFromGhostY * startDistPx + perpY * offsetPx,
  };
  sim['playerPos'] = playerStart;
  sim['prevPlayerPos'] = playerStart;
  sim['comboMult'] = 2;

  const relAngleDeg = (px: number, py: number, gx: number, gy: number, gAngDeg: number): number => {
    const a = Math.atan2(py - gy, px - gx) - (gAngDeg * Math.PI) / 180;
    return Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) * (180 / Math.PI);
  };

  const entryRelAngleDeg = relAngleDeg(
    playerStart.x,
    playerStart.y,
    ghostAtStart.pos.x,
    ghostAtStart.pos.y,
    ghostAtStart.angleDeg,
  );

  let minDistPx = Infinity;
  let closestRelAngleDeg = entryRelAngleDeg;
  let shattered = false;
  let dashRefunded = false;
  const events: SimulationEvent[] = [];

  for (let tick = 0; tick < 20; tick++) {
    const snap = sim.stepFrame(FIXED_DT, { moveX: dashDirX, moveY: dashDirY, dash: tick === 0 });
    events.push(...snap.events);
    const g = snap.ghosts[0]!;
    const d = Math.hypot(snap.playerPos.x - g.pos.x, snap.playerPos.y - g.pos.y);
    if (d < minDistPx) {
      minDistPx = d;
      closestRelAngleDeg = relAngleDeg(snap.playerPos.x, snap.playerPos.y, g.pos.x, g.pos.y, g.angleDeg);
    }
    if (snap.events.some((e) => e.type === 'shatter')) {
      shattered = true;
      dashRefunded = snap.dashCooldownRemainingS === 0;
      break;
    }
    if (tick > 0 && !snap.isDashing) break;
  }

  let reason = 'shattered';
  if (!shattered) {
    if (minDistPx > 48) reason = 'outside_48px';
    else if (entryRelAngleDeg <= 21) reason = 'frontal_arc_blocked';
    else if (minDistPx > 32) reason = 'missed_32px_radius';
    else reason = 'mid_dash_angle_or_ghost_motion';
  }

  return {
    motion,
    angleDeg: approachAngleDeg,
    offsetPx,
    shattered,
    minDistPx,
    entryRelAngleDeg,
    closestRelAngleDeg,
    dashRefunded,
    reason,
  };
}

describe('Shatter Dash simulation harness', () => {
  const FLANK_REAR_ANGLES = [30, 45, 60, 90, 120, 150, 180] as const;
  const FRONTAL_ANGLES = [0, 10, 20] as const;
  const OFFSETS_PX = [0, 12, 24, 32, 36, 40, 44, 48] as const;
  const MOTIONS = ['stationary', 'moving', 'turning'] as const;

  it('measures flank/rear dash reliability across offsets up to 44px and logs misses', () => {
    const flankResults: ScenarioResult[] = [];
    for (const motion of MOTIONS) {
      for (const angle of FLANK_REAR_ANGLES) {
        for (const offset of OFFSETS_PX) {
          flankResults.push(runDashScenario(motion, angle, offset));
        }
      }
    }

    const within44 = flankResults.filter(
      (r) => r.offsetPx <= 44 && r.minDistPx <= 48 && r.entryRelAngleDeg > 21,
    );
    const hits = within44.filter((r) => r.shattered);
    const missBreakdown = new Map<string, number>();
    for (const r of within44) {
      if (!r.shattered) {
        missBreakdown.set(r.reason, (missBreakdown.get(r.reason) ?? 0) + 1);
      }
    }

    const summary = {
      testedWithin44: within44.length,
      hits: hits.length,
      hitRate: `${((hits.length / Math.max(1, within44.length)) * 100).toFixed(1)}%`,
      misses: Object.fromEntries(missBreakdown),
      maxStationaryOffsetHit: Math.max(
        -1,
        ...flankResults.filter((r) => r.motion === 'stationary' && r.shattered).map((r) => r.offsetPx),
      ),
      frontalBlockedCount: flankResults.filter((r) => r.offsetPx <= 44 && r.entryRelAngleDeg <= 21 && !r.shattered).length,
      sampleOtherMisses: within44
        .filter((r) => !r.shattered)
        .slice(0, 6)
        .map((r) => `${r.motion}@${r.angleDeg}deg/${r.offsetPx}px(min=${r.minDistPx.toFixed(1)},entry=${r.entryRelAngleDeg.toFixed(1)},close=${r.closestRelAngleDeg.toFixed(1)})`),
    };
    console.info('[shatter-sim] flank/rear summary:', JSON.stringify(summary));

    // All stationary flank/rear dashes up to 44px off-center (starting outside ±21°) shatter cleanly and refund dash.
    const stationaryUpTo44 = flankResults.filter(
      (r) => r.motion === 'stationary' && r.offsetPx <= 44 && r.entryRelAngleDeg > 21,
    );
    expect(stationaryUpTo44.length).toBeGreaterThan(0);
    expect(stationaryUpTo44.every((r) => r.shattered && r.dashRefunded)).toBe(true);

    // Moving/turning flank/rear dashes within 48px contact distance should also shatter reliably.
    const movingTurningReachable = flankResults.filter(
      (r) => r.motion !== 'stationary' && r.offsetPx <= 44 && r.minDistPx <= 48 && r.entryRelAngleDeg > 21,
    );
    expect(movingTurningReachable.length).toBeGreaterThan(0);
    expect(movingTurningReachable.every((r) => r.shattered && r.dashRefunded)).toBe(true);
  });

  it('keeps head-on frontal dashes (0° to 20°) strictly blocked from shattering', () => {
    const frontalResults: ScenarioResult[] = [];
    for (const motion of MOTIONS) {
      for (const angle of FRONTAL_ANGLES) {
        frontalResults.push(runDashScenario(motion, angle, 0));
      }
    }
    const frontalShatters = frontalResults.filter((r) => r.shattered);
    expect(frontalShatters, JSON.stringify(frontalShatters)).toEqual([]);
  });

  it('blocks double-shatter on the same ghost in the same round even when re-approaching at 40px offset', () => {
    const sim = new MirrorBreachSimulation('2026-12-18-01');
    sim['isAttract'] = true;
    sim['ghostTracks'] = [{ roundOrigin: 1, durationS: 10, frames: [[500, 360, 0]] }];
    sim['setupRound'](2);
    sim['turret'].pos = { x: -1000, y: -1000 };
    sim['arena'] = { ...sim.getSnapshot().arena, pillars: [] };

    const dashFrom = (pos: { x: number; y: number }, moveX: number) => {
      sim['playerPos'] = pos;
      sim['prevPlayerPos'] = pos;
      sim['dashRemainingS'] = 0;
      sim['dashCooldownRemainingS'] = 0;
      let count = 0;
      let snap = sim.getSnapshot();
      for (let i = 0; i < 16; i++) {
        snap = sim.stepFrame(FIXED_DT, { moveX, moveY: 0, dash: i === 0 });
        count += snap.events.filter((e) => e.type === 'shatter').length;
      }
      return { count, snap };
    };

    const first = dashFrom({ x: 444, y: 360 + 40 }, 1);
    expect(first.count).toBe(1);
    expect(first.snap.ghosts[0]!.shatteredThisRound).toBe(true);

    // Wait past 2.5s offline period so cone recovers, then dash through from behind at 0px offset.
    for (let i = 0; i < 310; i++) sim.stepFrame(FIXED_DT, { moveX: 0, moveY: 0 });
    expect(sim.getSnapshot().ghosts[0]!.ghostDisabledRemainingS).toBe(0);

    const second = dashFrom({ x: 444, y: 360 }, 1);
    expect(second.count).toBe(0);
    expect(second.snap.ghosts[0]!.shatteredThisRound).toBe(true);
  });

  it('catches a pass-through flank dash starting at 30° entry angle even across a fast dash segment', () => {
    const sim = new MirrorBreachSimulation('2026-12-18-01');
    sim['isAttract'] = true;
    // Ghost sits facing 0°; player dashes from right outside 21° (at 28°) directly through the ghost center.
    sim['ghostTracks'] = [{ roundOrigin: 1, durationS: 10, frames: [[500, 360, 0]] }];
    sim['setupRound'](2);
    sim['turret'].pos = { x: -1000, y: -1000 };
    sim['arena'] = { ...sim.getSnapshot().arena, pillars: [] };

    // Simulate a fast relative dash tick moving from just outside 48px to the far side of the ghost.
    const ghost = sim.getSnapshot().ghosts[0]!;
    const speedPerTick = PLAYER_SPEED_PX_S * 2.4 * FIXED_DT;
    expect(speedPerTick).toBeGreaterThan(6);
    sim['dashEntryPos'] = { x: ghost.pos.x + 50 * Math.cos(Math.PI * 0.2), y: ghost.pos.y + 50 * Math.sin(Math.PI * 0.2) };
    sim['prevPlayerPos'] = { x: ghost.pos.x - 10, y: ghost.pos.y + 42 };
    sim['playerPos'] = { x: ghost.pos.x + 10, y: ghost.pos.y + 42 };
    sim['dashRemainingS'] = 0.08;
    sim['dashCooldownRemainingS'] = 2.0;

    // Directly confirm closest-point segment distance (42px) and entry angle (36°) trigger shatter.
    const snap = sim.stepFrame(FIXED_DT, { moveX: 0, moveY: 1 });
    expect(snap.events.some((e) => e.type === 'shatter')).toBe(true);
    expect(snap.dashCooldownRemainingS).toBe(0);
  });
});
