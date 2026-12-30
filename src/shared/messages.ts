import type {
  CreditKind,
  GlobalStats,
  LifetimeSample,
  PlantType,
  PolicyId,
  RoadLane,
  SaveGame,
  ScenarioId,
  Speed,
  TileDiff,
  TownLayout,
  VehicleState,
  Zone,
} from './types.ts';

/**
 * Commands sent from the main thread to the simulation worker. A command
 * may carry a `requestId`; the worker then answers with a `commandResult`
 * event once the command has been applied (agent tools await it).
 */
export type SimCommand = SimCommandBody & { requestId?: number };

type SimCommandBody =
  | {
      type: 'init';
      seed: number;
      size: number;
      save?: SaveGame;
      /** Difficulty: overrides the default starting funds (new games only). */
      startingMoney?: number;
      /** Disaster intensity: 0 = off .. 1.6 = harsh (new games only). */
      disasterScale?: number;
      /** Start a shipped scenario; seed/size/startingMoney/disasterScale are taken from its definition. */
      scenario?: ScenarioId;
      /** Free play with the treasury pinned (new free cities only; scenarios ignore it). */
      sandbox?: boolean;
      gridFrequency?: boolean;
      /**
       * Free city built from an imported town (src/import/). Ignored with
       * `save`, exclusive with `scenario`; an invalid layout falls back to
       * the seeded free city and is reported as `rejected: 'invalidLayout'`.
       */
      layout?: TownLayout;
    }
  | { type: 'setSpeed'; speed: Speed }
  | { type: 'buildRoad'; tiles: number[]; avenue?: boolean }
  | { type: 'buildPowerLine'; tiles: number[] }
  | { type: 'buildBusStop'; tiles: number[] }
  | { type: 'buildOverpass'; tiles: number[] }
  | { type: 'buildLanes'; tiles: number[]; kind: RoadLane }
  | { type: 'buildRail'; tiles: number[] }
  | { type: 'paintZone'; tiles: number[]; zone: Zone }
  | { type: 'placePlant'; tile: number; plant: PlantType }
  | { type: 'bulldoze'; tiles: number[] }
  | { type: 'undo' }
  | { type: 'setTaxRate'; rate: number }
  /** Borrow one of the offered amounts; not undoable. */
  | { type: 'takeCredit'; kind: CreditKind; amount: number }
  /** Pay off a loan early (bonds run to maturity). */
  | { type: 'repayCredit'; id: number }
  /** Grid fee in money per EU, clamped to 0..BALANCE.finance.gridFee.maxRate. */
  | { type: 'setGridFee'; rate: number }
  | { type: 'setSmartMeterRollout'; active: boolean }
  | { type: 'setDemandResponse'; active: boolean }
  | { type: 'setMarketTrading'; enabled: boolean }
  | { type: 'plantForest'; tiles: number[] }
  | { type: 'buyInsulation' }
  | { type: 'setPolicy'; id: PolicyId; active: boolean }
  /** Select a tile for the inspector (null clears it). */
  | { type: 'inspectTile'; tile: number | null }
  | { type: 'requestSave' }
  | { type: 'requestLifetime' };

/** Payload of the `lifetimeData` event: the daily samples and the day year 1 started on. */
export interface LifetimeData {
  samples: LifetimeSample[];
  seasonOriginDay: number;
}

/** Events sent from the simulation worker to the main thread. */
export type SimEvent =
  | { type: 'ready' }
  | {
      type: 'tick';
      diffs: TileDiff[];
      stats: GlobalStats;
      vehicles: VehicleState[];
      /**
       * Smoothed wall-clock cost of a tick in milliseconds, measured
       * around stepTick and the diff collection, for the diagnostics
       * panel. It rides on the event rather than in GlobalStats: the
       * stats are a deterministic picture of the city, this is a
       * measurement of the machine. Absent on snapshots and flushes,
       * which advance no time.
       */
      tickMs?: number;
    }
  | { type: 'saveData'; save: SaveGame }
  | ({ type: 'lifetimeData' } & LifetimeData)
  | { type: 'rejected'; reason: string }
  | {
      type: 'commandResult';
      requestId: number;
      /** Rejection code when the command was refused (see i18n `rejection.*`). */
      rejected?: string;
    };
