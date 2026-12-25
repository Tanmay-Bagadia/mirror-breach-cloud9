import type { MirrorBreachSimulation } from '../engine/simulation';
import type { EngineSnapshot } from '../engine/types';

export const PROOF_IDLE_MS = 40_000;

export class InactivityTracker {
  private lastActivityMs: number;

  constructor(
    private readonly timeoutMs: number,
    initialNowMs: number,
  ) {
    this.lastActivityMs = initialNowMs;
  }

  reset(nowMs: number): void {
    this.lastActivityMs = nowMs;
  }

  touch(nowMs: number): void {
    this.lastActivityMs = nowMs;
  }

  isExpired(nowMs: number, exempt: boolean, timeoutMs = this.timeoutMs): boolean {
    if (exempt) {
      this.lastActivityMs = nowMs;
      return false;
    }
    return nowMs - this.lastActivityMs >= timeoutMs;
  }
}

export function maybeRefreshAttractSeed(
  sim: MirrorBreachSimulation,
  currentSnap: EngineSnapshot,
  liveSeedKey: string,
): EngineSnapshot {
  if (!currentSnap.isAttract || currentSnap.seedKey === liveSeedKey) {
    return currentSnap;
  }
  sim.startAttractMode(liveSeedKey);
  return sim.getSnapshot();
}
