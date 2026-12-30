import { describe, expect, it, vi } from 'vitest';
import { BALANCE } from '../shared/constants.ts';
import { tileIndex } from '../shared/grid.ts';
import { DisasterKind, PlantType, Zone } from '../shared/types.ts';
import { energyStep, placePlant } from './energy.ts';
import { hashTileTick } from './hash.ts';
import { poolForIsland, syncIslandPools, type IslandPool } from './islandPools.ts';
import { recomputeGrid } from './powerGrid.ts';
import { bulldozeTiles } from './roads.ts';
import { buildStats, stepTick } from './tick.ts';
import { createSimState, SupplyStatus, type SimState } from './state.ts';
import {
  countDownOutage,
  isShed,
  outageKeepShare,
  outageTicksRemaining,
  startOutage,
  withoutTripped,
} from './frequencyStep.ts';

const F = BALANCE.frequency;
const pool = (): IslandPool => ({ flexBacklog: 0, callBudget: 10 });

describe('outage lifecycle', () => {
  it('shedding ends after sheddingTicks', () => {
    const p = pool();
    startOutage(p, 'shedding', 0.2, 100);
    expect(outageKeepShare(p)).toBeCloseTo(0.8);
    for (let i = 0; i < F.sheddingTicks; i++) countDownOutage(p);
    expect(p.outage).toBeUndefined();
    expect(outageKeepShare(p)).toBe(1);
  });

  it('a blackout restores in steps', () => {
    const p = pool();
    startOutage(p, 'blackout', 1, 100);
    expect(outageTicksRemaining(p.outage!)).toBe(
      F.blackStartTicks + (F.restoreSteps - 1) * F.restoreStepTicks,
    );
    for (let i = 0; i < F.blackStartTicks; i++) countDownOutage(p);
    expect(p.outage?.shedShare).toBeCloseTo(1 - 1 / F.restoreSteps);
    for (let s = 1; s < F.restoreSteps; s++) {
      for (let i = 0; i < F.restoreStepTicks; i++) countDownOutage(p);
    }
    expect(p.outage).toBeUndefined();
  });

  it('a milder trip never replaces a worse outage', () => {
    const p = pool();
    startOutage(p, 'blackout', 1, 100);
    startOutage(p, 'shedding', 0.2, 101);
    expect(p.outage?.kind).toBe('blackout');
    // A milder trip of another kind changes nothing.
    const before = p.outage!.ticksLeft;
    startOutage(p, 'shedding', 0.2, 102);
    expect(p.outage?.ticksLeft).toBe(before);
    // The same kind, equal or milder, only extends to a fresh length.
    countDownOutage(p);
    startOutage(p, 'blackout', 0.5, 103);
    expect(p.outage?.shedShare).toBe(1);
    expect(p.outage?.ticksLeft).toBe(F.blackStartTicks);
    const q = pool();
    startOutage(q, 'shedding', 0.2, 100);
    startOutage(q, 'shedding', 0.4, 105);
    expect(q.outage?.shedShare).toBe(0.4);
    expect(q.outage?.startTick).toBe(105);
  });

  it('a worse trip keeps the remaining time of the outage it replaces', () => {
    const p = pool();
    startOutage(p, 'blackout', 1, 100);
    while (p.outage!.shedShare > 0.25 + 1e-9) countDownOutage(p);
    const remaining = outageTicksRemaining(p.outage!);
    startOutage(p, 'shedding', 0.3, 200);
    expect(p.outage?.kind).toBe('shedding');
    expect(p.outage?.shedShare).toBe(0.3);
    expect(p.outage!.ticksLeft).toBeGreaterThanOrEqual(remaining);
  });

  it('shed buildings are a stable, nested set', () => {
    const p = pool();
    startOutage(p, 'blackout', 1, 42);
    p.outage!.shedShare = 0.5;
    const dark = [...Array(200).keys()].filter((i) => isShed(p, i));
    expect(dark.length).toBeGreaterThan(60);
    expect(dark.length).toBeLessThan(140);
    for (const i of dark) expect(hashTileTick(i, 42)).toBeLessThan(0.5);
    p.outage!.shedShare = 0.25;
    for (let i = 0; i < 200; i++) if (isShed(p, i)) expect(dark).toContain(i);
  });
});

const SIZE = 24;
const at = (x: number, y: number) => tileIndex(x, y, SIZE);
const charging = (state: SimState, extra = 0) => new Float64Array(state.islandKeys.length + extra);

// Inside the plant's supply ring, so the buildings are connected.
const houses = [at(5, 4), at(6, 4), at(7, 4), at(5, 5), at(6, 5), at(7, 5), at(5, 6), at(6, 6)];

function town(): SimState {
  const state = createSimState(1, SIZE);
  state.money = 1e9;
  state.gridFrequency = true;
  state.season = { ...state.season, temperature: 18 };
  placePlant(state, at(4, 4), PlantType.BiogasPlant);
  for (const i of houses) {
    state.layers.zone[i] = Zone.Residential;
    state.layers.density[i] = 2;
  }
  recomputeGrid(state);
  syncIslandPools(state);
  return state;
}

describe('outage in the energy step', () => {
  it('dark buildings stay unsupplied and draw nothing', () => {
    const state = town();
    energyStep(state, { chargingByIsland: charging(state) });
    const before = state.lastEnergy.buildingConsumption;
    expect(before).toBeGreaterThan(0);
    for (const i of houses) expect(state.layers.supplied[i]).toBe(SupplyStatus.Supplied);
    startOutage(poolForIsland(state, 1), 'blackout', 1, state.tick);
    energyStep(state, { chargingByIsland: charging(state) });
    expect(state.lastEnergy.buildingConsumption).toBe(0);
    for (const i of houses) expect(state.layers.supplied[i]).toBe(SupplyStatus.Undersupplied);
  });

  it('a dark island keeps its cached reserve figures while the outage runs', () => {
    const state = town();
    state.tick = 20; // refresh the cached figures
    energyStep(state, { chargingByIsland: charging(state) });
    const cached = poolForIsland(state, 1).frequencyReserve;
    expect(cached).toBeDefined();
    startOutage(poolForIsland(state, 1), 'blackout', 1, state.tick);
    energyStep(state, { chargingByIsland: charging(state) });
    expect(state.lastEnergy.buildingConsumption).toBe(0);
    expect(poolForIsland(state, 1).frequencyReserve).toEqual(cached);
    expect(state.lastIslands[0].largestUnit).toBe(cached!.largestUnit);
  });

  it('counts the outage down once per tick', () => {
    const state = town();
    startOutage(poolForIsland(state, 1), 'shedding', 0.3, state.tick);
    energyStep(state, { chargingByIsland: charging(state) });
    expect(poolForIsland(state, 1).outage?.ticksLeft).toBe(F.sheddingTicks - 1);
  });

  it('the outage follows the pool after a new plant re-partitions the grid', () => {
    const state = town();
    startOutage(poolForIsland(state, 1), 'blackout', 1, state.tick);
    placePlant(state, at(20, 20), PlantType.SolarFarm); // a second island appears
    energyStep(state, { chargingByIsland: charging(state, 1) });
    const dark = [...state.islandPools.values()].filter((p) => p.outage);
    expect(dark).toHaveLength(1);
  });
});

describe('trips', () => {
  it('toggle off: no rng draw, no log, neutral figures', () => {
    const state = town();
    state.gridFrequency = false;
    const rng = state.rng.getState();
    energyStep(state, { chargingByIsland: charging(state) });
    expect(state.rng.getState()).toBe(rng);
    expect(state.frequencyLog).toHaveLength(0);
    expect(state.lastIslands[0].reserveStatus).toBe('ok');
    expect(state.lastIslands[0].outage).toBeNull();
  });

  it('losing a producing plant is a trip of its previous output', () => {
    const state = town();
    placePlant(state, at(4, 5), PlantType.BiogasPlant);
    recomputeGrid(state);
    energyStep(state, { chargingByIsland: charging(state) });
    const output = state.lastEnergy.biogas;
    expect(output).toBeGreaterThan(0);
    expect(state.frequencyLog).toHaveLength(0);
    bulldozeTiles(state, [at(4, 5)]);
    recomputeGrid(state);
    energyStep(state, { chargingByIsland: charging(state) });
    const event = state.frequencyLog.at(-1);
    expect(event?.cause).toBe('disconnect');
    expect(event?.source).toBe('biogas');
    expect(event?.loss).toBeCloseTo(output / 2);
  });

  it('losing the plant on the island key tile still trips', () => {
    const state = town();
    placePlant(state, at(4, 5), PlantType.BiogasPlant);
    recomputeGrid(state);
    energyStep(state, { chargingByIsland: charging(state) });
    const keyBefore = state.islandKeys[1];
    bulldozeTiles(state, [at(4, 4)]);
    recomputeGrid(state);
    expect(state.islandKeys[1]).not.toBe(keyBefore);
    energyStep(state, { chargingByIsland: charging(state) });
    expect(state.frequencyLog.at(-1)?.cause).toBe('disconnect');
  });

  it('a lost plant is a storm trip while a storm is active', () => {
    const state = town();
    placePlant(state, at(4, 5), PlantType.BiogasPlant);
    recomputeGrid(state);
    energyStep(state, { chargingByIsland: charging(state) });
    state.disasters.active.push({ kind: DisasterKind.Storm } as never);
    bulldozeTiles(state, [at(4, 5)]);
    recomputeGrid(state);
    energyStep(state, { chargingByIsland: charging(state) });
    expect(state.frequencyLog.at(-1)?.cause).toBe('storm');
  });

  it('a lost plant whose output was curtailed the tick before does not trip', () => {
    const state = town();
    placePlant(state, at(4, 5), PlantType.BiogasPlant);
    recomputeGrid(state);
    energyStep(state, { chargingByIsland: charging(state) });
    const prev = poolForIsland(state, 1).frequencyPrev!;
    prev.slack = 1e6;
    bulldozeTiles(state, [at(4, 5)]);
    recomputeGrid(state);
    energyStep(state, { chargingByIsland: charging(state) });
    expect(state.frequencyLog).toHaveLength(0);
  });

  it('a wind cut-out is a storm trip', () => {
    const state = town();
    placePlant(state, at(4, 8), PlantType.WindTurbine);
    recomputeGrid(state);
    state.weather.windSpeed = 0.5;
    energyStep(state, { chargingByIsland: charging(state) });
    const wind = state.lastEnergy.wind;
    expect(wind).toBeGreaterThan(0);
    poolForIsland(state, 1).frequencyPrev!.slack = 0;
    state.disasters.active.push({ kind: DisasterKind.Storm } as never);
    state.weather.windSpeed = BALANCE.energy.windCutOutSpeed + 0.05;
    energyStep(state, { chargingByIsland: charging(state) });
    const event = state.frequencyLog.at(-1);
    expect(event?.cause).toBe('storm');
    expect(event?.source).toBe('wind');
    expect(event?.loss).toBeCloseTo(wind);
  });

  it('a wind cut-out without an active storm does not trip', () => {
    const state = town();
    placePlant(state, at(4, 8), PlantType.WindTurbine);
    recomputeGrid(state);
    state.weather.windSpeed = 0.5;
    energyStep(state, { chargingByIsland: charging(state) });
    expect(state.lastEnergy.wind).toBeGreaterThan(0);
    poolForIsland(state, 1).frequencyPrev!.slack = 0;
    state.weather.windSpeed = BALANCE.energy.windCutOutSpeed + 0.05;
    energyStep(state, { chargingByIsland: charging(state) });
    expect(state.lastEnergy.wind).toBe(0);
    expect(state.frequencyLog).toHaveLength(0);
  });

  it('a substation lends link support while importing nothing', () => {
    const state = town();
    state.tick = 20; // refresh the cached figures
    energyStep(state, { chargingByIsland: charging(state) });
    const without = state.lastIslands[0].maxSurvivableLoss;
    placePlant(state, at(3, 4), PlantType.Substation);
    recomputeGrid(state);
    state.tick = 40;
    energyStep(state, { chargingByIsland: charging(state) });
    const island = state.lastIslands[0];
    expect(island.substations).toBe(1);
    expect(state.lastEnergy.gridImport).toBe(0);
    expect(island.maxSurvivableLoss).toBeGreaterThanOrEqual(
      without + BALANCE.frequency.linkSupportPerSubstation,
    );
  });

  it('a random trip on an island without reserve ends in an outage', () => {
    const state = town();
    vi.spyOn(state.rng, 'chance').mockReturnValue(true);
    energyStep(state, { chargingByIsland: charging(state) });
    const event = state.frequencyLog.at(-1)!;
    expect(event.cause).toBe('random');
    expect(event.source).toBe('biogas');
    expect(event.consequence).toBe('blackout');
    expect(poolForIsland(state, 1).outage?.kind).toBe('blackout');
  });

  it('ordinary weather never trips over ten days', () => {
    const state = town();
    placePlant(state, at(4, 8), PlantType.SolarFarm);
    placePlant(state, at(4, 10), PlantType.WindTurbine);
    state.disasterScale = 0;
    for (let i = 0; i < 10 * 960; i++) stepTick(state);
    expect(state.frequencyLog.filter((e) => e.cause === 'disconnect')).toHaveLength(0);
  });

  it('reserve figures are cached per island and reach the stats', () => {
    const state = town();
    state.tick = 20; // a multiple of TICKS_PER_HISTORY_SAMPLE: the figures refresh
    energyStep(state, { chargingByIsland: charging(state) });
    const island = state.lastIslands[0];
    expect(island.largestUnit).toBeGreaterThan(0);
    expect(['ok', 'shedding', 'blackout']).toContain(island.reserveStatus);
    const stats = buildStats(state);
    expect(stats.frequency.enabled).toBe(true);
  });
});

describe('link trip (N-1)', () => {
  const reserve = (substations: number) => ({
    load: 1000,
    spinning: { biogas: 0, geothermal: 0, hydro: 0, pumped: 0, tidal: 0 },
    linkSupport: substations * F.linkSupportPerSubstation,
    battery: 0,
    pumped: 0,
    demandResponse: 0,
    biogas: 0,
  });

  it('one substation loses all its support when its link trips', () => {
    expect(withoutTripped(reserve(1), 'link', 60).linkSupport).toBe(0);
  });

  it('two substations keep one substation of support', () => {
    expect(withoutTripped(reserve(2), 'link', 60).linkSupport).toBe(F.linkSupportPerSubstation);
  });

  it('a plant trip leaves the link support alone', () => {
    expect(withoutTripped(reserve(1), 'wind', 80).linkSupport).toBe(F.linkSupportPerSubstation);
  });
});

describe('reserve status', () => {
  function importing(substations: number): SimState {
    const state = createSimState(1, SIZE);
    state.money = 1e9;
    state.gridFrequency = true;
    state.season = { ...state.season, temperature: 18 };
    for (let k = 0; k < substations; k++) placePlant(state, at(4, 4 + k), PlantType.Substation);
    // A light wind: one turbine is the largest unit, above the import flow.
    placePlant(state, at(4, 8), PlantType.WindTurbine);
    state.weather.windSpeed = 0.25;
    for (const i of houses) {
      state.layers.zone[i] = Zone.Residential;
      state.layers.density[i] = 2;
    }
    recomputeGrid(state);
    syncIslandPools(state);
    state.tick = 20; // refresh the cached figures
    energyStep(state, { chargingByIsland: charging(state) });
    return state;
  }

  it('one importing substation without other reserve is not ok: its link can trip', () => {
    const state = importing(1);
    const island = state.lastIslands[0];
    expect(state.lastEnergy.gridImport).toBeGreaterThan(0);
    expect(island.largestUnit).toBeGreaterThan(state.lastEnergy.gridImport);
    expect(island.maxSurvivableLoss).toBeGreaterThan(island.largestUnit);
    expect(island.reserveStatus).not.toBe('ok');
  });

  it('a second substation covers a trip of the link', () => {
    const state = importing(2);
    expect(state.lastEnergy.gridImport).toBeGreaterThan(0);
    expect(state.lastIslands[0].reserveStatus).toBe('ok');
  });
});
