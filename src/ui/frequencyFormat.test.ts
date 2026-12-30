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
