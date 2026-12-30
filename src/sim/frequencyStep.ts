import { BALANCE } from '../shared/constants.ts';
import { hashTileTick } from './hash.ts';
import type { IslandOutage, IslandPool } from './islandPools.ts';

/** Share of an island's demand still served during its outage (1 without one). */
export function outageKeepShare(pool: IslandPool): number {
  return pool.outage ? 1 - pool.outage.shedShare : 1;
}

/**
 * Whether a building is dark in its island's outage. Seeded by the
 * outage's start tick, so the set is stable for the whole outage and
 * shrinks as a subset while a blackout restores.
 */
export function isShed(pool: IslandPool, index: number): boolean {
  const outage = pool.outage;
  return outage !== undefined && hashTileTick(index, outage.startTick) < outage.shedShare;
}

/** Begin load shedding or a blackout, unless the current outage is already as bad. */
export function startOutage(
  pool: IslandPool,
  kind: 'shedding' | 'blackout',
  shedShare: number,
  tick: number,
): void {
  if (shedShare <= 0) return;
  const f = BALANCE.frequency;
  const ticksLeft = kind === 'blackout' ? f.blackStartTicks : f.sheddingTicks;
  const current = pool.outage;
  if (current && current.shedShare >= shedShare) {
    // As bad or worse already: a new trip may only extend it.
    current.ticksLeft = Math.max(current.ticksLeft, kind === current.kind ? ticksLeft : 0);
    return;
  }
  // A worse trip never shortens the outage it replaces.
  const remaining = current ? outageTicksRemaining(current) : 0;
  pool.outage = { kind, shedShare, ticksLeft: Math.max(ticksLeft, remaining), startTick: tick };
}

/** One tick of an outage: shedding ends, a blackout restores in steps. */
export function countDownOutage(pool: IslandPool): void {
  const outage = pool.outage;
  if (!outage) return;
  outage.ticksLeft--;
  if (outage.ticksLeft > 0) return;
  const f = BALANCE.frequency;
  if (outage.kind === 'blackout') {
    const next = outage.shedShare - 1 / f.restoreSteps;
    if (next > 1e-9) {
      outage.shedShare = next;
      outage.ticksLeft = f.restoreStepTicks;
      return;
    }
  }
  delete pool.outage;
}

/** Ticks until the island is whole again. */
export function outageTicksRemaining(outage: IslandOutage): number {
  if (outage.kind === 'shedding') return outage.ticksLeft;
  const f = BALANCE.frequency;
  const stepsLeft = Math.max(0, Math.round(outage.shedShare * f.restoreSteps) - 1);
  return outage.ticksLeft + stepsLeft * f.restoreStepTicks;
}
