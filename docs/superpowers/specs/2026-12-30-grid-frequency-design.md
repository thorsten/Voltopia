# Grid frequency — Design

Date: 2026-12-30
Status: draft for review

## Goal

Every island balances its energy once per tick, and a shortfall today is
a proportional brownout: a random share of buildings flickers. Nothing
in the game rewards fast reserve or inertia, so an island of wind and
solar with an import link behaves the same as one with spinning
machines. This feature adds sudden losses of generation ("trips") that
the island's inertia and fast reserve must catch within seconds. If
they fail, automatic load shedding drops part of the island, or the
whole island goes dark and restarts. The player plans for it; there is
no real-time input.

## Decisions (with the user, 2026-12-30)

- **Plan ahead, no real-time minigame** (rejected: a real-time
  intervention, or both). The player builds inertia and fast reserve
  and reads a reserve figure per island; trips resolve automatically.
- **Triggers: storms plus rare seeded random trips** (rejected: storms
  only — sandbox cities have disasters off by default and would never
  see the mechanic; steep solar/sunset ramps — hits every city every
  evening, more tuning).
- **Own new-game toggle, on by default for new cities** (rejected:
  always on, including old saves; tied to disaster intensity). Old
  saves load with it off.
- **Model: a short simulation only on a trip** (rejected: a static N-1
  check — all-or-nothing, no graded consequence; frequency as a
  per-tick state — clashes with the per-tick balance, costs CI time
  on every tick).

## Scope

In: the trip model and `simulateTrip`, trip detection, outage state on
the island pools, load shedding and blackout with stepped restoration,
the new-game toggle, the reserve figure in the district list, an event
banner and a frequency chart, a `stableGrid` goal, a two-step coach
intro, help text, agent tools, docs, i18n (en + de), tests, a balancing
probe.

Out: a real-time intervention, a frequency map overlay, a history page,
a fifth scenario built around frequency (follow-up), lasting offline
time for a tripped plant, grid-forming vs grid-following inverter
distinctions, voltage.

## Units and timing

One tick is 1.5 in-game minutes (`TICKS_PER_DAY` = 960). Real
frequency swings last seconds, so the frequency is not a per-tick
state: a trip runs its own sub-simulation of 1 s steps inside the tick
it happens in. Power is in EU/tick, the unit `balanceIsland` uses.
Base frequency 50 Hz.

## Sim model: `src/sim/frequency.ts` (pure)

No `SimState`; inputs are gathered by the caller, like `IslandInput`.

```ts
export interface TripInput {
  loss: number; // EU/tick lost at once
  load: number; // island consumption this tick (system base)
  /** Spinning output per inertia class this tick (EU/tick). */
  spinning: { biogas: number; geothermal: number; hydro: number; pumped: number; tidal: number };
  /** Import headroom of the island's link; 0 without a substation. */
  linkHeadroom: number;
  battery: number; // free discharge power + charging that can stop
  pumped: number; // free pumped-storage turbine power
  demandResponse: number; // sheddable contracted load left (0 without a contract)
  biogas: number; // undispatched biogas output
}

export interface TripResult {
  nadir: number; // Hz
  trace: number[]; // Hz, one value per second
  consequence: 'held' | 'shedding' | 'blackout';
  shedShare: number; // 0..1; 1 for a blackout
}

export function simulateTrip(input: TripInput): TripResult;
export function maxSurvivableLoss(input: Omit<TripInput, 'loss'>): number;
```

- **Inertia:** `H_sys = Σ(spinning_k · H_k) / load` plus the outer
  grid's contribution `linkHeadroom · H_link / load`. `H_k` in
  `BALANCE.frequency.inertia`: biogas 4, geothermal 4, hydro
  (run-of-river) 3, pumped 3, tidal 2 seconds; solar, wind, batteries,
  fuel cells and rooftop 0.
- **Response:** each source ramps linearly from 0 to its available power
  after its delay: link 0 s (instant, full headroom), battery 0.5 s,
  demand response 2 s, pumped storage 5 s, biogas 10 s (ramp over 10 s
  after a 1 s delay). Delays and ramps live in
  `BALANCE.frequency.response`.
- **Step:** `steps` (30) of 1 s:
  `f += f0 · (response(t) − loss) / (2 · H_sys · load)`, response capped
  at `loss`. With `H_sys` = 0 the island has no inertia: the floor value
  `BALANCE.frequency.minInertiaSeconds` (0.5) stands in so the formula
  stays finite, and such an island falls fast.
- **Consequence** from the nadir:
  - `≥ sheddingThreshold` (49.0 Hz): `held`.
  - between `blackoutThreshold` (47.5 Hz) and 49.0: `shedding`,
    `shedShare = min(maxShedShare, ceil((49.0 − nadir) / 0.2) · 0.1)`
    (`shedStepHz`, `shedStepShare`, `maxShedShare` 0.6).
  - `< 47.5 Hz`: `blackout`, `shedShare` 1.
- **`maxSurvivableLoss`:** the largest loss that still ends `held`,
  found by bisection on `simulateTrip` (12 iterations). The district
  list and agents call it once per island per stats sample
  (`TICKS_PER_HISTORY_SAMPLE`), not every tick.

## Trip detection

Only when `state.gridFrequency` is on, and only for islands with load
and generation. Per island, per tick, after `balanceIsland`:

- **Random trip:** one draw on `state.rng` per island with
  probability `tripRatePerDay / TICKS_PER_DAY` (about 1/7 a day). The
  target is weighted by current output across the island's generating
  plants, plus the substation's import flow as one more candidate.
  The loss is that output.
- **Storm strike on a plant:** when `storm.ts` damages a generating
  plant this tick, its last output is the loss.
- **Storm cut-out:** the island's wind output fell from the previous
  tick to this one by more than `cutOutTripShare` (0.25) of the
  island's load; the drop is the loss. Needs `lastWindByIsland` (kept in
  memory, rebuilt after load, not saved).

Several causes in one tick add up to one trip. The plant itself does
not stay offline: it resynchronises at once, and any lasting shortfall
is the balance's business as before.

## Outage state and the balance

`IslandPool` (`src/sim/islandPools.ts`) gains

```ts
outage?: { kind: 'shedding' | 'blackout'; shedShare: number; ticksLeft: number; startTick: number };
```

Merging islands keeps the worse outage; splitting copies it to both
parts.

Order inside `energyStep`, per island:

1. **Outage active:** scale the island's demand inputs by
   `1 − shedShare` before `balanceIsland`. Shed buildings are those with
   `hashTileTick(index, outage.startTick) < shedShare` — stable for the
   whole outage, no flicker — and are set to
   `SupplyStatus.Undersupplied`. The others follow the normal deficit
   rule.
2. **`balanceIsland`** unchanged.
3. **Trip detection** and `simulateTrip` with this tick's free reserve
   (battery and pumped power unused by the balance, undispatched biogas,
   demand-response budget left). A result worse than the current outage
   replaces it; it takes effect from the next tick.
4. **Count down:** shedding ends after `sheddingTicks` (20). A
   blackout holds for `blackStartTicks` (60), then restores in
   `restoreSteps` (4) steps of `restoreStepTicks` (10):
   `shedShare` 0.75, 0.5, 0.25, 0.

No money penalty: lost tax and happiness through the existing
unsupplied-building rules are the cost. Abandonment needs a whole day
unsupplied, so a blackout hurts without emptying the town.

## State, saves, determinism

- `SimState.gridFrequency: boolean`, fixed at founding. `SaveGame`
  gains `gridFrequency?: true`; missing means off.
- The island-pool tuple in the save gains an optional fourth element
  for the outage.
- `SimState.frequencyLog`: the last 20 events (tick, island key, cause,
  loss, nadir, consequence, shedShare, trace). In memory only.
- `SAVE_VERSION` unchanged. Share links carry the flag in the header
  JSON; the JSON export (`serialization.ts`) keeps it.
- Random trips draw from `state.rng` only with the toggle on: a city
  without it replays tick for tick as before.

## Messages to the main thread

`GlobalStats` per island (`IslandStats`): `maxSurvivableLoss`,
`largestUnit` (largest single plant output, or the import flow),
`outage` (kind, ticks left). A new `frequencyEvents` field carries the
events of the tick (usually empty) for the banner, and the latest
event with its trace only when it changes.

## UI

- **New-game dialog** (`NewGamePage.tsx`, `newGame.ts`): a "Grid
  frequency" switch beside the disaster intensity, on by default, one
  line of explanation. Also in sandbox.
- **District list** (`DistrictList.tsx`, `districtStatus.ts`): per
  island "survives losing X" beside its largest unit; green if
  `maxSurvivableLoss ≥ largestUnit`, amber if the largest unit would
  end in shedding, red if in a blackout. An active outage shows
  "load shedding" or "blackout" with a countdown.
- **Event banner** (`DisasterBanner` pattern): only for trips with a
  consequence, e.g. "Biogas plant tripped on district 2: lowest
  frequency 48.6 Hz, 20 % of buildings shed". A sound on a blackout
  (`sound.ts`).
- **Frequency chart** in the energy drawer: the last event's trace,
  50 Hz band, marks at 49.0 and 47.5 Hz.
- **Inspector** (`TileInspector.tsx`): plants show "inertia: yes/no";
  batteries show their fast reserve.
- **Goal `stableGrid`** (`goals.ts`): a day in which every island with
  buildings held each of its trips (or had none), so no island went
  into shedding or blackout. Only with the toggle on. Counted in
  ticks: any tick with an island outage running blocks the day, so a
  blackout carried over midnight also blocks the next day.
- **Coach intro** (`intros.ts`, two steps), starting with the first
  load shedding: (1) batteries and demand response hold the frequency
  — confirmed when the island's reserve status turns green; (2) a
  substation lends the island the outer grid's inertia — confirmed when
  the island gets a substation or its reserve stays green for an
  in-game hour.
- **Help page** section; all strings in English and German
  (`i18n.tsx`).

## Agent tools

- `start_new_city`: `gridFrequency: boolean` (default true).
- `get_energy_report`: per island `maxSurvivableLoss`, `largestUnit`,
  `reserveStatus` (`ok` / `shedding` / `blackout`), `outage`.
- New `get_frequency_events`: the last 20 events; the trace with
  `includeTrace: true`.
- `docs/agent-tools.md` table and tool descriptions updated.

## Scenarios

`rules.gridFrequency?: boolean`, off in the four existing scenarios so
their tuned targets stay valid.

## Testing

- `frequency.test.ts` (pure): nadir falls with more loss and less
  inertia; batteries and demand response raise it; a link with
  headroom holds; thresholds give `held` / `shedding` / `blackout`;
  `shedShare` steps; `maxSurvivableLoss` ends `held` and a loss just
  above it does not; zero inertia stays finite; deterministic.
- `frequencyStep.test.ts`: shed buildings are stable and draw nothing;
  stepped restoration; a worse trip replaces an outage, a milder one
  does not; outages survive island merge and split; with the toggle
  off the energy step and the rng sequence are identical to before;
  storm cut-out counts as a trip.
- Save round trip with an outage; an old save without the fields loads
  with the toggle off.
- Agent tools against a headless `SimEngine`.
- e2e: the new-game switch exists and the district list shows the
  reserve figure (no WebGL).
- Keep each sim test under ~15 s under `pnpm coverage`.

## Balancing probe

Temporary headless probe (per CLAUDE.md), 60 in-game days, several
weather seeds, the same town in each setup:

| Setup                                      | Target                                     |
| ------------------------------------------ | ------------------------------------------ |
| Isolated island, wind + solar only         | several blackouts a month                  |
| + batteries at ~10 % of peak load in power | mostly `held`, rare shedding               |
| + biogas                                   | fewer shedding events than batteries alone |
| With a substation                          | practically no consequence                 |

Tune `BALANCE.frequency`, record the results in `docs/idea.md`
(mark the idea done) and `docs/plan.md`, delete the probe.

## CI budget

No frequency code runs for cities without the toggle or for islands
without load. Per tick: one rng draw and a comparison per island.
`simulateTrip` runs only on a trip (about one a week per island);
`maxSurvivableLoss` (12 × 30 steps) once per island per stats sample.

## Revisions while planning (2026-12-30)

Code facts found while writing the implementation plan changed these
details; the sections above are superseded where they disagree.

- **Storm strikes and cut-out are discrete losses.** The sim has no
  per-tile plant output, and storm damage removes a plant from the
  census before `energyStep` runs. So each island compares this tick
  with the previous one: (1) its count of generating plants of a
  source fell (damage, bulldozing, a cut line) — the loss is the lost
  plants × the previous average output of that source; (2) a high-wind
  cut-out (wind speed ≥ `BALANCE.energy.windCutOutSpeed`, turbines
  unchanged, wind output now 0) — the loss is the previous wind
  output. The effective loss is that minus the previous tick's
  curtailment and export (power the island did not need). Gradual
  changes (clouds, sunset, a calming wind) never trip. A cut-out trips
  only while a storm disaster is active: in ordinary windy weather
  turbines ramp down (storm control) and the shortfall stays a balance
  deficit — the first probe saw cut-outs on one day in five, each
  dropping the whole wind fleet. Cause `storm` for a cut-out or any
  loss while a storm is active, otherwise `disconnect` (bulldozing a plant or
  cutting a line that carries power; help text says so). There is no
  `dropTripShare`. The previous-tick snapshot (plant counts, outputs,
  slack) lives on the island's `IslandPool` (`frequencyPrev`,
  transient, not saved), so it follows the island across
  re-partitions.
- **Substation support is per substation, not import headroom.**
  `ReserveInput.linkHeadroom` is now `linkSupport` = substations ×
  `BALANCE.frequency.linkSupportPerSubstation` (150): the outer grid's
  primary response, independent of the import contract, so a
  substation steadies its island even while it imports at capacity
  (import capacity is 60, below one wind turbine's output). Outer-grid
  inertia stays `linkInertiaSeconds` × that support. A random trip of
  the import flow (`link`) removes one substation's support for that
  trip (N-1): support = (substations − 1) × `linkSupportPerSubstation`,
  never below 0. One substation alone then stands on the island's own
  reserve; a second one rides through losing the link.
- **A random trip's loss is the average output of one plant of the
  picked type on that island** (total output of the type / plant
  count), the type picked with probability proportional to its total
  output; the import flow is one more candidate ("link").
- **Free battery and pumped power** come from the balance's signed
  deltas: `min(powerLimit − |delta|, stored) + max(0, delta)` — no change
  to `balanceIsland`.
- **Sub-simulation steps are 0.25 s** (120 steps = 30 s), so the
  battery's 0.25 s response is distinguishable from the link's instant
  one. After the reserve covers the loss the frequency relaxes back
  toward 50 Hz (`recoveryPerSecond`), so the chart shows the recovery.
- **No `rules.gridFrequency`:** scenarios create their state with the
  flag off and never set it — nothing to add until a frequency
  scenario exists.
- **Island split copies an outage to every fragment** (the pool
  itself still goes to the largest fragment only).
- **Reserve figures** (`maxSurvivableLoss`, `largestUnit`,
  `reserveStatus`) are computed per island every
  `TICKS_PER_HISTORY_SAMPLE` (20) ticks and cached on the island's
  `IslandPool` (`frequencyReserve`, transient, not saved).
- **The coach intro triggers on the event log** (any shedding or
  blackout among the logged events), because intros need their
  trigger to hold for 40 ticks and shedding lasts 20.
- **Cutting a line counts the fragment's whole previous generation as
  lost** on the island that keeps the pool (gross, not net of the
  fragment's own load). Accepted.
- **`GlobalStats.frequency`** carries `enabled`, the log without traces
  and the latest event's trace; agents read `get_frequency_events`
  from it.
