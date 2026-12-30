import { describe, expect, it } from 'vitest';
import { BALANCE } from '../shared/constants.ts';
import { plantInertiaSeconds } from '../shared/frequency.ts';
import { PlantType } from '../shared/types.ts';
import { maxSurvivableLoss, simulateTrip, type ReserveInput } from './frequency.ts';

const F = BALANCE.frequency;

function reserve(over: Partial<ReserveInput> = {}): ReserveInput {
  return {
    load: 300,
    spinning: { biogas: 0, geothermal: 0, hydro: 0, pumped: 0, tidal: 0 },
    linkHeadroom: 0,
    battery: 0,
    pumped: 0,
    demandResponse: 0,
    biogas: 0,
    ...over,
  };
}

describe('simulateTrip', () => {
  it('holds at 50 Hz without a loss', () => {
    const r = simulateTrip({ ...reserve(), loss: 0 });
    expect(r.consequence).toBe('held');
    expect(r.nadir).toBe(F.baseHz);
    expect(r.trace).toHaveLength(F.steps);
  });

  it('blacks out an island without inertia or reserve', () => {
    const r = simulateTrip({ ...reserve(), loss: 30 });
    expect(r.consequence).toBe('blackout');
    expect(r.shedShare).toBe(1);
  });

  it('falls deeper with more loss and less inertia', () => {
    const spinning = { biogas: 200, geothermal: 0, hydro: 0, pumped: 0, tidal: 0 };
    // Biogas answers after a delay and a ramp, so the fall shows before it.
    const small = simulateTrip({ ...reserve({ spinning, biogas: 300 }), loss: 20 });
    const big = simulateTrip({ ...reserve({ spinning, biogas: 300 }), loss: 60 });
    const light = simulateTrip({ ...reserve({ biogas: 300 }), loss: 20 });
    expect(big.nadir).toBeLessThan(small.nadir);
    expect(light.nadir).toBeLessThan(small.nadir);
  });

  it('batteries hold a loss they can cover', () => {
    expect(simulateTrip({ ...reserve({ battery: 120 }), loss: 30 }).consequence).toBe('held');
  });

  it('demand response raises the nadir', () => {
    const spinning = { biogas: 100, geothermal: 0, hydro: 0, pumped: 0, tidal: 0 };
    const without = simulateTrip({ ...reserve({ spinning }), loss: 20 });
    const withDr = simulateTrip({ ...reserve({ spinning, demandResponse: 60 }), loss: 20 });
    expect(withDr.nadir).toBeGreaterThan(without.nadir);
  });

  it('a link with headroom holds', () => {
    expect(simulateTrip({ ...reserve({ linkHeadroom: 60 }), loss: 50 }).consequence).toBe('held');
  });

  it('sheds in steps of 10 % per 0.2 Hz below 49 Hz, at most 60 %', () => {
    // Find a loss that ends between the thresholds.
    const spinning = { biogas: 300, geothermal: 0, hydro: 0, pumped: 0, tidal: 0 };
    let result = simulateTrip({ ...reserve({ spinning, biogas: 300 }), loss: 1 });
    for (let loss = 1; loss < 300 && result.consequence === 'held'; loss++) {
      result = simulateTrip({ ...reserve({ spinning, biogas: 300 }), loss });
    }
    expect(result.consequence).toBe('shedding');
    const expected = Math.min(
      F.maxShedShare,
      Math.ceil((F.sheddingThresholdHz - result.nadir) / F.shedStepHz - 1e-9) * F.shedStepShare,
    );
    expect(result.shedShare).toBeCloseTo(expected, 10);
    expect(result.shedShare).toBeGreaterThan(0);
    expect(result.shedShare).toBeLessThanOrEqual(F.maxShedShare);
  });

  it('never falls below the floor', () => {
    const r = simulateTrip({ ...reserve(), loss: 300 });
    expect(Math.min(...r.trace)).toBe(F.floorHz);
  });

  it('recovers toward 50 Hz once the reserve covers the loss', () => {
    // A battery answers at once and never lets the frequency dip, so the
    // fall comes from biogas, which ramps in after its delay.
    const spinning = { biogas: 200, geothermal: 0, hydro: 0, pumped: 0, tidal: 0 };
    const r = simulateTrip({ ...reserve({ spinning, biogas: 300 }), loss: 20 });
    expect(r.nadir).toBeLessThan(F.baseHz);
    expect(r.trace[r.trace.length - 1]).toBeGreaterThan(r.nadir);
  });

  it('is deterministic', () => {
    const input = { ...reserve({ battery: 40, biogas: 90 }), loss: 70 };
    expect(simulateTrip(input)).toEqual(simulateTrip(input));
  });
});

describe('maxSurvivableLoss', () => {
  it('is 0 without load', () => {
    expect(maxSurvivableLoss(reserve({ load: 0 }))).toBe(0);
  });

  it('holds at its own value and not just above it', () => {
    const input = reserve({
      battery: 60,
      spinning: { biogas: 90, geothermal: 0, hydro: 0, pumped: 0, tidal: 0 },
    });
    const max = maxSurvivableLoss(input);
    expect(max).toBeGreaterThan(0);
    expect(simulateTrip({ ...input, loss: max }).consequence).toBe('held');
    expect(simulateTrip({ ...input, loss: max * 1.05 + 1 }).consequence).not.toBe('held');
  });
});

describe('plantInertiaSeconds', () => {
  it('gives machines inertia and inverters none', () => {
    expect(plantInertiaSeconds(PlantType.BiogasPlant)).toBe(F.inertiaSeconds.biogas);
    expect(plantInertiaSeconds(PlantType.RunOfRiver)).toBe(F.inertiaSeconds.hydro);
    expect(plantInertiaSeconds(PlantType.SolarFarm)).toBe(0);
    expect(plantInertiaSeconds(PlantType.Battery)).toBe(0);
  });
});
