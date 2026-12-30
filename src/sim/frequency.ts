import { BALANCE } from '../shared/constants.ts';

export type TripConsequence = 'held' | 'shedding' | 'blackout';

/** An island's inertia and fast reserve at the moment of a trip (EU/tick as power). */
export interface ReserveInput {
  /** Island consumption this tick. */
  load: number;
  /** Spinning output per inertia class this tick. */
  spinning: { biogas: number; geothermal: number; hydro: number; pumped: number; tidal: number };
  /** Frequency support of the outer grid through the island's substations (0 without one). */
  linkSupport: number;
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
  const outerGrid = BALANCE.frequency.linkInertiaSeconds * Math.max(0, input.linkSupport);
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
  let hz: number = f.baseHz;
  let nadir: number = f.baseHz;
  if (input.loss <= 0 || input.load <= 0) {
    for (let i = 0; i < f.steps; i++) trace.push(f.baseHz);
    return { nadir, trace, consequence: 'held', shedShare: 0 };
  }
  const energy = inertia(input);
  for (let i = 1; i <= f.steps; i++) {
    const t = i * f.stepSeconds;
    const response =
      delivered(r.link, input.linkSupport, t) +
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
    input.linkSupport +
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
