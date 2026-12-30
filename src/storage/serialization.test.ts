import { describe, expect, it } from 'vitest';
import { LINE_PRESENT } from '../shared/grid.ts';
import { buildRoads } from '../sim/roads.ts';
import { createSimState, deserializeState, serializeState } from '../sim/state.ts';
import { SAVE_VERSION } from '../shared/constants.ts';
import { POLICY_IDS, SCENARIO_IDS, type SavedTrain, type SaveGame } from '../shared/types.ts';
import { fullSave } from '../test/saveFixtures.ts';
import { SAVE_LAYERS, saveFromJson, saveToJson } from './serialization.ts';

/** Build a minimal, valid save game for size 4 to use as a test fixture. */
function makeSave(): SaveGame {
  const size = 4;
  const bytes = size * size;
  return {
    version: SAVE_VERSION,
    seed: 1,
    size,
    tick: 0,
    money: 0,
    taxRate: 0.1,
    smartCharging: false,
    storedEnergy: 0,
    layers: {
      tileType: new Uint8Array(bytes).buffer as ArrayBuffer,
      roadMask: new Uint8Array(bytes).buffer as ArrayBuffer,
      zone: new Uint8Array(bytes).buffer as ArrayBuffer,
      density: new Uint8Array(bytes).buffer as ArrayBuffer,
      variant: new Uint8Array(bytes).buffer as ArrayBuffer,
      supplied: new Uint8Array(bytes).buffer as ArrayBuffer,
      plantType: new Uint8Array(bytes).buffer as ArrayBuffer,
    },
  };
}

describe('save game JSON export/import', () => {
  it('round-trips a save game', () => {
    const state = createSimState(77, 16);
    buildRoads(state, [1, 2, 3]);
    state.goalsAchieved.add('firstPower');
    const save = serializeState(state);

    const restored = saveFromJson(saveToJson(save));
    expect(restored.seed).toBe(save.seed);
    expect(restored.tick).toBe(save.tick);
    expect(restored.money).toBe(save.money);
    expect(restored.goals).toEqual(['firstPower']);
    expect(new Uint8Array(restored.layers.tileType)).toEqual(new Uint8Array(save.layers.tileType));
  });

  it('round-trips the energy fields of a lifetime sample', () => {
    const state = createSimState(77, 16);
    state.lifetime.samples.push({
      day: 0,
      population: 1,
      jobs: 2,
      happiness: 0.5,
      avgGeneration: 3,
      avgConsumption: 4,
      money: 5,
      renewable: 2.5,
      gridImport: 1.5,
      gridExport: 0.25,
      curtailment: 0.75,
      deficitTicks: 7,
    });
    const restored = saveFromJson(saveToJson(serializeState(state)));
    expect(restored.lifetime?.[0]).toMatchObject({
      renewable: 2.5,
      gridImport: 1.5,
      gridExport: 0.25,
      curtailment: 0.75,
      deficitTicks: 7,
    });
  });

  it('rejects malformed input', () => {
    expect(() => saveFromJson('{}')).toThrow();
    expect(() => saveFromJson('not json')).toThrow();
  });

  it('rejects a non-finite or negative tick and non-finite money or seed', () => {
    const json = saveToJson(serializeState(createSimState(1, 8)));
    const withField = (key: string, raw: string): string =>
      json.replace(new RegExp(`"${key}": [^,\\n]+`), `"${key}": ${raw}`);
    // JSON has no NaN, but 1e400 parses to Infinity.
    expect(() => saveFromJson(withField('tick', '1e400'))).toThrow();
    expect(() => saveFromJson(withField('tick', '-4'))).toThrow();
    expect(() => saveFromJson(withField('tick', '1.5'))).toThrow();
    expect(() => saveFromJson(withField('money', '-1e400'))).toThrow();
    expect(() => saveFromJson(withField('seed', '1e400'))).toThrow();
    expect(saveFromJson(withField('taxRate', '1e400')).taxRate).toBe(0.1);
    expect(saveFromJson(withField('money', '-250')).money).toBe(-250);
  });

  it('rejects saves with truncated layers', () => {
    const state = createSimState(1, 8);
    const json = JSON.parse(saveToJson(serializeState(state)));
    json.layers.zone = 'AAAA';
    expect(() => saveFromJson(JSON.stringify(json))).toThrow(/wrong size/);
  });

  it('round-trips the optional terrain layer, river flow and pumped storage', () => {
    const save = makeSave();
    save.layers.terrain = new Uint8Array(save.size * save.size).fill(1).buffer as ArrayBuffer;
    save.riverFlow = 0.6;
    save.pumpedStorageEnergy = 42;
    const restored = saveFromJson(saveToJson(save));
    expect(new Uint8Array(restored.layers.terrain!)).toEqual(new Uint8Array(save.layers.terrain));
    expect(restored.riverFlow).toBe(0.6);
    expect(restored.pumpedStorageEnergy).toBe(42);
  });

  it('round-trips the stored hydrogen', () => {
    const save = makeSave();
    save.hydrogenEnergy = 1234;
    const restored = saveFromJson(saveToJson(save));
    expect(restored.hydrogenEnergy).toBe(1234);
  });

  it('round-trips the heat store and the warm-winter streak', () => {
    const save = makeSave();
    save.heatStored = 321;
    save.warmWinterTicks = 7;
    const restored = saveFromJson(saveToJson(save));
    expect(restored.heatStored).toBe(321);
    expect(restored.warmWinterTicks).toBe(7);
  });

  it('round-trips the market trading toggle', () => {
    const save = makeSave();
    save.marketTrading = true;
    expect(saveFromJson(saveToJson(save)).marketTrading).toBe(true);
    expect(saveFromJson(saveToJson(makeSave())).marketTrading).toBeUndefined();
  });

  it('round-trips the smart-meter rollout and the flexible backlog', () => {
    const save = makeSave();
    save.smartMeters = { active: true, metered: 3 };
    save.flexBacklog = 12.5;
    const restored = saveFromJson(saveToJson(save));
    expect(restored.smartMeters).toEqual({ active: true, metered: 3 });
    expect(restored.flexBacklog).toBe(12.5);
  });

  it('round-trips the cumulative flexible-load ticks', () => {
    const save = makeSave();
    save.flexTicks = 123;
    expect(saveFromJson(saveToJson(save)).flexTicks).toBe(123);
  });

  it('accepts an old save without flexTicks', () => {
    expect(saveFromJson(saveToJson(makeSave())).flexTicks).toBeUndefined();
  });

  it('accepts an old save without smartMeters or flexBacklog', () => {
    const restored = saveFromJson(saveToJson(makeSave()));
    expect(restored.smartMeters).toBeUndefined();
    expect(restored.flexBacklog).toBeUndefined();
  });

  it('round-trips the demand-response contract and the shed total', () => {
    const save = makeSave();
    save.demandResponse = { active: true, callBudget: 7.5 };
    save.shedTotal = 456;
    const restored = saveFromJson(saveToJson(save));
    expect(restored.demandResponse).toEqual({ active: true, callBudget: 7.5 });
    expect(restored.shedTotal).toBe(456);
  });

  it('accepts an old save without demandResponse or shedTotal', () => {
    const restored = saveFromJson(saveToJson(makeSave()));
    expect(restored.demandResponse).toBeUndefined();
    expect(restored.shedTotal).toBeUndefined();
  });

  it('round-trips the demand-response contract without a call budget', () => {
    const save = makeSave();
    save.demandResponse = { active: true };
    const restored = saveFromJson(saveToJson(save));
    expect(restored.demandResponse).toEqual({ active: true });
  });

  it('round-trips the per-island pools', () => {
    const save = makeSave();
    save.islandPools = [
      [0, 12.5, 3],
      [7, 0, 4],
    ];
    const restored = saveFromJson(saveToJson(save));
    expect(restored.islandPools).toEqual([
      [0, 12.5, 3],
      [7, 0, 4],
    ]);
  });

  it('drops a malformed islandPools field whole rather than per entry', () => {
    const save = makeSave();
    save.islandPools = [
      [0, 12.5, 3],
      [7, Number.NaN, 4],
    ];
    const restored = saveFromJson(saveToJson(save));
    expect(restored.islandPools).toBeUndefined();
  });

  it('accepts an old save without islandPools', () => {
    expect(saveFromJson(saveToJson(makeSave())).islandPools).toBeUndefined();
  });

  it('round-trips the optional forest layer', () => {
    const save = makeSave();
    const forest = new Uint8Array(save.size * save.size).fill(2);
    save.layers.forest = forest.buffer as ArrayBuffer;
    const restored = saveFromJson(saveToJson(save));
    expect(new Uint8Array(restored.layers.forest!)).toEqual(forest);
    expect(saveFromJson(saveToJson(makeSave())).layers.forest).toBeUndefined();
  });

  it('round-trips the optional geothermal layers', () => {
    const save = makeSave();
    const geothermal = new Uint8Array(save.size * save.size).fill(3);
    const heat = new Uint8Array(save.size * save.size).fill(120);
    save.layers.geothermal = geothermal.buffer as ArrayBuffer;
    save.layers.reservoirHeat = heat.buffer as ArrayBuffer;
    const restored = saveFromJson(saveToJson(save));
    expect(new Uint8Array(restored.layers.geothermal!)).toEqual(geothermal);
    expect(new Uint8Array(restored.layers.reservoirHeat!)).toEqual(heat);
    expect(saveFromJson(saveToJson(makeSave())).layers.geothermal).toBeUndefined();
  });

  it('accepts exports without the terrain layer', () => {
    const save = makeSave();
    const restored = saveFromJson(saveToJson(save));
    expect(restored.layers.terrain).toBeUndefined();
  });

  it('round-trips the optional power line layer', () => {
    const save = makeSave();
    save.layers.powerLine = new Uint8Array(save.size * save.size).fill(LINE_PRESENT)
      .buffer as ArrayBuffer;
    const restored = saveFromJson(saveToJson(save));
    expect(new Uint8Array(restored.layers.powerLine!)).toEqual(
      new Uint8Array(save.layers.powerLine),
    );
  });

  it('accepts exports without the power line layer', () => {
    const restored = saveFromJson(saveToJson(makeSave()));
    expect(restored.layers.powerLine).toBeUndefined();
  });

  it('rejects a wrongly sized power line layer', () => {
    const save = makeSave();
    save.layers.powerLine = new Uint8Array(3).buffer as ArrayBuffer;
    expect(() => saveFromJson(saveToJson(save))).toThrow(/powerLine/);
  });

  it('round-trips the optional elevation layer', () => {
    const save = makeSave();
    save.layers.elevation = new Uint8Array(save.size * save.size).fill(3).buffer as ArrayBuffer;
    const restored = saveFromJson(saveToJson(save));
    expect(new Uint8Array(restored.layers.elevation!)).toEqual(
      new Uint8Array(save.layers.elevation),
    );
  });

  it('accepts exports without the elevation layer', () => {
    const restored = saveFromJson(saveToJson(makeSave()));
    expect(restored.layers.elevation).toBeUndefined();
  });

  it('round-trips the optional road class layer', () => {
    const save = makeSave();
    save.layers.roadClass = new Uint8Array(save.size * save.size).fill(1).buffer as ArrayBuffer;
    const restored = saveFromJson(saveToJson(save));
    expect(new Uint8Array(restored.layers.roadClass!)).toEqual(
      new Uint8Array(save.layers.roadClass),
    );
    expect(saveFromJson(saveToJson(makeSave())).layers.roadClass).toBeUndefined();
  });

  it('round-trips season origin, snowpack and insulation', () => {
    const save = makeSave();
    save.seasonOriginDay = 9;
    save.snowpack = 0.25;
    save.insulation = true;
    const restored = saveFromJson(saveToJson(save));
    expect(restored.seasonOriginDay).toBe(9);
    expect(restored.snowpack).toBe(0.25);
    expect(restored.insulation).toBe(true);
  });

  it('round-trips the sandbox flag', () => {
    const save = makeSave();
    save.sandbox = true;
    expect(saveFromJson(saveToJson(save)).sandbox).toBe(true);
    expect(saveFromJson(saveToJson(makeSave())).sandbox).toBeUndefined();
  });

  it('drops a sandbox flag that is not true', () => {
    const json = JSON.parse(saveToJson(makeSave())) as Record<string, unknown>;
    json.sandbox = 'yes';
    expect(saveFromJson(JSON.stringify(json)).sandbox).toBeUndefined();
  });

  it('round-trips an imported town origin and drops a malformed one', () => {
    const save = makeSave();
    save.origin = { source: 'osm', name: 'Bach & Berg', bbox: [8.65, 48.1, 8.69, 48.13] };
    expect(saveFromJson(saveToJson(save)).origin).toEqual(save.origin);
    expect(saveFromJson(saveToJson(makeSave())).origin).toBeUndefined();
    const json = JSON.parse(saveToJson(save)) as Record<string, unknown>;
    for (const bad of [
      { ...save.origin, source: 'map' },
      { ...save.origin, name: 7 },
      { ...save.origin, bbox: [8.65, 48.1, 8.69] },
      { ...save.origin, bbox: [8.65, 48.1, 8.69, 'north'] },
      'osm',
    ]) {
      json.origin = bad;
      expect(saveFromJson(JSON.stringify(json)).origin).toBeUndefined();
    }
  });

  it('round-trips winter resilience progress', () => {
    const save = makeSave();
    save.winterTicks = 4321;
    expect(saveFromJson(saveToJson(save)).winterTicks).toBe(4321);
  });

  it('accepts exports without winter progress', () => {
    expect(saveFromJson(saveToJson(makeSave())).winterTicks).toBeUndefined();
  });

  it('round-trips summer resilience progress', () => {
    const save = makeSave();
    save.summerTicks = 1234;
    expect(saveFromJson(saveToJson(save)).summerTicks).toBe(1234);
  });

  it('accepts exports without summer progress', () => {
    expect(saveFromJson(saveToJson(makeSave())).summerTicks).toBeUndefined();
  });

  it('round-trips free-flow progress', () => {
    const save = makeSave();
    save.freeFlowTicks = 1234;
    expect(saveFromJson(saveToJson(save)).freeFlowTicks).toBe(1234);
  });

  it('accepts exports without free-flow progress', () => {
    expect(saveFromJson(saveToJson(makeSave())).freeFlowTicks).toBeUndefined();
  });

  it('round-trips wellStockedTicks and leaves it undefined when absent', () => {
    const save = makeSave();
    save.wellStockedTicks = 321;
    expect(saveFromJson(saveToJson(save)).wellStockedTicks).toBe(321);
    expect(saveFromJson(saveToJson(makeSave())).wellStockedTicks).toBeUndefined();
  });

  it('accepts exports without season fields', () => {
    const restored = saveFromJson(saveToJson(makeSave()));
    expect(restored.seasonOriginDay).toBeUndefined();
    expect(restored.snowpack).toBeUndefined();
    expect(restored.insulation).toBeUndefined();
  });

  it('round-trips transitTicks and the busStop layer, leaving both undefined when absent', () => {
    const save = makeSave();
    save.transitTicks = 44;
    save.layers.busStop = new Uint8Array(save.size * save.size).fill(1).buffer as ArrayBuffer;
    const restored = saveFromJson(saveToJson(save));
    expect(restored.transitTicks).toBe(44);
    expect(new Uint8Array(restored.layers.busStop!)).toEqual(new Uint8Array(save.layers.busStop));
    const plain = saveFromJson(saveToJson(makeSave()));
    expect(plain.transitTicks).toBeUndefined();
    expect(plain.layers.busStop).toBeUndefined();
  });

  it('round-trips the optional overpass layer and tolerates its absence', () => {
    const save = makeSave();
    save.layers.overpass = new Uint8Array(save.size * save.size).fill(1).buffer as ArrayBuffer;
    const restored = saveFromJson(saveToJson(save));
    expect(new Uint8Array(restored.layers.overpass!)).toEqual(new Uint8Array(save.layers.overpass));
    const legacy = saveFromJson(saveToJson(makeSave()));
    expect(legacy.layers.overpass).toBeUndefined();
  });

  it('round-trips the optional roadLane layer and tolerates its absence', () => {
    const save = makeSave();
    save.layers.roadLane = new Uint8Array(save.size * save.size).fill(2).buffer as ArrayBuffer;
    const restored = saveFromJson(saveToJson(save));
    expect(new Uint8Array(restored.layers.roadLane!)).toEqual(new Uint8Array(save.layers.roadLane));
    const legacy = saveFromJson(saveToJson(makeSave()));
    expect(legacy.layers.roadLane).toBeUndefined();
  });

  it('round-trips railTicks, the rail layer and a train', () => {
    const save = makeSave();
    save.railTicks = 42;
    save.activeTicks = 7;
    save.layers.rail = new Uint8Array(save.size * save.size).fill(17).buffer as ArrayBuffer;
    const train: SavedTrain = {
      id: 7,
      kind: 1,
      yard: 40,
      yardTrack: 41,
      x: 5.5,
      y: 0.5,
      angle: 1,
      phase: 1,
      stops: [6, 41],
      pickup: 6,
      path: [5, 6],
      pathIndex: 1,
      dwellTicks: 0,
    };
    save.trains = [train];
    const restored = saveFromJson(saveToJson(save));
    expect(restored.railTicks).toBe(42);
    expect(restored.activeTicks).toBe(7);
    expect(new Uint8Array(restored.layers.rail!)).toEqual(new Uint8Array(save.layers.rail));
    expect(restored.trains).toEqual([train]);
  });

  it('parses a save without railTicks, trains or the rail layer without those keys', () => {
    const restored = saveFromJson(saveToJson(makeSave()));
    expect('railTicks' in restored).toBe(false);
    expect('activeTicks' in restored).toBe(false);
    expect('trains' in restored).toBe(false);
    expect(restored.layers.rail).toBeUndefined();
  });

  it('drops a non-finite activeTicks from a hand-edited export', () => {
    const save = makeSave();
    save.activeTicks = 7;
    const raw = JSON.parse(saveToJson(save)) as Record<string, unknown>;
    raw.activeTicks = 'x';
    expect('activeTicks' in saveFromJson(JSON.stringify(raw))).toBe(false);
  });

  it('drops only the malformed train record from a hand-edited export', () => {
    const save = makeSave();
    const goodTrain: SavedTrain = {
      id: 1,
      kind: 0,
      yard: 2,
      yardTrack: 3,
      x: 0,
      y: 0,
      angle: 0,
      phase: 0,
      stops: [],
      pickup: -1,
      path: [],
      pathIndex: 0,
      dwellTicks: 0,
    };
    save.trains = [goodTrain];
    const json = JSON.parse(saveToJson(save));
    json.trains.push({ id: 2 }); // missing every other field
    const restored = saveFromJson(JSON.stringify(json));
    expect(restored.trains).toEqual([goodTrain]);
  });

  it('round-trips the damage layer, intensity and events in flight', () => {
    const save = makeSave();
    save.disasterScale = 1.6;
    save.disasters = {
      nextId: 7,
      cooldownTicks: 42,
      events: [
        {
          id: 6,
          kind: 1,
          severity: 0.8,
          startTick: 100,
          endTick: 180,
          origin: 5,
          tiles: [5, 6],
          intensity: [24, 12],
          active: true,
        },
      ],
    };
    const damage = new Uint8Array(save.size * save.size);
    damage[0] = 9;
    save.layers.damage = damage.buffer as ArrayBuffer;
    const restored = saveFromJson(saveToJson(save));
    expect(restored.disasterScale).toBe(1.6);
    expect(restored.disasters?.events[0].intensity).toEqual([24, 12]);
    expect(new Uint8Array(restored.layers.damage!)[0]).toBe(9);
  });

  it('drops a malformed disasters block instead of loading a broken cooldown', () => {
    // A missing cooldownTicks would become undefined, where both `> 0` and
    // `=== 0` are false: the loaded city would never roll another disaster
    // again. Dropping the whole block is the safe fallback — no events in
    // flight, but future ones can still be scheduled.
    const save = makeSave();
    save.disasterScale = 1;
    const json = JSON.parse(saveToJson(save));
    json.disasters = { nextId: 7, events: [] }; // cooldownTicks missing
    const restored = saveFromJson(JSON.stringify(json));
    expect(restored.disasters).toBeUndefined();
    expect(restored.disasterScale).toBe(1);
  });
});

describe('save game JSON export covers every field', () => {
  it('every SaveGame field survives the JSON round trip', () => {
    const save = fullSave();
    const back = saveFromJson(saveToJson(save));
    for (const key of Object.keys(save) as (keyof SaveGame)[]) {
      if (key !== 'layers') expect(back[key], key).toEqual(save[key]);
    }
    for (const name of SAVE_LAYERS) {
      expect(new Uint8Array(back.layers[name]!), name).toEqual(new Uint8Array(save.layers[name]));
    }
  });

  it('SAVE_LAYERS lists every layer exactly once', () => {
    expect(new Set(SAVE_LAYERS).size).toBe(SAVE_LAYERS.length);
    expect([...SAVE_LAYERS].sort()).toEqual(Object.keys(fullSave().layers).sort());
  });

  it('keeps the scenario, a credit and an ordinance through export and import', () => {
    const save = fullSave();
    const state = deserializeState(saveFromJson(saveToJson(save)));
    expect(state.scenario?.id).toBe(SCENARIO_IDS[0]);
    expect(state.finance.credits.length).toBe(1);
    expect(state.policies[POLICY_IDS[0]]).toBe(true);
  });

  it('keeps the rooftop-PV mandate markers', () => {
    const save = makeSave();
    const marks = new Uint8Array(save.size * save.size);
    marks[3] = 1;
    save.layers.pvMandated = marks.buffer as ArrayBuffer;
    const restored = saveFromJson(saveToJson(save));
    expect(new Uint8Array(restored.layers.pvMandated!)[3]).toBe(1);
  });

  it('drops malformed policies, rules, scenario and finance instead of throwing', () => {
    const json = JSON.parse(saveToJson(makeSave()));
    json.policies = { bogus: true, [POLICY_IDS[0]]: 'yes' };
    json.rules = { startSeason: 'monsoon' };
    json.scenario = { id: 'x' };
    json.finance = 7;
    const restored = saveFromJson(JSON.stringify(json));
    expect(restored.policies).toEqual({});
    expect(restored.rules).toBeUndefined();
    expect(restored.scenario).toBeUndefined();
    expect(restored.finance).toBeUndefined();
    expect(restored).not.toHaveProperty('rules');
  });

  it('rejects rules with a negative import capacity and keeps valid ones', () => {
    const json = JSON.parse(saveToJson(makeSave()));
    json.rules = { importCapacityFactor: -1, startSeason: 'winter' };
    expect(saveFromJson(JSON.stringify(json)).rules).toBeUndefined();
    json.rules = { importCapacityFactor: 0.5, startSeason: 'winter', extra: 1 };
    expect(saveFromJson(JSON.stringify(json)).rules).toEqual({
      importCapacityFactor: 0.5,
      startSeason: 'winter',
    });
  });

  it('drops a scenario with a non-finite sample or a bad status', () => {
    const save = fullSave();
    const json = JSON.parse(saveToJson(save));
    json.scenario = { ...json.scenario, status: 'paused' };
    expect(saveFromJson(JSON.stringify(json)).scenario).toBeUndefined();
    json.scenario = { ...save.scenario, samples: { renewable: [1, 'x'] } };
    expect(saveFromJson(JSON.stringify(json)).scenario).toBeUndefined();
    json.scenario = { ...save.scenario, today: { ...save.scenario.today, ticks: null } };
    expect(saveFromJson(JSON.stringify(json)).scenario).toBeUndefined();
    json.scenario = { ...save.scenario, endedTick: 'soon' };
    expect(saveFromJson(JSON.stringify(json)).scenario).toBeUndefined();
  });
});

describe('island pool outage', () => {
  it('keeps an island pool outage and rejects a malformed one', () => {
    const save = fullSave();
    save.islandPools = [
      [1, 0, 10, [1, 0.5, 20, 7]],
      [2, 0, 10],
    ];
    expect(saveFromJson(saveToJson(save)).islandPools).toEqual(save.islandPools);
    const bad = JSON.parse(saveToJson(save));
    bad.islandPools = [[1, 0, 10, [1, 'x', 20, 7]]];
    expect(saveFromJson(JSON.stringify(bad)).islandPools).toBeUndefined();
  });
});
