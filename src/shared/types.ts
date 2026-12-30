/** Core enums and data shapes shared between simulation, rendering and UI. */

export const TileType = {
  Empty: 0,
  Road: 1,
  Plant: 2,
} as const;
export type TileType = (typeof TileType)[keyof typeof TileType];

/** Road class of a TileType.Road tile: avenues carry more cars, faster. */
export const RoadClass = { Street: 0, Avenue: 1 } as const;
export type RoadClass = (typeof RoadClass)[keyof typeof RoadClass];

/** Lane kind of a TileType.Road tile: a bike lane, or a pedestrian street closed to motor traffic. */
export const RoadLane = { None: 0, Bike: 1, Pedestrian: 2 } as const;
export type RoadLane = (typeof RoadLane)[keyof typeof RoadLane];

/** Number of overlay/diff buckets the 0..255 load is quantised into. */
export const TRAFFIC_LEVELS = 8;

/** 0..TRAFFIC_LEVELS-1 bucket of a load value. */
export function trafficLevel(load: number): number {
  return Math.min(TRAFFIC_LEVELS - 1, Math.floor((load / 256) * TRAFFIC_LEVELS));
}

/** Immutable ground type per tile, generated once per map. */
export const Terrain = {
  Land: 0,
  River: 1,
  Lake: 2,
  Sea: 3,
} as const;
export type Terrain = (typeof Terrain)[keyof typeof Terrain];

export const Zone = {
  None: 0,
  Residential: 1,
  Commercial: 2,
  Retail: 3,
  Industrial: 4,
} as const;
export type Zone = (typeof Zone)[keyof typeof Zone];

/** Road class of a TownLayout tile: 0 none, 1 street, 2 avenue. */
export const TownRoad = { None: 0, Street: 1, Avenue: 2 } as const;
export type TownRoad = (typeof TownRoad)[keyof typeof TownRoad];

/**
 * A town rasterised from OpenStreetMap data (`src/import/`), the map an
 * imported city starts from. Plain typed arrays of `size * size` so the
 * layout crosses the worker boundary by structured clone. Values follow
 * the sim enums: `terrain` is a Terrain, `zone` a Zone, `forest` 0 or
 * `BALANCE.forest.maxStage`, `density` 0 (no building) or 1..3.
 */
export interface TownLayout {
  size: number;
  terrain: Uint8Array;
  forest: Uint8Array;
  /** TownRoad values. */
  road: Uint8Array;
  /** 1 on street tiles that carry the pedestrian lane. */
  pedestrian: Uint8Array;
  /** 1 on track tiles. */
  rail: Uint8Array;
  zone: Uint8Array;
  density: Uint8Array;
  /** The largest place inside the box, or null when the data names none. */
  name: string | null;
  /** West, south, east, north in degrees. */
  bbox: [number, number, number, number];
}

/** Where an imported city's map came from; carried through saves for the attribution. */
export interface TownOrigin {
  source: 'osm';
  name: string | null;
  bbox: [number, number, number, number];
}

export const PlantType = {
  None: 0,
  SolarFarm: 1,
  WindTurbine: 2,
  Battery: 3,
  BiogasPlant: 4,
  ChargingHub: 5,
  Park: 6,
  RunOfRiver: 7,
  PumpedStorage: 8,
  FireStation: 9,
  PoliceStation: 10,
  LogisticsDepot: 11,
  BusDepot: 12,
  HydrogenPlant: 13,
  TidalPlant: 14,
  GeothermalPlant: 15,
  /** District-heating plant: a large heat pump feeding the road network. */
  HeatPlant: 16,
  /** Hot-water store charged through the heat plants from surplus. */
  HeatStore: 17,
  /** Gate of a grid island to the outer grid: carries import and export. Generates nothing. */
  Substation: 18,
  /** Passenger station: a halt beside a track with a road for the riders. Generates nothing. */
  TrainStation: 19,
  /** Freight terminal: loads from factories and unloads to logistics depots in reach. */
  FreightTerminal: 20,
  /** Rail yard: fields the trains of its track network and feeds their catenary from its island. */
  RailYard: 21,
} as const;
export type PlantType = (typeof PlantType)[keyof typeof PlantType];

/** Delivery status of a retail building (TileDiff.deliveryState, overlay). */
export const DeliveryState = { Supplied: 0, Due: 1, Unsupplied: 2 } as const;
export type DeliveryState = (typeof DeliveryState)[keyof typeof DeliveryState];

/** deliveryAge saturates here (Uint16). */
export const MAX_DELIVERY_AGE = 65535;

/** Service status of a bus stop (TileDiff.stopState, overlay). */
export const StopState = { Served: 0, Due: 1, Unserved: 2 } as const;
export type StopState = (typeof StopState)[keyof typeof StopState];

/** stopAge saturates here (Uint16). */
export const MAX_STOP_AGE = 65535;

/** stationAge, terminalAge and railGoodsAge saturate here (Uint16). */
export const MAX_RAIL_AGE = 65535;

export const SupplyStatus = {
  NotConnected: 0,
  Undersupplied: 1,
  Supplied: 2,
} as const;
export type SupplyStatus = (typeof SupplyStatus)[keyof typeof SupplyStatus];

/** Simulation speeds: 0 pauses, otherwise the multiple of the 1x tick rate. */
export const SPEEDS = [0, 1, 3, 6] as const;
export type Speed = (typeof SPEEDS)[number];

export const OverlayMode = {
  None: 0,
  Supply: 1,
  Demand: 2,
  Services: 3,
  Traffic: 4,
  Deliveries: 5,
  Transit: 6,
  Damage: 7,
  Heat: 8,
  /** Grid islands: one colour per island, red-tinted in deficit, dimmed without a substation. */
  Grid: 9,
} as const;
export type OverlayMode = (typeof OverlayMode)[keyof typeof OverlayMode];

/** Which mesh renders a VehicleState. */
export const VehicleKind = {
  Car: 0,
  Van: 1,
  Bus: 2,
  Locomotive: 3,
  Wagon: 4,
  FreightLocomotive: 5,
  FreightWagon: 6,
} as const;
export type VehicleKind = (typeof VehicleKind)[keyof typeof VehicleKind];
/** A wagon's VehicleState id is its train's id plus this, so it never collides with a mover id. */
export const WAGON_ID_OFFSET = 1 << 30;

export interface Weather {
  /** 0 = clear sky, 1 = fully overcast. Reduces photovoltaic generation. */
  cloudCover: number;
  /** 0 = calm, 1 = strongest wind. Drives wind turbine generation. */
  windSpeed: number;
  /** 0 = dry riverbed, 1 = river in full flow. Drives run-of-river output. */
  riverFlow: number;
  /** 0 = bare ground, 1 = full snow cover. Fed by sub-zero precipitation, melts into the river. */
  snowpack: number;
  /**
   * Storm gust on top of the random walk, 0..1. Derived from the active
   * storms each tick, never persisted: a reloaded city recomputes it.
   */
  gust: number;
}

/** Tide at this tick: water level, current strength and direction. */
export interface TideState {
  /** Water level, -1 (low water) .. 1 (high water). */
  level: number;
  /** Current strength, 0..1 — tidal generation scales with this. */
  factor: number;
  /** True while the water is rising (flood), false while it falls (ebb). */
  rising: boolean;
}

/** Seasons in year order; the year starts with the first spring day. */
export const SEASON_ORDER = ['spring', 'summer', 'autumn', 'winter'] as const;
export type SeasonId = (typeof SEASON_ORDER)[number];

export const SCENARIO_IDS = ['island', 'dunkelflaute', 'oldTown', 'stormSeason'] as const;
export type ScenarioId = (typeof SCENARIO_IDS)[number];

export const POLICY_IDS = [
  'rooftopPvMandate',
  'nightTariff',
  'speedLimit',
  'smartMeterMandate',
] as const;
export type PolicyId = (typeof POLICY_IDS)[number];

export const CREDIT_KINDS = ['loan', 'bond'] as const;
export type CreditKind = (typeof CREDIT_KINDS)[number];

/** Credit rating, best first; D gets no new credit. */
export const RATINGS = ['A', 'B', 'C', 'D'] as const;
export type Rating = (typeof RATINGS)[number];

/** One open loan or bond. Rates are fixed when the credit is taken. */
export interface Credit {
  /** Monotonically increasing, from FinanceSave.nextCreditId. */
  id: number;
  kind: CreditKind;
  /** Amount borrowed. */
  principal: number;
  /** Principal still owed. */
  outstanding: number;
  ratePerYear: number;
  startTick: number;
  termTicks: number;
}

/** An open credit as the UI sees it. */
export interface CreditView extends Credit {
  /** Whole in-game days until maturity (rounded up), 0 once due. */
  daysLeft: number;
  /** Whether it can be paid off early (loans yes, bonds no). */
  repayable: boolean;
}

/** One kind of credit on offer today. */
export interface CreditOffer {
  kind: CreditKind;
  amounts: number[];
  /** Fixed yearly rate a credit taken now would carry; null when the rating refuses credit. */
  ratePerYear: number | null;
  termDays: number;
  /** Per amount: the rejection reason, or null when it can be taken. */
  available: Record<number, string | null>;
}

export interface FinanceStats {
  credits: CreditView[];
  /** Principal outstanding over all credits. */
  debt: number;
  /** Highest total debt the lenders accept. */
  debtCap: number;
  rating: Rating;
  /** Money per EU billed to buildings. */
  gridFee: number;
  /** Happiness term of the grid fee (0 or negative). */
  gridFeeHappiness: number;
  /** Grant money left in this year's pot. */
  grantRemaining: number;
  /** Size of the yearly grant pot. */
  grantPot: number;
  offers: CreditOffer[];
}

/** Persisted finance record (see src/sim/finance.ts). */
export interface FinanceSave {
  credits: Credit[];
  nextCreditId: number;
  /** Money per EU billed to buildings, 0..BALANCE.finance.gridFee.maxRate. */
  gridFee: number;
  /** Grant pot spent in the in-game year `grantYear`. */
  grantUsedThisYear: number;
  grantYear: number;
  /** Recomputed at every day rollover. */
  rating: Rating;
  /** Trailing daily operating income, oldest first, at most rating.windowDays entries. */
  incomeWindow: number[];
  /** Consecutive days that ended with money below 0. */
  overdraftDays: number;
  /** Operating income of the running day so far; optional for older saves (0). */
  dayIncome?: number;
}

/** Deterministic seasonal signal for one tick (no random component). */
export interface SeasonState {
  /** 0..1 through the year, 0 = first spring day, continuous within a day. */
  phase: number;
  season: SeasonId;
  /** 1..daysPerSeason */
  dayOfSeason: number;
  /** 1-based year counter. */
  year: number;
  /** Air temperature in °C incl. diurnal cycle and cloud damping. */
  temperature: number;
  /** Sunrise/sunset as fractions of the day (season-dependent day length). */
  sunrise: number;
  sunset: number;
  /** 0..1 sun elevation factor: 1 at the longest day. */
  solarStrength: number;
  /** Added to the weather-front base means (winter: more cloud and wind). */
  cloudBias: number;
  windBias: number;
}

export interface EnergyHistoryPoint {
  /** Total generation in energy units per tick. */
  generation: number;
  /** Total consumption in energy units per tick. */
  consumption: number;
  /** Consumption without load shifting (equals consumption when nothing is metered). */
  unshifted: number;
  /** Combined state of charge of batteries and pumped storage, 0..1. */
  stateOfCharge: number;
  /** Average spot price factor over the sample window. */
  price: number;
}

export interface EnergyStats {
  generation: {
    solar: number;
    wind: number;
    biogas: number;
    rooftop: number;
    hydro: number;
    /** Fuel-cell output re-electrified from stored hydrogen. */
    hydrogen: number;
    /** Tidal plant output this tick. */
    tidal: number;
    /** Geothermal baseload output this tick. */
    geothermal: number;
  };
  consumption: {
    buildings: number;
    charging: number;
    /** Electricity the running trains drew (catenary, booked on the yard's island). */
    traction: number;
    heating: number;
    cooling: number;
    /** Surplus electricity consumed by electrolysers (stored or sold). */
    electrolysis: number;
    /** Electricity the district-heating pumps drew (serving plus charging the store). */
    heatPumps: number;
    /** Flexible load metered households deferred this tick (smart meters). */
    flexDeferred: number;
    /** Deferred load served from renewable surplus this tick ("load shifted"). */
    flexRecovered: number;
    /** Deferred flexible energy still waiting for surplus. */
    flexBacklog: number;
    /** Business load shed under the demand-response contract this tick. */
    shed: number;
  };
  /** Absolute stored energy across all batteries. */
  storedEnergy: number;
  /** Total installed battery capacity. */
  storageCapacity: number;
  /** Energy stored in pumped storage plants (second pool). */
  pumpedStoredEnergy: number;
  /** Installed pumped storage capacity. */
  pumpedCapacity: number;
  /** Hydrogen stored across all hydrogen plants (third pool). */
  hydrogenStoredEnergy: number;
  /** Installed hydrogen tank capacity. */
  hydrogenCapacity: number;
  /** Hydrogen sold this tick because the tanks were full. */
  hydrogenSold: number;
  /** Heat units delivered to served buildings this tick (store plus pumps). */
  networkHeat: number;
  /** Heat units the network could not deliver; those buildings heated themselves. */
  heatFallback: number;
  /** Electricity absorbed into the heat store this tick. */
  heatStoreCharge: number;
  /** Heat units in the pooled hot-water store. */
  heatStored: number;
  /** Installed heat store capacity (heat units). */
  heatCapacity: number;
  /** Heat pump coefficient of performance in force this tick. */
  heatCop: number;
  /** Spot price factor this tick (1 = the base link prices). */
  spotPrice: number;
  /** Stored energy sold into the link by market trading this tick. */
  tradeSell: number;
  /** Cheap energy bought into storage by market trading this tick. */
  tradeBuy: number;
  /** Dispatchable biogas output available per tick (0 without a plant). */
  biogasCapacity: number;
  /** Generation that had to be curtailed this tick (storage full, no demand). */
  curtailment: number;
  /** Consumption that could not be served this tick. */
  deficit: number;
  /** Energy bought from the transmission link this tick (expensive). */
  gridImport: number;
  /** Surplus sold to the transmission link this tick. */
  gridExport: number;
  /** Sampled history of the last in-game day, oldest first. */
  history: EnergyHistoryPoint[];
  /**
   * Running average of the sample currently being accumulated — what the
   * next `history` entry will be so far. Lets the graph draw its leading
   * edge up to "now" and have it land exactly on the next sample.
   */
  pending: EnergyHistoryPoint;
}

/** One per in-game day: averages/totals for the lifetime statistics. */
export interface LifetimeSample {
  day: number;
  population: number;
  jobs: number;
  /** 0..1 */
  happiness: number;
  /** Average energy generation per tick over the day. */
  avgGeneration: number;
  /** Average consumption per tick over the day. */
  avgConsumption: number;
  money: number;
  /** Daily mean air temperature in °C (absent in samples from before seasons). */
  temperature?: number;
  /** Average heating consumption per tick over the day (absent in older samples). */
  heating?: number;
  /** Average cooling consumption per tick over the day (absent in older samples). */
  cooling?: number;
  /** Average renewable output per tick (solar, wind, rooftop, hydro, tidal, geothermal, fuel cell); absent in older samples. */
  renewable?: number;
  /** Average biogas output per tick (absent in older samples). */
  biogas?: number;
  /** Average grid import per tick (absent in older samples). */
  gridImport?: number;
  /** Average grid export per tick (absent in older samples). */
  gridExport?: number;
  /** Average curtailed output per tick (absent in older samples). */
  curtailment?: number;
  /** Ticks of the day with an unmet deficit (absent in older samples). */
  deficitTicks?: number;
}

export interface GoalState {
  id: string;
  achieved: boolean;
}

/** One win or fail condition of the running scenario, as shown in the HUD. */
export interface ConditionStatus {
  role: 'win' | 'fail';
  kind: 'goal' | 'metric';
  /** i18n key: `goal.<id>.title` or `scenario.condition.<metric>`. */
  label: string;
  /** Goal rows are `>=` with target 1 (achieved). */
  op: '>=' | '<=';
  /** Summed over the last N days (absent: last day, or the whole run for sums). */
  windowDays?: number;
  met: boolean;
  current: number;
  target: number;
}

export interface ScenarioStats {
  id: ScenarioId;
  status: 'running' | 'won' | 'failed';
  day: number;
  deadlineDays: number;
  endedDay?: number;
  conditions: ConditionStatus[];
}

/** Ordinances in force, with their daily administration cost and happiness term. */
export interface PolicyStats {
  active: Record<PolicyId, boolean>;
  /** Administration cost per in-game day of the active ordinances. */
  dailyCost: number;
  /** Happiness term the active ordinances contribute. */
  happiness: number;
}

/** Rough tile counts for the HUD and the tutorial. */
export interface TileCounts {
  roadTiles: number;
  avenueTiles: number;
  zonedTiles: number;
  plantTiles: number;
  buildingTiles: number;
  powerLineTiles: number;
  railTiles: number;
  /** Logistics depots only; bus depots are tracked separately in TransitStats. */
  depots: number;
}

export interface DemandStats {
  residential: number;
  commercial: number;
  retail: number;
  industrial: number;
}

/**
 * Per-tick city budget, broken down for the budget panel.
 * All values are money per tick (multiply by TICKS_PER_DAY for a day).
 */
export interface BudgetStats {
  taxIncome: number;
  gridExportRevenue: number;
  /** Revenue from hydrogen sold while the tanks were full. */
  hydrogenRevenue: number;
  gridUpkeep: number;
  /** Total plant upkeep (sum over plantUpkeepByType). */
  plantUpkeep: number;
  /** Upkeep per plant type, indexed by PlantType. */
  plantUpkeepByType: Record<PlantType, number>;
  /** Plants placed per type, indexed by PlantType. */
  plantCountByType: Record<PlantType, number>;
  roadTiles: number;
  avenueTiles: number;
  avenueUpkeep: number;
  /** Bus stops on the roads. */
  busStops: number;
  /** Upkeep of the bus stops (part of gridUpkeep). */
  busStopUpkeep: number;
  biogasFuelCost: number;
  /** Repair spend on damaged tiles this tick. */
  repair: number;
  /** Smart-meter installs paid this tick. */
  smartMeters: number;
  /** Demand-response retainer and activation premiums paid this tick. */
  demandResponse: number;
  /** Import fees for tours that started without a factory in reach. */
  goodsImport: number;
  /** Ordinance admin cost plus rooftop-PV subsidies paid this tick. */
  policies: number;
  gridImportCost: number;
  /** Grid-fee income from the buildings this tick. */
  gridFees: number;
  /** Credit interest plus overdraft interest paid this tick. */
  interest: number;
  /** Credit principal paid back this tick: cash flow, not part of `net`. */
  repayment: number;
  /** Income - expenses for this tick (operating income + grid fees - interest). */
  net: number;
}

/** Why a zoned tile is not growing right now. */
export type GrowthBlocker =
  | 'noRoad'
  | 'lowDemand'
  | 'notConnected'
  | 'undersupplied'
  | 'tooYoung'
  | 'maxDensity'
  | 'cityUnhappy'
  | 'notLand'
  | 'noFireCoverage'
  | 'noDeliveries';

/** Fleet figures of one logistics depot (inspector). */
export interface DepotInfo {
  vansTotal: number;
  vansDriving: number;
  vansCharging: number;
  /** Retail buildings a tour from this depot can reach. */
  shopsInReach: number;
  /** Powered factories a tour from this depot can load at. */
  factoriesInReach: number;
  /** Route cost to the nearest such factory, -1 when the depot imports. */
  nearestFactoryTiles: number;
}

/** City-wide delivery figures. */
export interface DeliveryStats {
  /** Supplied shops over all shops, 0..1 (1 when there are none). */
  suppliedShare: number;
  /** Retail buildings. */
  shops: number;
  /** Vans on the road. */
  driving: number;
  depots: number;
  /** Industrial buildings (powered or not). */
  factories: number;
  /**
   * Tours started today that loaded at a factory, over all tours; falls
   * back to yesterday's local share while no tour has started today
   * (1 when today and yesterday are both empty).
   */
  localShare: number;
  /** Logistics depots a freight train unloaded for within the supply window. */
  depotsRailSupplied: number;
}

/** Fleet figures of one bus depot (inspector). */
export interface BusDepotInfo {
  busesTotal: number;
  busesDriving: number;
  busesCharging: number;
  /** Bus stops a tour from this depot can reach. */
  stopsInReach: number;
}

/** City-wide public transit figures. */
export interface TransitStats {
  /** Riders over commuters with a workplace, 0..1 (0 when there are none). */
  riderShare: number;
  riders: number;
  /** Today's riders by mode (sum = riders). */
  busRiders: number;
  railRiders: number;
  walkRiders: number;
  bikeRiders: number;
  /** Commuters with a workplace. */
  commuters: number;
  /** Buses on the road. */
  driving: number;
  stops: number;
  stopsServed: number;
  depots: number;
}

/** City-wide railway figures. */
export interface RailStats {
  /** Connected track networks. */
  networks: number;
  trackTiles: number;
  stations: number;
  stationsServed: number;
  terminals: number;
  terminalsLoading: number;
  terminalsUnloading: number;
  yards: number;
  /** Trains out of the yard this tick. */
  trainsRunning: number;
  /** Trains that stood still this tick for lack of power. */
  trainsStalled: number;
}

/** Inspector: a track tile. */
export interface RailTileInfo {
  networkTiles: number;
  trainsInNetwork: number;
  /** A road overpass carries the road over this track tile. */
  overpass: boolean;
}
/** Inspector: a passenger station. */
export interface StationInfo {
  state: StopState;
  ageTicks: number;
  /** Commuters whose home or work road is covered by this station. */
  coveredCommuters: number;
  networkTiles: number;
}
/** Inspector: a freight terminal. */
export interface TerminalInfo {
  loads: boolean;
  unloads: boolean;
  depotsInReach: number;
  factoriesInReach: number;
  ageTicks: number;
}
/** Inspector: a rail yard. */
export interface YardInfo {
  passengerTrains: number;
  freightTrains: number;
  running: number;
  stalled: number;
  /** The yard tile is energised: its catenary has a feed. */
  powered: boolean;
  stationsInNetwork: number;
  terminalsInNetwork: number;
}

/**
 * Everything the tile inspector shows for the selected tile.
 * Recomputed every tick while a tile is selected.
 */
export interface TileInfo {
  index: number;
  x: number;
  y: number;
  tileType: TileType;
  terrain: Terrain;
  zone: Zone;
  density: number;
  plantType: PlantType;
  supplied: SupplyStatus;
  /**
   * Reached by the power network (lines or a plant ring); for a supply
   * plant, whether a power line is attached to it.
   */
  connected: boolean;
  /**
   * Radius in tiles of the ring this tile projects on the map: the supply
   * ring of a plant or an energised power line, a park's happiness ring,
   * a hub's service ring. 0 when the tile projects nothing.
   */
  ringRadius: number;
  /** Present on a hotspot tile: the field this tile belongs to. */
  hotspot?: {
    /** Hotspot quality 1..3. */
    quality: number;
    /** Reservoir temperature 0..1. */
    heat: number;
    /** Wells currently drilled into this field. */
    wells: number;
    /** Wells the field sustains before it starts cooling. */
    capacity: number;
  };
  /** Money upkeep of this tile per tick (roads and plants only). */
  upkeepPerTick: number;
  /** Fuel cost per tick attributed to this tile (biogas only). */
  fuelCostPerTick: number;
  /** Tax this tile contributes per tick at the current rate. */
  taxPerTick: number;
  /** Energy consumed by the building on this tile, this tick. */
  consumption: number;
  /** Consumption at load factor 1 (the tile's peak load). */
  peakConsumption: number;
  /** Current hourly load profile factor, 0..1-ish. */
  loadFactor: number;
  /** Energy generated by this tile this tick (plants + rooftop PV). */
  generation: number;
  /** Nameplate generation of this tile at ideal conditions. */
  peakGeneration: number;
  /** Storage pools: this tile's share of stored energy / capacity. */
  storedEnergy: number;
  storageCapacity: number;
  population: number;
  jobs: number;
  /** Demand for this tile's zone, -1..1. */
  demand: number;
  /** Ticks since the building last changed. */
  buildingAge: number;
  /** Consecutive ticks without full supply (decay counter). */
  troubledTicks: number;
  /** Damage points 0..255 (0 = intact); a damaged tile is out of service. */
  damage: number;
  /** Kind of the active event covering this tile, null when none does. */
  disaster: DisasterKind | null;
  /** Building inside a powered fire station's ring. */
  fireCovered: boolean;
  /** Building inside a powered police station's ring. */
  policeCovered: boolean;
  /** Building heated by the district network this tick. */
  heated: boolean;
  /** Present on a heat plant: its own reach and what it serves. */
  heatPlant?: {
    /** Road tiles this plant's network reaches (0 without an adjacent road). */
    reach: number;
    /** Buildings beside those roads. */
    served: number;
    /** COP in force this tick. */
    cop: number;
    /** Connected to the grid and intact, i.e. actually heating. */
    active: boolean;
  };
  /** Present on every energised tile: its grid island and that island's figures this tick. */
  island?: {
    number: number;
    key: number;
    generation: number;
    consumption: number;
    deficit: number;
    substations: number;
  };
  /** Present on a substation: the link figures of its island this tick. */
  substation?: {
    island: number;
    gridImport: number;
    gridExport: number;
    importCapacity: number;
    exportCapacity: number;
  };
  /** For fire/police stations: connected to the grid and covering its ring. */
  stationActive: boolean;
  /** Road class of a road tile (Street for everything else). */
  roadClass: RoadClass;
  /** Lane kind of a road tile (None for everything else). */
  roadLane: RoadLane;
  /** Smoothed traffic load 0..255 (0 off-road). */
  trafficLoad: number;
  /** Cars per lane this tile holds (0 off-road). */
  laneCapacity: number;
  /** Delivery bucket of a retail building (Supplied elsewhere). */
  deliveryState: DeliveryState;
  /** Ticks since the last delivery (0 off retail). */
  deliveryAgeTicks: number;
  /** Fleet figures when this tile is a logistics depot. */
  depot: DepotInfo | null;
  /** A bus stop is marked on this road tile. */
  busStop: boolean;
  /** Service status of the stop (Served when there is none). */
  stopState: StopState;
  /** Ticks since a bus last halted here (0 without a stop). */
  stopAgeTicks: number;
  /** Road tile within reach of a served bus stop. */
  transitCovered: boolean;
  /** Fleet of a bus depot tile, null elsewhere. */
  busDepot: BusDepotInfo | null;
  rail: RailTileInfo | null;
  station: StationInfo | null;
  freightTerminal: TerminalInfo | null;
  railYard: YardInfo | null;
  growthBlockers: GrowthBlocker[];
  /** Elevation level 0..7 of this tile. */
  elevation: number;
  /** Largest level difference to a neighbour (>= 2 is unbuildable). */
  slope: number;
  /** Forest growth stage on this tile: 0 = none, 1..maxStage. */
  forest: number;
  /** Terrain bonus factor on this tile's plant output/capacity (1 = none). */
  terrainBonus: number;
}

/**
 * One grid island's figures for the tick that just ran: what it
 * generated and consumed on its own, what it stored, and what its
 * substations moved over the links. An island is balanced alone, so
 * these are the numbers that explain a local blackout the city-wide
 * sums hide.
 */
export interface IslandStats {
  /** Island number this tick (1.., ascending by lowest tile). */
  number: number;
  /** Stable key: the island's lowest tile index. */
  key: number;
  /** Energised tiles. */
  tiles: number;
  /** Connected buildings. */
  buildings: number;
  substations: number;
  generation: number;
  consumption: number;
  stored: number;
  /** Battery plus pumped-storage capacity. */
  capacity: number;
  deficit: number;
  curtailment: number;
  gridImport: number;
  gridExport: number;
  /** What this island's imports cost this tick (at the current spot price). */
  importCost: number;
  /**
   * The largest sudden plant loss the island rides through without an
   * outage, with the full link support (a trip of the link itself is
   * covered by `reserveStatus`).
   */
  maxSurvivableLoss: number;
  /** Average output of the island's largest trip candidate. */
  largestUnit: number;
  /** The worst outcome of any single trip: one plant of each source, or the import link. */
  reserveStatus: 'ok' | 'shedding' | 'blackout';
  /** The running load shedding or blackout, if any. */
  outage: { kind: 'shedding' | 'blackout'; shedShare: number; ticksLeft: number } | null;
}

export type FrequencyCause = 'random' | 'storm' | 'disconnect';

/** One grid frequency event (a trip and how the island weathered it). */
export interface FrequencyEventInfo {
  tick: number;
  island: number;
  key: number;
  cause: FrequencyCause;
  /** 'solar' | 'wind' | 'biogas' | 'hydro' | 'tidal' | 'geothermal' | 'link' | 'generation' */
  source: string;
  loss: number;
  nadir: number;
  consequence: 'held' | 'shedding' | 'blackout';
  shedShare: number;
}

export interface GlobalStats {
  /** World seed (identifies the city, e.g. for per-city UI flags). */
  seed: number;
  tick: number;
  money: number;
  /** Sandbox city: unlimited money, no finance, no goals. */
  sandbox: boolean;
  /** Where an imported city's map came from (absent for generated maps). */
  origin?: TownOrigin;
  population: number;
  jobs: number;
  /** 0..1 average citizen happiness. */
  happiness: number;
  /** Demand per zone type, -1..1 (positive = zone wants to grow). */
  demand: DemandStats;
  /** 0..1, 0 = midnight, 0.5 = noon. */
  timeOfDay: number;
  /** Day counter since city founding. */
  day: number;
  weather: Weather;
  season: SeasonState;
  energy: EnergyStats;
  /** Per-island figures of this tick, one entry per island (1..). */
  islands: IslandStats[];
  /** Grid frequency: off for cities founded without it. */
  frequency: { enabled: boolean; log: FrequencyEventInfo[]; lastTrace: number[] };
  /** Current tax rate, 0..MAX_TAX_RATE. */
  taxRate: number;
  speed: Speed;
  /** Smart-meter rollout: crews active, meters in place, coverage and the price per meter. */
  smartMeters: {
    active: boolean;
    metered: number;
    buildings: number;
    coverage: number;
    /** What the city pays per installed meter (halved under the mandate). */
    costPerMeter: number;
    /** Meters the crews install per in-game day (doubled under the mandate). */
    installsPerDay: number;
  };
  /** Demand-response contract: in force, pool and shed this tick, call hours left today, partners and prices. */
  demandResponse: {
    active: boolean;
    pool: number;
    shed: number;
    callHoursLeft: number;
    contractedBuildings: number;
    retainerPerBuildingPerDay: number;
    activationPrice: number;
  };
  /** Whether storage trades on the spot market (sell dear, buy cheap). */
  marketTrading: boolean;
  /** Whether the building insulation upgrade has been bought. */
  insulation: boolean;
  /** Ordinances in force, their daily cost and happiness term. */
  policies: PolicyStats;
  /** Share of buildings with fire / police coverage, 0..1. */
  services: { fire: number; police: number };
  /** Disasters in flight, damage and the repair bill. */
  disasters: DisasterStats;
  /** Share of the land that is wooded, weighted by growth stage (0..1). */
  forestShare: number;
  /** Tide at this tick: water level, current strength and direction. */
  tide: TideState;
  /** Commute health: mean commute time over free flow, cars on the road, avenue share of roads. */
  traffic: {
    congestion: number;
    driving: number;
    avenueShare: number;
  };
  /** City-wide delivery figures. */
  deliveries: DeliveryStats;
  /** City-wide public transit figures. */
  transit: TransitStats;
  rail: RailStats;
  goals: GoalState[];
  scenario?: ScenarioStats;
  counts: TileCounts;
  /** Per-tick budget breakdown for the budget panel. */
  budget: BudgetStats;
  /** Credits, rating, grid fee, grant pot and the credit on offer today. */
  finance: FinanceStats;
  /** Details of the inspected tile, null when none selected. */
  inspected: TileInfo | null;
}

/** The three kinds of disaster the city can face. */
export const DisasterKind = { Storm: 0, Fire: 1, Flood: 2 } as const;
export type DisasterKind = (typeof DisasterKind)[keyof typeof DisasterKind];

/**
 * One disaster in flight: warned about (`startTick` in the future) or
 * active. Part of the saved state — pending and active events cannot be
 * re-derived, because the RNG is reseeded as `seed ^ tick` on load.
 */
export interface DisasterEvent {
  /** Monotonic id: stable React keys and agent-tool references. */
  id: number;
  kind: DisasterKind;
  /** 0..1; scales area and damage rate. */
  severity: number;
  /** Tick the event turns active; the warning runs until then. */
  startTick: number;
  /** Hard end of the event; a fire can end earlier once it is out. */
  endTick: number;
  /** Tile for the minimap marker and the camera jump. */
  origin: number;
  /** Affected tiles: struck (storm), grown (fire) or computed (flood). */
  tiles: number[];
  /**
   * Per-tile intensity, parallel to `tiles`: burn ticks left for a fire,
   * water depth in elevation levels for a flood, unused (0) for a storm.
   */
  intensity: number[];
}

/** One event as the HUD, the renderer and the agent tools see it. */
export interface DisasterInfo {
  id: number;
  kind: DisasterKind;
  severity: number;
  /** Ticks until it strikes (pending) or until it is over (active). */
  ticks: number;
  origin: number;
  /**
   * Tiles the event covers. The renderer needs them to draw embers and
   * the flood film, and the tile diff channel only carries the damage. A
   * fire is a handful of tiles and a flood a few hundred — far less than
   * one diff burst, and only while an event runs.
   */
  tiles: number[];
}

export interface DisasterStats {
  /** Intensity factor of this city: 0 = off, 1 = normal. */
  scale: number;
  pending: DisasterInfo[];
  active: DisasterInfo[];
  damagedTiles: number;
  repairPerTick: number;
}

/** Disasters in flight, as stored in a save game. */
export interface SavedDisasters {
  nextId: number;
  cooldownTicks: number;
  events: Array<{
    id: number;
    kind: number;
    severity: number;
    startTick: number;
    endTick: number;
    origin: number;
    tiles: number[];
    intensity: number[];
    /** False while the event is still only a warning. */
    active: boolean;
  }>;
}

/** A train as saved: position and tour, no transient flags. */
export interface SavedTrain {
  id: number;
  kind: number;
  yard: number;
  yardTrack: number;
  x: number;
  y: number;
  angle: number;
  phase: number;
  stops: number[];
  pickup: number;
  path: number[];
  pathIndex: number;
  dwellTicks: number;
}

/** Service coverage bits for `TileDiff.services` / `GlobalStats.services`. */
export const SERVICE_FIRE = 1;
export const SERVICE_POLICE = 2;

/** Values of `TileDiff.heated` / `layers.heated`. */
export const HEATED_NONE = 0;
/** A road tile the district-heating network reaches. */
export const HEATED_TRUNK = 1;
/** A building tile the network heats. */
export const HEATED_SERVED = 2;

/** Per-tile fields the renderer needs; sent as diffs for changed tiles only. */
export interface TileDiff {
  index: number;
  tileType: TileType;
  /** 4-bit connection mask for roads (N=1, E=2, S=4, W=8). */
  roadMask: number;
  /** RoadClass of a road tile (0 elsewhere). */
  roadClass: number;
  /** RoadLane of a road tile (0 elsewhere). */
  roadLane: number;
  /** Smoothed traffic load 0..255 of a road tile (0 elsewhere). */
  trafficLoad: number;
  /** Power line mask: 0 = none, else LINE_PRESENT | connection bits (N=1, E=2, S=4, W=8). */
  powerLine: number;
  zone: Zone;
  /** 0 = no building, 1..3 = density level. */
  density: number;
  /** 1 when the building spawned under the rooftop-PV mandate (draws panels at density 1). */
  pvMandated?: number;
  /** Seeded per-tile variation for procedural building shapes. */
  variant: number;
  supplied: SupplyStatus;
  /** Service coverage bitmask: 1 = fire, 2 = police. */
  services: number;
  /** District heating: 0 = none, 1 = network road (trunk), 2 = served building. */
  heated: number;
  /** Grid island number (1..) this tile belongs to, 0 when not energised. */
  island: number;
  plantType: PlantType;
  terrain: Terrain;
  /** Elevation level 0..7 (immutable after map generation). */
  elevation: number;
  /** Forest growth stage on this tile: 0 = none, 1..maxStage. */
  forest: number;
  /** Geothermal hotspot quality on this tile: 0 = none, 1..3. */
  geothermal: number;
  /** Quantised reservoir temperature 0..255 of this tile's field (0 off a hotspot). */
  reservoirHeat: number;
  /** Damage points 0..255 of this tile (0 = intact). */
  damage: number;
  /** Storage level as a share 0..1 of this tile's capacity (0 off a storage plant). */
  stored: number;
  /** Visual age stage of a building: 0 = new, 1 = lived-in, 2 = weathered (render only). */
  ageStage: number;
  /** DeliveryState of a retail building (0 elsewhere). */
  deliveryState: number;
  /** 1 when a bus stop is marked on this road tile. */
  busStop: number;
  /** StopState of a bus stop (0 elsewhere). */
  stopState: number;
  /** 1 when this road tile is covered by a served bus stop. */
  transitCover: number;
  /** Track mask: 0 = none, else LINE_PRESENT | connection bits (N=1, E=2, S=4, W=8). */
  rail: number;
  /** Overpass ramp length in tiles per side (1 or 2) on a road overpass over the track, 0 elsewhere. */
  overpass: number;
  /** 1 when this road tile is within stationRadius of a served station. */
  railCover: number;
  /** StopState of a train station tile (0 elsewhere). */
  stationState: number;
}

/** Position and heading of one vehicle, interpolated by the renderer. */
export interface VehicleState {
  /** Stable id so the renderer can track vehicles across updates. */
  id: number;
  /** Tile-space continuous position. */
  x: number;
  y: number;
  /** Heading angle in radians (0 = +x). */
  angle: number;
  /** Which mesh draws it. */
  kind: VehicleKind;
  /** Front of a train's consist (headlights): the locomotive, or the far wagon while pushing. */
  lead?: true;
  /** Rear of a train's consist (tail lights): the last wagon, or the locomotive while pushing. */
  tail?: true;
}

export interface SavedScenario {
  /** Plain string: a save may name a scenario this build does not ship. */
  id: string;
  startTick: number;
  status: 'running' | 'won' | 'failed';
  endedTick?: number;
  samples: Record<string, number[]>;
  today: {
    deficitTicks: number;
    importedEnergy: number;
    renewable: number;
    generation: number;
    suppliedShareSum: number;
    ticks: number;
  };
}

/** `[kind 0 shedding | 1 blackout, shedShare, ticksLeft, startTick]`. */
export type SavedOutage = [number, number, number, number];
/** `[islandKey, flexBacklog, callBudget, outage?]`. */
export type SavedIslandPool = [number, number, number] | [number, number, number, SavedOutage];

export interface SaveGame {
  /** Active ordinances (absent in older saves → all off). */
  policies?: Partial<Record<PolicyId, boolean>>;
  /** Credits, rating, grid fee and grant pot (absent in older saves → debt-free at A). */
  finance?: FinanceSave;
  version: number;
  seed: number;
  size: number;
  tick: number;
  money: number;
  taxRate: number;
  /** Legacy smart-charging switch; read on load, never written. */
  smartCharging?: boolean;
  /** Legacy battery pool; read on load, never written (see `stored`). */
  storedEnergy?: number;
  /**
   * Storage per plant tile as [index, value, index, value, …]; only tiles
   * holding something are listed. Absent in older saves: the legacy pool
   * fields are spread over the tiles of their kind instead.
   */
  stored?: number[];
  /** Achieved goal ids (absent in older saves). */
  goals?: string[];
  /** Daily lifetime statistics (absent in older saves). */
  lifetime?: LifetimeSample[];
  /** River flow 0..1 (absent in older saves → dry baseline). */
  riverFlow?: number;
  /** Legacy pumped-storage pool; read on load, never written (see `stored`). */
  pumpedStorageEnergy?: number;
  /** Legacy hydrogen pool; read on load, never written (see `stored`). */
  hydrogenEnergy?: number;
  /** Whether storage trades on the spot market (absent in older saves). */
  marketTrading?: boolean;
  /** Day number on which year 1 started (absent in older saves → the save's current day). */
  seasonOriginDay?: number;
  /** Scenario rules (absent in older saves → free-play defaults). */
  rules?: { importCapacityFactor: number; startSeason: SeasonId };
  /** Scenario run (absent in free play and older saves). */
  scenario?: SavedScenario;
  /** Sandbox city (absent in older saves → false). */
  sandbox?: boolean;
  /** Founded with grid frequency (absent in older saves → off). */
  gridFrequency?: true;
  /** Imported-town origin for the attribution (absent for generated maps and older saves). */
  origin?: TownOrigin;
  /** Snow cover 0..1 (absent in older saves → 0). */
  snowpack?: number;
  /** Building insulation bought (absent in older saves → false). */
  insulation?: boolean;
  /** Consecutive deficit-free winter ticks so far (absent in older saves → 0). */
  winterTicks?: number;
  /** Consecutive deficit-free summer ticks so far (absent in older saves → 0). */
  summerTicks?: number;
  /** Consecutive flowing-commute ticks so far (absent in older saves → 0). */
  freeFlowTicks?: number;
  /** Consecutive well-stocked ticks so far (absent in older saves → 0). */
  wellStockedTicks?: number;
  /** Consecutive modal-shift ticks so far (absent in older saves → 0). */
  transitTicks?: number;
  /** Consecutive railCity ticks so far (absent in older saves → 0). */
  railTicks?: number;
  /** Consecutive activeCity ticks so far (absent in older saves → 0). */
  activeTicks?: number;
  /** Trains (absent in saves from before railways; the yard re-spawns its fleet). */
  trains?: SavedTrain[];
  /** Legacy district-heating store pool; read on load, never written (see `stored`). */
  heatStored?: number;
  /** Consecutive warm-winter ticks so far (absent in older saves → 0). */
  warmWinterTicks?: number;
  /** Deficit ticks so far today, for the districtGrid goal (absent in older saves → 0). */
  districtDeficitTicks?: number;
  /** Shedding or blackout ticks so far today, for the stableGrid goal (absent in older saves → 0). */
  frequencyFailures?: number;
  /** flexibleCity progress ticks (absent in older saves -> 0). */
  flexTicks?: number;
  /** Smart-meter rollout (absent in older saves: migrated from smartCharging). */
  smartMeters?: { active: boolean; metered: number };
  /** Legacy global flex backlog, read on load onto the largest island (absent → 0). */
  flexBacklog?: number;
  /** Demand-response contract; `callBudget` is a legacy field, read on load onto the largest island. */
  demandResponse?: { active: boolean; callBudget?: number };
  /** Per-island pools (flex backlog, call budget) as [key, flexBacklog, callBudget] triplets. */
  islandPools?: SavedIslandPool[];
  /** Cumulative energy shed under the contract (absent in older saves → 0). */
  shedTotal?: number;
  /** Disaster intensity of this city (absent in older saves → 0 = off). */
  disasterScale?: number;
  /** Events in flight (absent in older saves → none). */
  disasters?: SavedDisasters;
  /** Raw copies of the tile layers. */
  layers: {
    tileType: ArrayBuffer;
    roadMask: ArrayBuffer;
    zone: ArrayBuffer;
    density: ArrayBuffer;
    variant: ArrayBuffer;
    supplied: ArrayBuffer;
    plantType: ArrayBuffer;
    /** Terrain layer; absent in older saves (all land). */
    terrain?: ArrayBuffer;
    /** Power line layer; absent in saves from before power lines. */
    powerLine?: ArrayBuffer;
    /** Elevation layer; absent in older saves (flat map). */
    elevation?: ArrayBuffer;
    /** Road class layer; absent in older saves (all streets). */
    roadClass?: ArrayBuffer;
    /** Bus stop layer; absent in saves from before transit. */
    busStop?: ArrayBuffer;
    /** Track layer; absent in saves from before railways. */
    rail?: ArrayBuffer;
    overpass?: ArrayBuffer;
    /** Lane layer (bike lanes, pedestrian streets); absent in saves from before cycling. */
    roadLane?: ArrayBuffer;
    /** Forest layer; absent in saves from before woods (treeless map). */
    forest?: ArrayBuffer;
    /** Geothermal hotspot layer; absent in saves from before geothermal power. */
    geothermal?: ArrayBuffer;
    /** Quantised reservoir heat layer; absent in saves from before geothermal power. */
    reservoirHeat?: ArrayBuffer;
    /** Damage layer; absent in saves from before disasters (all intact). */
    damage?: ArrayBuffer;
    /** Buildings built under the rooftop-PV mandate (absent in older saves). */
    pvMandated?: ArrayBuffer;
  };
}
