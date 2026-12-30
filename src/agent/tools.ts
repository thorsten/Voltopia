/**
 * Agent tools: a machine-facing API over the running game. Each tool has
 * a name, a description and a JSON schema (WebMCP / MCP conventions) plus
 * an `execute` that returns plain JSON. Registration with the browser's
 * `modelContext` and the `window.voltopia` fallback live in webmcp.ts;
 * this module has no DOM dependency so it can be tested against a
 * headless engine.
 */
import { OSM_IMPORT } from '../import/config.ts';
import { fetchTown, searchPlaces } from '../import/fetch.ts';
import { squareBbox } from '../import/geo.ts';
import { OsmImportError, parseOsm } from '../import/osm.ts';
import { marginTiles, rasteriseTown } from '../import/rasterise.ts';
import { BALANCE, GRID_SIZE, TICKS_PER_DAY } from '../shared/constants.ts';
import { lShapedPath, neighbors4, rectTiles, tileIndex, tileX, tileY } from '../shared/grid.ts';
import type { LifetimeData, SimCommand } from '../shared/messages.ts';
import { annualReport } from '../shared/annualReport.ts';
import { isSupplySource } from '../shared/plants.ts';
import {
  DisasterKind,
  CREDIT_KINDS,
  POLICY_IDS,
  PlantType,
  RoadLane,
  SCENARIO_IDS,
  SPEEDS,
  StopState,
  SupplyStatus,
  Terrain,
  TileType,
  Zone,
  type DisasterInfo,
  type GlobalStats,
  type ScenarioId,
  type Speed,
  type SaveGame,
  type TileInfo,
  type TownLayout,
} from '../shared/types.ts';
import { newSlotId, type SaveStorage, type SaveSummary } from '../storage/storage.ts';
import { decodeShareCode, encodeShareCode, ShareCodeError } from '../storage/shareCode.ts';
import { dayOfTick, defaultSaveName, populationOfSave } from '../storage/summary.ts';
import { daysPerYear } from '../sim/seasons.ts';
import '../sim/scenarios/defs/index.ts';
import { scenarioDef, scenarioDefs } from '../sim/scenarios/registry.ts';
import { englishText, rejectionKey, type TranslationKey } from '../ui/i18n.tsx';
// Pure data (no localStorage call at import time, no React) — same kind of
// cross-layer import as ../ui/i18n.tsx above. Reusing it keeps an agent's
// disaster levels identical to the new-game dialog's, on purpose: a
// "harsh" city should mean the same intensity whoever founds it.
import { DIFFICULTIES, DISASTER_LEVELS, MAP_SIZES } from '../ui/newGame.ts';
// Pure helpers only (no location/navigator access in the ones used here).
import { extractShareCode, shareSupported, shareUrl } from '../ui/shareLink.ts';
import type { TileMirror } from './tileMirror.ts';

/** Outcome of a command once the worker has applied it. */
export interface CommandOutcome {
  /** Rejection code (see i18n `rejection.*`), absent when accepted. */
  rejected?: string;
}

export interface NewCityOptions {
  size: number;
  startingMoney: number;
  seed: number | null;
  /**
   * Disaster intensity: 0 = off .. 1.6 = harsh (see DISASTER_LEVEL_SCALE
   * in tools.ts). Optional so a caller other than start_new_city (or an
   * older save-format path) can omit it; the app fills in the default.
   */
  disasterScale?: number;
  /** Sandbox free play: unlimited money, no credit, grant or goals. */
  sandbox?: boolean;
  /** Grid frequency: trips, load shedding and blackouts (default on). */
  gridFrequency?: boolean;
  /** Start on an imported town instead of a seeded map (same size). */
  layout?: TownLayout;
}

/** What the tools need from the host (bridge in the app, engine in tests). */
export interface AgentContext {
  tiles: TileMirror;
  /**
   * Network access for the town import (Nominatim, Overpass); the app
   * passes the browser's fetch, tests a stub. Absent: the import tools
   * report `noNetwork`.
   */
  fetch?: typeof fetch;
  getStats(): GlobalStats | null;
  sendCommand(command: SimCommand): Promise<CommandOutcome>;
  /** Resolves with the stats of the first tick at or after `targetTick`. */
  waitForTick(targetTick: number, signal?: AbortSignal): Promise<GlobalStats>;
  requestLifetime(): Promise<LifetimeData>;
  /** Start a brand-new city (the app reloads the page). */
  startNewCity(options: NewCityOptions): void;
  /** Start a shipped scenario (the app reloads the page). */
  startScenario(id: ScenarioId): void;
  /** The named saves (the saves page's catalogue). */
  saves: AgentSaves;
}

/** Named saves as seen by the tools; see `createAgentSaves`. */
export interface AgentSaves {
  list(): Promise<SaveSummary[]>;
  /**
   * Snapshot the running city into a slot; new slot when id is omitted.
   * A null name keeps an existing save's name (overwrite).
   */
  saveCurrent(name: string | null, id?: string): Promise<SaveSummary>;
  /** Copy into the autosave and reload (does not return in the app). */
  load(id: string): Promise<void>;
  delete(id: string): Promise<void>;
  /** Snapshot the running city into a share link; `bytes` is the link length. */
  share(): Promise<{ url: string; bytes: number }>;
  /**
   * Decode a share link (full URL or bare code) into a new named save.
   * Throws `ShareCodeError` on anything that is not a valid code.
   */
  importShared(input: string, name: string): Promise<SaveSummary>;
}

/**
 * Map size import_town defaults to: the spike found a 3.5 km town at 96
 * tiles (about 37 m per tile) recognisable, see docs/idea.md.
 */
const IMPORT_DEFAULT_SIZE: (typeof MAP_SIZES)[number] = 96;

/** Longest save name, matching the saves page's input. */
export const MAX_SAVE_NAME_LENGTH = 80;

/**
 * `AgentSaves` over a `SaveStorage`, shared by the app and the tests.
 * `snapshot` asks the simulation for a `SaveGame`; `replaceCity` makes a
 * save the running city (in the app: autosave copy + page reload).
 */
export function createAgentSaves(deps: {
  storage: SaveStorage;
  snapshot(): Promise<SaveGame>;
  /** Live population for the summary (null before the first tick). */
  population(): number | null;
  replaceCity(save: SaveGame): Promise<void>;
  /** Page a share link opens (app: `shareBaseUrl()`, tests: a fixed URL). */
  shareBaseUrl(): string;
  newId?: () => string;
}): AgentSaves {
  const { storage } = deps;
  const newId = deps.newId ?? (() => newSlotId());
  return {
    list: () => storage.list(),
    async saveCurrent(name, id) {
      const slot = id ?? newId();
      const snapshot = await deps.snapshot();
      await storage.save(snapshot, slot, name ?? undefined, deps.population() ?? undefined);
      const summary = (await storage.list()).find((entry) => entry.id === slot);
      if (!summary) throw new Error(`Saving to ${slot} failed`);
      return summary;
    },
    async load(id) {
      const save = await storage.load(id);
      if (!save) throw new Error(`Save ${id} cannot be loaded`);
      await deps.replaceCity(save);
    },
    delete: (id) => storage.clear(id),
    async share() {
      const url = shareUrl(await encodeShareCode(await deps.snapshot()), deps.shareBaseUrl());
      return { url, bytes: url.length };
    },
    async importShared(input, name) {
      const code = extractShareCode(input);
      if (code === null) throw new ShareCodeError('format', 'no share code in the input');
      const save = await decodeShareCode(code);
      const slot = newId();
      await storage.save(save, slot, name, populationOfSave(save));
      const summary = (await storage.list()).find((entry) => entry.id === slot);
      if (!summary) throw new Error(`Saving to ${slot} failed`);
      return summary;
    },
  };
}

/** JSON-schema-ish input description; kept loose on purpose. */
export type JsonSchema = Record<string, unknown>;

export interface AgentTool {
  name: string;
  description: string;
  inputSchema: JsonSchema;
  annotations?: {
    readOnlyHint?: boolean;
    consequentialHint?: boolean;
  };
  execute(input: Record<string, unknown>, options?: { signal?: AbortSignal }): Promise<unknown>;
}

/** Thrown by tools on bad input; surfaced to the agent as `{ ok: false }`. */
export class ToolInputError extends Error {}

// ---------------------------------------------------------------------------
// Names shared with agents (stable, lower-case words).

export const ZONE_NAMES = {
  residential: Zone.Residential,
  commercial: Zone.Commercial,
  retail: Zone.Retail,
  industrial: Zone.Industrial,
} as const;
export type ZoneName = keyof typeof ZONE_NAMES;

export const PLANT_NAMES = {
  solar: PlantType.SolarFarm,
  wind: PlantType.WindTurbine,
  battery: PlantType.Battery,
  biogas: PlantType.BiogasPlant,
  charging_hub: PlantType.ChargingHub,
  park: PlantType.Park,
  run_of_river: PlantType.RunOfRiver,
  pumped_storage: PlantType.PumpedStorage,
  hydrogen: PlantType.HydrogenPlant,
  tidal: PlantType.TidalPlant,
  geothermal: PlantType.GeothermalPlant,
  logistics_depot: PlantType.LogisticsDepot,
  bus_depot: PlantType.BusDepot,
  heat_plant: PlantType.HeatPlant,
  heat_store: PlantType.HeatStore,
  substation: PlantType.Substation,
  train_station: PlantType.TrainStation,
  freight_terminal: PlantType.FreightTerminal,
  rail_yard: PlantType.RailYard,
} as const;
export type PlantName = keyof typeof PLANT_NAMES;

const PLANT_NAME_BY_TYPE = new Map<PlantType, PlantName | 'none'>([
  [PlantType.None, 'none'],
  ...(Object.entries(PLANT_NAMES) as [PlantName, PlantType][]).map(
    ([name, type]) => [type, name] as [PlantType, PlantName],
  ),
]);
const ZONE_NAME_BY_TYPE = new Map<Zone, ZoneName | 'none'>([
  [Zone.None, 'none'],
  ...(Object.entries(ZONE_NAMES) as [ZoneName, Zone][]).map(
    ([name, zone]) => [zone, name] as [Zone, ZoneName],
  ),
]);
const TERRAIN_NAME: Record<Terrain, string> = {
  [Terrain.Land]: 'land',
  [Terrain.River]: 'river',
  [Terrain.Lake]: 'lake',
  [Terrain.Sea]: 'sea',
};
const TILE_TYPE_NAME: Record<TileType, string> = {
  [TileType.Empty]: 'empty',
  [TileType.Road]: 'road',
  [TileType.Plant]: 'plant',
};
const SUPPLY_NAME: Record<SupplyStatus, string> = {
  [SupplyStatus.NotConnected]: 'not_connected',
  [SupplyStatus.Undersupplied]: 'undersupplied',
  [SupplyStatus.Supplied]: 'supplied',
};
const STOP_STATE_NAME: Record<StopState, string> = {
  [StopState.Served]: 'served',
  [StopState.Due]: 'due',
  [StopState.Unserved]: 'unserved',
};
const DISASTER_NAME: Record<DisasterKind, string> = {
  [DisasterKind.Storm]: 'storm',
  [DisasterKind.Fire]: 'fire',
  [DisasterKind.Flood]: 'flood',
};

// Same dial as the new-game dialog (src/ui/newGame.ts), exposed to agents
// by name so `start_new_city` can set a disaster intensity without an
// agent needing to know the raw scale numbers.
const DISASTER_LEVEL_SCALE = Object.fromEntries(
  DISASTER_LEVELS.map((level) => [level.id, level.scale]),
) as Record<(typeof DISASTER_LEVELS)[number]['id'], number>;
const DISASTER_LEVEL_NAMES = DISASTER_LEVELS.map((level) => level.id) as ReadonlyArray<
  (typeof DISASTER_LEVELS)[number]['id']
>;

const PLANT_TOOL_KEY: Record<PlantName, TranslationKey> = {
  solar: 'tool.plant-solar',
  wind: 'tool.plant-wind',
  battery: 'tool.plant-battery',
  biogas: 'tool.plant-biogas',
  charging_hub: 'tool.plant-hub',
  park: 'tool.plant-park',
  run_of_river: 'tool.plant-hydro',
  pumped_storage: 'tool.plant-pumped',
  hydrogen: 'tool.plant-hydrogen',
  tidal: 'tool.plant-tidal',
  geothermal: 'tool.plant-geothermal',
  logistics_depot: 'tool.plant-depot',
  bus_depot: 'tool.plant-busdepot',
  heat_plant: 'tool.plant-heat',
  heat_store: 'tool.plant-heatstore',
  substation: 'tool.plant-substation',
  train_station: 'tool.plant-station',
  freight_terminal: 'tool.plant-terminal',
  rail_yard: 'tool.plant-railyard',
};

/**
 * Figures a plant's description interpolates, so no balance number is
 * spelled out in prose (the build-bar tooltip fills the same keys).
 */
const PLANT_DESC_VARS: Partial<Record<PlantName, Record<string, number>>> = {
  substation: {
    importCapacity: BALANCE.market.importCapacity,
    exportCapacity: BALANCE.market.exportCapacity,
  },
};

const PLANT_PLACEMENT: Record<PlantName, string> = {
  solar: 'any empty land tile',
  wind: 'any empty land tile',
  battery: 'any empty land tile',
  biogas: 'any empty land tile',
  charging_hub: 'any empty land tile; serves EVs within its radius',
  park: 'any empty land tile; raises happiness of buildings within its radius',
  run_of_river: 'an empty river tile',
  pumped_storage: 'an empty land tile with a lake tile as direct (4-)neighbour',
  hydrogen:
    'any empty land tile; electrolyses surplus beyond batteries and pumped storage (before the export link), re-electrifies in a lull, sells overflow',
  tidal:
    'an empty sea tile touching land; output follows the tide and rises in narrow water and at the river mouth',
  geothermal:
    'an empty land tile carrying a geothermal hotspot; constant output, but a field only sustains so many wells before its reservoir cools',
  logistics_depot:
    'an empty land tile with a road as direct (4-)neighbour; vans serve shops within route reach',
  bus_depot:
    'an empty land tile with a road as direct (4-)neighbour; buses serve bus stops within route reach',
  heat_plant:
    'any empty land tile; a large heat pump that heats every building beside the roads within ' +
    'reach of the roads touching it (reach in get_build_catalog) — needs grid power and at least one adjacent road to serve anyone',
  heat_store:
    'any empty land tile; a hot-water tank the surplus cascade fills through the heat plants while the nights are cold, drained later for district heat',
  substation:
    'any empty land tile; the gate of its grid island to the outer grid — import and export need one ' +
    `(${BALANCE.market.importCapacity} in / ${BALANCE.market.exportCapacity} out per substation and tick)`,
  train_station:
    'an empty land tile with a track AND a road as direct (4-)neighbours; covers road tiles within ' +
    `${BALANCE.rail.stationRadius} tiles (stationRadius) once served`,
  freight_terminal:
    'an empty land tile with a track as direct (4-)neighbour; loads from powered factories and unloads to ' +
    `logistics depots within ${BALANCE.rail.freightRadius} tiles (freightRadius)`,
  rail_yard:
    'an empty land tile with a track as direct (4-)neighbour, accepted anywhere beside a track; it fields ' +
    'the trains of its track network only while its tile is energised (within lineSupplyRadius of an ' +
    'energised line or supply plant) — use find_tiles rail_yard_without_grid to spot a dark yard',
};

export const MAP_LAYERS = [
  'overview',
  'terrain',
  'supply',
  'density',
  'power',
  'transit',
  'rail',
] as const;
export type MapLayer = (typeof MAP_LAYERS)[number];

export const FIND_KINDS = [
  'empty_land',
  'river',
  'lake_shore',
  'coastal_sea',
  'geothermal_hotspot',
  'road',
  'power_line',
  'plant',
  'zoned_empty',
  'building',
  'not_connected_building',
  'undersupplied_building',
  'factory',
  'isolated_plant',
  'bus_stop',
  'damaged',
  'substation',
  'island_without_substation',
  'rail_track',
  'rail_station_due',
  'rail_yard_without_grid',
] as const;
export type FindKind = (typeof FIND_KINDS)[number];

/** Longest fast-forward a single `advance_time` call may run. */
export const MAX_ADVANCE_DAYS = 3;

// ---------------------------------------------------------------------------
// Input helpers.

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readInt(input: Record<string, unknown>, key: string, fallback?: number): number {
  const value = input[key];
  if (value === undefined && fallback !== undefined) return fallback;
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new ToolInputError(`"${key}" must be an integer`);
  }
  return value;
}

/** A finite number within [min, max] (coordinates, kilometres). */
function readNumber(input: Record<string, unknown>, key: string, min: number, max: number): number {
  const value = input[key];
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new ToolInputError(`"${key}" must be a number between ${min} and ${max}`);
  }
  return value;
}

function readPoint(
  input: Record<string, unknown>,
  key: string,
  tiles: TileMirror,
): { x: number; y: number } {
  const value = input[key];
  if (!isRecord(value)) throw new ToolInputError(`"${key}" must be an object { x, y }`);
  const x = readInt(value, 'x');
  const y = readInt(value, 'y');
  if (!tiles.inBounds(x, y)) {
    throw new ToolInputError(
      `"${key}" (${x}, ${y}) is outside the ${tiles.size}×${tiles.size} grid`,
    );
  }
  return { x, y };
}

function readEnum<T extends string>(
  input: Record<string, unknown>,
  key: string,
  allowed: readonly T[],
  fallback?: T,
): T {
  const value = input[key];
  if (value === undefined && fallback !== undefined) return fallback;
  if (typeof value !== 'string' || !allowed.includes(value as T)) {
    throw new ToolInputError(`"${key}" must be one of: ${allowed.join(', ')}`);
  }
  return value as T;
}

function readBoolean(input: Record<string, unknown>, key: string): boolean {
  const value = input[key];
  if (typeof value !== 'boolean') throw new ToolInputError(`"${key}" must be boolean`);
  return value;
}

/**
 * The new-city options shared by start_new_city and import_town: size,
 * difficulty (starting money), seed, disasters and sandbox, validated
 * like the new-game dialog does it, plus the echo for the tool result.
 */
function readNewCityOptions(
  input: Record<string, unknown>,
  defaultSize: number,
): { options: NewCityOptions; summary: Record<string, unknown> } {
  const size = readInt(input, 'size', defaultSize);
  if (!MAP_SIZES.includes(size as (typeof MAP_SIZES)[number]))
    throw new ToolInputError(`"size" must be one of ${MAP_SIZES.join(', ')}`);
  const difficulty = readEnum(
    input,
    'difficulty',
    DIFFICULTIES.map((d) => d.id),
    'normal',
  );
  const startingMoney = DIFFICULTIES.find((d) => d.id === difficulty)!.startingMoney;
  const seed = 'seed' in input ? readInt(input, 'seed') : null;
  const sandbox = 'sandbox' in input ? readBoolean(input, 'sandbox') : false;
  const disasters = readEnum(input, 'disasters', DISASTER_LEVEL_NAMES, sandbox ? 'off' : 'normal');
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
}

/** A non-blank place query for the Nominatim search. */
function readQuery(input: Record<string, unknown>): string {
  const value = input.query;
  if (typeof value !== 'string' || value.trim() === '') {
    throw new ToolInputError('"query" must be a non-empty string (or give lat and lon)');
  }
  return value.trim();
}

/** The excerpt side of an imported town, one of OSM_IMPORT.sideKm. */
function readSideKm(input: Record<string, unknown>): number {
  const value = input.sideKm ?? OSM_IMPORT.sideKm[1];
  if (!OSM_IMPORT.sideKm.includes(value as (typeof OSM_IMPORT.sideKm)[number])) {
    throw new ToolInputError(`"sideKm" must be one of ${OSM_IMPORT.sideKm.join(', ')}`);
  }
  return value as number;
}

/** Result of the import tools on a host without network access. */
const NO_NETWORK = {
  ok: false,
  error: 'noNetwork',
  message: 'This host has no network access to OpenStreetMap',
} as const;

/** An import error as a tool result; anything else keeps propagating. */
function importFailure(error: unknown): Record<string, unknown> {
  if (error instanceof OsmImportError) {
    return {
      ok: false,
      error: 'importFailed',
      code: error.code,
      message: `Town import failed (${error.code})`,
    };
  }
  throw error;
}

/** Tiles of an L-shaped path from→to, or the explicit `tiles` list. */
function readPathTiles(input: Record<string, unknown>, tiles: TileMirror): number[] {
  if (Array.isArray(input.tiles)) {
    return input.tiles.map((point, i) => {
      if (!isRecord(point)) throw new ToolInputError(`"tiles[${i}]" must be { x, y }`);
      const { x, y } = readPoint({ p: point }, 'p', tiles);
      return tileIndex(x, y, tiles.size);
    });
  }
  const from = readPoint(input, 'from', tiles);
  const to = 'to' in input ? readPoint(input, 'to', tiles) : from;
  return lShapedPath(from.x, from.y, to.x, to.y, tiles.size);
}

function readRectTiles(input: Record<string, unknown>, tiles: TileMirror): number[] {
  const from = readPoint(input, 'from', tiles);
  const to = 'to' in input ? readPoint(input, 'to', tiles) : from;
  return rectTiles(from.x, from.y, to.x, to.y, tiles.size);
}

const POINT_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    x: { type: 'integer', description: '0-based column, 0 = west edge' },
    y: { type: 'integer', description: '0-based row, 0 = north edge' },
  },
  required: ['x', 'y'],
};

const PATH_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    from: {
      ...POINT_SCHEMA,
      description: 'Start tile of an L-shaped path (horizontal leg first).',
    },
    to: { ...POINT_SCHEMA, description: 'End tile; omit for a single tile.' },
    tiles: {
      type: 'array',
      items: POINT_SCHEMA,
      description: 'Explicit tile list instead of from/to (any shape).',
    },
  },
};

const RECT_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    from: { ...POINT_SCHEMA, description: 'One corner of the rectangle.' },
    to: { ...POINT_SCHEMA, description: 'Opposite corner; omit for a single tile.' },
  },
  required: ['from'],
};

// ---------------------------------------------------------------------------
// Result helpers.

function round(value: number, digits = 1): number {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

function rejectionMessage(code: string): string {
  const key = rejectionKey(code);
  return key ? englishText(key) : code;
}

function outcomeResult(outcome: CommandOutcome, extra: Record<string, unknown> = {}): unknown {
  if (outcome.rejected) {
    return { ok: false, error: outcome.rejected, message: rejectionMessage(outcome.rejected) };
  }
  return { ok: true, ...extra };
}

function requireStats(ctx: AgentContext): GlobalStats {
  const stats = ctx.getStats();
  if (!stats) throw new ToolInputError('The simulation has not produced stats yet — retry shortly');
  return stats;
}

const LANE_NAME = ['none', 'bike', 'pedestrian'] as const;
const LANE_BY_NAME: Record<string, RoadLane> = {
  none: RoadLane.None,
  bike: RoadLane.Bike,
  pedestrian: RoadLane.Pedestrian,
};

function describeTile(ctx: AgentContext, index: number): Record<string, unknown> {
  const { tiles } = ctx;
  const t = tiles.at(tileX(index, tiles.size), tileY(index, tiles.size));
  return {
    x: t.x,
    y: t.y,
    terrain: TERRAIN_NAME[t.terrain],
    tileType: TILE_TYPE_NAME[t.tileType],
    zone: ZONE_NAME_BY_TYPE.get(t.zone) ?? 'none',
    density: t.density,
    plant: PLANT_NAME_BY_TYPE.get(t.plantType) ?? 'none',
    hasRoad: t.tileType === TileType.Road,
    hasPowerLine: t.powerLine !== 0,
    hasRail: t.rail !== 0,
    lane: LANE_NAME[t.roadLane],
    supply: SUPPLY_NAME[t.supplied],
    damage: t.damage,
  };
}

function isLakeShore(tiles: TileMirror, index: number): boolean {
  return neighbors4(index, tiles.size).some((n) => tiles.terrain[n] === Terrain.Lake);
}

/** True on a sea tile that touches land — where a tidal plant may stand. */
function isCoastalSeaTile(tiles: TileMirror, index: number): boolean {
  if (tiles.terrain[index] !== Terrain.Sea) return false;
  return neighbors4(index, tiles.size).some((n) => tiles.terrain[n] === Terrain.Land);
}

/** True on a tile that carries a geothermal hotspot. */
function isHotspotTile(tiles: TileMirror, index: number): boolean {
  return tiles.geothermal[index] !== 0;
}

function overviewGlyph(tiles: TileMirror, i: number): string {
  const terrain = tiles.terrain[i];
  if (tiles.tileType[i] === TileType.Road) return tiles.busStop[i] !== 0 ? 'o' : '+';
  if (tiles.tileType[i] === TileType.Plant) {
    const glyph: Record<PlantName, string> = {
      solar: 'V',
      wind: 'W',
      battery: 'B',
      biogas: 'G',
      charging_hub: 'H',
      park: 'P',
      run_of_river: 'F',
      pumped_storage: 'U',
      hydrogen: 'Y',
      logistics_depot: 'D',
      bus_depot: 'T',
      tidal: 'X',
      geothermal: 'E',
      heat_plant: 'Q',
      heat_store: 'K',
      substation: 'N',
      train_station: 'J',
      freight_terminal: 'L',
      rail_yard: 'Z',
    };
    const name = PLANT_NAME_BY_TYPE.get(tiles.plantType[i] as PlantType);
    return name && name !== 'none' ? glyph[name] : '?';
  }
  if (terrain === Terrain.River) return '~';
  if (terrain === Terrain.Lake) return '#';
  if (terrain === Terrain.Sea) return '%';
  if (tiles.rail[i] !== 0 && tiles.zone[i] === Zone.None) return ':';
  if (tiles.powerLine[i] !== 0 && tiles.zone[i] === Zone.None) return '=';
  const zone = tiles.zone[i];
  const built = tiles.density[i] > 0;
  if (zone === Zone.Residential) return built ? 'R' : 'r';
  if (zone === Zone.Commercial) return built ? 'C' : 'c';
  if (zone === Zone.Retail) return built ? 'S' : 's';
  if (zone === Zone.Industrial) return built ? 'I' : 'i';
  return '.';
}

const OVERVIEW_LEGEND =
  '. empty land, ~ river, # lake, % sea, + road (or bridge), o road with a bus stop, ' +
  '= power line on empty land, ' +
  ': track on empty land, ' +
  'r/c/s/i zoned but unbuilt (residential/commercial/retail/industrial), R/C/S/I building, ' +
  'plants: V solar, W wind, B battery, G biogas, H charging hub, P park, ' +
  'F run-of-river, U pumped storage, X tidal, E geothermal, D logistics depot, T bus depot, ' +
  'Q heat plant, K heat store, N substation, ' +
  'J train station, L freight terminal, Z rail yard. ' +
  'Roads may also carry a power line (see the power layer).';

/** River/lake/sea glyph for a tile, or null when it carries none. */
function waterGlyph(tiles: TileMirror, i: number): string | null {
  const terrain = tiles.terrain[i];
  if (terrain === Terrain.River) return '~';
  if (terrain === Terrain.Lake) return '#';
  if (terrain === Terrain.Sea) return '%';
  return null;
}

function layerGlyph(tiles: TileMirror, i: number, layer: MapLayer): string {
  const terrain = tiles.terrain[i];
  switch (layer) {
    case 'overview':
      return overviewGlyph(tiles, i);
    case 'terrain':
      if (tiles.geothermal[i] !== 0) return '^';
      return terrain === Terrain.River
        ? '~'
        : terrain === Terrain.Lake
          ? '#'
          : terrain === Terrain.Sea
            ? '%'
            : '.';
    case 'supply': {
      if (terrain === Terrain.River) return '~';
      if (terrain === Terrain.Lake) return '#';
      if (terrain === Terrain.Sea) return '%';
      if (tiles.density[i] === 0) return '.';
      return String(tiles.supplied[i]);
    }
    case 'density': {
      if (terrain === Terrain.River) return '~';
      if (terrain === Terrain.Lake) return '#';
      if (terrain === Terrain.Sea) return '%';
      return tiles.density[i] > 0 ? String(tiles.density[i]) : '.';
    }
    case 'power': {
      if (tiles.tileType[i] === TileType.Plant) return 'P';
      if (tiles.powerLine[i] !== 0) return '=';
      if (tiles.tileType[i] === TileType.Road) return '+';
      if (terrain === Terrain.River) return '~';
      if (terrain === Terrain.Lake) return '#';
      if (terrain === Terrain.Sea) return '%';
      return '.';
    }
    case 'transit': {
      if (tiles.tileType[i] === TileType.Plant) {
        return tiles.plantType[i] === PlantType.BusDepot ? 'T' : 'P';
      }
      if (tiles.tileType[i] === TileType.Road) {
        if (tiles.busStop[i] !== 0) {
          return tiles.stopState[i] === StopState.Served
            ? 'o'
            : tiles.stopState[i] === StopState.Due
              ? 'd'
              : 'x';
        }
        return tiles.transitCover[i] !== 0 ? '+' : '-';
      }
      if (terrain === Terrain.River) return '~';
      if (terrain === Terrain.Lake) return '#';
      if (terrain === Terrain.Sea) return '%';
      return '.';
    }
    case 'rail': {
      if (tiles.tileType[i] === TileType.Plant) {
        switch (tiles.plantType[i]) {
          case PlantType.TrainStation:
            return tiles.stationState[i] === StopState.Served
              ? 'J'
              : tiles.stationState[i] === StopState.Due
                ? 'j'
                : 'x';
          case PlantType.FreightTerminal:
            return 'L';
          case PlantType.RailYard:
            return 'Z';
          default:
            return 'P';
        }
      }
      if (tiles.rail[i] !== 0) return tiles.tileType[i] === TileType.Road ? '=' : ':';
      if (tiles.tileType[i] === TileType.Road) return tiles.railCover[i] !== 0 ? '+' : '-';
      return waterGlyph(tiles, i) ?? '.';
    }
  }
}

const LAYER_LEGEND: Record<MapLayer, string> = {
  overview: OVERVIEW_LEGEND,
  terrain: '. land, ~ river, # lake, % sea, ^ land with a geothermal hotspot',
  supply:
    '. no building, 0 building not connected to any plant, 1 building undersupplied, ' +
    '2 building fully supplied, ~ river, # lake, % sea',
  density: '. no building, 1-3 building density level, ~ river, # lake, % sea',
  power:
    '. nothing, = power line (over land, road or water), + road without line, P plant, ~ river, # lake, % sea',
  transit:
    'o served bus stop, d stop due for a bus, x unserved stop, + road covered by a served stop, ' +
    '- road not covered, T bus depot, P other plant, ~ river, # lake, % sea, . other',
  rail:
    ': track, = track on a road (level crossing), J served station, j station due for a train, ' +
    'x unserved station, L freight terminal, Z rail yard, P other plant, ' +
    '+ road covered by a served station, - road not covered, ~ river, # lake, % sea, . other',
};

// ---------------------------------------------------------------------------

/** Build the tool list bound to a context. */
export function createAgentTools(ctx: AgentContext): AgentTool[] {
  const { tiles } = ctx;
  const size = tiles.size;

  const tools: AgentTool[] = [
    {
      name: 'get_game_overview',
      description:
        'Current state of the city: funds, population, jobs, happiness, zone demand, clock and ' +
        'season, weather, energy balance summary, budget per tick, tax rate, upgrades, goals, ' +
        'tile counts, grid size, grid islands (count, in deficit) and a disasters summary ' +
        '(intensity, warning/active counts, damaged tiles, repair cost — see get_disasters for ' +
        'the detail), and while a scenario runs its block (status, day, endedDay once over, ' +
        'rules, conditions), and finance (debt, debtCap, rating, open credits with daysLeft and ' +
        'repayable, gridFee and its happiness term, grantRemaining of the yearly grant pot, ' +
        "today's credit offers with rate and per-amount availability). " +
        'sandbox: money is pinned at a huge value (unlimited); finance offers are refused with ' +
        '`sandbox`, goals are off, and build results carry sandbox: true instead of spent/money. ' +
        'Call this first and after every advance_time.',
      inputSchema: { type: 'object', properties: {} },
      annotations: { readOnlyHint: true },
      async execute() {
        const s = requireStats(ctx);
        const e = s.energy;
        return {
          gridSize: size,
          seed: s.seed,
          tick: s.tick,
          day: s.day,
          timeOfDay: round(s.timeOfDay, 3),
          hour: round(s.timeOfDay * 24, 1),
          speed: s.speed,
          money: Math.round(s.money),
          sandbox: s.sandbox,
          population: s.population,
          jobs: s.jobs,
          happiness: round(s.happiness, 2),
          demand: {
            residential: round(s.demand.residential, 2),
            commercial: round(s.demand.commercial, 2),
            retail: round(s.demand.retail, 2),
            industrial: round(s.demand.industrial, 2),
          },
          season: {
            season: s.season.season,
            dayOfSeason: s.season.dayOfSeason,
            daysPerSeason: BALANCE.seasons.daysPerSeason,
            year: s.season.year,
            temperatureC: round(s.season.temperature),
            solarStrength: round(s.season.solarStrength, 2),
          },
          weather: {
            cloudCover: round(s.weather.cloudCover, 2),
            windSpeed: round(s.weather.windSpeed, 2),
            riverFlow: round(s.weather.riverFlow, 2),
            snowpack: round(s.weather.snowpack, 2),
          },
          tide: {
            level: round(s.tide.level, 2),
            factor: round(s.tide.factor, 2),
            rising: s.tide.rising,
          },
          energyPerTick: {
            generation: {
              solar: round(e.generation.solar),
              wind: round(e.generation.wind),
              hydro: round(e.generation.hydro),
              biogas: round(e.generation.biogas),
              rooftop: round(e.generation.rooftop),
              fuelCell: round(e.generation.hydrogen),
            },
            consumption: {
              buildings: round(e.consumption.buildings),
              charging: round(e.consumption.charging),
              heating: round(e.consumption.heating),
              electrolysis: round(e.consumption.electrolysis),
              heatPumps: round(e.consumption.heatPumps),
            },
            deficit: round(e.deficit),
            curtailment: round(e.curtailment),
            gridImport: round(e.gridImport),
            gridExport: round(e.gridExport),
            spotPrice: round(e.spotPrice, 3),
            tradeSell: round(e.tradeSell),
            tradeBuy: round(e.tradeBuy),
            batteries: { stored: Math.round(e.storedEnergy), capacity: e.storageCapacity },
            pumpedStorage: { stored: Math.round(e.pumpedStoredEnergy), capacity: e.pumpedCapacity },
            hydrogen: {
              stored: Math.round(e.hydrogenStoredEnergy),
              capacity: e.hydrogenCapacity,
              soldPerTick: round(e.hydrogenSold),
            },
            heat: {
              stored: Math.round(e.heatStored),
              capacity: e.heatCapacity,
              networkHeatPerTick: round(e.networkHeat),
              fallbackPerTick: round(e.heatFallback),
              storeChargePerTick: round(e.heatStoreCharge),
              cop: round(e.heatCop, 2),
            },
            biogasCapacity: e.biogasCapacity,
          },
          budgetPerTick: {
            taxIncome: round(s.budget.taxIncome, 3),
            gridUpkeep: round(s.budget.gridUpkeep, 3),
            plantUpkeep: round(s.budget.plantUpkeep, 3),
            biogasFuelCost: round(s.budget.biogasFuelCost, 3),
            gridImportCost: round(s.budget.gridImportCost, 3),
            gridExportRevenue: round(s.budget.gridExportRevenue, 3),
            hydrogenRevenue: round(s.budget.hydrogenRevenue, 3),
            goodsImport: round(s.budget.goodsImport, 3),
            policies: round(s.budget.policies, 3),
            gridFees: round(s.budget.gridFees, 3),
            interest: round(s.budget.interest, 3),
            repayment: round(s.budget.repayment, 3),
            net: round(s.budget.net, 3),
            ticksPerDay: TICKS_PER_DAY,
          },
          deliveries: {
            suppliedShare: round(s.deliveries.suppliedShare, 2),
            shops: s.deliveries.shops,
            vansDriving: s.deliveries.driving,
            depots: s.deliveries.depots,
            factories: s.deliveries.factories,
            localShare: round(s.deliveries.localShare, 2),
          },
          transit: {
            riderShare: round(s.transit.riderShare, 2),
            riders: s.transit.riders,
            busRiders: s.transit.busRiders,
            railRiders: s.transit.railRiders,
            walkRiders: s.transit.walkRiders,
            bikeRiders: s.transit.bikeRiders,
            busesDriving: s.transit.driving,
            stops: s.transit.stops,
            stopsServed: s.transit.stopsServed,
            depots: s.transit.depots,
          },
          rail: {
            networks: s.rail.networks,
            trackTiles: s.rail.trackTiles,
            stations: s.rail.stations,
            stationsServed: s.rail.stationsServed,
            terminals: s.rail.terminals,
            terminalsLoading: s.rail.terminalsLoading,
            terminalsUnloading: s.rail.terminalsUnloading,
            yards: s.rail.yards,
            trainsRunning: s.rail.trainsRunning,
            trainsStalled: s.rail.trainsStalled,
            railRiders: s.transit.railRiders,
            depotsRailSupplied: s.deliveries.depotsRailSupplied,
            tractionLoad: round(s.energy.consumption.traction, 1),
          },
          disasters: {
            intensity: s.disasters.scale,
            warnings: s.disasters.pending.length,
            active: s.disasters.active.length,
            damagedTiles: s.disasters.damagedTiles,
            repairPerTick: round(s.disasters.repairPerTick, 3),
          },
          islands: s.islands.length,
          islandsInDeficit: s.islands.filter((i) => i.deficit > 0).length,
          taxRate: s.taxRate,
          maxTaxRate: BALANCE.tax.maxRate,
          smartMeters: {
            active: s.smartMeters.active,
            metered: s.smartMeters.metered,
            buildings: s.smartMeters.buildings,
            coverage: round(s.smartMeters.coverage, 2),
          },
          demandResponse: {
            active: s.demandResponse.active,
            pool: round(s.demandResponse.pool),
            shed: round(s.demandResponse.shed),
            callHoursLeft: round(s.demandResponse.callHoursLeft, 2),
            contractedBuildings: s.demandResponse.contractedBuildings,
          },
          marketTrading: s.marketTrading,
          forestShare: round(s.forestShare, 3),
          insulation: s.insulation,
          policies: {
            active: s.policies.active,
            dailyCost: s.policies.dailyCost,
            happiness: round(s.policies.happiness, 3),
          },
          finance: financeOverview(s),
          ...(s.origin ? { origin: s.origin } : {}),
          goals: s.goals.map((goal) => ({
            id: goal.id,
            achieved: goal.achieved,
            title: englishText(`goal.${goal.id}.title` as TranslationKey),
            description: englishText(`goal.${goal.id}.body` as TranslationKey),
          })),
          ...(s.scenario
            ? {
                scenario: {
                  id: s.scenario.id,
                  title: englishText(`scenario.${s.scenario.id}.title` as TranslationKey),
                  status: s.scenario.status,
                  day: s.scenario.day,
                  deadlineDays: s.scenario.deadlineDays,
                  ...(s.scenario.endedDay !== undefined ? { endedDay: s.scenario.endedDay } : {}),
                  rules: { ...scenarioDef(s.scenario.id).rules },
                  conditions: s.scenario.conditions.map((c) => ({
                    role: c.role,
                    name: englishText(c.label as TranslationKey),
                    met: c.met,
                    current: round(c.current, 3),
                    target: c.target,
                  })),
                },
              }
            : {}),
          counts: s.counts,
        };
      },
    },
    {
      name: 'get_build_catalog',
      description:
        'Static rules of the game: what can be built, what it costs (money), upkeep per tick, ' +
        'placement rules, the power-line supply radius and how the grid works, plus finance ' +
        '(credit products, rating spreads and thresholds, renewable grant shares and pot, grid-fee ' +
        'range); plant entries carry grantShare. Read once.',
      inputSchema: { type: 'object', properties: {} },
      annotations: { readOnlyHint: true },
      async execute() {
        const costs = BALANCE.costs;
        return {
          coordinates: 'Tiles are { x, y }, 0-based, x grows east, y grows south.',
          gridSize: size,
          ticksPerDay: TICKS_PER_DAY,
          osmImport: {
            sideKm: [...OSM_IMPORT.sideKm],
            maxBoxKm: OSM_IMPORT.maxBoxKm,
            mapping: {
              avenueHighways: [...OSM_IMPORT.avenueHighways],
              streetHighways: [...OSM_IMPORT.streetHighways],
              pedestrianHighways: [...OSM_IMPORT.pedestrianHighways],
              railways: [...OSM_IMPORT.railways],
              waterways: [...OSM_IMPORT.waterways],
              waterNaturals: [...OSM_IMPORT.waterNaturals],
              waterLanduses: [...OSM_IMPORT.waterLanduses],
              forestLanduses: [...OSM_IMPORT.forestLanduses],
              forestNaturals: [...OSM_IMPORT.forestNaturals],
              zoneLanduses: Object.keys(OSM_IMPORT.zoneLanduses),
              placeRanks: [...OSM_IMPORT.placeRanks],
            },
            marginShare: OSM_IMPORT.marginShare,
            buildingsPerDensity: [...BALANCE.osmImport.buildingsPerDensity],
            foundingGrantByDensity: [...BALANCE.osmImport.foundingGrantByDensity],
            abandonAfterDays: BALANCE.osmImport.abandonAfterDays,
            note:
              'import_town: OSM highways become streets/avenues, railway=rail track, waterways ' +
              'the river, water/wood areas lake/forest, landuse zones; a zoned, road-served ' +
              'tile with at least buildingsPerDensity[d-1] OSM buildings starts with a density-d ' +
              'building. Zones and buildings stop at the box, leaving marginShare of the size ' +
              'free on every side; every road tile carries a power line; the treasury gets ' +
              'foundingGrantByDensity per building; unsupplied buildings decay only after ' +
              'abandonAfterDays.',
          },
          policies: Object.fromEntries(
            POLICY_IDS.map((id) => [
              id,
              {
                ...BALANCE.policies[id],
                title: englishText(`policy.${id}.title` as TranslationKey),
                description: englishText(`policy.${id}.body` as TranslationKey),
              },
            ]),
          ),
          rules: [
            'Roads connect the city; buildings only appear on zoned tiles next to a road.',
            'Zones (residential, commercial, retail, industrial) grow on their own when demand is positive ' +
              'and the tile is fully supplied with energy; buildings densify up to level 3. ' +
              'Industrial demand follows the retail jobs; factories hand goods to delivery vans and ' +
              'lower the happiness of homes within ' +
              BALANCE.happiness.industryRadius +
              ' tiles.',
            `Plants supply only what power lines connect to them. Every energised line tile and every ` +
              `supply plant connects buildings within ${BALANCE.energy.lineSupplyRadius} tiles ` +
              '(chessboard distance). Lines run over empty land, roads and water, not over buildings or plants.',
            'A line that does not touch a supply plant carries nothing.',
            'Solar follows sun and cloud, wind follows wind speed, run-of-river follows river flow. ' +
              'Batteries store surplus; biogas is dispatchable but burns fuel that costs money.',
            'Deficits discharge storage, then dispatch biogas, then import from the expensive grid; ' +
              'beyond that buildings go dark, happiness drops and growth stops.',
            'Winter (short days, cold) adds an electric heating load; insulation halves it.',
            'Home EV charging peaks in the evening; charging hubs shift it to midday.',
            'Roads across the river are bridges (pricier); lines across water are crossings (pricier).',
            'Bus stops marked on roads plus a bus depot put electric buses on the roads; a commuter ' +
              `with a served stop within ${BALANCE.transit.stopRadius} tiles of home and of work ` +
              'leaves the car at home.',
            'Track is a drag path like power lines; stations need a road too; the rail yard must ' +
              'stand on a powered island.',
          ],
          costs: {
            roadPerTile: costs.roadPerTile,
            bridgePerTile: costs.bridgePerTile,
            powerLinePerTile: costs.powerLinePerTile,
            powerLineWaterPerTile: costs.powerLineWaterPerTile,
            zonePerTile: costs.zonePerTile,
            insulation: costs.insulation,
            busStop: costs.busStop,
            railPerTile: costs.railPerTile,
            railBridgePerTile: costs.railBridgePerTile,
            bikeLanePerTile: costs.bikeLanePerTile,
            pedestrianPerTile: costs.pedestrianPerTile,
          },
          upkeepPerTick: {
            roadPerTile: BALANCE.upkeepPerTick.roadPerTile,
            powerLinePerTile: BALANCE.upkeepPerTick.powerLinePerTile,
            biogasFuelCostPerEnergyUnit: BALANCE.upkeepPerTick.biogasFuelCostPerEnergyUnit,
            busStop: BALANCE.upkeepPerTick.busStop,
            railPerTile: BALANCE.upkeepPerTick.railPerTile,
            bikeLanePerTile: BALANCE.upkeepPerTick.bikeLanePerTile,
            pedestrianPerTile: BALANCE.upkeepPerTick.pedestrianPerTile,
          },
          plants: (Object.keys(PLANT_NAMES) as PlantName[]).map((name) => {
            const type = PLANT_NAMES[name];
            return {
              name,
              label: englishText(PLANT_TOOL_KEY[name]),
              description: englishText(
                `${PLANT_TOOL_KEY[name]}.desc` as TranslationKey,
                PLANT_DESC_VARS[name],
              ),
              cost: costs.plant[type],
              upkeepPerTick: BALANCE.upkeepPerTick.plant[type],
              placement: PLANT_PLACEMENT[name],
              grantShare: BALANCE.finance.grant.shareByPlant[type] ?? 0,
              ...plantFigures(type),
            };
          }),
          tax: {
            maxRate: BALANCE.tax.maxRate,
            happinessNeutralRate: BALANCE.tax.happinessNeutralRate,
          },
          finance: financeCatalog(),
          speeds: [...SPEEDS],
        };
      },
    },
    {
      name: 'get_energy_report',
      description:
        'Full energy statistics for the current tick: generation per source, consumption per ' +
        'category, storage, curtailment, deficit, grid import/export, flexible-load figures ' +
        '(flexDeferred, flexRecovered, flexBacklog), the business load shed under the demand-response contract (shed), the unshifted curve, ' +
        'the sampled history of the last in-game day (oldest first), and per-island figures ' +
        '(islands: number, key, tiles, buildings, substations, generation, consumption, stored, ' +
        'capacity, deficit, curtailment, gridImport, gridExport, importCost, maxSurvivableLoss ' +
        '(largest sudden plant loss the island rides through), largestUnit, reserveStatus (ok | ' +
        'shedding | blackout: the worst outcome of any single trip, a plant or the import link), outage (kind, ' +
        'shedShare, ticksLeft, or null)) — see get_game_overview for the city-wide island count.',
      inputSchema: { type: 'object', properties: {} },
      annotations: { readOnlyHint: true },
      async execute() {
        const s = requireStats(ctx);
        return {
          tick: s.tick,
          hour: round(s.timeOfDay * 24, 1),
          ...s.energy,
          islands: s.islands.map((i) => ({
            ...i,
            generation: round(i.generation),
            consumption: round(i.consumption),
            stored: Math.round(i.stored),
            capacity: Math.round(i.capacity),
            deficit: round(i.deficit),
            curtailment: round(i.curtailment),
            gridImport: round(i.gridImport),
            gridExport: round(i.gridExport),
            importCost: round(i.importCost),
            maxSurvivableLoss: round(i.maxSurvivableLoss),
            largestUnit: round(i.largestUnit),
          })),
          history: s.energy.history.map((point) => ({
            generation: round(point.generation),
            consumption: round(point.consumption),
            stateOfCharge: round(point.stateOfCharge, 2),
            unshifted: round(point.unshifted),
          })),
        };
      },
    },
    {
      name: 'get_map',
      description:
        'ASCII map of the grid (or a window of it), one character per tile, rows from north to ' +
        'south. Choose a layer: overview (default), terrain, supply, density, power or transit. The ' +
        'result includes the legend. Row i of "rows" is y = origin.y + i; character j is x = origin.x + j.',
      inputSchema: {
        type: 'object',
        properties: {
          layer: { type: 'string', enum: [...MAP_LAYERS], description: 'Which layer to render.' },
          origin: { ...POINT_SCHEMA, description: 'Top-left tile of the window (default 0,0).' },
          width: { type: 'integer', description: 'Window width in tiles (default: whole grid).' },
          height: { type: 'integer', description: 'Window height in tiles (default: whole grid).' },
        },
      },
      annotations: { readOnlyHint: true },
      async execute(input) {
        const layer = readEnum(input, 'layer', MAP_LAYERS, 'overview');
        const origin = 'origin' in input ? readPoint(input, 'origin', tiles) : { x: 0, y: 0 };
        const width = Math.min(readInt(input, 'width', size - origin.x), size - origin.x);
        const height = Math.min(readInt(input, 'height', size - origin.y), size - origin.y);
        if (width <= 0 || height <= 0)
          throw new ToolInputError('width and height must be positive');
        const rows: string[] = [];
        for (let y = origin.y; y < origin.y + height; y++) {
          let row = '';
          for (let x = origin.x; x < origin.x + width; x++) {
            row += layerGlyph(tiles, tileIndex(x, y, size), layer);
          }
          rows.push(row);
        }
        return { layer, origin, width, height, legend: LAYER_LEGEND[layer], rows };
      },
    },
    {
      name: 'inspect_tile',
      description:
        'Everything about one tile: terrain, road, power line, zone, building density, plant, ' +
        'supply status, bus stop and coverage, damage (0 = intact), plus live figures (upkeep, ' +
        'tax, consumption, generation, storage, residents, jobs, demand) and the reasons the ' +
        'tile is not growing. On a geothermal hotspot or a geothermal plant, a "hotspot" field ' +
        "reports the field's quality, reservoir heat (0..1) and how many of its wells its " +
        "capacity sustains — heat and every well's output fall once wells drilled exceed that " +
        'capacity. On a heat plant a "heatPlant" field reports its road reach, buildings ' +
        'served, COP and whether it is active; a building reports "heated" (true when the ' +
        'district network heats it). On a supply plant, "supply" is not_connected when the ' +
        'plant is isolated (no power line attached and no building within the supply radius, ' +
        'neither at the plant nor at any plant of its park — supply plants standing within ' +
        "each other's supply radius form one park; its output still counts — see find_tiles " +
        'isolated_plant) and connected means a power line is attached to it or to a plant of ' +
        'its park. See get_disasters for the events causing any damage.',
      inputSchema: {
        type: 'object',
        properties: { x: { type: 'integer' }, y: { type: 'integer' } },
        required: ['x', 'y'],
      },
      annotations: { readOnlyHint: true },
      async execute(input) {
        const { x, y } = readPoint({ p: input }, 'p', tiles);
        const index = tileIndex(x, y, size);
        const previous = ctx.getStats()?.inspected?.index ?? null;
        await ctx.sendCommand({ type: 'inspectTile', tile: index });
        const info = ctx.getStats()?.inspected;
        // Hand the inspector back to whatever the player had selected.
        if (previous !== index) void ctx.sendCommand({ type: 'inspectTile', tile: previous });
        if (!info || info.index !== index) {
          return {
            ok: false,
            error: 'noInspection',
            message: 'Tile details are not available yet',
          };
        }
        return { ok: true, ...describeTile(ctx, index), ...liveFigures(info) };
      },
    },
    {
      name: 'find_tiles',
      description:
        'Coordinates of tiles matching a kind: empty_land, river, lake_shore (land next to the ' +
        'lake, for pumped storage), coastal_sea (empty sea tile touching land, for tidal plants), ' +
        'geothermal_hotspot (empty land tile carrying a hotspot, for geothermal plants), ' +
        'road, power_line, plant, zoned_empty, building, not_connected_building, ' +
        'undersupplied_building, factory (an industrial building), isolated_plant (a supply plant whose park — ' +
        "supply plants within each other's supply radius — has no power line attached and no building " +
        'in any of its rings; its output still counts, nobody nearby uses it), ' +
        'bus_stop, damaged (out of service from a storm, fire or flood; ' +
        "see get_disasters), substation, island_without_substation (one tile — the island's key " +
        'tile — per grid island that has no substation and so cannot import or export), ' +
        'rail_track, rail_station_due (a station not currently served), ' +
        'rail_yard_without_grid (a rail yard on an island with no power, so it cannot field trains). ' +
        'Optionally nearest to a point first.',
      inputSchema: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: [...FIND_KINDS] },
          near: { ...POINT_SCHEMA, description: 'Sort by distance to this tile.' },
          limit: { type: 'integer', description: 'Max results (default 50).' },
        },
        required: ['kind'],
      },
      annotations: { readOnlyHint: true },
      async execute(input) {
        const kind = readEnum(input, 'kind', FIND_KINDS);
        const near = 'near' in input ? readPoint(input, 'near', tiles) : null;
        const limit = Math.max(1, readInt(input, 'limit', 50));
        const stats = requireStats(ctx);
        const keysWithoutSubstation = new Set(
          stats.islands.filter((i) => i.substations === 0).map((i) => i.key),
        );
        const matches: number[] = [];
        for (let i = 0; i < size * size; i++) {
          if (matchesKind(tiles, i, kind, keysWithoutSubstation)) matches.push(i);
        }
        if (near) {
          const dist = (i: number): number =>
            Math.max(Math.abs(tileX(i, size) - near.x), Math.abs(tileY(i, size) - near.y));
          matches.sort((a, b) => dist(a) - dist(b));
        }
        return {
          kind,
          total: matches.length,
          tiles: matches.slice(0, limit).map((i) => ({ x: tileX(i, size), y: tileY(i, size) })),
        };
      },
    },
    {
      name: 'get_lifetime_stats',
      description:
        'One sample per in-game day since the city was founded: population, jobs, happiness, ' +
        'average generation and consumption per tick, money (left out in a sandbox city), ' +
        'mean temperature, heating load, and per day the renewable output (incl. fuel cells), biogas ' +
        'output, grid import, grid export, curtailment (averages per tick) and the deficit ticks.',
      inputSchema: { type: 'object', properties: {} },
      annotations: { readOnlyHint: true },
      async execute() {
        const { samples } = await ctx.requestLifetime();
        // The treasury is pinned in sandbox, so per-day money carries no signal.
        const sandbox = ctx.getStats()?.sandbox === true;
        return {
          days: samples.length,
          samples: samples.map(({ money, ...sample }) => ({
            ...sample,
            happiness: round(sample.happiness, 2),
            avgGeneration: round(sample.avgGeneration),
            avgConsumption: round(sample.avgConsumption),
            ...(sandbox ? {} : { money: Math.round(money) }),
            ...(sample.temperature !== undefined ? { temperature: round(sample.temperature) } : {}),
            ...(sample.heating !== undefined ? { heating: round(sample.heating) } : {}),
            ...(sample.renewable !== undefined ? { renewable: round(sample.renewable) } : {}),
            ...(sample.biogas !== undefined ? { biogas: round(sample.biogas) } : {}),
            ...(sample.gridImport !== undefined ? { gridImport: round(sample.gridImport) } : {}),
            ...(sample.gridExport !== undefined ? { gridExport: round(sample.gridExport) } : {}),
            ...(sample.curtailment !== undefined ? { curtailment: round(sample.curtailment) } : {}),
            ...(sample.deficitTicks !== undefined ? { deficitTicks: sample.deficitTicks } : {}),
          })),
        };
      },
    },
    {
      name: 'get_annual_report',
      description:
        'The lifetime statistics folded into in-game years (daysPerYear days each, year 1 starts at ' +
        'founding): residents and jobs at year end, mean happiness, generation and consumption sums, ' +
        'renewable share (renewable / (renewable + biogas + import)), grid import/export, curtailment, deficit ticks, ' +
        'treasury at year end and its change (both left out in a sandbox city). The last row is the ' +
        'running year when complete is false. Energy figures are absent for years recorded before they were tracked.',
      inputSchema: { type: 'object', properties: {} },
      annotations: { readOnlyHint: true },
      async execute() {
        const { samples, seasonOriginDay } = await ctx.requestLifetime();
        const sandbox = ctx.getStats()?.sandbox === true;
        const years = annualReport(samples, seasonOriginDay, daysPerYear(), TICKS_PER_DAY).map(
          ({ moneyEnd, moneyDelta, ...row }) => ({
            ...row,
            happiness: round(row.happiness, 2),
            generation: round(row.generation),
            consumption: round(row.consumption),
            ...(row.renewableShare !== undefined
              ? { renewableShare: round(row.renewableShare, 3) }
              : {}),
            ...(row.gridImport !== undefined ? { gridImport: round(row.gridImport) } : {}),
            ...(row.gridExport !== undefined ? { gridExport: round(row.gridExport) } : {}),
            ...(row.curtailment !== undefined ? { curtailment: round(row.curtailment) } : {}),
            ...(sandbox
              ? {}
              : { moneyEnd: Math.round(moneyEnd), moneyDelta: Math.round(moneyDelta) }),
          }),
        );
        return { daysPerYear: daysPerYear(), years };
      },
    },
    {
      name: 'get_disasters',
      description:
        "Disasters: this city's intensity setting, the warnings currently counting down " +
        '(storms and floods announce themselves hours ahead, fires never do), the events ' +
        'striking right now with the tiles they cover, how many tiles are damaged, and what ' +
        'repairs cost per tick. A damaged tile is out of service until it is repaired: plants ' +
        'stop generating, power lines stop conducting, buildings go dark. Use a warning to ' +
        'prepare — fill storage, charge the hydrogen tanks, or buy over the link.',
      inputSchema: { type: 'object', properties: {} },
      annotations: { readOnlyHint: true },
      async execute() {
        const s = requireStats(ctx);
        const d = s.disasters;
        const describe = (event: DisasterInfo) => ({
          id: event.id,
          kind: DISASTER_NAME[event.kind],
          severity: round(event.severity, 2),
          origin: { x: tileX(event.origin, size), y: tileY(event.origin, size) },
          tiles: event.tiles.length,
        });
        return {
          intensity: d.scale,
          ticksPerDay: TICKS_PER_DAY,
          warnings: d.pending.map((event) => ({ ...describe(event), ticksAway: event.ticks })),
          active: d.active.map((event) => ({ ...describe(event), ticksLeft: event.ticks })),
          damagedTiles: d.damagedTiles,
          repairPerTick: round(d.repairPerTick, 3),
        };
      },
    },
    {
      name: 'get_frequency_events',
      description:
        'Grid frequency: whether this city has it, and the last sudden losses of generation ' +
        '(trips) — when, which district, the cause (random: a plant or the import link ' +
        'tripping; storm: a high-wind cut-out of the wind fleet during a storm, or a plant lost in ' +
        'one; disconnect: a generating plant taken off the grid by bulldozing, damage or a ' +
        'cut line), the power lost, the lowest frequency reached (Hz) and the consequence: ' +
        'held, load shedding (a share of buildings dark for a while) or a blackout. Gradual ' +
        'changes such as clouds or sunset never trip. Islands ride through a trip with ' +
        'inertia (biogas, hydro, pumped storage, geothermal, tidal), batteries, demand ' +
        "response or a substation. includeTrace adds the last event's frequency curve.",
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

    // ----------------------------------------------------------------- write
    {
      name: 'build_road',
      description:
        'Build a road along an L-shaped path from one tile to another (horizontal leg first), ' +
        'or on an explicit tile list. Existing roads on the path are kept and not charged. River ' +
        'tiles become bridges. Rejected as a whole when funds are short.',
      inputSchema: PATH_SCHEMA,
      async execute(input) {
        const path = readPathTiles(input, tiles);
        const before = requireStats(ctx).money;
        const outcome = await ctx.sendCommand({ type: 'buildRoad', tiles: path });
        return outcomeResult(outcome, { tiles: path.length, ...spent(ctx, before) });
      },
    },
    {
      name: 'build_power_line',
      description:
        'Build a power line along an L-shaped path (or explicit tiles). Lines may run over empty ' +
        'land, roads and water but not over buildings or plants; the whole path is rejected if ' +
        'any tile is blocked. Lines must touch a supply plant (or a line that does) to carry power.',
      inputSchema: PATH_SCHEMA,
      async execute(input) {
        const path = readPathTiles(input, tiles);
        const before = requireStats(ctx).money;
        const outcome = await ctx.sendCommand({ type: 'buildPowerLine', tiles: path });
        return outcomeResult(outcome, { tiles: path.length, ...spent(ctx, before) });
      },
    },
    {
      name: 'build_bus_stop',
      description:
        'Mark bus stops along an L-shaped path (or explicit tiles). Only road tiles take a stop; ' +
        'tiles that already have one are kept and not charged. A path with no road tile at all ' +
        'is rejected (needsRoadTile). Stops need a bus depot in route reach to be served.',
      inputSchema: PATH_SCHEMA,
      async execute(input) {
        const path = readPathTiles(input, tiles);
        const before = requireStats(ctx).money;
        const outcome = await ctx.sendCommand({ type: 'buildBusStop', tiles: path });
        return outcomeResult(outcome, { tiles: path.length, ...spent(ctx, before) });
      },
    },
    {
      name: 'build_overpass',
      description:
        'Upgrade the level crossing at x, y to a road overpass: the road crosses the track on a ' +
        'bridge, the barriers go and traffic never waits there. Needs a straight track, a straight ' +
        'road across it and plain straight road tiles (no track, no overpass, not river) on either ' +
        'side along the road for the ramps: two per side where both sides have room, else one. ' +
        'Rejected with needsLevelCrossing, needsStraightCrossing or needsRampRoom (not even one ' +
        'tile per side); ramps shrink to one tile or the overpass goes when a ramp road changes.',
      inputSchema: POINT_SCHEMA,
      async execute(input) {
        const { x, y } = readPoint({ p: input }, 'p', tiles);
        const before = requireStats(ctx).money;
        const outcome = await ctx.sendCommand({
          type: 'buildOverpass',
          tiles: [tileIndex(x, y, size)],
        });
        return outcomeResult(outcome, { x, y, ...spent(ctx, before) });
      },
    },
    {
      name: 'build_lanes',
      description:
        'Put a bike lane (kind "bike") or a pedestrian street (kind "pedestrian") on existing road ' +
        'tiles along an L-shaped path (or explicit tiles); kind "none" removes lanes for free. ' +
        'Tiles that are not roads or already carry the kind are skipped; a path with nothing to ' +
        'build is rejected (needsExistingRoad). A pedestrian street is closed to cars, vans and ' +
        'buses, which route around it, and is refused on a bus stop, a river bridge, a level ' +
        'crossing or an overpass ramp (pedestrianBlocked). Commuters within ' +
        `${BALANCE.cycling.walkTiles} road tiles of work walk; a lane route of at most ` +
        `${BALANCE.cycling.bikeTiles} tiles between home and work makes them cycle. Either way the ` +
        'car stays home and draws no evening charging load.',
      inputSchema: {
        type: 'object',
        properties: {
          ...PATH_SCHEMA.properties!,
          kind: { type: 'string', enum: ['bike', 'pedestrian', 'none'] },
        },
        required: ['kind'],
      },
      async execute(input) {
        const kindName = readEnum(input, 'kind', ['bike', 'pedestrian', 'none'] as const);
        const kind = LANE_BY_NAME[kindName];
        const path = readPathTiles(input, tiles);
        const before = requireStats(ctx).money;
        const outcome = await ctx.sendCommand({ type: 'buildLanes', tiles: path, kind });
        return outcomeResult(outcome, {
          tiles: path.length,
          kind: kindName,
          ...spent(ctx, before),
        });
      },
    },
    {
      name: 'build_rail',
      description:
        'Lay railway track along an L-shaped path (or explicit tiles). Track shares tiles with roads ' +
        '(level crossings) and power lines, bridges the river at a higher price, and is refused on ' +
        'buildings, plants, lakes, the sea and steep tiles. Tiles that already carry track are kept ' +
        'and not charged. Stations, freight terminals and the rail yard are placed with place_plant ' +
        'beside the track; one yard per connected track network fields its trains.',
      inputSchema: PATH_SCHEMA,
      async execute(input) {
        const path = readPathTiles(input, tiles);
        const before = requireStats(ctx).money;
        const outcome = await ctx.sendCommand({ type: 'buildRail', tiles: path });
        return outcomeResult(outcome, { tiles: path.length, ...spent(ctx, before) });
      },
    },
    {
      name: 'paint_zone',
      description:
        'Zone every empty land tile in a rectangle as residential, commercial, retail or industrial. ' +
        'Buildings only grow on zoned tiles that touch a road and are supplied with energy.',
      inputSchema: {
        ...RECT_SCHEMA,
        properties: {
          ...(RECT_SCHEMA.properties as Record<string, unknown>),
          zone: { type: 'string', enum: Object.keys(ZONE_NAMES) },
        },
        required: ['zone', 'from'],
      },
      async execute(input) {
        const zone = readEnum(input, 'zone', Object.keys(ZONE_NAMES) as ZoneName[]);
        const rect = readRectTiles(input, tiles);
        const before = requireStats(ctx).money;
        const outcome = await ctx.sendCommand({
          type: 'paintZone',
          tiles: rect,
          zone: ZONE_NAMES[zone],
        });
        return outcomeResult(outcome, { tiles: rect.length, ...spent(ctx, before) });
      },
    },
    {
      name: 'place_plant',
      description:
        'Place a plant on one tile: solar, wind, battery, biogas, charging_hub, park, ' +
        'run_of_river (river tile), pumped_storage (land tile next to the lake), hydrogen, ' +
        'tidal (coastal sea tile), geothermal (hotspot tile), logistics_depot, bus_depot, ' +
        'heat_plant, heat_store, substation, ' +
        `train_station (needs a track and a road; covers roads within ${BALANCE.rail.stationRadius} tiles), ` +
        `freight_terminal (needs a track; factories/depots within ${BALANCE.rail.freightRadius} tiles), ` +
        'rail_yard (needs a track; accepted anywhere beside one, but fields trains only while its tile ' +
        'is energised — find_tiles rail_yard_without_grid spots a dark yard). ' +
        'See get_build_catalog for costs and roles. Renewables and storage get a share of their ' +
        "price from the yearly grant pot (grantShare): 'spent' is the net price, 'grant' what the " +
        'pot paid.',
      inputSchema: {
        type: 'object',
        properties: {
          plant: { type: 'string', enum: Object.keys(PLANT_NAMES) },
          x: { type: 'integer' },
          y: { type: 'integer' },
        },
        required: ['plant', 'x', 'y'],
      },
      async execute(input) {
        const plant = readEnum(input, 'plant', Object.keys(PLANT_NAMES) as PlantName[]);
        const { x, y } = readPoint({ p: input }, 'p', tiles);
        const stats = requireStats(ctx);
        const before = stats.money;
        const grantBefore = stats.finance.grantRemaining;
        const outcome = await ctx.sendCommand({
          type: 'placePlant',
          tile: tileIndex(x, y, size),
          plant: PLANT_NAMES[plant],
        });
        const grantAfter = ctx.getStats()?.finance.grantRemaining ?? grantBefore;
        return outcomeResult(outcome, {
          plant,
          x,
          y,
          ...spent(ctx, before),
          // A new in-game year refills the pot between the two reads; the
          // grant paid is never negative.
          grant: Math.max(0, Math.round(grantBefore - grantAfter)),
        });
      },
    },
    {
      name: 'bulldoze',
      description:
        'Clear every tile in a rectangle: removes roads, power lines, zones, buildings and plants ' +
        '(no refund). Use undo to revert the last build action instead.',
      inputSchema: RECT_SCHEMA,
      async execute(input) {
        const rect = readRectTiles(input, tiles);
        const outcome = await ctx.sendCommand({ type: 'bulldoze', tiles: rect });
        return outcomeResult(outcome, { tiles: rect.length });
      },
    },
    {
      name: 'undo',
      description:
        'Undo the most recent build action (road, line, zone, plant or bulldoze) and refund it.',
      inputSchema: { type: 'object', properties: {} },
      async execute() {
        const before = requireStats(ctx).money;
        const outcome = await ctx.sendCommand({ type: 'undo' });
        const after = ctx.getStats();
        // The treasury is pinned in sandbox, so a refund would read 0.
        if (after?.sandbox) return outcomeResult(outcome, { sandbox: true });
        return outcomeResult(outcome, {
          refunded: Math.round((after?.money ?? before) - before),
        });
      },
    },
    {
      name: 'set_speed',
      description:
        'Set the simulation speed: 0 pauses, 1 is normal (4 ticks/s), 3 is fast, 6 is very fast.',
      inputSchema: {
        type: 'object',
        properties: { speed: { type: 'integer', enum: [...SPEEDS] } },
        required: ['speed'],
      },
      async execute(input) {
        const speed = readInt(input, 'speed');
        if (!SPEEDS.includes(speed as Speed)) {
          throw new ToolInputError('"speed" must be one of 0, 1, 3, 6');
        }
        const outcome = await ctx.sendCommand({ type: 'setSpeed', speed: speed as Speed });
        return outcomeResult(outcome, { speed });
      },
    },
    {
      name: 'set_tax_rate',
      description: `Set the tax rate, 0 to ${BALANCE.tax.maxRate}. Above ${BALANCE.tax.happinessNeutralRate} happiness starts to suffer.`,
      inputSchema: {
        type: 'object',
        properties: { rate: { type: 'number', minimum: 0, maximum: BALANCE.tax.maxRate } },
        required: ['rate'],
      },
      async execute(input) {
        const rate = input.rate;
        if (typeof rate !== 'number' || !Number.isFinite(rate)) {
          throw new ToolInputError('"rate" must be a number');
        }
        const outcome = await ctx.sendCommand({ type: 'setTaxRate', rate });
        return outcomeResult(outcome, { taxRate: ctx.getStats()?.taxRate ?? rate });
      },
    },
    {
      name: 'set_smart_meter_rollout',
      description: `Start or pause the smart-meter rollout. Crews install ${BALANCE.smartMeters.installsPerDay} meters per in-game day at ${BALANCE.smartMeters.costPerMeter} each; coverage (metered buildings / buildings) scales smart EV charging and the flexible-load pool that shifts household and heating load into renewable surplus. See smartMeters in get_game_overview.`,
      inputSchema: {
        type: 'object',
        properties: { active: { type: 'boolean' } },
        required: ['active'],
      },
      async execute(input) {
        if (typeof input.active !== 'boolean') throw new ToolInputError('"active" must be boolean');
        const outcome = await ctx.sendCommand({
          type: 'setSmartMeterRollout',
          active: input.active,
        });
        return outcomeResult(outcome, { smartMeters: { active: input.active } });
      },
    },
    {
      name: 'set_demand_response',
      description: `Sign or end the demand-response contract with the commercial, retail and industrial buildings. Under contract, up to ${Math.round(BALANCE.demandResponse.shedShare * 100)} % of the business base load and ${Math.round(BALANCE.demandResponse.industrialShedShare * 100)} % of the industrial base load is shed automatically in a deficit — after storage and biogas, before import — whenever a call is cheaper than importing at the spot price or the import link cannot carry the shortfall, for at most ${BALANCE.demandResponse.maxCallHoursPerDay} h a day. Costs ${BALANCE.demandResponse.retainerPerBuildingPerDay} per business and day plus ${BALANCE.demandResponse.activationPricePerEnergyUnit} per energy unit shed. See demandResponse in get_game_overview.`,
      inputSchema: {
        type: 'object',
        properties: { active: { type: 'boolean' } },
        required: ['active'],
      },
      async execute(input) {
        if (typeof input.active !== 'boolean') throw new ToolInputError('"active" must be boolean');
        const outcome = await ctx.sendCommand({ type: 'setDemandResponse', active: input.active });
        return outcomeResult(outcome, { demandResponse: { active: input.active } });
      },
    },
    {
      name: 'plant_forest',
      description: `Plant woods on a rectangle of empty land (${BALANCE.forest.plantCost} per tile). Saplings grow over a few days, raise happiness nearby, and slow the wind for turbines standing in them.`,
      inputSchema: { ...RECT_SCHEMA, required: ['from'] },
      async execute(input) {
        const rect = readRectTiles(input, tiles);
        const before = requireStats(ctx).money;
        const outcome = await ctx.sendCommand({ type: 'plantForest', tiles: rect });
        return outcomeResult(outcome, { tiles: rect.length, ...spent(ctx, before) });
      },
    },
    {
      name: 'set_market_trading',
      description:
        'Enable or disable spot-market trading: storage sells the top slice of a nearly full pool at scarcity prices while a surplus refills it, and buys cheap regional surplus.',
      inputSchema: {
        type: 'object',
        properties: { enabled: { type: 'boolean' } },
        required: ['enabled'],
      },
      async execute(input) {
        const enabled = readBoolean(input, 'enabled');
        const outcome = await ctx.sendCommand({ type: 'setMarketTrading', enabled });
        return outcomeResult(outcome, { marketTrading: enabled });
      },
    },
    {
      name: 'buy_insulation',
      description: `Buy the one-off building insulation upgrade (${BALANCE.costs.insulation} money) that halves the heating load.`,
      inputSchema: { type: 'object', properties: {} },
      async execute() {
        const before = requireStats(ctx).money;
        const outcome = await ctx.sendCommand({ type: 'buyInsulation' });
        return outcomeResult(outcome, spent(ctx, before));
      },
    },
    {
      name: 'set_policy',
      description:
        'Switch a city ordinance on or off: rooftopPvMandate (new buildings get rooftop PV, ' +
        'subsidy per building), nightTariff (plain cars charge at home only at night, bigger ' +
        'flex pool), speedLimit (slower cars, less charging energy, more congestion), ' +
        'smartMeterMandate (rollout twice as fast, city pays half). Each costs money per day ' +
        'and moves happiness; see get_build_catalog.policies.',
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string', enum: [...POLICY_IDS] },
          active: { type: 'boolean' },
        },
        required: ['id', 'active'],
      },
      annotations: { consequentialHint: true },
      async execute(input) {
        const id = readEnum(input, 'id', POLICY_IDS);
        const active = readBoolean(input, 'active');
        const outcome = await ctx.sendCommand({ type: 'setPolicy', id, active });
        return outcomeResult(outcome);
      },
    },
    {
      name: 'take_credit',
      description:
        `Borrow money; it lands at once and the yearly rate is fixed from then on. loan: ` +
        `${BALANCE.finance.credit.loan.amounts.join(' / ')}, ${BALANCE.finance.credit.loan.termDays} days, ` +
        `base rate ${BALANCE.finance.credit.loan.ratePerYear} a year, amortising (equal principal ` +
        `share per tick), repayable early without fee. bond: ` +
        `${BALANCE.finance.credit.bond.amounts.join(' / ')}, ${BALANCE.finance.credit.bond.termDays} days, ` +
        `base rate ${BALANCE.finance.credit.bond.ratePerYear} a year, interest only, the full ` +
        'principal due at maturity, not repayable early. The credit rating (A–D) adds a spread to ' +
        'the base rate; D gets no credit. More debt relative to income and days ending in the red ' +
        `lower the rating; at most ${BALANCE.finance.credit.maxCredits} credits, total debt capped ` +
        `at ${BALANCE.finance.credit.debtCapDays} days of average daily operating income over the last ` +
        `${BALANCE.finance.rating.windowDays} days (days not yet played count as 0, floor ` +
        `${BALANCE.finance.credit.minIncomeBase} a day), so a new city gets loans and a bond needs a ` +
        'track record. Debt service is never skipped — ' +
        `a negative treasury pays ${BALANCE.finance.overdraftRatePerYear} a year overdraft interest. ` +
        "See finance.offers in get_game_overview for today's rates and availability. " +
        'In a sandbox city every credit is refused with `sandbox`.',
      inputSchema: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: [...CREDIT_KINDS] },
          amount: { type: 'integer', description: 'One of the amounts on offer for the kind.' },
        },
        required: ['kind', 'amount'],
      },
      annotations: { consequentialHint: true },
      async execute(input) {
        const kind = readEnum(input, 'kind', CREDIT_KINDS);
        const amount = readInt(input, 'amount');
        const before = requireStats(ctx).finance.credits.map((c) => c.id);
        const outcome = await ctx.sendCommand({ type: 'takeCredit', kind, amount });
        const finance = ctx.getStats()?.finance;
        const credit = finance?.credits.find((c) => !before.includes(c.id));
        return outcomeResult(outcome, {
          kind,
          amount,
          ...(credit
            ? {
                credit: {
                  id: credit.id,
                  ratePerYear: credit.ratePerYear,
                  termDays: BALANCE.finance.credit[kind].termDays,
                },
              }
            : {}),
          money: Math.round(ctx.getStats()?.money ?? 0),
          debt: Math.round(finance?.debt ?? 0),
          rating: finance?.rating,
        });
      },
    },
    {
      name: 'repay_credit',
      description:
        'Pay off an open loan early, without fee, from the treasury (needs money for the full ' +
        'outstanding principal). Bonds cannot be repaid early. Ids are in finance.credits of ' +
        'get_game_overview. Less debt helps the credit rating.',
      inputSchema: {
        type: 'object',
        properties: { id: { type: 'integer' } },
        required: ['id'],
      },
      annotations: { consequentialHint: true },
      async execute(input) {
        const id = readInt(input, 'id');
        const before = requireStats(ctx).money;
        const outcome = await ctx.sendCommand({ type: 'repayCredit', id });
        const stats = ctx.getStats();
        return outcomeResult(outcome, {
          id,
          repaid: Math.round(before - (stats?.money ?? before)),
          money: Math.round(stats?.money ?? before),
          debt: Math.round(stats?.finance.debt ?? 0),
        });
      },
    },
    {
      name: 'set_grid_fee',
      description:
        `Set the grid fee billed to buildings per energy unit they consume, 0 to ` +
        `${BALANCE.finance.gridFee.maxRate} (snapped to steps of ${BALANCE.finance.gridFee.step}). ` +
        `Smart-metered buildings pay ${Math.round(BALANCE.finance.gridFee.smartMeterDiscount * 100)} % ` +
        `less. Any fee costs happiness (${BALANCE.finance.gridFee.happinessWeight} per unit of fee); ` +
        'the income shows as gridFees in the budget and counts towards the credit rating.',
      inputSchema: {
        type: 'object',
        properties: {
          rate: { type: 'number', minimum: 0, maximum: BALANCE.finance.gridFee.maxRate },
        },
        required: ['rate'],
      },
      annotations: { consequentialHint: true },
      async execute(input) {
        const rate = input.rate;
        if (typeof rate !== 'number' || !Number.isFinite(rate)) {
          throw new ToolInputError('"rate" must be a number');
        }
        const outcome = await ctx.sendCommand({ type: 'setGridFee', rate });
        return outcomeResult(outcome, { gridFee: ctx.getStats()?.finance.gridFee ?? rate });
      },
    },
    {
      name: 'advance_time',
      description:
        `Run the simulation for a number of ticks or days (max ${MAX_ADVANCE_DAYS} days, ` +
        `${TICKS_PER_DAY} ticks per day) and return when done. Runs at very fast speed (6x) if the game ` +
        'is paused and restores the previous speed afterwards. Returns the resulting overview summary ' +
        '(in a sandbox city sandbox: true instead of money).',
      inputSchema: {
        type: 'object',
        properties: {
          ticks: { type: 'integer', minimum: 1 },
          days: {
            type: 'number',
            minimum: 0,
            description: 'Alternative to ticks (fractions allowed).',
          },
        },
      },
      async execute(input, options) {
        const days = typeof input.days === 'number' ? input.days : 0;
        const ticks =
          (typeof input.ticks === 'number' ? Math.floor(input.ticks) : 0) +
          Math.round(days * TICKS_PER_DAY);
        if (!Number.isFinite(ticks) || ticks <= 0) {
          throw new ToolInputError('Give "ticks" (>= 1) or "days" (> 0)');
        }
        if (ticks > MAX_ADVANCE_DAYS * TICKS_PER_DAY) {
          throw new ToolInputError(
            `At most ${MAX_ADVANCE_DAYS} days (${MAX_ADVANCE_DAYS * TICKS_PER_DAY} ticks) per call`,
          );
        }
        const start = requireStats(ctx);
        const previousSpeed = start.speed;
        if (previousSpeed === 0) await ctx.sendCommand({ type: 'setSpeed', speed: 6 });
        try {
          const end = await ctx.waitForTick(start.tick + ticks, options?.signal);
          return {
            ok: true,
            ticksAdvanced: end.tick - start.tick,
            day: end.day,
            hour: round(end.timeOfDay * 24, 1),
            // The treasury is pinned in sandbox; a huge number would only mislead.
            ...(end.sandbox ? { sandbox: true } : { money: Math.round(end.money) }),
            population: end.population,
            jobs: end.jobs,
            happiness: round(end.happiness, 2),
            deficit: round(end.energy.deficit),
            goalsAchieved: end.goals.filter((g) => g.achieved).map((g) => g.id),
          };
        } finally {
          if (previousSpeed === 0) await ctx.sendCommand({ type: 'setSpeed', speed: 0 });
        }
      },
    },
    {
      name: 'save_game',
      description: 'Save the city to the autosave slot now (the game also autosaves periodically).',
      inputSchema: { type: 'object', properties: {} },
      async execute() {
        const outcome = await ctx.sendCommand({ type: 'requestSave' });
        return outcomeResult(outcome);
      },
    },
    {
      name: 'list_saves',
      description:
        'List the named saves (the saves page), newest first: id, name, savedAt (ms since ' +
        'epoch), in-game day, population, money, map size and compatible (false = from another ' +
        'game version; can only be deleted). The autosave is not listed.',
      inputSchema: { type: 'object', properties: {} },
      annotations: { readOnlyHint: true },
      async execute() {
        return { saves: await ctx.saves.list() };
      },
    },
    {
      name: 'save_to_slot',
      description:
        'Save the running city as a named save. Without "id" a new save is created (name ' +
        'defaults to "Voltopia – day N"); with the "id" of an existing save it is overwritten ' +
        '(keeping its name unless "name" is given). Returns the save summary.',
      inputSchema: {
        type: 'object',
        properties: {
          name: { type: 'string', maxLength: MAX_SAVE_NAME_LENGTH },
          id: { type: 'string', description: 'Existing save to overwrite (see list_saves).' },
        },
      },
      async execute(input) {
        const name = readSaveName(input);
        const id = input.id;
        if (id !== undefined) {
          await requireSave(ctx, id);
          return { ok: true, save: await ctx.saves.saveCurrent(name, id as string) };
        }
        const label = name ?? defaultSaveName(dayOfTick(requireStats(ctx).tick));
        return { ok: true, save: await ctx.saves.saveCurrent(label) };
      },
    },
    {
      name: 'load_save',
      description:
        'Replace the running city with a named save (see list_saves); the current city is NOT ' +
        'saved first — use save_to_slot if it should be kept. The page reloads. Saves from ' +
        'another game version (compatible: false) are rejected.',
      inputSchema: {
        type: 'object',
        properties: { id: { type: 'string' } },
        required: ['id'],
      },
      annotations: { consequentialHint: true },
      async execute(input) {
        const summary = await requireSave(ctx, input.id);
        if (!summary.compatible) {
          return {
            ok: false,
            error: 'incompatibleSave',
            message: `"${summary.name}" is from another game version and can only be deleted`,
          };
        }
        await ctx.saves.load(summary.id);
        return {
          ok: true,
          id: summary.id,
          name: summary.name,
          note: 'The page is reloading with the loaded city.',
        };
      },
    },
    {
      name: 'delete_save',
      description: 'Delete a named save for good (see list_saves for ids).',
      inputSchema: {
        type: 'object',
        properties: { id: { type: 'string' } },
        required: ['id'],
      },
      annotations: { consequentialHint: true },
      async execute(input) {
        const summary = await requireSave(ctx, input.id);
        await ctx.saves.delete(summary.id);
        return { ok: true, id: summary.id, name: summary.name };
      },
    },
    {
      name: 'share_city',
      description:
        'Pack the running city into a link (`…#city=<code>`) that opens it in Voltopia. ' +
        'Returns `url` and `bytes` (link length). The history is not included. Not available ' +
        'during a scenario.',
      inputSchema: { type: 'object', properties: {} },
      annotations: { readOnlyHint: true },
      async execute() {
        if (ctx.getStats()?.scenario) {
          return {
            ok: false,
            error: 'scenarioRunning',
            message: 'A scenario city cannot be shared',
          };
        }
        if (!shareSupported()) {
          return {
            ok: false,
            error: 'unsupported',
            message: 'This browser cannot compress share links',
          };
        }
        return { ok: true, ...(await ctx.saves.share()) };
      },
    },
    {
      name: 'open_shared_city',
      description:
        "Add the city from a share link as a named save ('Shared city – <date>') and return " +
        'its id. Does NOT load it — call load_save to switch.',
      inputSchema: {
        type: 'object',
        properties: {
          url: { type: 'string', description: 'A full share link or just the code after #city=.' },
        },
        required: ['url'],
      },
      async execute(input) {
        if (typeof input.url !== 'string') throw new ToolInputError('"url" must be a string');
        if (!shareSupported()) {
          return {
            ok: false,
            error: 'unsupported',
            message: 'This browser cannot decompress share links',
          };
        }
        const name = 'Shared city – ' + new Date().toISOString().slice(0, 10);
        try {
          const summary = await ctx.saves.importShared(input.url, name);
          return { ok: true, id: summary.id, name: summary.name, save: summary };
        } catch (error) {
          if (!(error instanceof ShareCodeError)) throw error;
          return {
            ok: false,
            error: 'invalidShareLink',
            reason: error.reason,
            message: `Not a valid share link (${error.reason})`,
          };
        }
      },
    },
    {
      name: 'start_new_city',
      description:
        'Abandon the current city and start a new one (the page reloads; the old autosave is ' +
        `replaced). Optional map size (${MAP_SIZES.join(', ')}), difficulty ` +
        `(${DIFFICULTIES.map((d) => d.id).join(', ')}), seed, sandbox and ` +
        'disasters (off, mild, normal, harsh; default normal, off in a sandbox) — the same ' +
        'intensity dial as the new-game dialog; "off" founds a city with no storms, fires or ' +
        'floods. ' +
        'gridFrequency (default true) adds trips, load shedding and blackouts.',
      inputSchema: {
        type: 'object',
        properties: {
          size: { type: 'integer', enum: [...MAP_SIZES] },
          difficulty: { type: 'string', enum: DIFFICULTIES.map((d) => d.id) },
          seed: { type: 'integer', description: 'Fixed world seed; omit for a random map.' },
          disasters: { type: 'string', enum: [...DISASTER_LEVEL_NAMES] },
          sandbox: {
            type: 'boolean',
            description: 'Unlimited money, no credit, grant or goals; disasters default to off.',
          },
          gridFrequency: {
            type: 'boolean',
            description:
              'Grid frequency (default true): sudden plant losses must be caught by inertia and fast reserve, or the district sheds load or blacks out.',
          },
        },
      },
      annotations: { consequentialHint: true },
      async execute(input) {
        const { options, summary } = readNewCityOptions(input, GRID_SIZE);
        ctx.startNewCity(options);
        return {
          ok: true,
          ...summary,
          note: 'The page is reloading with the new city.',
        };
      },
    },
    {
      name: 'search_places',
      description:
        'Find a real town for import_town: a free-text place search on OpenStreetMap Nominatim ' +
        '(English names) returning up to ' +
        `${OSM_IMPORT.searchLimit} hits with name, displayName, type, lat and lon. ` +
        "Nominatim's usage policy allows one request per second and no search loops: search " +
        'once for a place the user named, pick a hit, then call import_town with its lat/lon ' +
        '(or let import_town search by query itself).',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Place name, e.g. "Schwabmünchen".' },
        },
        required: ['query'],
      },
      annotations: { readOnlyHint: true },
      async execute(input) {
        const query = readQuery(input);
        const fetch = ctx.fetch;
        if (!fetch) return NO_NETWORK;
        try {
          const hits = await searchPlaces(query, 'en', { fetch });
          return { ok: true, query, hits };
        } catch (error) {
          return importFailure(error);
        }
      },
    },
    {
      name: 'import_town',
      description:
        'Abandon the current city and start one on a real town from OpenStreetMap (the page ' +
        'reloads; the old autosave is replaced). Give a `query` (the first Nominatim hit wins) ' +
        'or `lat` + `lon` from search_places, the excerpt side in km (sideKm ' +
        `${OSM_IMPORT.sideKm.join(', ')}; default ${OSM_IMPORT.sideKm[1]}) and the map size ` +
        `(${MAP_SIZES.join(', ')}; default ${IMPORT_DEFAULT_SIZE}) — a ` +
        `${OSM_IMPORT.sideKm[1]} km town on ${IMPORT_DEFAULT_SIZE} tiles is about ` +
        `${Math.round(
          (OSM_IMPORT.sideKm[1] * 1000) /
            (IMPORT_DEFAULT_SIZE - 2 * marginTiles(IMPORT_DEFAULT_SIZE)),
        )} m per tile. Downloads the ` +
        'roads, rail, water, woods, landuse zones and buildings from Overpass (tens of seconds), ' +
        'rasterises them onto the grid inside a ring of open land (marginShare of the size on ' +
        'every side) and settles buildings where OpenStreetMap has them. The town arrives with ' +
        'power lines on every road tile and a founding grant per building on top of the ' +
        "difficulty's money; the player then builds generation and storage. Returns the " +
        'town name, the bbox (west, south, east, ' +
        'north) and the rasterisation report (metresPerTile, counts per layer, roadComponents, ' +
        'droppedZones, thinned, skippedHighways). difficulty, seed, disasters, sandbox and ' +
        "gridFrequency work as in start_new_city. Nominatim's usage policy: one request per second, no search " +
        'loops — one search per town the user named. Errors carry the import code (searchFailed, ' +
        'fetchFailed, notOsm, empty, boxTooLarge, aborted).',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Place name; ignored when lat and lon are given.' },
          lat: { type: 'number', description: 'Latitude of the town centre (with lon).' },
          lon: { type: 'number', description: 'Longitude of the town centre (with lat).' },
          sideKm: { type: 'number', enum: [...OSM_IMPORT.sideKm] },
          size: { type: 'integer', enum: [...MAP_SIZES] },
          difficulty: { type: 'string', enum: DIFFICULTIES.map((d) => d.id) },
          seed: { type: 'integer', description: 'Fixed seed for the hotspots and weather.' },
          disasters: { type: 'string', enum: [...DISASTER_LEVEL_NAMES] },
          sandbox: {
            type: 'boolean',
            description: 'Unlimited money, no credit, grant or goals; disasters default to off.',
          },
          gridFrequency: {
            type: 'boolean',
            description:
              'Grid frequency (default true): sudden plant losses must be caught by inertia and fast reserve, or the district sheds load or blacks out.',
          },
        },
      },
      annotations: { consequentialHint: true },
      async execute(input, options) {
        const { options: city, summary } = readNewCityOptions(input, IMPORT_DEFAULT_SIZE);
        const sideKm = readSideKm(input);
        const hasCoordinates = 'lat' in input || 'lon' in input;
        const centre = hasCoordinates
          ? { lat: readNumber(input, 'lat', -90, 90), lon: readNumber(input, 'lon', -180, 180) }
          : null;
        const query = centre ? null : readQuery(input);
        const fetch = ctx.fetch;
        if (!fetch) return NO_NETWORK;
        try {
          let place: { name: string | null; lat: number; lon: number };
          if (centre) {
            place = { name: null, ...centre };
          } else {
            const [hit] = await searchPlaces(query!, 'en', { fetch });
            if (!hit) throw new ToolInputError(`No place found for "${query}"`);
            place = hit;
          }
          const bbox = squareBbox(place.lat, place.lon, sideKm);
          const xml = await fetchTown(bbox, { fetch }, options?.signal);
          const { layout, report } = rasteriseTown(parseOsm(xml), city.size, bbox);
          ctx.startNewCity({ ...city, layout });
          return {
            ok: true,
            ...summary,
            name: layout.name ?? place.name,
            sideKm,
            bbox,
            report,
            note: 'The page is reloading with the imported town.',
          };
        } catch (error) {
          return importFailure(error);
        }
      },
    },
    {
      name: 'list_scenarios',
      description:
        'The shipped scenarios: id, title, teaser, deadline in days, map size, starting money, ' +
        'disasterScale (0 = off .. 1.6 = harsh), rules (importCapacityFactor: 0 = no import ' +
        'link through substations; startSeason), win conditions (all must hold at the ' +
        'deadline) and fail conditions (any one ends the run). Metric `money` is net worth ' +
        '(money minus debt), `cash` is money on hand (the bankruptcy fail condition).',
      inputSchema: { type: 'object', properties: {} },
      annotations: { readOnlyHint: true },
      async execute() {
        return {
          scenarios: scenarioDefs().map((def) => ({
            id: def.id,
            title: englishText(`scenario.${def.id}.title` as TranslationKey),
            teaser: englishText(`scenario.${def.id}.teaser` as TranslationKey),
            deadlineDays: def.deadlineDays,
            size: def.size,
            startingMoney: def.startingMoney,
            disasterScale: def.disasterScale,
            rules: { ...def.rules },
            win: def.win,
            fail: def.fail,
          })),
        };
      },
    },
    {
      name: 'start_scenario',
      description:
        'Abandon the current city and start a shipped scenario (the page reloads; the autosave ' +
        'is replaced). See list_scenarios.',
      inputSchema: {
        type: 'object',
        properties: { id: { type: 'string', enum: [...SCENARIO_IDS] } },
        required: ['id'],
      },
      annotations: { consequentialHint: true },
      async execute(input) {
        const id = readEnum(input, 'id', SCENARIO_IDS);
        ctx.startScenario(id);
        return { ok: true, scenario: id, note: 'The page is reloading with the scenario.' };
      },
    },
  ];
  return tools;
}

/** Optional save name: trimmed, non-empty, at most MAX_SAVE_NAME_LENGTH. Null when absent. */
function readSaveName(input: Record<string, unknown>): string | null {
  if (input.name === undefined) return null;
  if (typeof input.name !== 'string') throw new ToolInputError('"name" must be a string');
  const name = input.name.trim();
  if (name === '') throw new ToolInputError('"name" must not be empty');
  if (name.length > MAX_SAVE_NAME_LENGTH) {
    throw new ToolInputError(`"name" must be at most ${MAX_SAVE_NAME_LENGTH} characters`);
  }
  return name;
}

/** The listed save with this id, or a ToolInputError. */
async function requireSave(ctx: AgentContext, id: unknown): Promise<SaveSummary> {
  if (typeof id !== 'string' || id === '') throw new ToolInputError('"id" must be a save id');
  const summary = (await ctx.saves.list()).find((entry) => entry.id === id);
  if (!summary) throw new ToolInputError(`No save with id "${id}" — see list_saves`);
  return summary;
}

function financeOverview(s: GlobalStats): Record<string, unknown> {
  const f = s.finance;
  return {
    debt: Math.round(f.debt),
    debtCap: Math.round(f.debtCap),
    rating: f.rating,
    credits: f.credits.map((c) => ({
      id: c.id,
      kind: c.kind,
      principal: c.principal,
      outstanding: Math.round(c.outstanding),
      ratePerYear: round(c.ratePerYear, 4),
      daysLeft: c.daysLeft,
      repayable: c.repayable,
    })),
    gridFee: f.gridFee,
    gridFeeHappiness: round(f.gridFeeHappiness, 3),
    grantRemaining: Math.round(f.grantRemaining),
    grantPot: f.grantPot,
    offers: f.offers.map((o) => ({
      kind: o.kind,
      ratePerYear: o.ratePerYear === null ? null : round(o.ratePerYear, 4),
      termDays: o.termDays,
      amounts: o.amounts.map((amount) => ({ amount, rejected: o.available[amount] ?? null })),
    })),
  };
}

function financeCatalog(): Record<string, unknown> {
  const f = BALANCE.finance;
  return {
    credit: {
      loan: { ...f.credit.loan, amounts: [...f.credit.loan.amounts] },
      bond: { ...f.credit.bond, amounts: [...f.credit.bond.amounts] },
      maxCredits: f.credit.maxCredits,
      debtCapDays: f.credit.debtCapDays,
      minIncomeBase: f.credit.minIncomeBase,
    },
    overdraftRatePerYear: f.overdraftRatePerYear,
    rating: {
      windowDays: f.rating.windowDays,
      // Added to a product's base rate; null = no new credit at D.
      spread: { ...f.rating.spread, D: null },
      maxDebtRatio: { ...f.rating.maxDebtRatio },
      maxOverdraftDays: { ...f.rating.maxOverdraftDays },
    },
    grant: {
      annualPot: f.grant.annualPot,
      shareByPlant: Object.fromEntries(
        (Object.keys(PLANT_NAMES) as PlantName[])
          .filter((name) => f.grant.shareByPlant[PLANT_NAMES[name]] !== undefined)
          .map((name) => [name, f.grant.shareByPlant[PLANT_NAMES[name]]]),
      ),
    },
    gridFee: { ...f.gridFee },
  };
}

function spent(
  ctx: AgentContext,
  before: number,
): { spent: number; money: number } | { sandbox: true } {
  const stats = ctx.getStats();
  // The treasury is pinned in sandbox, so a money delta would read 0.
  if (stats?.sandbox) return { sandbox: true };
  const money = stats?.money ?? before;
  return { spent: Math.round(before - money), money: Math.round(money) };
}

function plantFigures(type: PlantType): Record<string, number> {
  const e = BALANCE.energy;
  switch (type) {
    case PlantType.SolarFarm:
      return { peakOutputPerTick: e.solarPeakOutput };
    case PlantType.WindTurbine:
      return { peakOutputPerTick: e.windPeakOutput };
    case PlantType.BiogasPlant:
      return { maxOutputPerTick: e.biogasMaxOutput };
    case PlantType.RunOfRiver:
      return { peakOutputPerTick: e.hydroPeakOutput };
    case PlantType.TidalPlant:
      return { peakOutputPerTick: e.tidalPeakOutput };
    case PlantType.GeothermalPlant:
      return { peakOutputPerTick: e.geothermalPeakOutput };
    case PlantType.Battery:
      return { capacity: e.batteryCapacity, powerLimitPerTick: e.batteryPowerLimit };
    case PlantType.PumpedStorage:
      return { capacity: e.pumpedStorageCapacity, powerLimitPerTick: e.pumpedStoragePowerLimit };
    case PlantType.ChargingHub:
      return { serviceRadius: BALANCE.vehicles.hubRadius };
    case PlantType.Park:
      return { happinessRadius: BALANCE.happiness.parkRadius };
    case PlantType.LogisticsDepot:
      return {
        vans: BALANCE.deliveries.vansPerDepot,
        routeReachTiles: BALANCE.deliveries.maxRouteTiles,
        loadTicks: BALANCE.deliveries.loadTicks,
        importFeePerTour: BALANCE.deliveries.importFeePerTour,
      };
    case PlantType.BusDepot:
      return {
        buses: BALANCE.transit.busesPerDepot,
        routeReachTiles: BALANCE.transit.maxRouteTiles,
        stopRadius: BALANCE.transit.stopRadius,
      };
    case PlantType.HeatPlant:
      return {
        pumpPowerLimitPerTick: BALANCE.heat.pumpPowerLimit,
        reachRoadTiles: BALANCE.heat.reachHops,
        copWarm: BALANCE.heat.copWarm,
        copCold: BALANCE.heat.copCold,
      };
    case PlantType.HeatStore:
      return {
        heatCapacity: BALANCE.heat.storeCapacity,
        dischargeLimitPerTick: BALANCE.heat.storeDischargeLimit,
      };
    case PlantType.TrainStation:
      return {
        stationRadius: BALANCE.rail.stationRadius,
        serviceWindowDays: BALANCE.rail.serviceWindowDays,
      };
    case PlantType.FreightTerminal:
      return { freightRadius: BALANCE.rail.freightRadius };
    case PlantType.RailYard:
      return {
        passengerTrains: BALANCE.rail.passengerTrainsPerYard,
        freightTrains: BALANCE.rail.freightTrainsPerYard,
        tractionLoadPassenger: BALANCE.rail.tractionLoadPassenger,
        tractionLoadFreight: BALANCE.rail.tractionLoadFreight,
      };
    default:
      return {};
  }
}

function liveFigures(info: TileInfo): Record<string, unknown> {
  return {
    connected: info.connected,
    ringRadius: info.ringRadius,
    ...(info.hotspot ? { hotspot: info.hotspot } : {}),
    upkeepPerTick: round(info.upkeepPerTick, 4),
    fuelCostPerTick: round(info.fuelCostPerTick, 4),
    taxPerTick: round(info.taxPerTick, 4),
    consumption: round(info.consumption, 2),
    peakConsumption: round(info.peakConsumption, 2),
    loadFactor: round(info.loadFactor, 2),
    generation: round(info.generation, 2),
    peakGeneration: round(info.peakGeneration, 2),
    storedEnergy: Math.round(info.storedEnergy),
    storageCapacity: info.storageCapacity,
    population: info.population,
    jobs: info.jobs,
    demand: round(info.demand, 2),
    buildingAge: info.buildingAge,
    troubledTicks: info.troubledTicks,
    growthBlockers: info.growthBlockers,
    deliveryState: info.deliveryState,
    deliveryAgeDays: round(info.deliveryAgeTicks / TICKS_PER_DAY, 2),
    depot: info.depot,
    busStop: info.busStop,
    stopState: info.busStop ? STOP_STATE_NAME[info.stopState] : null,
    stopAgeHours: info.busStop ? round((info.stopAgeTicks / TICKS_PER_DAY) * 24, 1) : null,
    transitCovered: info.transitCovered,
    busDepot: info.busDepot,
    heated: info.heated,
    ...(info.heatPlant ? { heatPlant: info.heatPlant } : {}),
    rail: info.rail,
    station: info.station ? { ...info.station, state: STOP_STATE_NAME[info.station.state] } : null,
    freightTerminal: info.freightTerminal,
    railYard: info.railYard,
    ...(info.island ? { island: info.island } : {}),
    ...(info.substation ? { substation: info.substation } : {}),
    damage: info.damage,
  };
}

function matchesKind(
  tiles: TileMirror,
  i: number,
  kind: FindKind,
  keysWithoutSubstation: ReadonlySet<number>,
): boolean {
  const terrain = tiles.terrain[i];
  const empty = tiles.tileType[i] === TileType.Empty && tiles.density[i] === 0;
  switch (kind) {
    case 'empty_land':
      return terrain === Terrain.Land && empty && tiles.powerLine[i] === 0;
    case 'river':
      return terrain === Terrain.River && tiles.tileType[i] === TileType.Empty;
    case 'lake_shore':
      return terrain === Terrain.Land && empty && isLakeShore(tiles, i);
    case 'coastal_sea':
      return tiles.tileType[i] === TileType.Empty && isCoastalSeaTile(tiles, i);
    case 'geothermal_hotspot':
      return terrain === Terrain.Land && empty && isHotspotTile(tiles, i);
    case 'road':
      return tiles.tileType[i] === TileType.Road;
    case 'power_line':
      return tiles.powerLine[i] !== 0;
    case 'plant':
      return tiles.tileType[i] === TileType.Plant;
    case 'zoned_empty':
      return tiles.zone[i] !== Zone.None && tiles.density[i] === 0;
    case 'building':
      return tiles.density[i] > 0;
    case 'not_connected_building':
      return tiles.density[i] > 0 && tiles.supplied[i] === SupplyStatus.NotConnected;
    case 'undersupplied_building':
      return tiles.density[i] > 0 && tiles.supplied[i] === SupplyStatus.Undersupplied;
    case 'factory':
      return tiles.zone[i] === Zone.Industrial && tiles.density[i] > 0;
    case 'isolated_plant':
      return (
        tiles.tileType[i] === TileType.Plant &&
        isSupplySource(tiles.plantType[i] as PlantType) &&
        tiles.supplied[i] === SupplyStatus.NotConnected
      );
    case 'bus_stop':
      return tiles.busStop[i] !== 0;
    case 'damaged':
      return tiles.damage[i] !== 0;
    case 'substation':
      return tiles.tileType[i] === TileType.Plant && tiles.plantType[i] === PlantType.Substation;
    case 'island_without_substation':
      // The key is always a tile of its island (its lowest tile index),
      // so membership in the set is enough on its own — the stats are
      // the authority on which islands have no substation, not a
      // per-tile layer this matcher would otherwise have to re-derive.
      return keysWithoutSubstation.has(i);
    case 'rail_track':
      return tiles.rail[i] !== 0;
    case 'rail_station_due':
      return (
        tiles.tileType[i] === TileType.Plant &&
        tiles.plantType[i] === PlantType.TrainStation &&
        tiles.stationState[i] !== StopState.Served
      );
    case 'rail_yard_without_grid':
      return (
        tiles.tileType[i] === TileType.Plant &&
        tiles.plantType[i] === PlantType.RailYard &&
        tiles.island[i] === 0
      );
  }
}

/**
 * Run a tool by name with input validation errors turned into a result
 * object, so agents never see a thrown exception for bad input.
 */
export async function callTool(
  tools: AgentTool[],
  name: string,
  input: unknown,
  options?: { signal?: AbortSignal },
): Promise<unknown> {
  const tool = tools.find((candidate) => candidate.name === name);
  if (!tool) {
    return { ok: false, error: 'unknownTool', message: `No tool named "${name}"` };
  }
  try {
    return await tool.execute(isRecord(input) ? input : {}, options);
  } catch (error) {
    if (error instanceof ToolInputError) {
      return { ok: false, error: 'invalidInput', message: error.message };
    }
    throw error;
  }
}
