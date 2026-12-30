import { describe, expect, it } from 'vitest';
import { BALANCE } from '../shared/constants.ts';
import { tileIndex } from '../shared/grid.ts';
import { PlantType, Zone } from '../shared/types.ts';
import { energyStep, placePlant } from './energy.ts';
import { hashTileTick } from './hash.ts';
import { poolForIsland, syncIslandPools, type IslandPool } from './islandPools.ts';
import { recomputeGrid } from './powerGrid.ts';
import { createSimState, SupplyStatus, type SimState } from './state.ts';
import {
  countDownOutage,
  isShed,
  outageKeepShare,
  outageTicksRemaining,
  startOutage,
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
