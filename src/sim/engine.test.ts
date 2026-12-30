import { describe, expect, it } from 'vitest';
import { BALANCE, TICKS_PER_DAY } from '../shared/constants.ts';
import { tileIndex, tileX, tileY } from '../shared/grid.ts';
import {
  PlantType,
  SupplyStatus,
  Terrain,
  VehicleKind,
  WAGON_ID_OFFSET,
  type Speed,
  type VehicleState,
  Zone,
} from '../shared/types.ts';
import { SimEngine } from './engine.ts';
import { buildRail } from './rail.ts';
import { BusPhase, TileType, TrainKind, TrainPhase, VanPhase } from './state.ts';
import { buildStats, timeOfDay, dayNumber } from './tick.ts';
import { placePlant } from './energy.ts';
import { buildPowerLines } from './powerLines.ts';
import { buildRoads } from './roads.ts';
import { leadingPoint, locomotiveAngle, runningTrains, trailingPoint, wagonsOf } from './trains.ts';
import { ticksAtHour } from './vehicles.ts';

function makeEngine(seed = 42, size = 16): SimEngine {
  return new SimEngine(seed, size);
}

describe('SimEngine basics', () => {
  it('starts with the configured funds and default tax rate', () => {
    const engine = makeEngine();
    expect(engine.state.money).toBe(BALANCE.startingMoney);
    expect(engine.state.taxRate).toBe(BALANCE.tax.defaultRate);
  });

  it('advances the tick counter', () => {
    const engine = makeEngine();
    const first = engine.tick();
    const second = engine.tick();
    expect(first.type).toBe('tick');
    if (first.type === 'tick' && second.type === 'tick') {
      expect(first.stats.tick).toBe(1);
      expect(second.stats.tick).toBe(2);
    }
  });

  it('changes speed via command', () => {
    const engine = makeEngine();
    engine.applyCommand({ type: 'setSpeed', speed: 3 });
    expect(engine.state.speed).toBe(3);
    engine.applyCommand({ type: 'setSpeed', speed: 0 });
    expect(engine.state.speed).toBe(0);
    engine.applyCommand({ type: 'setSpeed', speed: 6 });
    expect(engine.state.speed).toBe(6);
  });

  it('ignores a speed outside the speed table', () => {
    const engine = makeEngine();
    engine.applyCommand({ type: 'setSpeed', speed: 3 });
    engine.applyCommand({ type: 'setSpeed', speed: 2 as Speed });
    expect(engine.state.speed).toBe(3);
  });

  it('clamps the tax rate to the allowed range', () => {
    const engine = makeEngine();
    engine.applyCommand({ type: 'setTaxRate', rate: 0.9 });
    expect(engine.state.taxRate).toBe(BALANCE.tax.maxRate);
    engine.applyCommand({ type: 'setTaxRate', rate: -0.5 });
    expect(engine.state.taxRate).toBe(0);
  });

  it('starts and pauses the smart-meter rollout and flushes stats', () => {
    const engine = makeEngine();
    engine.applyCommand({ type: 'setSmartMeterRollout', active: true });
    expect(engine.state.smartMeters.active).toBe(true);
    const flushed = engine.flush();
    if (flushed?.type !== 'tick') throw new Error('expected a tick event');
    expect(flushed.stats.budget.smartMeters).toBe(0);
    engine.applyCommand({ type: 'setSmartMeterRollout', active: false });
    expect(engine.state.smartMeters.active).toBe(false);
  });

  it('setDemandResponse signs and ends the contract', () => {
    const engine = makeEngine();
    engine.applyCommand({ type: 'setDemandResponse', active: true });
    expect(engine.state.demandResponse.active).toBe(true);
    engine.applyCommand({ type: 'setDemandResponse', active: false });
    expect(engine.state.demandResponse.active).toBe(false);
  });

  it('toggles market trading', () => {
    const engine = makeEngine();
    engine.applyCommand({ type: 'setMarketTrading', enabled: true });
    expect(engine.state.marketTrading).toBe(true);
  });

  it('is deterministic: same seed produces identical stats over time', () => {
    const a = makeEngine(1234);
    const b = makeEngine(1234);
    for (let i = 0; i < 200; i++) {
      const ea = a.tick();
      const eb = b.tick();
      if (ea.type === 'tick' && eb.type === 'tick') {
        expect(ea.stats).toEqual(eb.stats);
      }
    }
  });

  it('produces save data on request and restores from it', () => {
    const engine = makeEngine(7, 16);
    for (let i = 0; i < 10; i++) engine.tick();
    const events = engine.applyCommand({ type: 'requestSave' });
    expect(events).toHaveLength(1);
    const event = events[0]!;
    expect(event.type).toBe('saveData');
    if (event.type !== 'saveData') return;

    const restored = makeEngine(0, 4);
    restored.applyCommand({ type: 'init', seed: 7, size: 16, save: event.save });
    expect(restored.state.tick).toBe(10);
    expect(restored.state.money).toBe(engine.state.money);
    expect(restored.state.size).toBe(16);
    // Loading marks the whole grid dirty so the renderer redraws everything.
    const tickEvent = restored.tick();
    if (tickEvent.type === 'tick') {
      expect(tickEvent.diffs.length).toBe(16 * 16);
    }
  });

  it('init founds a city with grid frequency only when asked', () => {
    const on = makeEngine(3, 16);
    on.applyCommand({ type: 'init', seed: 3, size: 16, gridFrequency: true });
    expect(on.state.gridFrequency).toBe(true);
    const off = makeEngine(3, 16);
    off.applyCommand({ type: 'init', seed: 3, size: 16 });
    expect(off.state.gridFrequency).toBe(false);
  });

  it('re-inits into a fresh state without a save', () => {
    const engine = makeEngine(1, 8);
    engine.tick();
    engine.applyCommand({ type: 'init', seed: 2, size: 8 });
    expect(engine.state.tick).toBe(0);
    expect(engine.state.seed).toBe(2);
  });

  it('generates water on a fresh init but not when loading a save', () => {
    const engine = makeEngine(1, 48);
    engine.applyCommand({ type: 'init', seed: 2, size: 48 });
    const water = engine.state.layers.terrain.filter((t) => t !== 0).length;
    expect(water).toBeGreaterThan(40);
    const first = engine.tick();
    if (first.type !== 'tick') throw new Error('expected tick');
    expect(first.diffs.some((d) => d.terrain !== 0)).toBe(true);

    // Loading a save restores its terrain exactly instead of regenerating
    // it. SimEngine's constructor never calls generateWater, so a fresh
    // engine's terrain is all-land: deterministic, non-generated ground
    // truth to hand-set a single river tile on.
    const source = makeEngine(1, 48);
    source.state.layers.terrain[0] = Terrain.River;
    const events = source.applyCommand({ type: 'requestSave' });
    const saveEvent = events[0]!;
    if (saveEvent.type !== 'saveData') throw new Error('expected saveData');

    engine.applyCommand({ type: 'init', seed: 1, size: 48, save: saveEvent.save });
    const loadedWater = engine.state.layers.terrain.filter((t) => t !== Terrain.Land).length;
    expect(loadedWater).toBe(1);
    expect(engine.state.layers.terrain[0]).toBe(Terrain.River);
  });

  it('init with a scenario ignores seed and size from the command', () => {
    const engine = new SimEngine(7, 16);
    engine.applyCommand({ type: 'init', seed: 7, size: 16, scenario: 'island' });
    expect(engine.state.size).toBe(BALANCE.scenarios.island.size);
    expect(engine.state.scenario?.id).toBe('island');
  });

  it('init generates terrain before water', () => {
    const engine = new SimEngine(1, 48);
    engine.applyCommand({ type: 'init', seed: 9, size: 48 });
    const { elevation, terrain } = engine.state.layers;
    expect(elevation.some((v) => v > 0)).toBe(true);
    expect(terrain.some((v) => v !== Terrain.Land)).toBe(true);
    // Only true when terrain generation ran before water: a lake sunk into
    // real relief shares one uniform elevation with the engine's state.
    for (let i = 0; i < terrain.length; i++) {
      if (terrain[i] === Terrain.Lake) expect(elevation[i]).toBe(engine.state.lakeLevel);
    }
  });

  it('reports dispatchable biogas capacity in the energy stats', () => {
    const engine = new SimEngine(1, 16);
    engine.applyCommand({ type: 'init', seed: 1, size: 16 });
    let event = engine.tick();
    if (event.type !== 'tick') throw new Error('expected tick event');
    expect(event.stats.energy.biogasCapacity).toBe(0);

    engine.state.money = 1e9;
    // Flatten the generated relief so cliffs can't reject the fixed tile.
    engine.state.layers.elevation.fill(0);
    engine.applyCommand({
      type: 'placePlant',
      tile: tileIndex(2, 2, 16),
      plant: PlantType.BiogasPlant,
    });
    event = engine.tick();
    if (event.type !== 'tick') throw new Error('expected tick event');
    expect(event.stats.energy.biogasCapacity).toBe(BALANCE.energy.biogasMaxOutput);
  });

  it('a legacy save loads into a supplied city', () => {
    const engine = new SimEngine(3, 16);
    engine.applyCommand({ type: 'init', seed: 3, size: 16 });
    engine.state.money = 1e9;
    const road = Array.from({ length: 8 }, (_, x) => tileIndex(x + 2, 8, 16));
    engine.applyCommand({ type: 'buildRoad', tiles: road });
    engine.applyCommand({
      type: 'placePlant',
      tile: tileIndex(2, 7, 16),
      plant: PlantType.WindTurbine,
    });
    engine.state.layers.zone[tileIndex(9, 9, 16)] = 1;
    engine.state.layers.density[tileIndex(9, 9, 16)] = 1;
    const events = engine.applyCommand({ type: 'requestSave' });
    const save = events[0].type === 'saveData' ? events[0].save : null;
    if (!save) throw new Error('expected save data');
    delete save.layers.powerLine;

    const restored = new SimEngine(0, 4);
    restored.applyCommand({ type: 'init', seed: 3, size: 16, save });
    restored.state.weather.windSpeed = 1;
    restored.tick();
    expect(restored.state.layers.supplied[tileIndex(9, 9, 16)]).not.toBe(0); // not NotConnected
  });

  it('reports the season in stats and advances it with the days', () => {
    const engine = makeEngine();
    // A road tile guarantees at least one diff on the first tick (an
    // untouched city produces none) so the services wiring below has a
    // TileDiff to check.
    buildRoads(engine.state, [tileIndex(0, 0, 16)]);
    const first = engine.tick();
    if (first.type !== 'tick') throw new Error('expected tick');
    expect(first.stats.season.season).toBe('spring');
    expect(first.stats.season.dayOfSeason).toBe(1);
    expect(first.stats.season.year).toBe(1);
    expect(first.stats.insulation).toBe(false);
    expect(first.stats.energy.consumption.heating).toBe(0);
    expect(first.stats.energy.consumption.cooling).toBe(0);
    expect(first.stats.services).toEqual({ fire: 1, police: 1 });
    expect(first.stats.counts.avenueTiles).toBe(0);
    expect(first.stats.traffic).toEqual({ congestion: 1, driving: 0, avenueShare: 0 });
    expect(first.stats.deliveries).toEqual({
      suppliedShare: 1,
      shops: 0,
      driving: 0,
      depots: 0,
      factories: 0,
      localShare: 1,
      depotsRailSupplied: 0,
    });
    expect(first.stats.transit).toEqual({
      riderShare: 0,
      riders: 0,
      busRiders: 0,
      railRiders: 0,
      walkRiders: 0,
      bikeRiders: 0,
      commuters: 0,
      driving: 0,
      stops: 0,
      stopsServed: 0,
      depots: 0,
    });
    expect(first.stats.budget.busStops).toBe(0);
    expect(first.stats.budget.busStopUpkeep).toBe(0);
    expect(first.diffs[0].busStop).toBe(0);
    expect(first.diffs[0].stopState).toBe(0);
    expect(first.diffs[0].transitCover).toBe(0);
    expect(first.stats.counts.depots).toBe(0);
    expect(first.stats.budget.avenueTiles).toBe(0);
    expect(first.stats.budget.avenueUpkeep).toBe(0);
    expect(first.diffs[0].services).toBe(0);
    expect(first.diffs[0].trafficLoad).toBe(0);
    expect(first.diffs[0].deliveryState).toBe(0);
    engine.state.tick = TICKS_PER_DAY * BALANCE.seasons.daysPerSeason - 1;
    const next = engine.tick();
    if (next.type !== 'tick') throw new Error('expected tick');
    expect(next.stats.season.season).toBe('summer');
    expect(next.stats.season.dayOfSeason).toBe(1);
  });

  it('driving vans are sent to the renderer with kind Van', () => {
    const engine = new SimEngine(1, 24);
    // stepTick's syncFleet keeps only vans whose depot and parking road exist.
    const depot = tileIndex(2, 2, 24);
    const road = tileIndex(2, 3, 24);
    engine.state.layers.tileType[depot] = TileType.Plant;
    engine.state.layers.plantType[depot] = PlantType.LogisticsDepot;
    engine.state.layers.tileType[road] = TileType.Road;
    engine.state.vans.push({
      id: 5,
      depot,
      depotRoad: road,
      x: 2.5,
      y: 3.5,
      angle: 0,
      phase: VanPhase.Unloading,
      stops: [road],
      pickup: -1,
      path: [],
      pathIndex: 0,
      charge: 1,
      charging: false,
      waitTicks: 0,
      dwellTicks: 50,
    });
    const event = engine.tick();
    if (event.type !== 'tick') throw new Error('expected tick');
    const vans = event.vehicles.filter((v) => v.kind === VehicleKind.Van);
    expect(vans).toEqual([{ id: 5, x: 2.5, y: 3.5, angle: 0, kind: VehicleKind.Van }]);
    // syncFleet topped the fleet up to vansPerDepot; the parked ones are not rendered.
    expect(engine.state.vans).toHaveLength(BALANCE.deliveries.vansPerDepot);
  });

  it('driving buses are sent to the renderer with kind Bus', () => {
    const engine = new SimEngine(1, 24);
    const depot = tileIndex(2, 2, 24);
    const road = tileIndex(2, 3, 24);
    engine.state.layers.tileType[depot] = TileType.Plant;
    engine.state.layers.plantType[depot] = PlantType.BusDepot;
    engine.state.layers.tileType[road] = TileType.Road;
    engine.state.buses.push({
      id: 8,
      depot,
      depotRoad: road,
      x: 2.5,
      y: 3.5,
      angle: 0,
      phase: BusPhase.Boarding,
      stops: [road],
      path: [],
      pathIndex: 0,
      charge: 1,
      charging: false,
      waitTicks: 0,
      dwellTicks: 50,
    });
    const event = engine.tick();
    if (event.type !== 'tick') throw new Error('expected tick');
    const buses = event.vehicles.filter((v) => v.kind === VehicleKind.Bus);
    expect(buses).toEqual([{ id: 8, x: 2.5, y: 3.5, angle: 0, kind: VehicleKind.Bus }]);
    expect(engine.state.buses).toHaveLength(BALANCE.transit.busesPerDepot);
  });

  it('sends running trains to the renderer as a locomotive plus its trailing wagons', () => {
    const engine = new SimEngine(1, 32);
    const { state } = engine;
    const at = (x: number, y: number) => tileIndex(x, y, 32);
    state.money = 1e9;
    // Same rail town as src/sim/trains.test.ts' railTown fixture: track
    // along y = 10, a road along y = 8, a powered yard, two stations and
    // a terminal with a powered factory and one with a depot.
    buildRail(
      state,
      Array.from({ length: 27 }, (_, i) => at(i + 2, 10)),
    );
    buildRoads(
      state,
      Array.from({ length: 27 }, (_, i) => at(i + 2, 8)),
    );
    buildPowerLines(state, [at(4, 12), at(5, 12), at(6, 12)]);
    placePlant(state, at(7, 12), PlantType.SolarFarm);
    placePlant(state, at(4, 11), PlantType.RailYard);
    placePlant(state, at(10, 9), PlantType.TrainStation);
    placePlant(state, at(24, 9), PlantType.TrainStation);
    placePlant(state, at(16, 11), PlantType.FreightTerminal);
    state.layers.zone[at(18, 13)] = Zone.Industrial;
    state.layers.density[at(18, 13)] = 1;
    state.layers.supplied[at(18, 13)] = SupplyStatus.Supplied;
    placePlant(state, at(26, 11), PlantType.FreightTerminal);
    buildRoads(state, [at(27, 14)]);
    placePlant(state, at(27, 13), PlantType.LogisticsDepot);

    // Inside the operating window, like trainsStep's own test: both
    // stations and the depot are served well before tick 50.
    state.tick =
      Math.floor(state.tick / TICKS_PER_DAY) * TICKS_PER_DAY +
      ticksAtHour(BALANCE.rail.windowStartHour);

    let event = engine.tick();
    for (let i = 1; i < 50 && runningTrains(state).length === 0; i++) {
      event = engine.tick();
    }
    if (event.type !== 'tick') throw new Error('expected tick');
    const running = runningTrains(state);
    expect(running.length).toBeGreaterThan(0);

    const checkTrains = (vehicles: VehicleState[]): void => {
      for (const train of runningTrains(state)) {
        const freight = train.kind === TrainKind.Freight;
        const locoKind = freight ? VehicleKind.FreightLocomotive : VehicleKind.Locomotive;
        const wagonKind = freight ? VehicleKind.FreightWagon : VehicleKind.Wagon;
        const n = wagonsOf(train);
        expect(vehicles.filter((v) => v.id === train.id)).toEqual([
          {
            id: train.id,
            x: train.x,
            y: train.y,
            angle: locomotiveAngle(state, train),
            kind: locoKind,
            ...(train.pushing ? { tail: true } : { lead: true }),
          },
        ]);
        for (let k = 1; k <= n; k++) {
          const gap = k * BALANCE.rail.wagonGap;
          const wagon = train.pushing
            ? leadingPoint(state, train, gap)
            : trailingPoint(state, train, gap);
          const flags = k === n ? (train.pushing ? { lead: true } : { tail: true }) : {};
          expect(vehicles.filter((v) => v.id === train.id + k * WAGON_ID_OFFSET)).toEqual([
            {
              id: train.id + k * WAGON_ID_OFFSET,
              x: wagon.x,
              y: wagon.y,
              angle: wagon.angle,
              kind: wagonKind,
              ...flags,
            },
          ]);
        }
        const ofTrain = vehicles.filter((v) => v.id % WAGON_ID_OFFSET === train.id);
        expect(ofTrain.filter((v) => v.lead)).toHaveLength(1);
        expect(ofTrain.filter((v) => v.tail)).toHaveLength(1);
      }
    };
    checkTrains(event.vehicles);

    // Run on until a train pushes after a terminus reversal: lights and wagons follow.
    for (let i = 0; i < 1200 && !state.trains.some((t) => t.pushing); i++) event = engine.tick();
    if (event.type !== 'tick') throw new Error('expected tick');
    expect(state.trains.some((t) => t.pushing && t.phase === TrainPhase.Running)).toBe(true);
    checkTrains(event.vehicles);

    // The reversal that just flipped `pushing` planned a new leg (new path,
    // phase Running) but left x/y/angle at the halt until `advanceTrain`
    // next runs it: train.angle still faces the old (now trailing)
    // direction for this one tick, while the drawn locomotive already
    // faces the next path tile — the direction the consist is actually
    // about to run. A fresh leg starts with a zero-distance hop onto the
    // tile the train already stands on (see advanceTrain), so the first
    // tile that actually differs is found by skipping those, independent
    // of locomotiveAngle's own implementation.
    const reversed = state.trains.find((t) => t.pushing && t.phase === TrainPhase.Running)!;
    let expectedAngle: number | undefined;
    for (let i = reversed.pathIndex; i < reversed.path.length; i++) {
      const dx = tileX(reversed.path[i], 32) + 0.5 - reversed.x;
      const dy = tileY(reversed.path[i], 32) + 0.5 - reversed.y;
      if (Math.hypot(dx, dy) > 1e-6) {
        expectedAngle = Math.atan2(dy, dx);
        break;
      }
    }
    expect(expectedAngle).not.toBeUndefined();
    const drawnAngle = locomotiveAngle(state, reversed);
    expect(drawnAngle).toBeCloseTo(expectedAngle!, 6);
    // Far enough from the old heading that this is a real difference, not
    // interpolation noise.
    let delta = drawnAngle - reversed.angle;
    while (delta > Math.PI) delta -= 2 * Math.PI;
    while (delta < -Math.PI) delta += 2 * Math.PI;
    expect(Math.abs(delta)).toBeGreaterThan(0.1);

    // Parked trains (not out of the yard) produce no vehicle entries at all.
    const parked = state.trains.filter((t) => t.phase === TrainPhase.Parked);
    for (const train of parked) {
      expect(event.vehicles.some((v) => v.id === train.id)).toBe(false);
      const n = wagonsOf(train);
      for (let k = 1; k <= n; k++) {
        expect(event.vehicles.some((v) => v.id === train.id + k * WAGON_ID_OFFSET)).toBe(false);
      }
    }
  });

  it('reports the cooling load in stats on a hot summer afternoon', () => {
    const engine = makeEngine();
    const at = (x: number, y: number) => tileIndex(x, y, 16);
    const { comfortTemperature } = BALANCE.seasons.cooling;
    // Same powered block as the energy tests: turbine, one residential
    // building next to it, a power line tile touching both.
    placePlant(engine.state, at(5, 5), PlantType.WindTurbine);
    engine.state.layers.zone[at(6, 5)] = Zone.Residential;
    engine.state.layers.density[at(6, 5)] = 2;
    buildPowerLines(engine.state, [at(6, 6)]);
    // Midsummer, warmest hour of the day (see BALANCE.seasons.coldestTime + 0.5).
    engine.state.seasonOriginDay = -Math.floor(BALANCE.seasons.daysPerSeason * 1.5);
    engine.state.tick = Math.floor(TICKS_PER_DAY * 0.7);
    const hot = engine.tick();
    if (hot.type !== 'tick') throw new Error('expected tick');
    expect(hot.stats.season.season).toBe('summer');
    expect(hot.stats.season.temperature).toBeGreaterThan(comfortTemperature);
    expect(hot.stats.energy.consumption.cooling).toBeGreaterThan(0);
    expect(hot.stats.energy.consumption.heating).toBe(0);
  });

  it('sells building insulation once', () => {
    const engine = makeEngine();
    const before = engine.state.money;
    expect(engine.applyCommand({ type: 'buyInsulation' })).toEqual([]);
    expect(engine.state.insulation).toBe(true);
    expect(engine.state.money).toBe(before - BALANCE.costs.insulation);
    expect(engine.applyCommand({ type: 'buyInsulation' })).toEqual([
      { type: 'rejected', reason: 'alreadyInsulated' },
    ]);
    expect(engine.state.money).toBe(before - BALANCE.costs.insulation);
  });

  it('flushes stats after a command that changes no tiles', () => {
    const engine = makeEngine();
    const before = engine.state.money;
    engine.applyCommand({ type: 'buyInsulation' });
    const flushed = engine.flush();
    if (flushed?.type !== 'tick') throw new Error('expected a tick event');
    expect(flushed.stats.insulation).toBe(true);
    expect(flushed.stats.money).toBe(before - BALANCE.costs.insulation);
    // The pending stats change is consumed by the first flush.
    expect(engine.flush()).toBeNull();
  });

  it('flushes the island numbers of a ring built while paused', () => {
    const engine = makeEngine();
    const size = engine.state.size;
    const tile = (x: number, y: number) => tileIndex(x, y, size);
    engine.applyCommand({ type: 'setSpeed', speed: 0 });
    engine.state.money = 1e9;
    engine.applyCommand({ type: 'placePlant', tile: tile(4, 4), plant: PlantType.SolarFarm });
    engine.applyCommand({ type: 'buildPowerLine', tiles: [tile(5, 4), tile(6, 4)] });
    const flushed = engine.flush();
    if (flushed?.type !== 'tick') throw new Error('expected a tick event');
    // A bare tile inside the new supply ring: nothing dirties it but the
    // grid recompute, so without one the overlay would stay stale until
    // the next command or tick.
    const bare = flushed.diffs.find((d) => d.index === tile(6, 6));
    expect(bare?.island).toBeGreaterThan(0);
  });

  it('flushes stats after a tax rate change', () => {
    const engine = makeEngine();
    engine.applyCommand({ type: 'setTaxRate', rate: 0.2 });
    const flushed = engine.flush();
    if (flushed?.type !== 'tick') throw new Error('expected a tick event');
    expect(flushed.stats.taxRate).toBeCloseTo(0.2);
    expect(engine.flush()).toBeNull();
  });

  it('rejects insulation when the city cannot afford it', () => {
    const engine = makeEngine();
    engine.state.money = BALANCE.costs.insulation - 1;
    expect(engine.applyCommand({ type: 'buyInsulation' })).toEqual([
      { type: 'rejected', reason: 'notEnoughMoney' },
    ]);
    expect(engine.state.insulation).toBe(false);
  });

  it('builds bus stops through the buildBusStop command and rejects off-road tiles', () => {
    const engine = makeEngine();
    const road = tileIndex(3, 3, 16);
    buildRoads(engine.state, [road]);
    expect(engine.applyCommand({ type: 'buildBusStop', tiles: [road] })).toEqual([]);
    expect(engine.state.layers.busStop[road]).toBe(1);
    expect(engine.applyCommand({ type: 'buildBusStop', tiles: [tileIndex(9, 9, 16)] })).toEqual([
      { type: 'rejected', reason: 'needsRoadTile' },
    ]);
  });

  it('applies the chosen disaster intensity to a new city', () => {
    const engine = new SimEngine(1, 32);
    engine.applyCommand({ type: 'init', seed: 1, size: 32, disasterScale: 0 });
    expect(engine.state.disasterScale).toBe(0);
  });

  // createSimState itself defaults to off (see state.test assertions in
  // disasters.test.ts) so tests never run with disasters on by accident;
  // a real new city still needs normal intensity when a caller (the
  // new-game dialog, or an agent) omits the field entirely.
  it('defaults a new city to normal disaster intensity when the caller omits it', () => {
    const engine = new SimEngine(1, 32);
    engine.applyCommand({ type: 'init', seed: 1, size: 32 });
    expect(engine.state.disasterScale).toBe(1);
  });
});

describe('SimEngine sandbox init', () => {
  it('founds a free city as a sandbox when asked', () => {
    const engine = new SimEngine(1, 32);
    engine.applyCommand({ type: 'init', seed: 1, size: 32, sandbox: true });
    expect(engine.state.sandbox).toBe(true);
    expect(engine.state.money).toBe(BALANCE.sandbox.treasury);
  });

  it('a free city without the flag is no sandbox', () => {
    const engine = new SimEngine(1, 32);
    engine.applyCommand({ type: 'init', seed: 1, size: 32 });
    expect(engine.state.sandbox).toBe(false);
    expect(engine.state.money).toBe(BALANCE.startingMoney);
  });

  it('ignores the sandbox flag for a scenario', () => {
    const engine = new SimEngine(7, 16);
    engine.applyCommand({ type: 'init', seed: 7, size: 16, scenario: 'island', sandbox: true });
    expect(engine.state.sandbox).toBe(false);
    expect(engine.state.money).toBe(BALANCE.scenarios.island.startingMoney);
  });

  it('ignores the sandbox flag when loading a save', () => {
    const source = new SimEngine(3, 16);
    const event = source.applyCommand({ type: 'requestSave' })[0]!;
    if (event.type !== 'saveData') throw new Error('expected saveData');
    const engine = new SimEngine(0, 4);
    engine.applyCommand({ type: 'init', seed: 3, size: 16, save: event.save, sandbox: true });
    expect(engine.state.sandbox).toBe(false);
    expect(engine.state.money).toBe(source.state.money);
  });

  it('a sandbox save round-trips through the engine', () => {
    const source = new SimEngine(3, 16);
    source.applyCommand({ type: 'init', seed: 3, size: 16, sandbox: true });
    source.tick();
    const event = source.applyCommand({ type: 'requestSave' })[0]!;
    if (event.type !== 'saveData') throw new Error('expected saveData');
    expect(event.save.sandbox).toBe(true);
    const engine = new SimEngine(0, 4);
    engine.applyCommand({ type: 'init', seed: 3, size: 16, save: event.save });
    expect(engine.state.sandbox).toBe(true);
    expect(engine.state.money).toBe(BALANCE.sandbox.treasury);
  });
});

describe('time helpers', () => {
  it('wraps time of day over the day length', () => {
    expect(timeOfDay(0)).toBe(0);
    expect(timeOfDay(TICKS_PER_DAY / 2)).toBe(0.5);
    expect(timeOfDay(TICKS_PER_DAY)).toBe(0);
  });

  it('counts days', () => {
    expect(dayNumber(0)).toBe(0);
    expect(dayNumber(TICKS_PER_DAY * 3 + 5)).toBe(3);
  });
});

it('setPolicy toggles an ordinance and the stats report it', () => {
  const engine = new SimEngine(1, 16);
  engine.applyCommand({ type: 'init', seed: 1, size: 16 });
  engine.applyCommand({ type: 'setPolicy', id: 'speedLimit', active: true });
  expect(engine.state.policies.speedLimit).toBe(true);
  const stats = buildStats(engine.state);
  expect(stats.policies.active.speedLimit).toBe(true);
  expect(stats.policies.dailyCost).toBe(BALANCE.policies.speedLimit.dailyCost);
  expect(stats.policies.happiness).toBeCloseTo(BALANCE.policies.speedLimit.happiness);
  engine.applyCommand({ type: 'setPolicy', id: 'speedLimit', active: false });
  expect(buildStats(engine.state).policies.dailyCost).toBe(0);
});

describe('SimEngine finance', () => {
  it('takes a loan and shows it in the stats', () => {
    const engine = makeEngine();
    const before = engine.state.money;
    expect(engine.applyCommand({ type: 'takeCredit', kind: 'loan', amount: 5_000 })).toEqual([]);
    expect(engine.state.money).toBe(before + 5_000);
    expect(engine.state.statsDirty).toBe(true);
    const { finance } = buildStats(engine.state);
    expect(finance.debt).toBe(5_000);
    expect(finance.credits).toHaveLength(1);
    expect(finance.credits[0]).toMatchObject({
      kind: 'loan',
      outstanding: 5_000,
      daysLeft: BALANCE.finance.credit.loan.termDays,
      repayable: true,
    });
  });

  it('reports the rejection reason of a refused credit', () => {
    const engine = makeEngine();
    expect(engine.applyCommand({ type: 'takeCredit', kind: 'loan', amount: 1234 })).toEqual([
      { type: 'rejected', reason: 'invalidAmount' },
    ]);
    engine.state.finance.rating = 'D';
    expect(engine.applyCommand({ type: 'takeCredit', kind: 'loan', amount: 5_000 })).toEqual([
      { type: 'rejected', reason: 'creditRefused' },
    ]);
  });

  it('repays a loan early but never a bond', () => {
    const engine = makeEngine();
    engine.state.money = 1_000_000;
    // Enough income that the cap admits a bond.
    engine.state.finance.incomeWindow = [10_000];
    engine.applyCommand({ type: 'takeCredit', kind: 'loan', amount: 5_000 });
    engine.applyCommand({ type: 'takeCredit', kind: 'bond', amount: 50_000 });
    const [loan, bond] = engine.state.finance.credits;
    expect(buildStats(engine.state).finance.credits[1].repayable).toBe(false);
    expect(engine.applyCommand({ type: 'repayCredit', id: bond.id })).toEqual([
      { type: 'rejected', reason: 'notRepayable' },
    ]);
    expect(engine.applyCommand({ type: 'repayCredit', id: loan.id })).toEqual([]);
    expect(engine.applyCommand({ type: 'repayCredit', id: 999 })).toEqual([
      { type: 'rejected', reason: 'unknownCredit' },
    ]);
    expect(engine.state.finance.credits.map((credit) => credit.kind)).toEqual(['bond']);
  });

  it('sets the grid fee, clamped', () => {
    const engine = makeEngine();
    engine.applyCommand({ type: 'setGridFee', rate: 99 });
    expect(engine.state.finance.gridFee).toBe(BALANCE.finance.gridFee.maxRate);
    const stats = buildStats(engine.state);
    expect(stats.finance.gridFee).toBe(BALANCE.finance.gridFee.maxRate);
    expect(stats.finance.gridFeeHappiness).toBeLessThan(0);
  });

  it('offers credit by rating and debt cap', () => {
    const engine = makeEngine();
    const { credit } = BALANCE.finance;
    let { finance } = buildStats(engine.state);
    expect(finance.rating).toBe('A');
    expect(finance.debtCap).toBe(credit.debtCapDays * credit.minIncomeBase);
    expect(finance.grantPot).toBe(BALANCE.finance.grant.annualPot);
    expect(finance.grantRemaining).toBe(BALANCE.finance.grant.annualPot);
    const loan = finance.offers.find((offer) => offer.kind === 'loan')!;
    expect(loan.amounts).toEqual(credit.loan.amounts);
    expect(loan.ratePerYear).toBe(credit.loan.ratePerYear);
    expect(loan.termDays).toBe(credit.loan.termDays);
    expect(loan.available[5_000]).toBeNull();
    // 100_000 exceeds the cap of 30 days of the 1_000 income floor.
    const bond = finance.offers.find((offer) => offer.kind === 'bond')!;
    expect(bond.available[100_000]).toBe('creditLimit');

    engine.state.finance.rating = 'C';
    finance = buildStats(engine.state).finance;
    expect(finance.offers[0].ratePerYear).toBe(
      credit.loan.ratePerYear + BALANCE.finance.rating.spread.C,
    );
    engine.state.finance.rating = 'D';
    finance = buildStats(engine.state).finance;
    expect(finance.offers[0].ratePerYear).toBeNull();
    expect(finance.offers[0].available[5_000]).toBe('creditRefused');
  });

  it('counts the days left down as a credit runs', () => {
    const engine = makeEngine();
    engine.applyCommand({ type: 'takeCredit', kind: 'loan', amount: 10_000 });
    for (let i = 0; i < TICKS_PER_DAY; i++) engine.tick();
    const [loan] = buildStats(engine.state).finance.credits;
    expect(loan.daysLeft).toBe(BALANCE.finance.credit.loan.termDays - 1);
  });
});
