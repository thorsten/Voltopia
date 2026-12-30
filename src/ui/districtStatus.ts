import type { IslandStats } from '../shared/types.ts';

/**
 * A district row's status, the same rule the Grid overlay colours tiles
 * by: a deficit outranks curtailment (an island can run both), everything
 * else reads as healthy.
 */
export function districtStatus(island: {
  deficit: number;
  curtailment: number;
}): 'deficit' | 'curtailing' | 'ok' {
  if (island.deficit > 0) return 'deficit';
  if (island.curtailment > 0) return 'curtailing';
  return 'ok';
}

/** District list order: biggest island first, lowest number breaking ties. */
export function sortDistricts(islands: readonly IslandStats[]): IslandStats[] {
  return [...islands].sort((a, b) => b.tiles - a.tiles || a.number - b.number);
}

/** Colour of an island's reserve chip: what losing its largest unit would cause. */
export function reserveTone(
  island: Pick<IslandStats, 'reserveStatus' | 'largestUnit'>,
): 'ok' | 'warn' | 'danger' | 'none' {
  if (island.largestUnit <= 0) return 'none';
  if (island.reserveStatus === 'blackout') return 'danger';
  if (island.reserveStatus === 'shedding') return 'warn';
  return 'ok';
}

/**
 * Chip tone for a district: a running outage always shows (danger for a
 * blackout, warn for shedding); otherwise the reserve decides.
 */
export function chipTone(
  island: Pick<IslandStats, 'reserveStatus' | 'largestUnit' | 'outage'>,
): 'ok' | 'warn' | 'danger' | 'none' {
  if (island.outage) return island.outage.kind === 'blackout' ? 'danger' : 'warn';
  return reserveTone(island);
}
