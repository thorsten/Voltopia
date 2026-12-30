import { BALANCE, TICKS_PER_DAY, TICKS_PER_HISTORY_SAMPLE } from '../shared/constants.ts';
import { DisasterKind, type FrequencyCause, type FrequencyEventInfo } from '../shared/types.ts';
import {
  maxSurvivableLoss,
  simulateTrip,
  type ReserveInput,
  type TripConsequence,
} from './frequency.ts';
import { hashTileTick } from './hash.ts';
import type { IslandResult } from './islandBalance.ts';
import type { IslandOutage, IslandPool } from './islandPools.ts';
import type { SimState } from './state.ts';
import { effectiveWind } from './weather.ts';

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

export interface IslandFrequencyInput {
  result: IslandResult;
  census: {
    solarFarms: number;
    windTurbines: number;
    biogasPlants: number;
    runOfRiverPlants: number;
    tidalPlants: number;
    geothermalPlants: number;
    substations: number;
  };
  batteryPowerLimit: number;
  batteryStored: number;
  pumpedPowerLimit: number;
  pumpedStored: number;
  biogasCapacity: number;
  demandResponseActive: boolean;
}

export interface IslandFrequencyFigures {
  maxSurvivableLoss: number;
  largestUnit: number;
  reserveStatus: TripConsequence;
}

const NEUTRAL: IslandFrequencyFigures = {
  maxSurvivableLoss: 0,
  largestUnit: 0,
  reserveStatus: 'held',
};

const SOURCES = ['solar', 'wind', 'biogas', 'hydro', 'tidal', 'geothermal'] as const;

/** Plant count and output of each generating source on the island. */
function sourcesOf(island: IslandFrequencyInput): {
  counts: Record<string, number>;
  totals: Record<string, number>;
} {
  const r = island.result;
  const c = island.census;
  return {
    counts: {
      solar: c.solarFarms,
      wind: c.windTurbines,
      biogas: c.biogasPlants,
      hydro: c.runOfRiverPlants,
      tidal: c.tidalPlants,
      geothermal: c.geothermalPlants,
    },
    totals: {
      solar: r.solar,
      wind: r.wind,
      biogas: r.biogas,
      hydro: r.hydro,
      tidal: r.tidal,
      geothermal: r.geothermal,
    },
  };
}

/**
 * Discrete losses since the previous tick: plants gone from the census
 * (damage, bulldozing, a cut line) at their previous average output,
 * and a wind cut-out (turbines unchanged, output now exactly zero).
 * Gradual changes such as clouds or sunset never count.
 */
function lostGeneration(
  previous: { counts: Record<string, number>; totals: Record<string, number> },
  now: { counts: Record<string, number>; totals: Record<string, number> },
  windCutOut: boolean,
): { loss: number; source: string; cutOut: boolean } {
  let loss = 0;
  let source = 'generation';
  let largest = 0;
  let cutOut = false;
  for (const name of SOURCES) {
    const before = previous.counts[name];
    let part = 0;
    if (now.counts[name] < before) {
      part = ((before - now.counts[name]) * previous.totals[name]) / before;
    } else if (
      windCutOut &&
      name === 'wind' &&
      before > 0 &&
      previous.totals.wind > 0 &&
      now.totals.wind === 0
    ) {
      part = previous.totals.wind;
      cutOut = true;
    }
    loss += part;
    if (part > largest) {
      largest = part;
      source = name;
    }
  }
  return { loss, source, cutOut };
}

/** Free power of a storage pool: unused limit (capped by what is stored) plus charging that can stop. */
function freeStorage(limit: number, stored: number, delta: number): number {
  return Math.min(Math.max(0, limit - Math.abs(delta)), Math.max(0, stored)) + Math.max(0, delta);
}

function reserveOf(island: IslandFrequencyInput, pool: IslandPool): ReserveInput {
  const r = island.result;
  return {
    load: r.consumptionThisTick,
    spinning: {
      biogas: r.biogas,
      geothermal: r.geothermal,
      hydro: r.hydro,
      pumped: Math.max(0, -r.pumpedDelta),
      tidal: r.tidal,
    },
    // The outer grid's primary response, independent of the import contract.
    linkSupport: island.census.substations * BALANCE.frequency.linkSupportPerSubstation,
    battery: freeStorage(island.batteryPowerLimit, island.batteryStored, r.batteryDelta),
    pumped: freeStorage(island.pumpedPowerLimit, island.pumpedStored, r.pumpedDelta),
    demandResponse: island.demandResponseActive
      ? Math.max(0, r.shedPool * Math.min(1, Math.max(0, pool.callBudget)) - r.shed)
      : 0,
    biogas: Math.max(0, island.biogasCapacity - r.biogas),
  };
}

/** Trip candidates: per-plant average output by type, plus the import flow. */
function units(
  island: IslandFrequencyInput,
): Array<{ source: string; total: number; each: number }> {
  const r = island.result;
  const c = island.census;
  const list = [
    { source: 'solar', total: r.solar, count: c.solarFarms },
    { source: 'wind', total: r.wind, count: c.windTurbines },
    { source: 'biogas', total: r.biogas, count: c.biogasPlants },
    { source: 'hydro', total: r.hydro, count: c.runOfRiverPlants },
    { source: 'tidal', total: r.tidal, count: c.tidalPlants },
    { source: 'geothermal', total: r.geothermal, count: c.geothermalPlants },
    { source: 'link', total: r.gridImport, count: 1 },
  ];
  return list
    .filter((u) => u.count > 0 && u.total > 0)
    .map((u) => ({ source: u.source, total: u.total, each: u.total / u.count }));
}

/**
 * The reserve left after a unit trips: a spinning source loses the
 * tripped plant's inertia too, and a tripped import link takes one
 * substation's support with it (N-1: a second substation still helps).
 */
export function withoutTripped(reserve: ReserveInput, source: string, loss: number): ReserveInput {
  const s = { ...reserve.spinning };
  if (source === 'biogas') s.biogas = Math.max(0, s.biogas - loss);
  if (source === 'geothermal') s.geothermal = Math.max(0, s.geothermal - loss);
  if (source === 'hydro') s.hydro = Math.max(0, s.hydro - loss);
  if (source === 'tidal') s.tidal = Math.max(0, s.tidal - loss);
  // A link trip: the loss stays the import flow, while the support
  // drops by one substation's share.
  const linkSupport =
    source === 'link'
      ? Math.max(0, reserve.linkSupport - BALANCE.frequency.linkSupportPerSubstation)
      : reserve.linkSupport;
  return { ...reserve, spinning: s, linkSupport };
}

const BADNESS: Record<TripConsequence, number> = { held: 0, shedding: 1, blackout: 2 };

/**
 * The worst consequence over every single trip candidate (one plant of
 * each source, and the import flow), each simulated like a real trip.
 */
function worstSingleTrip(
  reserve: ReserveInput,
  candidates: Array<{ source: string; each: number }>,
): TripConsequence {
  let worst: TripConsequence = 'held';
  for (const unit of candidates) {
    const { consequence } = simulateTrip({
      ...withoutTripped(reserve, unit.source, unit.each),
      loss: unit.each,
    });
    if (BADNESS[consequence] > BADNESS[worst]) worst = consequence;
    if (worst === 'blackout') break;
  }
  return worst;
}

function log(state: SimState, event: FrequencyEventInfo & { trace: number[] }): void {
  state.frequencyLog.push(event);
  if (state.frequencyLog.length > BALANCE.frequency.logSize) state.frequencyLog.shift();
}

/**
 * After the island's balance: detect a trip, simulate it, start the
 * outage it causes, and refresh the cached reserve figures every stats
 * sample. A trip is a seeded random one, a plant gone from the island
 * since the previous tick, or a wind cut-out. A lost plant or cut-out
 * only trips by the share the island needed (the previous tick's
 * curtailment and export are subtracted). The snapshot lives on the
 * island's pool, so it follows the island across re-partitions.
 * Returns the figures for the island's stats.
 */
export function frequencyAfterBalance(
  state: SimState,
  n: number,
  pool: IslandPool,
  island: IslandFrequencyInput,
): IslandFrequencyFigures {
  if (!state.gridFrequency) return NEUTRAL;
  const f = BALANCE.frequency;
  const key = state.islandKeys[n];
  const r = island.result;
  const load = r.consumptionThisTick;
  const now = sourcesOf(island);
  const previous = pool.frequencyPrev;
  pool.frequencyPrev = {
    counts: now.counts,
    totals: now.totals,
    slack: r.curtailment + r.gridExport,
  };
  if (load <= 0) {
    // A dark island keeps showing its last reserve while the outage runs;
    // without an outage there is nothing to report.
    if (pool.outage && pool.frequencyReserve) return pool.frequencyReserve;
    delete pool.frequencyReserve;
    return NEUTRAL;
  }

  const reserve = reserveOf(island, pool);
  const candidates = units(island);
  let random: { source: string; loss: number } | null = null;
  let trip: { cause: FrequencyCause; source: string; loss: number } | null = null;

  if (state.rng.chance(f.tripRatePerDay / TICKS_PER_DAY) && candidates.length > 0) {
    const sum = candidates.reduce((total, u) => total + u.total, 0);
    let pick = state.rng.next() * sum;
    const unit = candidates.find((u) => (pick -= u.total) < 0) ?? candidates[candidates.length - 1];
    random = { source: unit.source, loss: unit.each };
    trip = { cause: 'random', ...random };
  }
  // Below the cut-in speed the wind output is zero too, which is no trip.
  // Outside a storm, turbines ramp down in high wind (storm control) and
  // the shortfall stays the balance's business.
  const stormActive = state.disasters.active.some((e) => e.kind === DisasterKind.Storm);
  const windCutOut = stormActive && effectiveWind(state.weather) >= BALANCE.energy.windCutOutSpeed;
  const lost = previous ? lostGeneration(previous, now, windCutOut) : null;
  if (previous && lost && lost.loss > 0) {
    const effective = Math.max(0, lost.loss - previous.slack);
    if (effective > 0) {
      const storm = lost.cutOut || stormActive;
      trip = {
        cause: storm ? 'storm' : 'disconnect',
        source: lost.source,
        loss: effective + (random?.loss ?? 0),
      };
    }
  }

  if (trip) {
    const result = simulateTrip({
      // A lost plant is already gone from the result; only a random trip
      // still counts in the spinning sources.
      ...(random ? withoutTripped(reserve, random.source, random.loss) : reserve),
      loss: trip.loss,
    });
    if (result.consequence !== 'held') {
      startOutage(pool, result.consequence, result.shedShare, state.tick);
    }
    log(state, {
      tick: state.tick,
      island: n,
      key,
      cause: trip.cause,
      source: trip.source,
      loss: trip.loss,
      nadir: result.nadir,
      consequence: result.consequence,
      shedShare: result.shedShare,
      trace: result.trace,
    });
  }

  const cached = pool.frequencyReserve;
  if (!cached || state.tick % TICKS_PER_HISTORY_SAMPLE === 0) {
    const largest = candidates.reduce((max, u) => Math.max(max, u.each), 0);
    const figures = {
      // With the full link support: the largest plant loss it rides through.
      maxSurvivableLoss: maxSurvivableLoss(reserve),
      largestUnit: largest,
      reserveStatus: worstSingleTrip(reserve, candidates),
    };
    pool.frequencyReserve = figures;
    return figures;
  }
  return cached;
}
