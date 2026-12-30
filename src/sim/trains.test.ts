import { describe, expect, it } from 'vitest';
import { BALANCE, TICKS_PER_DAY } from '../shared/constants.ts';
import { tileIndex } from '../shared/grid.ts';
import { MAX_RAIL_AGE, PlantType, SupplyStatus, Terrain, Zone } from '../shared/types.ts';
import { placePlant } from './energy.ts';
import { islandOf } from './powerGrid.ts';
import { buildPowerLines } from './powerLines.ts';
import { buildRail, isStationServed, railStats } from './rail.ts';
import { buildRoads, bulldozeTiles } from './roads.ts';
import { ticksAtHour } from './vehicles.ts';
import {
  advanceTrain,
  consistAhead,
  leadingPoint,
  planFreightTour,
  planPassengerTour,
  runningTrains,
  syncTrainFleet,
  tractionDemandByIsland,
  TRAIL_TILES,
  trailingPoint,
  trainsStep,
  wagonsOf,
  yardDeficitShare,
} from './trains.ts';
import {
  createSimState,
  deserializeState,
  serializeState,
  TrainKind,
  TrainPhase,
  type SimState,
  type Train,
} from './state.ts';

const SIZE = 32;
const at = (x: number, y: number) => tileIndex(x, y, SIZE);

/**
 * A rail town: track along y = 10 from x = 2..28, a road along y = 8,
 * a yard at (4, 11) on a powered island (solar farm + line beside it),
 * stations at (10, 9) and (24, 9), a terminal at (16, 11) with a factory
 * at (18, 13) and a terminal at (26, 11) with a depot at (27, 13).
 */
function railTown(seed = 1): SimState {
  const state = createSimState(seed, SIZE);
  state.layers.elevation.fill(0);
  state.layers.terrain.fill(Terrain.Land);
  state.money = 1e9;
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
  return state;
}

function setHour(state: SimState, hour: number): void {
  state.tick = Math.floor(state.tick / TICKS_PER_DAY) * TICKS_PER_DAY + ticksAtHour(hour);
}

function runTicks(state: SimState, ticks: number): void {
  for (let i = 0; i < ticks; i++) {
    trainsStep(state);
    state.tick++;
  }
}

describe('syncTrainFleet', () => {
  it('gives a powered yard its passenger and freight trains parked on its track', () => {
    const state = railTown();
    syncTrainFleet(state);
    const c = BALANCE.rail;
    expect(state.trains).toHaveLength(c.passengerTrainsPerYard + c.freightTrainsPerYard);
    expect(state.trains.filter((t) => t.kind === TrainKind.Freight)).toHaveLength(
      c.freightTrainsPerYard,
    );
    expect(state.trains.every((t) => t.yard === at(4, 11) && t.yardTrack === at(4, 10))).toBe(true);
    expect(state.trains.every((t) => t.phase === TrainPhase.Parked)).toBe(true);
    const ids = new Set(state.trains.map((t) => t.id));
    expect(ids.size).toBe(state.trains.length);
  });

  it('drops the trains of a bulldozed yard and spawns none for a yard off the grid', () => {
    const state = railTown();
    syncTrainFleet(state);
    bulldozeTiles(state, [at(4, 11)]);
    syncTrainFleet(state);
    expect(state.trains).toHaveLength(0);
    placePlant(state, at(20, 11), PlantType.RailYard); // no line, no plant nearby
    syncTrainFleet(state);
    expect(state.trains).toHaveLength(0);
  });
});

describe('advanceTrain', () => {
  it('moves along the path at the rail speed, turns the heading and arrives', () => {
    const state = railTown();
    syncTrainFleet(state);
    const train = state.trains[0];
    train.path = [at(4, 10), at(5, 10), at(6, 10)];
    train.pathIndex = 1;
    const step = 0.5;
    expect(advanceTrain(state, train, step)).toBe('moving');
    expect(train.x).toBeCloseTo(5.0);
    expect(train.angle).toBeCloseTo(0);
    expect(advanceTrain(state, train, step)).toBe('moving');
    expect(advanceTrain(state, train, step)).toBe('moving');
    expect(advanceTrain(state, train, step)).toBe('arrived');
    expect(train.x).toBeCloseTo(6.5);
    // The finished leg stays, so the wagon keeps trailing during a dwell.
    expect(train.path).toEqual([at(4, 10), at(5, 10), at(6, 10)]);
    expect(train.pathIndex).toBe(3);
  });

  it('arrives at once on a zero-length path to its own tile', () => {
    const state = railTown();
    syncTrainFleet(state);
    const train = state.trains[0];
    train.path = [at(4, 10)];
    train.pathIndex = 0;
    expect(advanceTrain(state, train, 0.8)).toBe('arrived');
    expect(train.x).toBeCloseTo(4.5);
    expect(train.pathIndex).toBe(1);
  });

  it('is lost when the next track tile vanished', () => {
    const state = railTown();
    syncTrainFleet(state);
    const train = state.trains[0];
    train.path = [at(4, 10), at(5, 10)];
    train.pathIndex = 1;
    bulldozeTiles(state, [at(5, 10)]);
    expect(advanceTrain(state, train, 0.5)).toBe('lost');
  });

  it('carries the leftover step across tile centres, so it covers the full configured speed', () => {
    const state = railTown();
    syncTrainFleet(state);
    const train = state.trains[0];
    const startX = train.x;
    // path[0] is the train's own tile (zero distance) — exactly what
    // routeToNextHalt hands a freshly-dispatched train.
    train.path = [at(4, 10), at(5, 10), at(6, 10), at(7, 10), at(8, 10), at(9, 10)];
    train.pathIndex = 0;
    const step = 0.8;
    for (let i = 0; i < 5; i++) expect(advanceTrain(state, train, step)).toBe('moving');
    expect(train.x - startX).toBeCloseTo(4.0);
  });
});

describe('tour planning', () => {
  it('a passenger tour visits the due stations of the network oldest-first and returns to the yard', () => {
    const state = railTown();
    syncTrainFleet(state);
    const train = state.trains.find((t) => t.kind === TrainKind.Passenger)!;
    // Both past half of stationDueTicks() (336 → 168), so both qualify.
    state.layers.stationAge[at(10, 9)] = 400;
    state.layers.stationAge[at(24, 9)] = 500;
    const tour = planPassengerTour(state, train, new Set());
    // Oldest first picks both; nearest-neighbour from the yard orders them west to east.
    expect(tour).toEqual([at(10, 10), at(24, 10), at(4, 10)]);
  });

  it('skips claimed and not-yet-due stations and stations of another network', () => {
    const state = railTown();
    syncTrainFleet(state);
    const train = state.trains.find((t) => t.kind === TrainKind.Passenger)!;
    state.layers.stationAge[at(10, 9)] = 0; // fresh: not due
    expect(planPassengerTour(state, train, new Set())).toEqual([at(24, 10), at(4, 10)]);
    expect(planPassengerTour(state, train, new Set([at(24, 10)]))).toEqual([]);
    // Cut the track: the eastern station is on another network now.
    state.layers.stationAge[at(10, 9)] = MAX_RAIL_AGE;
    bulldozeTiles(state, [at(15, 10)]);
    expect(planPassengerTour(state, train, new Set())).toEqual([at(10, 10), at(4, 10)]);
  });

  it('a freight tour starts at a loading terminal, unloads at the due terminal and returns', () => {
    const state = railTown();
    syncTrainFleet(state);
    const train = state.trains.find((t) => t.kind === TrainKind.Freight)!;
    const tour = planFreightTour(state, train, new Set());
    expect(tour).toEqual([at(16, 10), at(26, 10), at(4, 10)]);
    // Without a loading terminal there is no tour.
    state.layers.supplied[at(18, 13)] = SupplyStatus.Undersupplied;
    expect(planFreightTour(state, train, new Set())).toEqual([]);
    // Without a due unloading terminal there is no tour either.
    state.layers.supplied[at(18, 13)] = SupplyStatus.Supplied;
    state.layers.terminalAge[at(26, 11)] = 0;
    expect(planFreightTour(state, train, new Set())).toEqual([]);
  });
});

describe('trainsStep', () => {
  it('runs tours inside the window, serves stations and supplies the depot', () => {
    const state = railTown();
    setHour(state, BALANCE.rail.windowStartHour);
    // Both stations and the depot are served well inside this run (by
    // tick ~40), but the single due tour per vehicle parks everything by
    // tick ~80 and the fleet then sits idle until stations are due again
    // around tick ~191 (dueAfterDays/2 after being served) — neither the
    // brief's (3 * TICKS_PER_DAY) / 24 (120 ticks) nor its 160-tick fallback
    // land outside that idle gap. 50 ticks keeps both trains mid-tour while
    // everything downstream is already served.
    runTicks(state, 50);
    expect(runningTrains(state).length).toBeGreaterThan(0);
    expect(isStationServed(state, at(10, 9))).toBe(true);
    expect(isStationServed(state, at(24, 9))).toBe(true);
    expect(state.layers.railGoodsAge[at(27, 13)]).toBeLessThan(MAX_RAIL_AGE);
    expect(state.layers.railStation[at(10, 8)]).toBe(at(10, 9));
    const stats = railStats(state);
    expect(stats.stations).toBe(2);
    expect(stats.stationsServed).toBe(2);
    expect(stats.terminalsLoading).toBe(1);
    expect(stats.terminalsUnloading).toBe(1);
    expect(stats.yards).toBe(1);
    expect(stats.networks).toBe(1);
  });

  it('serves a station beside the yard track', () => {
    const state = railTown();
    // (4, 9) touches the yard track (4, 10) and the road (4, 8).
    placePlant(state, at(4, 9), PlantType.TrainStation);
    expect(isStationServed(state, at(4, 9))).toBe(false);
    setHour(state, BALANCE.rail.windowStartHour);
    runTicks(state, ticksAtHour(2));
    expect(isStationServed(state, at(4, 9))).toBe(true);
    expect(isStationServed(state, at(10, 9))).toBe(true);
  });

  it('plans the yard track as an intermediate halt and supplies a terminal beside it', () => {
    const state = railTown();
    // A terminal beside the yard track with its own depot in reach.
    placePlant(state, at(4, 9), PlantType.FreightTerminal);
    placePlant(state, at(6, 7), PlantType.LogisticsDepot);
    syncTrainFleet(state);
    const train = state.trains.find((t) => t.kind === TrainKind.Freight)!;
    const tour = planFreightTour(state, train, new Set());
    expect(tour.slice(0, -1)).toContain(at(4, 10));
    expect(tour.at(-1)).toBe(at(4, 10));
    setHour(state, BALANCE.rail.windowStartHour);
    // Load at (16, 10), unload at (26, 10), back west to the yard track
    // as an intermediate halt (~tick 80), then park on it.
    runTicks(state, ticksAtHour(3));
    expect(state.layers.railGoodsAge[at(6, 7)]).toBeLessThan(MAX_RAIL_AGE);
    expect(state.layers.terminalAge[at(4, 9)]).toBeLessThan(MAX_RAIL_AGE);
  });

  it('dispatches nothing outside the operating window', () => {
    const state = railTown();
    setHour(state, BALANCE.rail.windowEndHour);
    state.layers.stationAge.fill(MAX_RAIL_AGE);
    runTicks(state, 40);
    expect(runningTrains(state)).toHaveLength(0);
  });

  it('a lost train is re-parked at the yard and the tour dropped', () => {
    const state = railTown();
    setHour(state, BALANCE.rail.windowStartHour);
    // Before the first halt (~tick 8 at the real train speed), so the
    // picked train is still Running with a real tile ahead to bulldoze.
    runTicks(state, 6);
    const train = runningTrains(state)[0];
    expect(train).toBeDefined();
    bulldozeTiles(state, [train.path[train.pathIndex]]);
    runTicks(state, 1);
    expect(train.phase).toBe(TrainPhase.Parked);
    expect(train.stops).toEqual([]);
    expect(train.x).toBeCloseTo(4.5);
  });

  it('is deterministic for the same seed and script', () => {
    const a = railTown(5);
    const b = railTown(5);
    setHour(a, 6);
    setHour(b, 6);
    runTicks(a, 300);
    runTicks(b, 300);
    expect(a.trains.map((t) => [t.x, t.y, t.phase, t.stops])).toEqual(
      b.trains.map((t) => [t.x, t.y, t.phase, t.stops]),
    );
  });
});

describe('traction and stalling', () => {
  it('books the traction load of running, unstalled trains on the yard island', () => {
    const state = railTown();
    setHour(state, BALANCE.rail.windowStartHour);
    // Before the first halt (~tick 8), so both trains are still Running
    // rather than one already Dwelling at a halt.
    runTicks(state, 6);
    const running = runningTrains(state);
    expect(running.length).toBeGreaterThan(0);
    const demand = tractionDemandByIsland(state);
    const island = islandOf(state, at(4, 11));
    expect(island).toBeGreaterThan(0);
    const expected = running.reduce(
      (sum, t) =>
        sum +
        (t.kind === TrainKind.Freight
          ? BALANCE.rail.tractionLoadFreight
          : BALANCE.rail.tractionLoadPassenger),
      0,
    );
    expect(demand[island]).toBeCloseTo(expected);
    expect(demand[0]).toBe(0);
    // Dwelling and parked trains draw nothing.
    for (const t of state.trains) t.phase = TrainPhase.Dwelling;
    expect(tractionDemandByIsland(state)[island]).toBe(0);
  });

  it('a full deficit on the yard island stalls every train; no deficit stalls none', () => {
    const state = railTown();
    setHour(state, BALANCE.rail.windowStartHour);
    runTicks(state, 12);
    const island = islandOf(state, at(4, 11));
    const key = state.islandKeys[island];
    const before = runningTrains(state).map((t) => t.x);
    state.lastIslands = [
      {
        number: island,
        key,
        tiles: 0,
        buildings: 0,
        substations: 0,
        generation: 0,
        consumption: 100,
        stored: 0,
        capacity: 0,
        deficit: 100,
        curtailment: 0,
        gridImport: 0,
        gridExport: 0,
        importCost: 0,
        maxSurvivableLoss: 0,
        largestUnit: 0,
        reserveStatus: 'ok',
        outage: null,
      },
    ];
    expect(yardDeficitShare(state).get(at(4, 11))).toBe(1);
    runTicks(state, 5);
    expect(runningTrains(state).every((t) => t.stalled)).toBe(true);
    expect(runningTrains(state).map((t) => t.x)).toEqual(before);
    state.lastIslands = [];
    runTicks(state, 1);
    expect(runningTrains(state).some((t) => t.stalled)).toBe(false);
  });

  it('a yard that lost its grid tie parks its trains stalled', () => {
    const state = railTown();
    syncTrainFleet(state);
    // The yard at (4, 11) is within lineSupplyRadius (3) of the solar farm
    // at (7, 12) itself (chebyshev distance 3), so bulldozing only the
    // connecting line tiles leaves it energised straight off the plant —
    // the plant has to go too to cut the tie.
    bulldozeTiles(state, [at(4, 12), at(5, 12), at(6, 12), at(7, 12)]);
    setHour(state, BALANCE.rail.windowStartHour);
    runTicks(state, 20);
    expect(runningTrains(state)).toHaveLength(0);
    expect(state.trains.every((t) => t.stalled)).toBe(true);
  });

  it('trains standing in a powered yard are not stalled', () => {
    const state = railTown();
    syncTrainFleet(state);
    const island = islandOf(state, at(4, 11));
    state.lastIslands = [
      {
        number: island,
        key: state.islandKeys[island],
        tiles: 0,
        buildings: 0,
        substations: 0,
        generation: 0,
        consumption: 100,
        stored: 0,
        capacity: 0,
        deficit: 100,
        curtailment: 0,
        gridImport: 0,
        gridExport: 0,
        importCost: 0,
        maxSurvivableLoss: 0,
        largestUnit: 0,
        reserveStatus: 'ok',
        outage: null,
      },
    ];
    // Outside the window nothing dispatches: the whole fleet stands parked.
    setHour(state, BALANCE.rail.windowEndHour);
    runTicks(state, 5);
    expect(state.trains.every((t) => t.phase === TrainPhase.Parked)).toBe(true);
    expect(state.trains.some((t) => t.stalled)).toBe(false);
    expect(railStats(state).trainsStalled).toBe(0);
  });
});

describe('trailingPoint', () => {
  function onTrack(): { state: SimState; train: Train } {
    const state = railTown();
    syncTrainFleet(state);
    return { state, train: state.trains[0] };
  }

  it('walks back through the trail of reached tile centres', () => {
    const { state, train } = onTrack();
    train.trail = [at(4, 10), at(5, 10), at(6, 10)];
    train.x = 6.5;
    train.y = 10.5;
    expect(trailingPoint(state, train, 1)).toMatchObject({ x: 5.5, y: 10.5 });
    expect(trailingPoint(state, train, 1.5).x).toBeCloseTo(5.0, 9);
  });

  it('follows a corner: points behind a turn lie on the earlier leg', () => {
    const { state, train } = onTrack();
    // Came east along y = 10, turned north at x = 6 (tiles exist only as indices here).
    train.trail = [at(4, 10), at(5, 10), at(6, 10), at(6, 9)];
    train.x = 6.5;
    train.y = 9.0; // half way from (6, 9) toward (6, 8)
    // 0.5 back to (6,9)'s centre, 1 down to (6,10)'s centre, 0.5 west along y = 10.5.
    const p = trailingPoint(state, train, 2);
    expect(p.y).toBeCloseTo(10.5, 9); // back round the corner
    expect(p.x).toBeCloseTo(6.0, 9);
  });

  it('clamps at the oldest trail point', () => {
    const { state, train } = onTrack();
    train.trail = [at(5, 10)];
    train.x = 5.9;
    train.y = 10.5;
    expect(trailingPoint(state, train, 5).x).toBeCloseTo(5.5, 9);
  });
});

describe('train trail', () => {
  it('records reached tile centres while running and stays within TRAIL_TILES', () => {
    const state = railTown();
    setHour(state, BALANCE.rail.windowStartHour);
    runTicks(state, 60);
    const running = runningTrains(state);
    expect(running.length).toBeGreaterThan(0);
    for (const t of running) {
      expect(t.trail.length).toBeGreaterThan(0);
      expect(t.trail.length).toBeLessThanOrEqual(TRAIL_TILES);
      for (const tile of t.trail) expect(state.layers.rail[tile]).not.toBe(0);
    }
  });

  it('keeps wagons behind the locomotive right after departing a halt', () => {
    const state = railTown();
    setHour(state, BALANCE.rail.windowStartHour);
    // Run until some train dwells, then until it runs again.
    let train: Train | undefined;
    for (let i = 0; i < 400 && !train; i++) {
      runTicks(state, 1);
      train = state.trains.find((t) => t.phase === TrainPhase.Dwelling);
    }
    expect(train).toBeDefined();
    for (let i = 0; i < 100 && train!.phase !== TrainPhase.Running; i++) runTicks(state, 1);
    runTicks(state, 1);
    const head = { x: train!.x, y: train!.y };
    const wagon = trailingPoint(state, train!, BALANCE.rail.wagonGap);
    expect(Math.hypot(wagon.x - head.x, wagon.y - head.y)).toBeGreaterThan(
      BALANCE.rail.wagonGap * 0.9,
    );
  });

  it('is never saved, and stays empty for a parked train on load', () => {
    const state = railTown();
    setHour(state, BALANCE.rail.windowStartHour);
    runTicks(state, 60);
    const loaded = deserializeState(serializeState(state));
    for (const t of loaded.trains) {
      if (t.phase === TrainPhase.Parked) expect(t.trail).toEqual([]);
    }
    expect(JSON.stringify(serializeState(state).trains ?? [])).not.toContain('trail');
  });

  it('is seeded on load for a running train, so its wagons start spread out instead of stacked', () => {
    const state = railTown();
    setHour(state, BALANCE.rail.windowStartHour);
    // Run until some train dwells, then runs again, then well into that
    // leg — not the departing tick itself, whose trail is still short.
    let train: Train | undefined;
    for (let i = 0; i < 400 && !train; i++) {
      runTicks(state, 1);
      train = state.trains.find((t) => t.phase === TrainPhase.Dwelling);
    }
    expect(train).toBeDefined();
    for (let i = 0; i < 100 && train!.phase !== TrainPhase.Running; i++) runTicks(state, 1);
    // A few more ticks into the leg (not the departing tick itself, whose
    // trail is still short), but stop as soon as it halts again.
    for (let i = 0; i < 5 && train!.phase === TrainPhase.Running; i++) runTicks(state, 1);
    expect(train!.phase).toBe(TrainPhase.Running);

    const savedTrain = train!;
    const loaded = deserializeState(serializeState(state));
    const reloaded = loaded.trains.find((t) => t.id === savedTrain.id)!;
    expect(reloaded.trail.length).toBeGreaterThan(0);
    // Newest last: the last tile already reached on the current leg.
    expect(reloaded.trail[reloaded.trail.length - 1]).toBe(
      savedTrain.path[savedTrain.pathIndex - 1],
    );
    const wagon = trailingPoint(loaded, reloaded, BALANCE.rail.wagonGap);
    expect(Math.hypot(wagon.x - reloaded.x, wagon.y - reloaded.y)).toBeGreaterThanOrEqual(
      BALANCE.rail.wagonGap * 0.5,
    );
  });
});

describe('push-pull', () => {
  it('toggles pushing when a new leg starts back the way the train came', () => {
    const state = railTown();
    setHour(state, BALANCE.rail.windowStartHour);
    // Run until some train has reversed at a terminus at least once.
    let reversed: Train | undefined;
    for (let i = 0; i < 1200 && !reversed; i++) {
      runTicks(state, 1);
      reversed = state.trains.find((t) => t.pushing && t.phase === TrainPhase.Running);
    }
    expect(reversed).toBeDefined();
  });

  it('keeps every wagon on a track tile and ahead of the locomotive while pushing, behind while pulling', () => {
    const state = railTown();
    setHour(state, BALANCE.rail.windowStartHour);
    for (let i = 0; i < 1200; i++) {
      runTicks(state, 1);
      for (const t of runningTrains(state)) {
        for (let k = 1; k <= wagonsOf(t); k++) {
          const p = t.pushing
            ? leadingPoint(state, t, k * BALANCE.rail.wagonGap)
            : trailingPoint(state, t, k * BALANCE.rail.wagonGap);
          const tile = tileIndex(Math.floor(p.x), Math.floor(p.y), state.size);
          expect(state.layers.rail[tile]).not.toBe(0);
        }
      }
    }
  });

  it('never lets a wagon pass through the locomotive at a reversal', () => {
    const state = railTown();
    setHour(state, BALANCE.rail.windowStartHour);
    // Wagon 1's offset from the locomotive, last tick, per train still out.
    const last = new Map<number, { dx: number; dy: number }>();
    let checked = 0;
    for (let i = 0; i < 1200; i++) {
      runTicks(state, 1);
      const out = new Set<number>();
      for (const t of runningTrains(state)) {
        const p = t.pushing
          ? leadingPoint(state, t, BALANCE.rail.wagonGap)
          : trailingPoint(state, t, BALANCE.rail.wagonGap);
        // A fresh yard departure (pulling, trail < 2) legitimately unfolds.
        if (t.trail.length < 2 && !t.pushing) continue;
        out.add(t.id);
        // Distance from the locomotive to wagon 1 never collapses below half a gap once running.
        const dx = p.x - t.x;
        const dy = p.y - t.y;
        expect(Math.hypot(dx, dy)).toBeGreaterThan(BALANCE.rail.wagonGap * 0.5);
        // And wagon 1 never swaps sides: a fold through the locomotive flips the offset.
        const before = last.get(t.id);
        if (before) {
          expect(before.dx * dx + before.dy * dy).toBeGreaterThan(0);
          checked++;
        }
        last.set(t.id, { dx, dy });
      }
      for (const id of last.keys()) if (!out.has(id)) last.delete(id);
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('consistAhead continues along the track past the path end and stops at a buffer', () => {
    const state = railTown();
    syncTrainFleet(state);
    const t = state.trains[0];
    // Head at (25, 10) heading east, path ends there; track continues to x = 28 and stops.
    t.path = [at(24, 10), at(25, 10)];
    t.pathIndex = 2;
    t.x = 25.5;
    t.y = 10.5;
    t.angle = 0;
    expect(consistAhead(state, t, 10)).toEqual([at(26, 10), at(27, 10), at(28, 10)]);
  });

  it('consistAhead walks the remaining path first, then stops once the length is covered', () => {
    const state = railTown();
    syncTrainFleet(state);
    const t = state.trains[0];
    t.path = [at(10, 10), at(11, 10), at(12, 10)];
    t.pathIndex = 1;
    t.x = 10.5;
    t.y = 10.5;
    // 1 to (11,10), 1 to (12,10), then 1 onward to (13,10) covers 2.5.
    expect(consistAhead(state, t, 2.5)).toEqual([at(11, 10), at(12, 10), at(13, 10)]);
  });

  it('leadingPoint places wagons ahead along the track, heading of travel', () => {
    const state = railTown();
    syncTrainFleet(state);
    const t = state.trains[0];
    t.path = [at(24, 10), at(25, 10)];
    t.pathIndex = 2;
    t.x = 25.5;
    t.y = 10.5;
    expect(leadingPoint(state, t, 1.5)).toMatchObject({ x: 27, y: 10.5 });
    expect(leadingPoint(state, t, 1.5).angle).toBeCloseTo(0, 9);
    // Clamps at the buffer.
    expect(leadingPoint(state, t, 10).x).toBeCloseTo(28.5, 9);
  });

  /** A train standing at (x, 10) at the end of a leg, its dwell about to end. */
  function dwellingAt(state: SimState, x: number, cameFromX: number, nextHalt: number): Train {
    syncTrainFleet(state);
    const t = state.trains[0];
    const dir = Math.sign(x - cameFromX);
    t.path = [at(x - 2 * dir, 10), at(x - dir, 10), at(x, 10)];
    t.pathIndex = 3;
    t.trail = [0, 1, 2, 3, 4].map((i) => at(x - (4 - i) * dir, 10));
    t.x = x + 0.5;
    t.y = 10.5;
    t.angle = dir > 0 ? 0 : Math.PI;
    t.phase = TrainPhase.Dwelling;
    t.dwellTicks = 1;
    t.stops = [at(x, 10), nextHalt, t.yardTrack];
    return t;
  }

  function wagonPoints(state: SimState, t: Train): Array<{ x: number; y: number }> {
    const out = [];
    for (let k = 1; k <= wagonsOf(t); k++) {
      const p = t.pushing
        ? leadingPoint(state, t, k * BALANCE.rail.wagonGap)
        : trailingPoint(state, t, k * BALANCE.rail.wagonGap);
      out.push({ x: p.x, y: p.y });
    }
    return out;
  }

  it('starts pushing on a reversal with the wagons where they stood', () => {
    const state = railTown();
    // Came east to (20, 10), next halt back west at (10, 10).
    const t = dwellingAt(state, 20, 16, at(10, 10));
    const before = wagonPoints(state, t);
    runTicks(state, 1);
    expect(t.phase).toBe(TrainPhase.Running);
    expect(t.pushing).toBe(true);
    const after = wagonPoints(state, t);
    for (let k = 0; k < before.length; k++) {
      expect(after[k].x).toBeCloseTo(before[k].x, 9);
      expect(after[k].y).toBeCloseTo(before[k].y, 9);
    }
  });

  it('pulls again on the next reversal, the trail rebuilt from the tiles the wagons occupied', () => {
    const state = railTown();
    // Came west to (12, 10) pushing (wagons ahead to the west), next halt back east.
    const t = dwellingAt(state, 12, 16, at(24, 10));
    t.pushing = true;
    const before = wagonPoints(state, t);
    runTicks(state, 1);
    expect(t.phase).toBe(TrainPhase.Running);
    expect(t.pushing).toBe(false);
    expect(t.trail.at(-1)).toBe(at(12, 10));
    expect(t.trail.length).toBeLessThanOrEqual(TRAIL_TILES);
    for (const tile of t.trail) expect(state.layers.rail[tile]).not.toBe(0);
    const after = wagonPoints(state, t);
    for (let k = 0; k < before.length; k++) {
      expect(after[k].x).toBeCloseTo(before[k].x, 9);
      expect(after[k].y).toBeCloseTo(before[k].y, 9);
    }
  });

  it('keeps pushing through a halt that does not reverse', () => {
    const state = railTown();
    // Came west to (16, 10) pushing, next halt further west.
    const t = dwellingAt(state, 16, 20, at(10, 10));
    t.pushing = true;
    const before = wagonPoints(state, t);
    runTicks(state, 1);
    expect(t.pushing).toBe(true);
    const after = wagonPoints(state, t);
    for (let k = 0; k < before.length; k++) {
      expect(after[k].x).toBeCloseTo(before[k].x, 9);
    }
  });

  it('pushing and the rebuilt trail are transient', () => {
    const state = railTown();
    setHour(state, BALANCE.rail.windowStartHour);
    runTicks(state, 600);
    const loaded = deserializeState(serializeState(state));
    for (const t of loaded.trains) expect(t.pushing).toBe(false);
    expect(JSON.stringify(serializeState(state).trains ?? [])).not.toContain('pushing');
  });

  it('stops pushing when the train parks', () => {
    const state = railTown();
    setHour(state, BALANCE.rail.windowStartHour);
    for (let i = 0; i < 2400; i++) {
      runTicks(state, 1);
      for (const t of state.trains) {
        if (t.phase === TrainPhase.Parked) expect(t.pushing).toBe(false);
      }
    }
  });
});
