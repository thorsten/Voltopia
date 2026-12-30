# Grid Frequency Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sudden losses of generation ("trips") on a grid island run a
short frequency simulation; inertia and fast reserve decide between
held, automatic load shedding and an island blackout with stepped
restoration — behind a new-game toggle.

**Architecture:** A pure model (`src/sim/frequency.ts`) simulates 30 s
after a trip in 0.25 s steps. A step module (`src/sim/frequencyStep.ts`)
is called from `energyStep` per island: before `balanceIsland` it
applies an active outage (scaled demand, stable set of dark buildings),
after it detects trips (seeded random trip or a generation drop), runs
the model, updates the outage on the island's `IslandPool`, counts it
down and caches the reserve figures. Stats carry per-island reserve and
a small event log to the UI and agents.

**Tech Stack:** TypeScript, vitest, React 19, Playwright, oxlint/oxfmt.

**Spec:** `docs/superpowers/specs/2026-12-30-grid-frequency-design.md`
— read it in full, **including "Revisions while planning" at the end,
which overrides the earlier sections where they disagree.**

## Global Constraints

- `src/sim/` stays DOM- and three.js-free; all randomness through
  `state.rng` (`chance`, `next`), and **only when `state.gridFrequency`
  is on** — a city without the toggle replays tick for tick as before.
- No magic numbers in sim code: every value lives in
  `BALANCE.frequency` (`src/shared/constants.ts`).
- `SaveGame` stays backward compatible: new fields optional;
  `SAVE_VERSION` stays 1. Every new optional `SaveGame` key needs a
  reader in `FIELD_READERS` (`src/storage/serialization.ts`) and a value
  in `fullSave()` (`src/test/saveFixtures.ts`), or typecheck fails.
- All user-visible strings through `src/ui/i18n.tsx`, English **and**
  German (`de` is typed `Record<TranslationKey, string>`).
- React effects depend on stable identities (`bridge.send`), never on
  `bridge`.
- Energy terms: generation, consumption, load shedding, inertia, reserve,
  blackout, frequency (Hz).
- Each sim test < ~15 s under `pnpm coverage`; no frequency work runs
  for cities without the toggle or islands without load.
- Run `pnpm format` after edits. Commit per task; the pre-commit hook
  runs typecheck, lint, format check and tests. Never `--no-verify`.
- Commit messages: imperative summary + short body, ending with
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **An island that splits or merges during an outage** — the dark
   buildings must stay dark on every fragment and the merged island
   must keep the worse outage (Task 2 tests split and merge).
2. **A save written mid-outage, and an old save with 3-element pool
   tuples** — both must load; the old one with the toggle off (Task 2
   and Task 3 tests).
3. **Building a line or plant during a blackout** — re-partitioning
   changes island numbers; the outage follows the pool by key, not by
   number (Task 4 test "outage follows the pool after a new line").
4. **Ordinary weather must not trip** — a drop rule that fires on
   cloud drift would black out every solar town (Task 5 test with a
   10-day run, no storm, no edits: zero `disconnect` trips; Task 12
   probe confirms over 60 days).
5. **Toggle off is byte-identical** — no rng draw, no stats change
   besides the new fields at their neutral values (Task 4/5 tests
   comparing rng state and `lastEnergy` with the toggle off).

---

### Task 1: Balance values and the pure frequency model

**Files:**

- Modify: `src/shared/constants.ts` (add `frequency` block to `BALANCE`, after `demandResponse`)
- Create: `src/shared/frequency.ts`
- Create: `src/sim/frequency.ts`
- Test: `src/sim/frequency.test.ts`

**Interfaces:**

- Produces:
  - `BALANCE.frequency` (shape below)
  - `plantInertiaSeconds(plant: PlantType): number` in `src/shared/frequency.ts`
  - `type TripConsequence = 'held' | 'shedding' | 'blackout'`
  - `interface ReserveInput { load; spinning: { biogas; geothermal; hydro; pumped; tidal }; linkHeadroom; battery; pumped; demandResponse; biogas }` (all `number`)
  - `interface TripInput extends ReserveInput { loss: number }`
  - `interface TripResult { nadir: number; trace: number[]; consequence: TripConsequence; shedShare: number }`
  - `simulateTrip(input: TripInput): TripResult`
  - `maxSurvivableLoss(input: ReserveInput): number`

- [ ] **Step 1: Add `BALANCE.frequency`**

In `src/shared/constants.ts`, inside `BALANCE`, after the `demandResponse` block:

```ts
  /**
   * Grid frequency (new-game toggle): a trip runs a 30 s simulation in
   * 0.25 s steps. Inertia is spinning output × H seconds; reserve
   * sources answer after their delay and ramp. Tuned by the probe in
   * docs/idea.md (grid frequency).
   */
  frequency: {
    baseHz: 50,
    /** Lowest value the simulation reaches: the island is dark long before. */
    floorHz: 45,
    stepSeconds: 0.25,
    steps: 120,
    /** Share of the gap to 50 Hz closed per second once the loss is covered. */
    recoveryPerSecond: 0.1,
    /** Inertia floor as seconds × load, so an island without machines stays finite. */
    minInertiaSeconds: 1,
    inertiaSeconds: { biogas: 4, geothermal: 4, hydro: 3, pumped: 3, tidal: 2 },
    /** The outer grid behind a substation: H seconds × free import headroom. */
    linkInertiaSeconds: 6,
    response: {
      link: { delay: 0, ramp: 0 },
      battery: { delay: 0.25, ramp: 0 },
      demandResponse: { delay: 2, ramp: 0 },
      pumped: { delay: 5, ramp: 0 },
      biogas: { delay: 1, ramp: 10 },
    },
    sheddingThresholdHz: 49,
    blackoutThresholdHz: 47.5,
    shedStepHz: 0.2,
    shedStepShare: 0.1,
    maxShedShare: 0.6,
    /** Random trips per island per in-game day. */
    tripRatePerDay: 1 / 7,
    /** A non-dispatchable generation drop above this share of load in one tick is a trip. */
    dropTripShare: 0.1,
    sheddingTicks: 20,
    blackStartTicks: 60,
    restoreSteps: 4,
    restoreStepTicks: 10,
    bisectionIterations: 12,
    logSize: 20,
  },
```

- [ ] **Step 2: Add the shared inertia lookup**

Create `src/shared/frequency.ts`:

```ts
import { BALANCE } from './constants.ts';
import { PlantType } from './types.ts';

/** H seconds a plant's spinning output contributes to its island's inertia (0 = none). */
export function plantInertiaSeconds(plant: PlantType): number {
  const h = BALANCE.frequency.inertiaSeconds;
  switch (plant) {
    case PlantType.BiogasPlant:
      return h.biogas;
    case PlantType.GeothermalPlant:
      return h.geothermal;
    case PlantType.RunOfRiver:
      return h.hydro;
    case PlantType.PumpedStorage:
      return h.pumped;
    case PlantType.TidalPlant:
      return h.tidal;
    default:
      return 0;
  }
}
```

- [ ] **Step 3: Write the failing tests**

Create `src/sim/frequency.test.ts`:

```ts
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
    const r = simulateTrip({ ...reserve({ battery: 120 }), loss: 30 });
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
```

- [ ] **Step 4: Run tests to verify they fail**

Run: `pnpm vitest run src/sim/frequency.test.ts`
Expected: FAIL — `Cannot find module './frequency.ts'`.

- [ ] **Step 5: Implement the model**

Create `src/sim/frequency.ts`:

```ts
import { BALANCE } from '../shared/constants.ts';

export type TripConsequence = 'held' | 'shedding' | 'blackout';

/** An island's inertia and fast reserve at the moment of a trip (EU/tick as power). */
export interface ReserveInput {
  /** Island consumption this tick. */
  load: number;
  /** Spinning output per inertia class this tick. */
  spinning: { biogas: number; geothermal: number; hydro: number; pumped: number; tidal: number };
  /** Free import capacity of the island's link (0 without a substation). */
  linkHeadroom: number;
  /** Free battery discharge power plus charging that can stop. */
  battery: number;
  /** Free pumped-storage turbine power plus pumping that can stop. */
  pumped: number;
  /** Contracted business load that can still be shed. */
  demandResponse: number;
  /** Undispatched biogas output. */
  biogas: number;
}

export interface TripInput extends ReserveInput {
  /** Generation lost at once. */
  loss: number;
}

export interface TripResult {
  nadir: number;
  /** Frequency after each step (Hz), `BALANCE.frequency.steps` values. */
  trace: number[];
  consequence: TripConsequence;
  /** Share of the island's buildings to drop: 0 held, 1 blackout. */
  shedShare: number;
}

/** Power a source delivers `t` seconds after the trip: 0 before its delay, then a linear ramp. */
function delivered(source: { delay: number; ramp: number }, power: number, t: number): number {
  if (power <= 0 || t < source.delay) return 0;
  if (source.ramp <= 0) return power;
  return power * Math.min(1, (t - source.delay) / source.ramp);
}

/** Stored kinetic energy as Σ output × H (EU/tick · s), never below the floor. */
function inertia(input: ReserveInput): number {
  const h = BALANCE.frequency.inertiaSeconds;
  const s = input.spinning;
  const machines =
    s.biogas * h.biogas +
    s.geothermal * h.geothermal +
    s.hydro * h.hydro +
    s.pumped * h.pumped +
    s.tidal * h.tidal;
  const outerGrid = BALANCE.frequency.linkInertiaSeconds * Math.max(0, input.linkHeadroom);
  return Math.max(machines + outerGrid, BALANCE.frequency.minInertiaSeconds * input.load);
}

function consequenceOf(nadir: number): { consequence: TripConsequence; shedShare: number } {
  const f = BALANCE.frequency;
  if (nadir >= f.sheddingThresholdHz) return { consequence: 'held', shedShare: 0 };
  if (nadir < f.blackoutThresholdHz) return { consequence: 'blackout', shedShare: 1 };
  const stages = Math.ceil((f.sheddingThresholdHz - nadir) / f.shedStepHz - 1e-9);
  return { consequence: 'shedding', shedShare: Math.min(f.maxShedShare, stages * f.shedStepShare) };
}

/**
 * The 30 s after a sudden loss of generation: the swing equation
 * df/dt = f0 · (response − loss) / (2 · inertia), with each reserve
 * source answering after its delay. Once the response covers the loss
 * the frequency relaxes back toward f0. Pure and deterministic.
 */
export function simulateTrip(input: TripInput): TripResult {
  const f = BALANCE.frequency;
  const r = f.response;
  const trace: number[] = [];
  let hz = f.baseHz;
  let nadir = f.baseHz;
  if (input.loss <= 0 || input.load <= 0) {
    for (let i = 0; i < f.steps; i++) trace.push(f.baseHz);
    return { nadir, trace, consequence: 'held', shedShare: 0 };
  }
  const energy = inertia(input);
  for (let i = 1; i <= f.steps; i++) {
    const t = i * f.stepSeconds;
    const response =
      delivered(r.link, input.linkHeadroom, t) +
      delivered(r.battery, input.battery, t) +
      delivered(r.demandResponse, input.demandResponse, t) +
      delivered(r.pumped, input.pumped, t) +
      delivered(r.biogas, input.biogas, t);
    if (response >= input.loss) {
      hz += (f.baseHz - hz) * Math.min(1, f.recoveryPerSecond * f.stepSeconds);
    } else {
      hz += (f.baseHz * (response - input.loss) * f.stepSeconds) / (2 * energy);
      hz = Math.max(f.floorHz, hz);
    }
    nadir = Math.min(nadir, hz);
    trace.push(hz);
  }
  return { nadir, trace, ...consequenceOf(nadir) };
}

/** Largest loss that still ends `held`, by bisection on `simulateTrip`. */
export function maxSurvivableLoss(input: ReserveInput): number {
  if (input.load <= 0) return 0;
  const held = (loss: number) => simulateTrip({ ...input, loss }).consequence === 'held';
  let low = 0;
  let high =
    input.load +
    input.linkHeadroom +
    input.battery +
    input.pumped +
    input.demandResponse +
    input.biogas;
  if (held(high)) return high;
  for (let i = 0; i < BALANCE.frequency.bisectionIterations; i++) {
    const mid = (low + high) / 2;
    if (held(mid)) low = mid;
    else high = mid;
  }
  return low;
}
```

- [ ] **Step 6: Run tests to verify they pass**

Run: `pnpm vitest run src/sim/frequency.test.ts`
Expected: PASS. If "batteries hold a loss they can cover" fails, check the battery delay is one step (0.25 s), not more.

- [ ] **Step 7: Format and commit**

```bash
pnpm format
git add src/shared/constants.ts src/shared/frequency.ts src/sim/frequency.ts src/sim/frequency.test.ts
git commit -m "feat(sim): add the grid frequency trip model

simulateTrip runs 30 s after a sudden loss in 0.25 s steps: inertia
from spinning machines and the outer grid sets the fall, batteries,
demand response, pumped storage and biogas answer after their delays.
The nadir decides between held, load shedding and blackout.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Outage state on the island pools (merge, split, save)

**Files:**

- Modify: `src/sim/islandPools.ts` (interface at :7-12, `mergeInto` :19-27, `syncIslandPools` :43-112)
- Modify: `src/shared/types.ts` (`SaveGame.islandPools` at :1201)
- Modify: `src/sim/state.ts` (serialize :1398, deserialize :1737-1747)
- Modify: `src/storage/serialization.ts` (`isSavedIslandPools` :162)
- Modify: `src/test/saveFixtures.ts` (`fullSave()` islandPools value)
- Test: `src/sim/islandPools.test.ts`, `src/sim/state.test.ts`, `src/storage/serialization.test.ts`

**Interfaces:**

- Produces:
  - `interface IslandOutage { kind: 'shedding' | 'blackout'; shedShare: number; ticksLeft: number; startTick: number }` exported from `src/sim/islandPools.ts`
  - `IslandPool.outage?: IslandOutage`
  - `worseOutage(a: IslandOutage | undefined, b: IslandOutage | undefined): IslandOutage | undefined` exported from `src/sim/islandPools.ts`
  - `SavedIslandPool = [number, number, number] | [number, number, number, [number, number, number, number]]` in `src/shared/types.ts` (4th element: `[kind 0 = shedding / 1 = blackout, shedShare, ticksLeft, startTick]`)

- [ ] **Step 1: Write the failing tests**

Append to `src/sim/islandPools.test.ts` (uses the existing `twoIslands()`, `at()` helpers and imports there; add `buildPowerLines` usage as the existing tests do):

```ts
describe('outage on island pools', () => {
  const outage = (shedShare: number, ticksLeft = 10) =>
    ({ kind: 'shedding', shedShare, ticksLeft, startTick: 5 }) as const;

  it('worseOutage keeps the larger share, then the longer one', () => {
    expect(worseOutage(undefined, outage(0.2))).toEqual(outage(0.2));
    expect(worseOutage(outage(0.4), outage(0.2))).toEqual(outage(0.4));
    expect(worseOutage(outage(0.2, 5), outage(0.2, 9))).toEqual(outage(0.2, 9));
    expect(worseOutage(undefined, undefined)).toBeUndefined();
  });

  it('a merge keeps the worse outage', () => {
    const state = twoIslands();
    const islands = state.islandKeys.length;
    poolForIsland(state, 1).outage = outage(0.2);
    poolForIsland(state, 2).outage = outage(0.5);
    buildPowerLines(state, at(2, 2), at(18, 18)); // joins the two plants
    bumpGridVersion(state);
    recomputeGrid(state);
    syncIslandPools(state);
    expect(state.islandKeys.length).toBeLessThan(islands);
    expect(poolForIsland(state, 1).outage?.shedShare).toBe(0.5);
  });

  it('a split copies the outage to every fragment', () => {
    const state = twoIslands();
    buildPowerLines(state, at(2, 2), at(18, 18));
    bumpGridVersion(state);
    recomputeGrid(state);
    syncIslandPools(state);
    poolForIsland(state, 1).outage = outage(0.3);
    addDamage(state, at(10, 2), 255); // cut the line somewhere in the middle
    recomputeGrid(state);
    syncIslandPools(state);
    for (let n = 1; n < state.islandKeys.length; n++) {
      expect(poolForIsland(state, n).outage?.shedShare).toBe(0.3);
    }
  });
});
```

Import `worseOutage` from `./islandPools.ts`. If `buildPowerLines(state, from, to)` has a different signature, use the one the existing tests in this file use, and pick a damaged tile that lies on the built line (read it back from `state.layers` if needed) so the island really splits — assert `state.islandKeys.length` grew.

Append to `src/sim/state.test.ts`:

```ts
it('round-trips an outage on an island pool and reads 3-element tuples', () => {
  const state = createSimState(1, 24);
  state.money = 1e9;
  placePlant(state, tileIndex(2, 2, 24), PlantType.WindTurbine);
  recomputeGrid(state);
  syncIslandPools(state);
  poolForIsland(state, 1).outage = {
    kind: 'blackout',
    shedShare: 0.75,
    ticksLeft: 7,
    startTick: 3,
  };
  const save = serializeState(state);
  const loaded = deserializeState(save);
  expect(poolForIsland(loaded, 1).outage).toEqual({
    kind: 'blackout',
    shedShare: 0.75,
    ticksLeft: 7,
    startTick: 3,
  });
  const old = {
    ...save,
    islandPools: save.islandPools!.map(([k, b, c]) => [k, b, c]) as [number, number, number][],
  };
  expect(poolForIsland(deserializeState(old), 1).outage).toBeUndefined();
});
```

(Add any missing imports — `placePlant` from `./energy.ts`, `recomputeGrid` from `./powerGrid.ts`, `poolForIsland`, `syncIslandPools` from `./islandPools.ts`, `tileIndex` from `../shared/grid.ts`, `PlantType` from `../shared/types.ts`.)

Append to `src/storage/serialization.test.ts` (follow the file's existing round-trip helper; the essence):

```ts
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
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `pnpm vitest run src/sim/islandPools.test.ts src/sim/state.test.ts src/storage/serialization.test.ts`
Expected: FAIL — `worseOutage` not exported; outage not saved.

- [ ] **Step 3: Implement**

`src/sim/islandPools.ts` — extend the interface and add the helper:

```ts
/** An island's automatic load shedding or blackout after a trip (see frequencyStep.ts). */
export interface IslandOutage {
  kind: 'shedding' | 'blackout';
  /** Share of the island's buildings dark right now. */
  shedShare: number;
  /** Ticks until the next stage (shedding ends, blackout restores a step). */
  ticksLeft: number;
  /** Tick the outage began: seeds the stable choice of dark buildings. */
  startTick: number;
}

export interface IslandPool {
  flexBacklog: number;
  callBudget: number;
  outage?: IslandOutage;
}

/** The worse of two outages: larger dark share first, then more ticks left. */
export function worseOutage(
  a: IslandOutage | undefined,
  b: IslandOutage | undefined,
): IslandOutage | undefined {
  if (!a) return b;
  if (!b) return a;
  if (a.shedShare !== b.shedShare) return a.shedShare > b.shedShare ? a : b;
  return a.ticksLeft >= b.ticksLeft ? a : b;
}
```

In `mergeInto`, in the branch where the slot is already used, after the `flexBacklog`/`callBudget` lines add:

```ts
const outage = worseOutage(existing.outage, pool.outage);
if (outage) existing.outage = outage;
else delete existing.outage;
```

In `syncIslandPools`, after `next` is built (around :97-102) and before it replaces `state.islandPools`, copy every old outage to **all** new islands that overlap the old island (the `overlap[o][n]` table already built above):

```ts
// A split hands the pool to the largest fragment only, but a dark
// district stays dark on every fragment: copy the outage to each one.
for (const [o, oldPool] of oldPoolsByNumber) {
  if (!oldPool.outage) continue;
  for (let n = 1; n < islands; n++) {
    if ((overlap[o]?.[n] ?? 0) === 0) continue;
    const target = next.get(state.islandKeys[n]);
    if (!target) continue;
    const outage = worseOutage(target.outage, { ...oldPool.outage });
    if (outage) target.outage = outage;
  }
}
```

Adapt the names (`oldPoolsByNumber`, `overlap`, `islands`, `next`) to the variables `syncIslandPools` actually uses — read the function first; the essential rule is: for every old island `o` with an outage, every new island `n` with `overlap[o][n] > 0` gets `worseOutage(its own, a copy)`.

`src/shared/types.ts`:

```ts
/** `[kind 0 shedding | 1 blackout, shedShare, ticksLeft, startTick]`. */
export type SavedOutage = [number, number, number, number];
/** `[islandKey, flexBacklog, callBudget, outage?]`. */
export type SavedIslandPool = [number, number, number] | [number, number, number, SavedOutage];
```

and change `islandPools?: [number, number, number][];` to `islandPools?: SavedIslandPool[];`.

`src/sim/state.ts` serialize (:1398):

```ts
    islandPools: [...state.islandPools].map(([key, p]): SavedIslandPool =>
      p.outage
        ? [key, p.flexBacklog, p.callBudget, [p.outage.kind === 'blackout' ? 1 : 0, p.outage.shedShare, p.outage.ticksLeft, p.outage.startTick]]
        : [key, p.flexBacklog, p.callBudget],
    ),
```

deserialize (:1737-1747) — destructure the optional 4th element and restore it when valid:

```ts
for (const [key, flexBacklog, callBudget, outage] of save.islandPools) {
  if (!Number.isInteger(key) || key < 0) continue;
  if (!Number.isFinite(flexBacklog) || !Number.isFinite(callBudget)) continue;
  const pool: IslandPool = {
    flexBacklog: Math.max(0, flexBacklog),
    callBudget: Math.min(callBudgetTicks(), Math.max(0, callBudget)),
  };
  if (outage && outage[2] > 0 && outage[1] > 0) {
    pool.outage = {
      kind: outage[0] === 1 ? 'blackout' : 'shedding',
      shedShare: Math.min(1, outage[1]),
      ticksLeft: Math.round(outage[2]),
      startTick: Math.round(outage[3]),
    };
  }
  pools.set(key, pool);
}
```

`src/storage/serialization.ts` `isSavedIslandPools` (:162): accept length 3, or length 4 whose 4th element is an array of 4 finite numbers:

```ts
function isSavedIslandPools(value: unknown): value is SavedIslandPool[] {
  return (
    Array.isArray(value) &&
    value.every(
      (entry) =>
        Array.isArray(entry) &&
        (entry.length === 3 || entry.length === 4) &&
        entry.slice(0, 3).every((n) => typeof n === 'number' && Number.isFinite(n)) &&
        (entry.length === 3 ||
          (Array.isArray(entry[3]) &&
            entry[3].length === 4 &&
            entry[3].every((n: unknown) => typeof n === 'number' && Number.isFinite(n)))),
    )
  );
}
```

`src/test/saveFixtures.ts`: make the `islandPools` value in `fullSave()` include one 4-element entry, e.g. `[[1, 0, 10, [1, 0.5, 20, 7]]]`, so the full-coverage tests exercise it.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm vitest run src/sim/islandPools.test.ts src/sim/state.test.ts src/storage/serialization.test.ts && pnpm typecheck`
Expected: PASS, no type errors.

- [ ] **Step 5: Format and commit**

```bash
pnpm format
git add src/sim/islandPools.ts src/sim/islandPools.test.ts src/shared/types.ts src/sim/state.ts src/sim/state.test.ts src/storage/serialization.ts src/storage/serialization.test.ts src/test/saveFixtures.ts
git commit -m "feat(sim): keep a grid outage on the island pools

An island pool can carry load shedding or a blackout. A merge keeps
the worse outage, a split copies it to every fragment, and the save
stores it as an optional fourth element of the pool tuple, so older
saves still load.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: The `gridFrequency` city flag

**Files:**

- Modify: `src/sim/state.ts` (`SimState` near `sandbox` :360; `createSimState` :762; `serializeState` near :1393; `deserializeState` near :1549)
- Modify: `src/shared/types.ts` (`SaveGame` near `sandbox?` :1163)
- Modify: `src/storage/serialization.ts` (`FIELD_READERS` near `sandbox` :266)
- Modify: `src/test/saveFixtures.ts` (`fullSave()`)
- Modify: `src/shared/messages.ts` (`init` command :25-43)
- Modify: `src/sim/engine.ts` (`case 'init'` layout branch :79-89 and seeded branch :90-105)
- Test: `src/sim/state.test.ts`, `src/sim/engine.test.ts`

**Interfaces:**

- Produces: `SimState.gridFrequency: boolean`; `SaveGame.gridFrequency?: true`; init command field `gridFrequency?: boolean`.

- [ ] **Step 1: Write the failing tests**

`src/sim/state.test.ts`:

```ts
it('saves the grid frequency flag only when on', () => {
  const state = createSimState(1, 16);
  expect(state.gridFrequency).toBe(false);
  expect('gridFrequency' in serializeState(state)).toBe(false);
  state.gridFrequency = true;
  const save = serializeState(state);
  expect(save.gridFrequency).toBe(true);
  expect(deserializeState(save).gridFrequency).toBe(true);
  const { gridFrequency: _drop, ...old } = save;
  expect(deserializeState(old).gridFrequency).toBe(false);
});
```

`src/sim/engine.test.ts` (follow the file's existing init tests):

```ts
it('init founds a city with grid frequency only when asked', () => {
  const on = new SimEngine(3, 16);
  on.applyCommand({ type: 'init', seed: 3, size: 16, gridFrequency: true });
  expect(on.state.gridFrequency).toBe(true);
  const off = new SimEngine(3, 16);
  off.applyCommand({ type: 'init', seed: 3, size: 16 });
  expect(off.state.gridFrequency).toBe(false);
});
```

- [ ] **Step 2: Run to verify failure**

Run: `pnpm vitest run src/sim/state.test.ts src/sim/engine.test.ts`
Expected: FAIL — property `gridFrequency` missing.

- [ ] **Step 3: Implement**

- `SimState`, after `sandbox`:
  ```ts
  /** Founded with grid frequency (trips, load shedding, blackouts); fixed for the city's life. */
  gridFrequency: boolean;
  ```
- `createSimState`: `gridFrequency: false,` after `sandbox: false,`.
- `serializeState`, after the sandbox spread: `...(state.gridFrequency ? { gridFrequency: true as const } : {}),`
- `deserializeState`, after the sandbox line: `state.gridFrequency = save.gridFrequency === true;`
- `SaveGame`, after `sandbox?`:
  ```ts
  /** Founded with grid frequency (absent in older saves → off). */
  gridFrequency?: true;
  ```
- `FIELD_READERS`: `gridFrequency: (value) => (value === true ? true : undefined),`
- `fullSave()`: `gridFrequency: true,`
- `messages.ts` init: add `gridFrequency?: boolean;`
- `engine.ts`, in both the layout and the seeded branch, next to `this.state.sandbox = command.sandbox === true;`:

  ```ts
  this.state.gridFrequency = command.gridFrequency === true;
  ```

  The scenario branch stays untouched (scenarios run without it).

- [ ] **Step 4: Run to verify pass**

Run: `pnpm vitest run src/sim/state.test.ts src/sim/engine.test.ts src/storage && pnpm typecheck`
Expected: PASS.

- [ ] **Step 5: Format and commit**

```bash
pnpm format
git add src/sim/state.ts src/sim/state.test.ts src/shared/types.ts src/storage/serialization.ts src/test/saveFixtures.ts src/shared/messages.ts src/sim/engine.ts src/sim/engine.test.ts
git commit -m "feat(sim): add the grid frequency city flag

Set when a city is founded, saved only when on, so older saves load
with it off. Scenarios never set it.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Apply and count down an outage in the energy step

**Files:**

- Create: `src/sim/frequencyStep.ts`
- Modify: `src/sim/energy.ts` (per-island loop :453-576)
- Test: `src/sim/frequencyStep.test.ts`

**Interfaces:**

- Consumes: `IslandOutage`, `IslandPool` (Task 2), `state.gridFrequency` (Task 3), `BALANCE.frequency` (Task 1), `hashTileTick(index, tick)` from `./energy.ts`.
- Produces (in `src/sim/frequencyStep.ts`):
  - `outageKeepShare(pool: IslandPool): number` — `1 − shedShare`, 1 without an outage
  - `isShed(pool: IslandPool, index: number): boolean`
  - `startOutage(pool: IslandPool, kind: 'shedding' | 'blackout', shedShare: number, tick: number): void` — replaces only when worse
  - `countDownOutage(pool: IslandPool): void`
  - `outageTicksRemaining(outage: IslandOutage): number`

**Note on imports:** `frequencyStep.ts` imports `hashTileTick` from `./energy.ts`, and `energy.ts` imports from `./frequencyStep.ts`. To avoid a cycle, move `hashTileTick` (energy.ts:673-678) into `src/sim/hash.ts` and re-export it from `energy.ts` (`export { hashTileTick } from './hash.ts';`) so existing imports keep working.

- [ ] **Step 1: Write the failing tests**

Create `src/sim/frequencyStep.test.ts`:

```ts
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
    startOutage(p, 'shedding', 0.2, 102);
    const q = pool();
    startOutage(q, 'shedding', 0.2, 100);
    startOutage(q, 'shedding', 0.4, 105);
    expect(q.outage?.shedShare).toBe(0.4);
    expect(q.outage?.startTick).toBe(105);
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

function town(): SimState {
  const state = createSimState(1, SIZE);
  state.money = 1e9;
  state.gridFrequency = true;
  placePlant(state, at(4, 4), PlantType.BiogasPlant);
  for (let x = 5; x < 15; x++) {
    state.layers.zone[at(x, 5)] = Zone.Residential;
    state.layers.density[at(x, 5)] = 2;
  }
  recomputeGrid(state);
  syncIslandPools(state);
  return state;
}

describe('outage in the energy step', () => {
  it('dark buildings stay unsupplied and draw nothing', () => {
    const state = town();
    energyStep(state, { chargingByIsland: new Float64Array(state.islandKeys.length) });
    const before = state.lastEnergy.buildingConsumption;
    expect(before).toBeGreaterThan(0);
    startOutage(poolForIsland(state, 1), 'blackout', 1, state.tick);
    energyStep(state, { chargingByIsland: new Float64Array(state.islandKeys.length) });
    expect(state.lastEnergy.buildingConsumption).toBe(0);
    for (let x = 5; x < 15; x++) {
      expect(state.layers.supplied[at(x, 5)]).toBe(SupplyStatus.Undersupplied);
    }
  });

  it('counts the outage down once per tick', () => {
    const state = town();
    startOutage(poolForIsland(state, 1), 'shedding', 0.3, state.tick);
    energyStep(state, { chargingByIsland: new Float64Array(state.islandKeys.length) });
    expect(poolForIsland(state, 1).outage?.ticksLeft).toBe(F.sheddingTicks - 1);
  });

  it('the outage follows the pool after a new plant re-partitions the grid', () => {
    const state = town();
    startOutage(poolForIsland(state, 1), 'blackout', 1, state.tick);
    placePlant(state, at(20, 20), PlantType.SolarFarm); // a second island appears
    energyStep(state, { chargingByIsland: new Float64Array(state.islandKeys.length + 1) });
    const dark = [...state.islandPools.values()].filter((p) => p.outage);
    expect(dark).toHaveLength(1);
  });
});
```

Adjust the town helper to how `energy.test.ts` builds a supplied building (its `addBuilding`, roads, temperature), and the supply layer name (`state.layers.supplied` or similar) to what `setSupplied` writes — read `energy.test.ts` first and reuse its helpers rather than inventing new ones.

- [ ] **Step 2: Run to verify failure**

Run: `pnpm vitest run src/sim/frequencyStep.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Move `hashTileTick`**

Create `src/sim/hash.ts` with the function body moved verbatim from `energy.ts:673-678`, and in `energy.ts` replace it by `export { hashTileTick } from './hash.ts';` plus `import { hashTileTick } from './hash.ts';` for its own use.

- [ ] **Step 4: Implement the lifecycle**

Create `src/sim/frequencyStep.ts`:

```ts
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
  pool.outage = { kind, shedShare, ticksLeft, startTick: tick };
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
```

- [ ] **Step 5: Wire it into `energyStep`**

In `src/sim/energy.ts`, in the per-island loop (`for (let n = 1; n < islands; n++)`, :453):

1. Before the `balanceIsland({...}, poolForIsland(state, n))` call, take the pool once and the keep share:

   ```ts
   const pool = poolForIsland(state, n);
   // An island in load shedding or blackout serves only the share of
   // its demand whose buildings are still lit (see frequencyStep.ts).
   const keep = outageKeepShare(pool);
   ```

   and pass `pool` to `balanceIsland` instead of calling `poolForIsland` again. Multiply each demand input by `keep`: `demand.buildings`, `demand.heating`, `demand.cooling`, `demand.charging`, `demand.heatPumps`, `demand.traction`, `businessDemand`, `industrialDemand`. (Leave `contractedBuildings` alone.) With `keep` = 1 the inputs are unchanged.

2. In the deficit loop (:570-575), dark buildings come first:

   ```ts
   for (const index of connectedByIsland[n]) {
     const undersupplied =
       isShed(pool, index) || (deficitShare > 0 && hashTileTick(index, state.tick) < deficitShare);
     setSupplied(state, index, undersupplied ? SupplyStatus.Undersupplied : SupplyStatus.Supplied);
   }
   ```

3. At the end of the island's iteration: `if (state.gridFrequency) countDownOutage(pool);`

Import `countDownOutage, isShed, outageKeepShare` from `./frequencyStep.ts`.

- [ ] **Step 6: Run to verify pass**

Run: `pnpm vitest run src/sim/frequencyStep.test.ts src/sim/energy.test.ts src/sim/islandBalance.test.ts`
Expected: PASS — existing energy tests unchanged (no outage → keep 1).

- [ ] **Step 7: Format and commit**

```bash
pnpm format
git add src/sim/frequencyStep.ts src/sim/frequencyStep.test.ts src/sim/hash.ts src/sim/energy.ts
git commit -m "feat(sim): darken an island during load shedding or blackout

An outage scales the island's demand by the lit share and keeps a
stable, seeded set of buildings dark; shedding ends after its ticks,
a blackout restores in four steps.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Trip detection, event log, reserve figures and stats

**Files:**

- Modify: `src/sim/frequencyStep.ts`
- Modify: `src/sim/energy.ts` (per-island loop, after the storage deltas are applied :524-535 and before `perIsland.push` :541)
- Modify: `src/sim/state.ts` (`SimState`: `frequencyLog`, `frequencyPrev`, `frequencyReserve`; `createSimState`)
- Modify: `src/shared/types.ts` (`IslandStats` :818-839, `GlobalStats` :841, new `FrequencyEventInfo`)
- Modify: `src/sim/tick.ts` (`buildStats` :232-302)
- Modify: `src/ui/districtStatus.test.ts` (:5-22) and `src/ui/intros.test.ts` (:34-51) island factories
- Test: `src/sim/frequencyStep.test.ts`, `src/sim/tick.test.ts` (or wherever `buildStats` is tested)

**Interfaces:**

- Consumes: Task 1 model, Task 4 lifecycle, `IslandResult` fields (`solar, wind, rooftop, hydro, tidal, geothermal, biogas, gridImport, importCapacity, shed, shedPool, batteryDelta, pumpedDelta, consumptionThisTick`), census `c` (`solarFarms, windTurbines, biogasPlants, runOfRiverPlants, tidalPlants, geothermalPlants, batteries, pumpedCapacity`).
- Produces:
  - `type FrequencyCause = 'random' | 'storm' | 'disconnect'` (types.ts)
  - `interface FrequencyEventInfo { tick: number; island: number; key: number; cause: FrequencyCause; source: string; loss: number; nadir: number; consequence: 'held' | 'shedding' | 'blackout'; shedShare: number }` (types.ts) — `source` is `'solar' | 'wind' | 'biogas' | 'hydro' | 'tidal' | 'geothermal' | 'link' | 'generation'`
  - `IslandStats` gains `maxSurvivableLoss: number; largestUnit: number; reserveStatus: 'ok' | 'shedding' | 'blackout'; outage: { kind: 'shedding' | 'blackout'; shedShare: number; ticksLeft: number } | null`
  - `GlobalStats.frequency: { enabled: boolean; log: FrequencyEventInfo[]; lastTrace: number[] }`
  - `SimState.frequencyLog: Array<FrequencyEventInfo & { trace: number[] }>` (in memory, newest last, at most `logSize`)
  - `SimState.frequencyPrev: Map<number, number>` (island key → non-dispatchable generation last tick; in memory)
  - `SimState.frequencyReserve: Map<number, { maxSurvivableLoss: number; largestUnit: number; reserveStatus: TripConsequence }>` (island key → cached figures; in memory)
  - `frequencyAfterBalance(state: SimState, n: number, pool: IslandPool, island: IslandFrequencyInput): IslandFrequencyFigures` in `frequencyStep.ts`, where
    ```ts
    export interface IslandFrequencyInput {
      result: IslandResult;
      census: {
        solarFarms: number;
        windTurbines: number;
        biogasPlants: number;
        runOfRiverPlants: number;
        tidalPlants: number;
        geothermalPlants: number;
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
    ```

- [ ] **Step 1: Write the failing tests**

Append to `src/sim/frequencyStep.test.ts` (reuse `town()` from Task 4; add `stepTick` from `./tick.ts`, `buildStats` too):

```ts
describe('trips', () => {
  it('toggle off: no rng draw, no log, neutral figures', () => {
    const state = town();
    state.gridFrequency = false;
    const rng = state.rng.getState();
    energyStep(state, { chargingByIsland: new Float64Array(state.islandKeys.length) });
    expect(state.rng.getState()).toBe(rng);
    expect(state.frequencyLog).toHaveLength(0);
    expect(state.lastIslands[0].reserveStatus).toBe('ok');
    expect(state.lastIslands[0].outage).toBeNull();
  });

  it('a sudden generation drop is a trip', () => {
    const state = town();
    state.frequencyPrev.set(state.islandKeys[1], 1e6); // pretend huge solar last tick
    energyStep(state, { chargingByIsland: new Float64Array(state.islandKeys.length) });
    const event = state.frequencyLog.at(-1);
    expect(event?.cause).toBe('disconnect');
    expect(event?.loss).toBeGreaterThan(0);
  });

  it('a random trip on an island without reserve ends in an outage', () => {
    const state = town();
    state.rng.chance = () => true; // force the draw for this test
    energyStep(state, { chargingByIsland: new Float64Array(state.islandKeys.length) });
    const event = state.frequencyLog.at(-1)!;
    expect(event.cause).toBe('random');
    expect(event.source).toBe('biogas');
    if (event.consequence !== 'held') expect(poolForIsland(state, 1).outage).toBeDefined();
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
    energyStep(state, { chargingByIsland: new Float64Array(state.islandKeys.length) });
    const island = state.lastIslands[0];
    expect(island.largestUnit).toBeGreaterThan(0);
    expect(['ok', 'shedding', 'blackout']).toContain(island.reserveStatus);
    const stats = buildStats(state);
    expect(stats.frequency.enabled).toBe(true);
  });
});
```

If `state.rng.chance` cannot be reassigned (class method), replace that test's forcing by setting `BALANCE`-independent state: call the exported `frequencyAfterBalance` directly with a stub `state.rng = { ...state.rng, chance: () => true, next: () => 0 }` cast as needed — the point is to force one random trip on the biogas plant.

If `stepTick` for 10 days exceeds ~15 s under coverage, cut to 5 days.

- [ ] **Step 2: Run to verify failure**

Run: `pnpm vitest run src/sim/frequencyStep.test.ts`
Expected: FAIL — `frequencyLog` undefined, `reserveStatus` missing.

- [ ] **Step 3: Types and state**

`src/shared/types.ts`: add `FrequencyCause`, `FrequencyEventInfo` (as in Interfaces), the four `IslandStats` fields, and in `GlobalStats`:

```ts
  /** Grid frequency: off for cities founded without it. */
  frequency: { enabled: boolean; log: FrequencyEventInfo[]; lastTrace: number[] };
```

`src/sim/state.ts` `SimState` (near `lastIslands`):

```ts
/** Last grid frequency events, newest last (in memory only). */
frequencyLog: Array<FrequencyEventInfo & { trace: number[] }>;
/** Island key → non-dispatchable generation last tick (in memory only). */
frequencyPrev: Map<number, number>;
/** Island key → reserve figures from the last stats sample (in memory only). */
frequencyReserve: Map<
  number,
  {
    maxSurvivableLoss: number;
    largestUnit: number;
    reserveStatus: 'held' | 'shedding' | 'blackout';
  }
>;
```

`createSimState`: `frequencyLog: [], frequencyPrev: new Map(), frequencyReserve: new Map(),`.

- [ ] **Step 4: Implement `frequencyAfterBalance`**

Append to `src/sim/frequencyStep.ts`:

```ts
import { TICKS_PER_DAY, TICKS_PER_HISTORY_SAMPLE } from '../shared/constants.ts';
import { DisasterKind, type FrequencyCause } from '../shared/types.ts';
import {
  maxSurvivableLoss,
  simulateTrip,
  type ReserveInput,
  type TripConsequence,
} from './frequency.ts';
import type { IslandResult } from './islandBalance.ts';
import type { SimState } from './state.ts';

// (IslandFrequencyInput / IslandFrequencyFigures as in Interfaces)

const NEUTRAL: IslandFrequencyFigures = {
  maxSurvivableLoss: 0,
  largestUnit: 0,
  reserveStatus: 'held',
};

function steadyGeneration(r: IslandResult): number {
  return r.solar + r.wind + r.rooftop + r.hydro + r.tidal + r.geothermal;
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
    linkHeadroom: Math.max(0, r.importCapacity - r.gridImport),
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

/** A spinning source loses the tripped plant's inertia too. */
function withoutTripped(reserve: ReserveInput, source: string, loss: number): ReserveInput {
  const s = { ...reserve.spinning };
  if (source === 'biogas') s.biogas = Math.max(0, s.biogas - loss);
  if (source === 'geothermal') s.geothermal = Math.max(0, s.geothermal - loss);
  if (source === 'hydro') s.hydro = Math.max(0, s.hydro - loss);
  if (source === 'tidal') s.tidal = Math.max(0, s.tidal - loss);
  const linkHeadroom = source === 'link' ? 0 : reserve.linkHeadroom;
  return { ...reserve, spinning: s, linkHeadroom };
}

function log(state: SimState, event: FrequencyEventInfo & { trace: number[] }): void {
  state.frequencyLog.push(event);
  if (state.frequencyLog.length > BALANCE.frequency.logSize) state.frequencyLog.shift();
}

/**
 * After the island's balance: detect a trip (a seeded random one, or a
 * sudden drop of non-dispatchable generation), simulate it, start the
 * outage it causes, and refresh the cached reserve figures every stats
 * sample. Returns the figures for the island's stats.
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
  const steady = steadyGeneration(r);
  const previous = state.frequencyPrev.get(key);
  state.frequencyPrev.set(key, steady);
  if (load <= 0) {
    state.frequencyReserve.delete(key);
    return NEUTRAL;
  }

  const reserve = reserveOf(island, pool);
  const candidates = units(island);
  let trip: { cause: FrequencyCause; source: string; loss: number } | null = null;

  if (state.rng.chance(f.tripRatePerDay / TICKS_PER_DAY) && candidates.length > 0) {
    const sum = candidates.reduce((total, u) => total + u.total, 0);
    let pick = state.rng.next() * sum;
    const unit = candidates.find((u) => (pick -= u.total) < 0) ?? candidates[candidates.length - 1];
    trip = { cause: 'random', source: unit.source, loss: unit.each };
  }
  const drop = previous === undefined ? 0 : previous - steady;
  if (drop > f.dropTripShare * load) {
    const storm = state.disasters.active.some((e) => e.kind === DisasterKind.Storm);
    const loss = drop + (trip?.loss ?? 0);
    trip = { cause: storm ? 'storm' : 'disconnect', source: trip?.source ?? 'generation', loss };
  }

  if (trip) {
    const result = simulateTrip({
      ...withoutTripped(reserve, trip.source, trip.loss),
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

  const cached = state.frequencyReserve.get(key);
  if (!cached || state.tick % TICKS_PER_HISTORY_SAMPLE === 0) {
    const largest = candidates.reduce((max, u) => Math.max(max, u.each), 0);
    const figures = {
      maxSurvivableLoss: maxSurvivableLoss(reserve),
      largestUnit: largest,
      reserveStatus:
        largest > 0
          ? simulateTrip({
              ...withoutTripped(
                reserve,
                candidates.find((u) => u.each === largest)!.source,
                largest,
              ),
              loss: largest,
            }).consequence
          : ('held' as TripConsequence),
    };
    state.frequencyReserve.set(key, figures);
    return figures;
  }
  return cached;
}
```

Order matters for determinism: the rng draws (`chance`, then `next` only on a trip) happen only with the toggle on and only for islands with load.

- [ ] **Step 5: Wire into `energyStep` and stats**

In the per-island loop of `energyStep`, after the storage deltas are applied and before `perIsland.push`:

```ts
const figures = frequencyAfterBalance(state, n, pool, {
  result,
  census: c,
  batteryPowerLimit: c.batteries * BALANCE.energy.batteryPowerLimit,
  batteryStored: battery.stored,
  pumpedPowerLimit: c.pumpedCapacity * BALANCE.energy.pumpedStoragePowerLimit,
  pumpedStored: pumped.stored,
  biogasCapacity: c.biogasPlants * BALANCE.energy.biogasMaxOutput,
  demandResponseActive: state.demandResponse.active,
});
```

(Use the same expressions `energyStep` already passes to `balanceIsland` for the limits and capacity; `battery`/`pumped` are the pools read before the balance — use their `stored` before the delta, the reserve formula caps by it.)

Move the `countDownOutage(pool)` call from Task 4 **before** `frequencyAfterBalance`, so a fresh outage keeps its full length.

Add to the `perIsland.push({...})` object:

```ts
      maxSurvivableLoss: figures.maxSurvivableLoss,
      largestUnit: figures.largestUnit,
      reserveStatus: figures.reserveStatus === 'held' ? 'ok' : figures.reserveStatus,
      outage: pool.outage
        ? { kind: pool.outage.kind, shedShare: pool.outage.shedShare, ticksLeft: outageTicksRemaining(pool.outage) }
        : null,
```

Any other place that builds an `IslandStats` (search `importCost:` in `src/`) gets the same four fields at neutral values (`0, 0, 'ok', null`).

`src/sim/tick.ts` `buildStats`, after `islands:`:

```ts
    frequency: {
      enabled: state.gridFrequency,
      log: state.frequencyLog.map(({ trace: _trace, ...event }) => event),
      lastTrace: state.frequencyLog.at(-1)?.trace.slice() ?? [],
    },
```

Update the island factories in `src/ui/districtStatus.test.ts:5-22` and `src/ui/intros.test.ts:34-51` with the four new fields (`maxSurvivableLoss: 0, largestUnit: 0, reserveStatus: 'ok', outage: null`).

- [ ] **Step 6: Run to verify pass**

Run: `pnpm vitest run src/sim src/ui && pnpm typecheck`
Expected: PASS.

- [ ] **Step 7: Format and commit**

```bash
pnpm format
git add src/sim/frequencyStep.ts src/sim/frequencyStep.test.ts src/sim/energy.ts src/sim/state.ts src/shared/types.ts src/sim/tick.ts src/ui/districtStatus.test.ts src/ui/intros.test.ts
git commit -m "feat(sim): detect trips and report island reserve

Rare seeded random trips and sudden drops of non-dispatchable
generation run the frequency model and start load shedding or a
blackout. Each island reports how large a loss it survives, its
largest unit and an outage countdown; the last events go to the UI.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: The `stableGrid` goal

**Files:**

- Modify: `src/sim/goals.ts` (`GOAL_IDS` :8-33; next to `districtGrid` :291-305; `goalStates()` :308)
- Modify: `src/sim/state.ts` (`goalProgress`: `frequencyFailures`), `src/shared/types.ts` (`SaveGame.frequencyFailures?: number`), `src/storage/serialization.ts` (reader `finiteNum`), `src/test/saveFixtures.ts`
- Modify: `src/ui/i18n.tsx` (goal title/description keys, en + de — copy the key pattern of `districtGrid`)
- Test: `src/sim/goals.test.ts`

**Interfaces:**

- Consumes: `state.frequencyLog` (Task 5), `state.gridFrequency`.
- Produces: goal id `'stableGrid'`.

- [ ] **Step 1: Write the failing test** (follow the `districtGrid` tests in `goals.test.ts`)

```ts
describe('stableGrid', () => {
  it('is hidden without grid frequency', () => {
    const state = createSimState(1, 16);
    expect(goalStates(state).some((g) => g.id === 'stableGrid')).toBe(false);
    state.gridFrequency = true;
    expect(goalStates(state).some((g) => g.id === 'stableGrid')).toBe(true);
  });

  it('is won by a day without shedding or blackout on an island with buildings', () => {
    const state = cityWithBuildings(); // reuse the helper districtGrid's tests use
    state.gridFrequency = true;
    state.tick = TICKS_PER_DAY - 1;
    stepTick(state);
    expect(state.goalsAchieved.has('stableGrid')).toBe(true);
  });

  it('is not won on a day with a shedding event', () => {
    const state = cityWithBuildings();
    state.gridFrequency = true;
    state.goalProgress.frequencyFailures = 1;
    state.tick = TICKS_PER_DAY - 1;
    stepTick(state);
    expect(state.goalsAchieved.has('stableGrid')).toBe(false);
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `pnpm vitest run src/sim/goals.test.ts` — FAIL.

- [ ] **Step 3: Implement**

- Add `'stableGrid'` to `GOAL_IDS`.
- `goalProgress.frequencyFailures: number` (0 in `createSimState`), saved as `SaveGame.frequencyFailures?: number` exactly like `districtDeficitTicks` (serialize, deserialize with `finiteNum`, reader, `fullSave()`).
- In `goalsStep`, next to `districtGrid`:

```ts
if (state.gridFrequency) {
  if (state.frequencyLog.some((e) => e.tick === state.tick && e.consequence !== 'held')) {
    progress.frequencyFailures++;
  }
  if (state.tick % TICKS_PER_DAY === 0) {
    const lit = state.lastIslands.some((i) => i.buildings > 0);
    if (!achieved.has('stableGrid') && lit && progress.frequencyFailures === 0) {
      achieved.add('stableGrid');
    }
    progress.frequencyFailures = 0;
  }
}
```

(Several failing islands in one tick count once — any failure blocks the day.)

- `goalStates()`: filter out `stableGrid` when `!state.gridFrequency`, like `stormProof` with `disasterScale === 0`.
- i18n: title and description for `stableGrid` in en and de, in the same key pattern the other goals use, e.g. en "Stable grid" / "A whole day without load shedding or blackout", de "Stabiles Netz" / "Ein ganzer Tag ohne Lastabwurf oder Blackout".

- [ ] **Step 4: Run to verify pass**

Run: `pnpm vitest run src/sim/goals.test.ts src/storage && pnpm typecheck` — PASS.

- [ ] **Step 5: Format and commit**

```bash
pnpm format
git add src/sim/goals.ts src/sim/goals.test.ts src/sim/state.ts src/shared/types.ts src/storage/serialization.ts src/test/saveFixtures.ts src/ui/i18n.tsx
git commit -m "feat(sim): add the stable grid goal

Won by a whole day without load shedding or blackout on a city with
grid frequency; hidden in cities without it.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Agent tools and docs

**Files:**

- Modify: `src/agent/tools.ts` (`NewCityOptions` :62-77, `readNewCityOptions` :457-485, `start_new_city` :2059-2091, `get_energy_report` description :1158-1160, new `get_frequency_events` after `get_disasters` :1381-1411)
- Modify: `src/agent/tools.test.ts` (name list :185-235, `readOnly` count, `start_new_city` `toEqual`s :872-920)
- Modify: `docs/agent-tools.md` (table :172+, tool count text :18, :22)

**Interfaces:**

- Consumes: `GlobalStats.frequency`, `IslandStats` fields (Task 5); init `gridFrequency` (Task 3).
- Produces: `NewCityOptions.gridFrequency?: boolean`; tool `get_frequency_events`.

- [ ] **Step 1: Write the failing tests**

In `tools.test.ts`:

- Insert `'get_frequency_events'` into the pinned name list right after `'get_disasters'`, and raise `expect(readOnly).toHaveLength(13)` to 14.
- Update every `start_new_city` / `import_town` `toEqual` of `newCities` to include `gridFrequency: true` (default), and add:

```ts
it('start_new_city passes gridFrequency false through', async () => {
  const { call, newCities } = createHarness();
  await call('start_new_city', { gridFrequency: false });
  expect(newCities.at(-1)?.gridFrequency).toBe(false);
});

it('get_frequency_events reports the log and island reserve', async () => {
  const { call, engine } = createHarness();
  engine.state.gridFrequency = true;
  engine.state.frequencyLog.push({
    tick: 5,
    island: 1,
    key: 1,
    cause: 'random',
    source: 'biogas',
    loss: 40,
    nadir: 48.6,
    consequence: 'shedding',
    shedShare: 0.2,
    trace: [50, 49, 48.6],
  });
  await call('inspect_tile', { x: 0, y: 0 }); // forces a fresh snapshot (see get_disasters test)
  const result = (await call('get_frequency_events', { includeTrace: true })) as {
    enabled: boolean;
    events: Array<{ cause: string; nadir: number; consequence: string }>;
    lastTrace: number[];
  };
  expect(result.enabled).toBe(true);
  expect(result.events[0]).toMatchObject({ cause: 'random', consequence: 'shedding' });
  expect(result.lastTrace).toEqual([50, 49, 48.6]);
});
```

- [ ] **Step 2: Run to verify failure**

Run: `pnpm vitest run src/agent/tools.test.ts` — FAIL.

- [ ] **Step 3: Implement**

`NewCityOptions`: `gridFrequency?: boolean;`.

`readNewCityOptions` tail:

```ts
const gridFrequency = 'gridFrequency' in input ? readBoolean(input, 'gridFrequency') : true;
return {
  options: {
    size,
    startingMoney,
    seed,
    disasterScale: DISASTER_LEVEL_SCALE[disasters],
    gridFrequency,
    ...(sandbox ? { sandbox: true } : {}),
  },
  summary: { size, difficulty, seed, disasters, sandbox, gridFrequency },
};
```

`start_new_city`: add to `properties`:

```ts
            gridFrequency: {
              type: 'boolean',
              description:
                'Grid frequency (default true): sudden plant losses must be caught by inertia and fast reserve, or the district sheds load or blacks out.',
            },
```

and append to the description: `'gridFrequency (default true) adds trips, load shedding and blackouts. '`.

`get_energy_report` description: append to the island field list `maxSurvivableLoss (largest sudden loss the island rides through), largestUnit, reserveStatus (ok | shedding | blackout: what losing the largest unit would cause), outage (kind, shedShare, ticksLeft, or null)`.

New tool after `get_disasters`:

```ts
    {
      name: 'get_frequency_events',
      description:
        'Grid frequency: whether this city has it, and the last sudden losses of generation ' +
        '(trips) — when, which district, the cause (random plant trip, storm, or a plant or ' +
        'line taken off the grid), the power lost, the lowest frequency reached (Hz) and the ' +
        'consequence: held, load shedding (a share of buildings dark for a while) or a ' +
        'blackout. Islands ride through a trip with inertia (biogas, hydro, pumped storage, ' +
        'geothermal, tidal), batteries, demand response or a substation. includeTrace adds ' +
        'the last event\'s frequency curve.',
      inputSchema: {
        type: 'object',
        properties: { includeTrace: { type: 'boolean' } },
      },
      annotations: { readOnlyHint: true },
      async execute(input) {
        const s = requireStats(ctx);
        const includeTrace = 'includeTrace' in input ? readBoolean(input, 'includeTrace') : false;
        return {
          enabled: s.frequency.enabled,
          events: s.frequency.log.map((e) => ({
            ...e,
            loss: round(e.loss),
            nadir: round(e.nadir, 2),
            shedShare: round(e.shedShare, 2),
          })),
          ...(includeTrace ? { lastTrace: s.frequency.lastTrace.map((hz) => round(hz, 2)) } : {}),
        };
      },
    },
```

(Use the file's existing `round`, `readBoolean`, `requireStats`; check `readBoolean`'s signature and the `input` type used by other tools.)

The UI side that receives `startNewCity(options)` (`App.tsx` `startNewCityFromTool`) gets `gridFrequency` in Task 8.

`docs/agent-tools.md`: add a row after `get_disasters`:

```
| `get_frequency_events`    | read  | Grid frequency on/off, the last trips with cause, lost power, lowest frequency (Hz) and consequence (held / load shedding / blackout); `includeTrace` adds the last frequency curve |
```

Extend the `start_new_city` row with `` `gridFrequency` (default true: trips, load shedding, blackouts) `` and the `get_energy_report` row with the four island fields. Fix the stale tool count in the intro (:18, :22) to the current number (count the names in the test list).

- [ ] **Step 4: Run to verify pass**

Run: `pnpm vitest run src/agent && pnpm typecheck` — PASS.

- [ ] **Step 5: Format and commit**

```bash
pnpm format
git add src/agent/tools.ts src/agent/tools.test.ts docs/agent-tools.md
git commit -m "feat(agent): expose grid frequency to agents

start_new_city takes gridFrequency, get_energy_report lists each
island's reserve and outage, and get_frequency_events returns the
last trips with their nadir and consequence.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: New-game toggle

**Files:**

- Modify: `src/ui/newGame.ts` (`NewGameOptions` :7-20, `DEFAULT_NEW_GAME` :62-67, `readPendingNewGame` :102-141)
- Modify: `src/ui/NewGamePage.tsx` (state, `start()` :159-172, JSX after the disasters section :408-424)
- Modify: `src/ui/App.tsx` (`useSimBridge({...})` :250-259; `startNewCityFromTool` :370-377)
- Modify: `src/ui/useSimBridge.ts` (`SimBridgeOptions` :39-53; init post :117-128)
- Modify: `src/ui/i18n.tsx` (en + de: `newGame.gridFrequency`, `newGame.gridFrequency.hint`)
- Test: `src/ui/newGame.test.ts`

**Interfaces:**

- Consumes: init command `gridFrequency?: boolean` (Task 3); `NewCityOptions.gridFrequency` (Task 7).
- Produces: `NewGameOptions.gridFrequency: boolean` (default `true`).

- [ ] **Step 1: Write the failing tests** (in the style of the `pending sandbox` block, `newGame.test.ts:58-93`)

```ts
describe('pending grid frequency', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', memoryStorage());
    vi.resetModules();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('defaults to on', async () => {
    const m = await import('./newGame.ts');
    expect(m.DEFAULT_NEW_GAME.gridFrequency).toBe(true);
    localStorage.setItem('voltopia.pendingNewGame', JSON.stringify({}));
    expect(m.consumePendingNewGame().gridFrequency).toBe(true);
  });

  it('reads back an explicit off', async () => {
    const m = await import('./newGame.ts');
    m.storePendingNewGame({ ...m.DEFAULT_NEW_GAME, gridFrequency: false });
    expect(m.consumePendingNewGame().gridFrequency).toBe(false);
  });

  it('treats a non-boolean as the default', async () => {
    const m = await import('./newGame.ts');
    localStorage.setItem('voltopia.pendingNewGame', JSON.stringify({ gridFrequency: 'no' }));
    expect(m.consumePendingNewGame().gridFrequency).toBe(true);
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `pnpm vitest run src/ui/newGame.test.ts` — FAIL.

- [ ] **Step 3: Implement**

- `NewGameOptions`: `gridFrequency: boolean;` — `DEFAULT_NEW_GAME`: `gridFrequency: true,`.
- `readPendingNewGame`: `gridFrequency: parsed.gridFrequency === false ? false : true,` (scenario starts ignore it — the engine's scenario branch never reads it).
- `NewGamePage.tsx`: `const [gridFrequency, setGridFrequency] = useState(initial.gridFrequency ?? true);` (use the same source the page uses for its other initial values), pass `gridFrequency` in `storePendingNewGame({...})` in `start()`, and after the disasters section:

```tsx
<section>
  <label className="option-toggle">
    <input
      type="checkbox"
      data-testid="grid-frequency-toggle"
      checked={gridFrequency}
      onChange={(e) => setGridFrequency(e.target.checked)}
    />{' '}
    {t('newGame.gridFrequency')}
  </label>
  <p className="option-hint">{t('newGame.gridFrequency.hint')}</p>
</section>
```

- `useSimBridge.ts`: `SimBridgeOptions.gridFrequency?: boolean`; in the init post `...(options.gridFrequency ? { gridFrequency: true } : {}),`.
- `App.tsx`: pass `...(save === null && options.gridFrequency ? { gridFrequency: true } : {})` next to the sandbox spread; in `startNewCityFromTool` pass `gridFrequency: options.gridFrequency ?? DEFAULT_NEW_GAME.gridFrequency`.
- i18n en: `'newGame.gridFrequency': 'Grid frequency – plants can trip; reserve keeps the lights on'`, `'newGame.gridFrequency.hint': 'Inertia, batteries, demand response and substations catch sudden losses. Too little reserve sheds load or blacks out a district.'`; de: `'newGame.gridFrequency': 'Netzfrequenz – Kraftwerke können ausfallen; Reserve hält das Licht an'`, `'newGame.gridFrequency.hint': 'Schwungmasse, Batterien, Lastmanagement und Umspannwerke fangen plötzliche Ausfälle ab. Zu wenig Reserve führt zu Lastabwurf oder Blackout im Bezirk.'`.

**Note:** a fresh boot without pending options uses `DEFAULT_NEW_GAME`, so new default cities — including the e2e cities — get grid frequency. Task 11 checks e2e still passes.

- [ ] **Step 4: Run to verify pass**

Run: `pnpm vitest run src/ui && pnpm typecheck` — PASS.

- [ ] **Step 5: Format and commit**

```bash
pnpm format
git add src/ui/newGame.ts src/ui/newGame.test.ts src/ui/NewGamePage.tsx src/ui/App.tsx src/ui/useSimBridge.ts src/ui/i18n.tsx
git commit -m "feat(ui): grid frequency switch in the new-game dialog

On by default for new cities; carried through the pending new-game
options and the init command.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: District reserve, event banner, frequency chart, inspector, help

**Files:**

- Modify: `src/ui/districtStatus.ts`, `src/ui/districtStatus.test.ts`, `src/ui/DistrictList.tsx`
- Create: `src/ui/FrequencyBanner.tsx`, `src/ui/frequencyFormat.ts`, `src/ui/frequencyFormat.test.ts`, `src/ui/FrequencyChart.tsx`
- Modify: `src/ui/App.tsx` (mount banner next to `DisasterBanner` :529-535), `src/ui/EnergyPanel.tsx` (chart after `DistrictList` :298-302; new prop `frequency`), `src/ui/HudConsole.tsx` (pass `stats.frequency`)
- Modify: `src/ui/TileInspector.tsx` (rows after the tidal block :351-373)
- Modify: `src/ui/HelpPage.tsx` (`SECTIONS` after `help.districts` :11)
- Modify: `src/ui/app.css` (styles for the reserve chip, banner reuse `disaster-toast` classes)
- Modify: `src/ui/i18n.tsx` (en + de keys listed below)

**Interfaces:**

- Consumes: `IslandStats.maxSurvivableLoss | largestUnit | reserveStatus | outage`, `GlobalStats.frequency`, `plantInertiaSeconds` (Task 1).
- Produces:
  - `reserveTone(island: Pick<IslandStats, 'reserveStatus' | 'largestUnit'>): 'ok' | 'warn' | 'danger' | 'none'` in `districtStatus.ts`
  - `eventMessageVars(event: FrequencyEventInfo): { district: number; source: string; nadir: string; share: number }` and `newConsequenceEvents(log: FrequencyEventInfo[], seenTick: number): FrequencyEventInfo[]` in `frequencyFormat.ts`

- [ ] **Step 1: Write the failing tests**

`src/ui/districtStatus.test.ts`:

```ts
describe('reserveTone', () => {
  it('maps the reserve status, none without a unit', () => {
    expect(reserveTone({ reserveStatus: 'ok', largestUnit: 30 })).toBe('ok');
    expect(reserveTone({ reserveStatus: 'shedding', largestUnit: 30 })).toBe('warn');
    expect(reserveTone({ reserveStatus: 'blackout', largestUnit: 30 })).toBe('danger');
    expect(reserveTone({ reserveStatus: 'ok', largestUnit: 0 })).toBe('none');
  });
});
```

`src/ui/frequencyFormat.test.ts`:

```ts
import { describe, expect, it } from 'vitest';
import type { FrequencyEventInfo } from '../shared/types.ts';
import { eventMessageVars, newConsequenceEvents } from './frequencyFormat.ts';

const event = (over: Partial<FrequencyEventInfo> = {}): FrequencyEventInfo => ({
  tick: 10,
  island: 2,
  key: 7,
  cause: 'random',
  source: 'biogas',
  loss: 40,
  nadir: 48.63,
  consequence: 'shedding',
  shedShare: 0.2,
  ...over,
});

describe('frequencyFormat', () => {
  it('formats the banner values', () => {
    expect(eventMessageVars(event())).toEqual({
      district: 2,
      source: 'biogas',
      nadir: '48.6',
      share: 20,
    });
  });

  it('returns only consequence events newer than the last seen tick', () => {
    const log = [event({ tick: 5 }), event({ tick: 9, consequence: 'held' }), event({ tick: 12 })];
    expect(newConsequenceEvents(log, 5).map((e) => e.tick)).toEqual([12]);
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `pnpm vitest run src/ui/districtStatus.test.ts src/ui/frequencyFormat.test.ts` — FAIL.

- [ ] **Step 3: Implement the helpers**

`districtStatus.ts`:

```ts
/** Colour of an island's reserve chip: what losing its largest unit would cause. */
export function reserveTone(
  island: Pick<IslandStats, 'reserveStatus' | 'largestUnit'>,
): 'ok' | 'warn' | 'danger' | 'none' {
  if (island.largestUnit <= 0) return 'none';
  if (island.reserveStatus === 'blackout') return 'danger';
  if (island.reserveStatus === 'shedding') return 'warn';
  return 'ok';
}
```

`frequencyFormat.ts`:

```ts
import type { FrequencyEventInfo } from '../shared/types.ts';

export function eventMessageVars(event: FrequencyEventInfo): {
  district: number;
  source: string;
  nadir: string;
  share: number;
} {
  return {
    district: event.island,
    source: event.source,
    nadir: event.nadir.toFixed(1),
    share: Math.round(event.shedShare * 100),
  };
}

/** Events after `seenTick` that shed load or blacked out a district. */
export function newConsequenceEvents(
  log: FrequencyEventInfo[],
  seenTick: number,
): FrequencyEventInfo[] {
  return log.filter((e) => e.tick > seenTick && e.consequence !== 'held');
}
```

- [ ] **Step 4: Implement the components**

`DistrictList.tsx` — in `DistrictRow`, when `frequencyEnabled` (new prop from `EnergyPanel`, `stats.frequency.enabled`) add before `district-status`:

```tsx
{
  frequencyEnabled && reserveTone(island) !== 'none' && (
    <span
      className={`district-reserve ${reserveTone(island)}`}
      data-testid="district-reserve"
      title={t('energy.districts.reserve.hint', { unit: Math.round(island.largestUnit) })}
    >
      {island.outage
        ? t(`energy.districts.outage.${island.outage.kind}`, {
            time: formatTicks(island.outage.ticksLeft),
          })
        : t('energy.districts.reserve', { loss: Math.round(island.maxSurvivableLoss) })}
    </span>
  );
}
```

(`formatTicks`: reuse `countdownParts` from `DisasterBanner.tsx` — export it if not exported — and format `h:mm` the way `DisasterBanner` does.)

`FrequencyBanner.tsx` — mirrors the `DisasterBanner` toast (5 s, no dismiss):

```tsx
import { useEffect, useRef, useState } from 'react';
import type { GlobalStats } from '../shared/types.ts';
import { eventMessageVars, newConsequenceEvents } from './frequencyFormat.ts';
import { useT } from './i18n.tsx';

const TOAST_MS = 5000;

export function FrequencyBanner({
  frequency,
  onBlackout,
}: {
  frequency: GlobalStats['frequency'];
  onBlackout?: () => void;
}) {
  const t = useT();
  const seenTick = useRef(Number.POSITIVE_INFINITY);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    const log = frequency.log;
    // First stats after load: everything already logged counts as seen.
    if (seenTick.current === Number.POSITIVE_INFINITY) {
      seenTick.current = log.at(-1)?.tick ?? -1;
      return;
    }
    const fresh = newConsequenceEvents(log, seenTick.current);
    if (fresh.length === 0) return;
    seenTick.current = fresh[fresh.length - 1].tick;
    const event = fresh[fresh.length - 1];
    const vars = eventMessageVars(event);
    setToast(
      t(`frequency.toast.${event.consequence === 'blackout' ? 'blackout' : 'shedding'}`, {
        ...vars,
        source: t(`frequency.source.${event.source}`),
      }),
    );
    if (event.consequence === 'blackout') onBlackout?.();
    const timer = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [frequency.log, t, onBlackout]);

  if (!toast) return null;
  return (
    <div className="disaster-toast" data-testid="frequency-toast" role="status">
      {toast}
    </div>
  );
}
```

(Use the hook/function name `i18n.tsx` actually exports for translations — check how `DisasterBanner` gets `t`. Type the dynamic keys the way other components do for template keys.)

Mount in `App.tsx` next to `DisasterBanner`:

```tsx
{
  stats?.frequency.enabled && (
    <FrequencyBanner frequency={stats.frequency} onBlackout={playAlarm} />
  );
}
```

with `const playAlarm = useCallback(() => sound.play('alarm'), []);` declared with the other callbacks (stable identity).

`FrequencyChart.tsx` — small inline SVG in the `EnergyGraph` style (stretched viewBox, labels as HTML):

```tsx
import type { GlobalStats } from '../shared/types.ts';
import { BALANCE } from '../shared/constants.ts';
import { useT } from './i18n.tsx';

const W = 1000;
const H = 120;
const TOP = 50.2;
const BOTTOM = 47;

export function FrequencyChart({ frequency }: { frequency: GlobalStats['frequency'] }) {
  const t = useT();
  const trace = frequency.lastTrace;
  const last = frequency.log.at(-1);
  if (!last || trace.length === 0) return null;
  const y = (hz: number) => ((TOP - Math.min(TOP, Math.max(BOTTOM, hz))) / (TOP - BOTTOM)) * H;
  const x = (i: number) => (i / Math.max(1, trace.length - 1)) * W;
  const f = BALANCE.frequency;
  return (
    <div className="hud-row-graph frequency-chart" data-testid="frequency-chart">
      <div className="energy-graph-legend">
        {t('frequency.chart.title', { district: last.island, nadir: last.nadir.toFixed(1) })}
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={t('frequency.chart.aria')}
      >
        {[f.baseHz, f.sheddingThresholdHz, f.blackoutThresholdHz].map((hz) => (
          <line
            key={hz}
            x1={0}
            x2={W}
            y1={y(hz)}
            y2={y(hz)}
            style={{ stroke: 'var(--hud-track)' }}
            vectorEffect="non-scaling-stroke"
          />
        ))}
        <polyline
          points={trace.map((hz, i) => `${x(i)},${y(hz)}`).join(' ')}
          fill="none"
          style={{
            stroke:
              last.consequence === 'held'
                ? 'var(--hud-positive-strong)'
                : 'var(--hud-negative-strong)',
          }}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </div>
  );
}
```

(Put `BALANCE` thresholds through the shared constants import as above — UI may read `src/shared`.)

`EnergyPanel.tsx`: new prop `frequency: GlobalStats['frequency']`; after `<DistrictList ... frequencyEnabled={frequency.enabled} />` render `{frequency.enabled && <FrequencyChart frequency={frequency} />}`. `HudConsole.tsx`: pass `frequency={stats.frequency}`.

`TileInspector.tsx`, after the tidal block — only for generating plants and batteries:

```tsx
{
  stats.frequency.enabled && plantInertiaSeconds(info.plantType) > 0 && (
    <Row
      label={t('inspect.inertia')}
      value={t('inspect.inertia.value', { seconds: plantInertiaSeconds(info.plantType) })}
      testId="inspect-inertia"
    />
  );
}
{
  stats.frequency.enabled && info.plantType === PlantType.Battery && (
    <Row
      label={t('inspect.fastReserve')}
      value={`${BALANCE.energy.batteryPowerLimit}`}
      testId="inspect-fast-reserve"
    />
  );
}
```

(If `TileInspector` has no `stats` prop, pass `frequencyEnabled` down from where it is mounted.)

`HelpPage.tsx` `SECTIONS`: `{ title: 'help.frequency.title', body: 'help.frequency.body' }` after the districts entry.

- [ ] **Step 5: i18n keys (en + de)**

en:

```ts
  'energy.districts.reserve': 'holds −{loss}',
  'energy.districts.reserve.hint': 'Largest sudden loss this district rides through. Its largest unit: {unit}.',
  'energy.districts.outage.shedding': 'load shedding {time}',
  'energy.districts.outage.blackout': 'blackout {time}',
  'frequency.toast.shedding': '{source} tripped in district #{district}: {nadir} Hz, {share} % of buildings shed',
  'frequency.toast.blackout': '{source} tripped in district #{district}: {nadir} Hz, blackout',
  'frequency.source.solar': 'A solar farm',
  'frequency.source.wind': 'A wind turbine',
  'frequency.source.biogas': 'A biogas plant',
  'frequency.source.hydro': 'A river plant',
  'frequency.source.tidal': 'A tidal plant',
  'frequency.source.geothermal': 'A geothermal plant',
  'frequency.source.link': 'The import link',
  'frequency.source.generation': 'Generation',
  'frequency.chart.title': 'Last trip, district #{district}: lowest {nadir} Hz',
  'frequency.chart.aria': 'Grid frequency after the last trip',
  'inspect.inertia': 'Inertia',
  'inspect.inertia.value': '{seconds} s',
  'inspect.fastReserve': 'Fast reserve',
  'help.frequency.title': 'Grid frequency',
  'help.frequency.body': 'In a city with grid frequency, a plant can trip without warning, and storms or taking a plant or line off the grid cause the same sudden loss. The district must ride through it: spinning machines (biogas, river, pumped storage, geothermal, tidal) give inertia, batteries answer within a fraction of a second, demand response within seconds, and a substation lends the outer grid. Below 49 Hz a share of buildings is shed for half an hour; below 47.5 Hz the district blacks out and restarts in steps. The district list shows how large a loss each district survives.',
```

de:

```ts
  'energy.districts.reserve': 'hält −{loss}',
  'energy.districts.reserve.hint': 'Größter plötzlicher Ausfall, den dieser Bezirk übersteht. Größte Einheit: {unit}.',
  'energy.districts.outage.shedding': 'Lastabwurf {time}',
  'energy.districts.outage.blackout': 'Blackout {time}',
  'frequency.toast.shedding': '{source} in Bezirk #{district} ausgefallen: {nadir} Hz, {share} % der Gebäude abgeworfen',
  'frequency.toast.blackout': '{source} in Bezirk #{district} ausgefallen: {nadir} Hz, Blackout',
  'frequency.source.solar': 'Ein Solarpark',
  'frequency.source.wind': 'Eine Windkraftanlage',
  'frequency.source.biogas': 'Eine Biogasanlage',
  'frequency.source.hydro': 'Ein Flusskraftwerk',
  'frequency.source.tidal': 'Ein Gezeitenkraftwerk',
  'frequency.source.geothermal': 'Ein Geothermiekraftwerk',
  'frequency.source.link': 'Die Importleitung',
  'frequency.source.generation': 'Erzeugung',
  'frequency.chart.title': 'Letzter Ausfall, Bezirk #{district}: tiefster Wert {nadir} Hz',
  'frequency.chart.aria': 'Netzfrequenz nach dem letzten Ausfall',
  'inspect.inertia': 'Schwungmasse',
  'inspect.inertia.value': '{seconds} s',
  'inspect.fastReserve': 'Schnelle Reserve',
  'help.frequency.title': 'Netzfrequenz',
  'help.frequency.body': 'In einer Stadt mit Netzfrequenz kann ein Kraftwerk ohne Vorwarnung ausfallen; Stürme oder das Abklemmen eines Kraftwerks oder einer Leitung verursachen denselben plötzlichen Verlust. Der Bezirk muss ihn abfangen: rotierende Maschinen (Biogas, Fluss, Pumpspeicher, Geothermie, Gezeiten) liefern Schwungmasse, Batterien reagieren in Sekundenbruchteilen, Lastmanagement in Sekunden, und ein Umspannwerk leiht das äußere Netz. Unter 49 Hz wird ein Teil der Gebäude für eine halbe Stunde abgeworfen; unter 47,5 Hz fällt der Bezirk aus und startet stufenweise neu. Die Bezirksliste zeigt, welchen Ausfall jeder Bezirk übersteht.',
```

- [ ] **Step 6: CSS**

`app.css`: `.district-reserve` as a small chip like `.district-status`, tones `.ok` → `var(--hud-positive-strong)`, `.warn` → `var(--hud-warn)`, `.danger` → `var(--hud-negative-strong)`. `.frequency-chart` reuses `.hud-row-graph` with a smaller height (e.g. 60 px).

- [ ] **Step 7: Run to verify pass**

Run: `pnpm vitest run src/ui && pnpm typecheck && pnpm lint` — PASS.

- [ ] **Step 8: Format and commit**

```bash
pnpm format
git add src/ui src/shared
git commit -m "feat(ui): show grid reserve, trips and the frequency curve

The district list shows how large a loss each district rides through
and any outage countdown; a toast reports load shedding and blackouts;
the energy drawer draws the last trip's frequency; the inspector
shows inertia and fast reserve; a help section explains it.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 10: Coach intro

**Files:**

- Modify: `src/ui/intros.ts` (`IntroId` :26, `INTROS`, `zeroHeld()` :180-182)
- Modify: `src/ui/intros.test.ts` (`INTRO_IDS` :76-78, new tests)
- Modify: `src/ui/i18n.tsx` (en + de `intro.frequency.1|2.title|body`)

**Interfaces:**

- Consumes: `GlobalStats.frequency`, `IslandStats.reserveStatus`, `buildings`, `substations`.
- Produces: intro id `'frequency'`.

- [ ] **Step 1: Write the failing tests** (style of `intros.test.ts`; its `stats(edit)` and `island()` fixtures)

```ts
it('frequency: after a shedding or blackout event', () => {
  const shed = {
    tick: 1,
    island: 1,
    key: 1,
    cause: 'random' as const,
    source: 'wind',
    loss: 10,
    nadir: 48.5,
    consequence: 'shedding' as const,
    shedShare: 0.2,
  };
  expect(
    trigger(
      'frequency',
      stats((s) => {
        s.frequency = { enabled: true, log: [shed], lastTrace: [] };
      }),
    ),
  ).toBe(true);
  expect(
    trigger(
      'frequency',
      stats((s) => {
        s.frequency = { enabled: true, log: [{ ...shed, consequence: 'held' }], lastTrace: [] };
      }),
    ),
  ).toBe(false);
  expect(trigger('frequency', stats())).toBe(false);
});

it('frequency step 1 completes when every lit district holds its largest unit', () => {
  const step = INTROS.find((i) => i.id === 'frequency')!.steps[0];
  expect(
    step.isComplete!(stats((s) => (s.islands = [island({ buildings: 10, reserveStatus: 'ok' })]))),
  ).toBe(true);
  expect(
    step.isComplete!(
      stats((s) => (s.islands = [island({ buildings: 10, reserveStatus: 'shedding' })])),
    ),
  ).toBe(false);
});
```

Add `'frequency'` at the end of the `INTRO_IDS` expectation.

- [ ] **Step 2: Run to verify failure**

Run: `pnpm vitest run src/ui/intros.test.ts` — FAIL.

- [ ] **Step 3: Implement**

`IntroId`: add `| 'frequency'`. Add to `INTROS`:

```ts
  {
    id: 'frequency',
    // The log keeps the event for many ticks, so the trigger holds long
    // enough for the intro's sustain window (shedding itself lasts 20).
    trigger: (stats) =>
      stats.frequency.enabled && stats.frequency.log.some((e) => e.consequence !== 'held'),
    steps: [
      {
        id: 'reserve',
        title: 'intro.frequency.1.title',
        body: 'intro.frequency.1.body',
        isComplete: (stats) =>
          stats.islands.filter((i) => i.buildings > 0).every((i) => i.reserveStatus === 'ok'),
      },
      {
        id: 'substation',
        title: 'intro.frequency.2.title',
        body: 'intro.frequency.2.body',
        isComplete: (stats) => stats.islands.some((i) => i.buildings > 0 && i.substations > 0),
        allowNext: true,
      },
    ],
  },
```

Add `frequency: 0` to `zeroHeld()`.

i18n en:

```ts
  'intro.frequency.1.title': 'Catch the next trip',
  'intro.frequency.1.body': 'A plant dropped out and the frequency fell too far, so buildings were shed. Batteries answer within a fraction of a second, demand response within seconds, and biogas, river and pumped storage add inertia. Build reserve until every district holds its largest unit (green in the district list).',
  'intro.frequency.2.title': 'Borrow the outer grid',
  'intro.frequency.2.body': 'A substation links a district to the outer grid, whose inertia and import headroom catch almost any trip. Isolated districts have to carry their own reserve.',
```

de:

```ts
  'intro.frequency.1.title': 'Den nächsten Ausfall abfangen',
  'intro.frequency.1.body': 'Ein Kraftwerk ist ausgefallen und die Frequenz fiel zu tief, also wurden Gebäude abgeworfen. Batterien reagieren in Sekundenbruchteilen, Lastmanagement in Sekunden, und Biogas, Fluss- und Pumpspeicherkraftwerke bringen Schwungmasse. Baue Reserve, bis jeder Bezirk seine größte Einheit hält (grün in der Bezirksliste).',
  'intro.frequency.2.title': 'Das äußere Netz leihen',
  'intro.frequency.2.body': 'Ein Umspannwerk verbindet einen Bezirk mit dem äußeren Netz, dessen Schwungmasse und Importreserve fast jeden Ausfall abfangen. Inselbezirke müssen ihre Reserve selbst tragen.',
```

- [ ] **Step 4: Run to verify pass**

Run: `pnpm vitest run src/ui && pnpm typecheck` — PASS.

- [ ] **Step 5: Format and commit**

```bash
pnpm format
git add src/ui/intros.ts src/ui/intros.test.ts src/ui/i18n.tsx
git commit -m "feat(ui): coach intro for grid frequency

Starts after the first load shedding or blackout: build reserve until
every district holds its largest unit, then the substation tip.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 11: End-to-end check

**Files:**

- Modify: `e2e/game.spec.ts`

- [ ] **Step 1: Write the test** (after the sandbox test :147-161; no WebGL)

```ts
test('the new-game dialog founds a city with grid frequency and the district shows its reserve', async ({
  page,
}) => {
  await page.getByTestId('new-game').click();
  await expect(page.getByTestId('new-game-page')).toBeVisible();
  await expect(page.getByTestId('grid-frequency-toggle')).toBeChecked();
  await page.getByTestId('size-48').click();
  await page.getByTestId('start-city').click();
  const call = await agentCall(page); // reuse the helper the energy-drawer test uses
  const overview = await call('get_frequency_events', {});
  expect(overview.enabled).toBe(true);
  const land = await call('find_tiles', { kind: 'empty_land', near: { x: 24, y: 24 }, limit: 1 });
  const [{ x, y }] = land.tiles as Array<{ x: number; y: number }>;
  expect((await call('place_plant', { plant: 'biogas', x, y })).ok).toBe(true);
  await call('advance_time', { ticks: 21 });
  await page.getByTestId('hud-details-toggle').click();
  await expect(page.getByTestId('district-list')).toBeVisible();
});
```

Use the same `call` wrapper pattern the energy-drawer test (:598-636) uses. Only assert `district-reserve` is visible if the island has load (a lone plant has none) — otherwise the assertion above is enough; the unit tests cover the chip.

- [ ] **Step 2: Run e2e**

Run: `pnpm e2e`
Expected: all tests pass, including the existing ones — default cities now have grid frequency. If an existing e2e test fails because a random trip darkened buildings it checks, found that test's city with `gridFrequency: false` through the agent's `start_new_city`, or (only if it starts from a fresh boot) store a pending new game with `gridFrequency: false` in its setup.

If the sandbox lacks the Playwright browser: `pnpm exec playwright install chromium-headless-shell`.

- [ ] **Step 3: Commit**

```bash
pnpm format
git add e2e/game.spec.ts
git commit -m "test(e2e): found a city with grid frequency

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 12: Balancing probe, tuning, docs

**Files:**

- Create (temporary, deleted at the end): `scripts/probe-frequency.ts`
- Modify: `src/shared/constants.ts` (`BALANCE.frequency` values only)
- Modify: `docs/idea.md` (mark the grid-frequency idea done, with probe numbers), `docs/plan.md` (Post-MVP entry, checked)

- [ ] **Step 1: Write the probe**

Follow the pattern of the commit "balance: resize energy system" (`git log --grep "resize energy system" -p`): a script that drives a headless `SimEngine`, scripts a town, runs N days and prints figures. Four setups on the same seed, `gridFrequency` on, disasters off, 60 in-game days, seeds 1-4:

1. isolated island (no substation), wind + solar sized to the town's peak load;
2. same + batteries totalling ~10 % of peak load in power;
3. same as 1 + biogas plants totalling ~30 % of peak load;
4. same as 1 + a substation.

Print per setup: trips, held / shedding / blackout counts, ticks with an outage, `disconnect` trips (must be 0 — weather alone must not trip), median `maxSurvivableLoss` vs `largestUnit`.

Run: `pnpm tsx scripts/probe-frequency.ts` (or `node --experimental-strip-types`, whatever the earlier probe used).

- [ ] **Step 2: Tune `BALANCE.frequency`** until:

| Setup                    | Target                                      |
| ------------------------ | ------------------------------------------- |
| 1 isolated, wind + solar | several blackouts a month (≥ 3 per 30 days) |
| 2 + batteries ~10 %      | mostly held, rare shedding, no blackout     |
| 3 + biogas               | fewer shedding events than setup 1          |
| 4 + substation           | no shedding or blackout                     |
| all                      | 0 `disconnect` trips                        |

Knobs, in this order: `tripRatePerDay`, `minInertiaSeconds`, `response.battery.delay`, `linkInertiaSeconds`, `dropTripShare`. Re-run `pnpm vitest run src/sim/frequency.test.ts src/sim/frequencyStep.test.ts` after each change; adjust a test only if it encoded a number rather than a behaviour.

- [ ] **Step 3: Docs**

- `docs/idea.md`, "Grid-frequency minigame" bullet: mark **(done)**, describe the mechanic in two sentences and the probe table (setup → trips / held / shedding / blackout over 60 days), and the final `BALANCE.frequency` values that changed.
- `docs/plan.md`, Post-MVP: `- [x] Grid frequency: trips (seeded random, storms, disconnects) run a 30 s frequency simulation per island; inertia, batteries, demand response and substations decide between held, load shedding and blackout; new-game toggle, district reserve, toast, frequency chart, stableGrid goal, intro, get_frequency_events (spec: docs/superpowers/specs/2026-12-30-grid-frequency-design.md)`.

- [ ] **Step 4: Delete the probe and verify**

```bash
rm scripts/probe-frequency.ts
pnpm format && pnpm typecheck && pnpm lint && pnpm coverage && pnpm build
```

Expected: all pass; coverage ≥ 90 % on `src/sim` + `src/shared`.

- [ ] **Step 5: Commit**

```bash
git add src/shared/constants.ts docs/idea.md docs/plan.md
git commit -m "balance: tune grid frequency

Probe over 60 days on four setups (isolated wind and solar, with
batteries, with biogas, with a substation); results in docs/idea.md.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```
