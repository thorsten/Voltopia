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

/** The event to toast: a blackout outranks shedding, otherwise the latest. */
export function pickToastEvent(fresh: FrequencyEventInfo[]): FrequencyEventInfo {
  return fresh.find((e) => e.consequence === 'blackout') ?? fresh[fresh.length - 1];
}
