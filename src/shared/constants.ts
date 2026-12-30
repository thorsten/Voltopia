import { PlantType, SEASON_ORDER, Zone, type Speed } from './types.ts';

/** Structural constants (not balancing). */
export const GRID_SIZE = 64;
/**
 * Selectable map sizes. 128 is four times the tiles of 64: the
 * simulation carries it comfortably (measured 23 ms of a tick's 250 ms
 * budget on a grown city), while the frame cost grows with the map
 * because the instanced meshes span the whole grid — the diagnostics
 * panel in the settings is there to show what a given machine makes
 * of it.
 */
export const MAP_SIZES = [48, 64, 96, 128] as const;
export const TICK_RATE = 4; // simulation ticks per real-time second at 1x speed
/**
 * Road tiles an overpass ramp runs over on each side of its deck (sim
 * rule and render): the long ramp where both sides have room, else the
 * short one. `layers.overpass` stores the length (0 = no overpass).
 */
export const OVERPASS_LONG_RAMP_TILES = 2;
export const OVERPASS_SHORT_RAMP_TILES = 1;
export const TICK_MS = 1000 / TICK_RATE;
/** Real-time milliseconds between ticks at `speed`; null while paused. */
export function tickIntervalMs(speed: Speed): number | null {
  return speed === 0 ? null : TICK_MS / speed;
}
export const SAVE_VERSION = 1;

/** One in-game day lasts 4 real-time minutes at 1x speed. */
export const TICKS_PER_DAY = 4 * 60 * TICK_RATE;

/** Samples kept in the energy history graph (one per in-game half hour). */
export const ENERGY_HISTORY_SAMPLES = 48;
export const TICKS_PER_HISTORY_SAMPLE = TICKS_PER_DAY / ENERGY_HISTORY_SAMPLES;

/** In-game days per season; a year is SEASON_ORDER.length seasons. */
export const DAYS_PER_SEASON = 5;

/**
 * Central balancing configuration. All gameplay tuning values live here —
 * no magic numbers in simulation code.
 *
 * Energy amounts are in abstract "energy units" (EU) per tick.
 */
export const BALANCE = {
  startingMoney: 25_000,

  sandbox: {
    /**
     * The treasury a sandbox city is pinned to after every tick and
     * command: far above any single cost (the dearest plant is 5_000, a
     * full 128 map of avenues well under 1e6) and far below where float
     * sums of per-tick flows lose precision (2^53 ≈ 9e15).
     */
    treasury: 1_000_000_000,
  },

  costs: {
    roadPerTile: 10,
    bridgePerTile: 40,
    /** Avenue on land; upgrading a street pays the difference to roadPerTile. */
    avenuePerTile: 30,
    /** Avenue over the river; upgrading a bridge pays the difference to bridgePerTile. */
    avenueBridgePerTile: 90,
    /** Power line per tile on land; over river or lake it is an overhead crossing. */
    powerLinePerTile: 4,
    powerLineWaterPerTile: 12,
    /** One bus stop marked on a road tile. */
    busStop: 60,
    /**
     * One track tile; a rail bridge over the river costs more. Frozen
     * unchanged by the railway probe (scripts/probe-rail.mjs, deleted
     * after use; two districts 40 tiles apart, one seed-year, seeds 7
     * and 11): the probe's 79-tile line with one bridge tile cost 840,
     * under a tenth of its four stations and the yard, so track is
     * never what decides whether a line is built.
     */
    railPerTile: 10,
    railBridgePerTile: 60,
    /** Upgrade of a level crossing to a road overpass (deck plus two ramps). */
    overpass: 150,
    /** Bike lane painted on an existing road tile (street or avenue). */
    bikeLanePerTile: 15,
    /** Pedestrian street: an existing road tile closed to cars, vans and buses. */
    pedestrianPerTile: 40,
    zonePerTile: 5,
    insulation: 4_000,
    plant: {
      [PlantType.SolarFarm]: 1_200,
      /**
       * Wind is the expensive, more baseload-like investment; solar is
       * the cheap entry option. Priced from a headless probe
       * (scripts/probe-generation.mjs, deleted after use) over 3 in-game
       * years x 10 seeds: a turbine on an average land tile averages
       * 78.9 EU/tick — mean wind factor 0.574, mean site factor 1.144
       * (elevation 3.9, windForestFactor 0.97) — against a solar farm's
       * 23.1 EU/tick, whose mean solar factor of 0.154 is the product of
       * night, a 0.45 mean cloud cover and a 0.725 mean solarStrength.
       * At 4_500 that is 17.5 EU per 1_000 invested against solar's 19.2:
       * wind pays a ~9 % premium per unit of energy for generating at
       * night (and so needing less storage to be useful), and a
       * deliberately sited turbine (hilltop, clear of woods — site factor
       * up to 1.32) earns that premium back. (Was 1_800, i.e. 43.8 EU per
       * 1_000: wind out-produced solar 3.4:1 at 1.5x the price, so there
       * was no reason to ever build a solar farm.)
       */
      [PlantType.WindTurbine]: 4_500,
      [PlantType.Battery]: 1_500,
      [PlantType.BiogasPlant]: 2_500,
      [PlantType.ChargingHub]: 800,
      [PlantType.Park]: 400,
      [PlantType.RunOfRiver]: 2_200,
      [PlantType.PumpedStorage]: 4_000,
      [PlantType.FireStation]: 1_500,
      [PlantType.PoliceStation]: 1_200,
      [PlantType.LogisticsDepot]: 1_000,
      [PlantType.BusDepot]: 1_200,
      [PlantType.HydrogenPlant]: 5_000,
      /**
       * Priced like run-of-river (2_200) per unit of *effective* peak
       * output (peak x mean site factor), plus a modest premium for
       * marine construction — a probe-measured parity, not a coincidence.
       * Exempt from sea.offshoreCostFactor (see placePlant): a tidal
       * plant has no choice of going offshore the way a wind turbine
       * does, so its marine cost already lives in this base number —
       * applying the surcharge on top would silently break this parity.
       */
      [PlantType.TidalPlant]: 2_400,
      /**
       * Firmness is the cost. Probe-measured capital per unit of *mean*
       * output: run-of-river 86, tidal 108, geothermal 133 on a typical
       * quality-2 hotspot (103 on a quality-3 one, 190 on a quality-1
       * one). Geothermal pays about a fifth more than tidal per energy
       * unit and gets weather-proof baseload for it — and the quality
       * spread is what makes a poor hotspot a bad investment rather than
       * just a smaller one.
       */
      [PlantType.GeothermalPlant]: 3_200,
      /**
       * A large heat pump plus the street mains: priced near a
       * geothermal well. Probe-measured capital per unit of *avoided*
       * mean demand: two plants plus one store saved 69.3 EU/tick over a
       * full year, so 81 money per EU/tick and plant — beside
       * run-of-river's 86 for a plant whose saving is firm (no weather)
       * but only pays while it is cold and only for the buildings its
       * reach happens to cover. On a town less densely built than the
       * probe's it lands above geothermal's 133.
       */
      [PlantType.HeatPlant]: 2_800,
      /**
       * A hot-water tank: cheap capacity, but it only holds heat. Parity
       * with a battery at the measured charging COP of 2.52: per unit of
       * *electricity* it shifts the store costs 0.67 against the
       * battery's 0.50, so it never out-competes a battery
       * electricity-for-electricity. It wins only on heat, and only at
       * the peak the pumps cannot cover, where a battery's stored
       * electricity reaches the buildings as 1:1 own heating: 0.27 money
       * per heat unit against 0.50.
       */
      [PlantType.HeatStore]: 1_600,
      /**
       * Gate to the outer grid, one per island at least: between the
       * heat plant (2_800) and wind (4_500), and affordable for a
       * starter town after its first plant (25_000 start).
       *
       * Confirmed (unchanged) by the two-island probe
       * (src/sim/_districtProbe.test.ts, deleted after use; the
       * 560-building town split into a 320-home island and a
       * 240-shop-and-office one, each with half the park, one in-game
       * year, seeds 7 and 11). The link's two directions price the
       * substation from opposite ends, and 3_000 sits inside both:
       *
       * - On a *surplus* island it pays for itself through export
       *   alone in about six weeks: the 240-building island went from
       *   no link to 29_015 (seed 7) and 31_766 (seed 11) of export
       *   revenue a year against 3_000 of capital and 960 of upkeep,
       *   for an import bill of 0 on seed 11 and 2_916 on seed 7 (whose
       *   business island does run 56 deficit ticks a year, against
       *   none at all on seed 11). Stacked eight deep on the
       *   one-island town the rate held linear (203_767-231_188 a
       *   year, 25_500-28_900 each), so the price is not a quantity
       *   discount either.
       * - On a *short* island it is a reliability purchase that costs
       *   money, as intended: the 320-home island paid 42_748 of
       *   import for 22_681 of export (seed 7) — about 21_000 a year
       *   net — to cut its unserved energy 8 % and its deficit ticks
       *   from 1_095 to 1_009. Raising the price would fall hardest on
       *   exactly the island the feature asks to buy one.
       *
       * It also stays under the hydrogen plant's rate per money
       * (5_000 for 100 EU/tick sold at chargeEfficiency x 0.08 = 0.04
       * against 80 EU/tick at 0.03 x spot), so a substation never
       * becomes the city's best way to monetise surplus — the cascade
       * in islandBalance.ts prefers the electrolysers below a spot
       * factor of 1.33, and the probe's parks sold through them.
       */
      [PlantType.Substation]: 3_000,
      /**
       * Platform, roof and a road link: between the bus depot (1_200) and
       * the substation (3_000). Frozen unchanged by the railway probe:
       * the second station per district that lifts the cross-town rider
       * share from 0.36-0.39 to 0.92-0.94 (see `rail.stationRadius`)
       * costs less than the 7_700-9_300 of import a year the line saves.
       */
      [PlantType.TrainStation]: 2_500,
      /**
       * Gantry crane and a siding. Frozen unchanged: in the railway probe
       * two terminals took a depot's import fees from 1_044 a year to 0
       * (every tour local) for about the same again in traction and
       * upkeep — freight is a goal and a local-goods lever, not a saving.
       */
      [PlantType.FreightTerminal]: 2_000,
      /**
       * Shed for three trains plus the catenary feed. Frozen unchanged:
       * the probe's whole passenger line (yard, four stations, 79 track
       * tiles, ~14_000) earns 3_700-5_200 a year after its own upkeep
       * on a well-stored island, a payback of about three seed-years.
       */
      [PlantType.RailYard]: 3_000,
    } as Record<PlantType, number>,
  },

  upkeepPerTick: {
    roadPerTile: 0.005,
    avenuePerTile: 0.012,
    powerLinePerTile: 0.0005,
    busStop: 0.004,
    /** Track maintenance per tile: three times a power line's. */
    railPerTile: 0.0015,
    /** Lane maintenance on top of the road tile's own upkeep. */
    bikeLanePerTile: 0.002,
    pedestrianPerTile: 0.003,
    plant: {
      [PlantType.SolarFarm]: 0.05,
      /**
       * 0.0022 per average EU generated (78.9 EU/tick, see the cost
       * above), the rate solar (0.0022), run-of-river (0.0024) and tidal
       * (0.0027) already run at. (Was 0.08 = 0.0010 per EU, under half
       * of every other plant's rate — the running-cost half of the same
       * wind dominance the cost above fixes.)
       */
      [PlantType.WindTurbine]: 0.17,
      [PlantType.Battery]: 0.04,
      [PlantType.BiogasPlant]: 0.1,
      [PlantType.ChargingHub]: 0.02,
      [PlantType.Park]: 0.015,
      [PlantType.RunOfRiver]: 0.06,
      [PlantType.PumpedStorage]: 0.08,
      [PlantType.FireStation]: 0.06,
      [PlantType.PoliceStation]: 0.05,
      [PlantType.LogisticsDepot]: 0.03,
      [PlantType.BusDepot]: 0.03,
      [PlantType.HydrogenPlant]: 0.1,
      /** Same rate as run-of-river: comparable average output per plant. */
      [PlantType.TidalPlant]: 0.06,
      /**
       * Below run-of-river (0.06): no fuel, no moving water, just pumps.
       * Measured against comparable mean output (24.0 vs 25.5 EU/tick),
       * that is ~11 % less upkeep per energy unit — the one place where
       * geothermal is cheaper than the other site-bound plants.
       */
      [PlantType.GeothermalPlant]: 0.05,
      /**
       * Run-of-river's rate: per unit of demand the probe measured it
       * avoiding (34.6 EU/tick and plant over a year), 0.06 is 0.0017
       * money per EU against run-of-river's 0.0024 per EU generated —
       * the same order, and the gap closes on a sparser town.
       */
      [PlantType.HeatPlant]: 0.06,
      /** Half the plant's: a tank with no pump of its own. */
      [PlantType.HeatStore]: 0.03,
      /**
       * Transformer yard: no fuel, no moving parts — the solar farm's
       * rate, and 960 a year against the 29_000-32_000 of export
       * revenue the two-island probe measured on a surplus island, so
       * the upkeep is a rounding error there and never the reason a
       * short island cannot keep its link (see the cost above).
       */
      [PlantType.Substation]: 0.05,
      /**
       * Rail upkeep, frozen unchanged by the railway probe: yard, four
       * stations and 79 track tiles run 0.25 a tick (4_800 a year),
       * about half the 7_700-9_300 of import the passenger line saves
       * on a well-stored island.
       */
      [PlantType.TrainStation]: 0.02,
      [PlantType.FreightTerminal]: 0.02,
      /** Crews and shed: the biggest service upkeep. */
      [PlantType.RailYard]: 0.05,
    } as Record<PlantType, number>,
    /** Additional fuel cost per energy unit generated by biogas. */
    biogasFuelCostPerEnergyUnit: 0.15,
  },

  tax: {
    defaultRate: 0.1,
    maxRate: 0.3,
    /** Income per tick = rate * (population * perResident + jobs * perJob). */
    incomePerResident: 0.09,
    incomePerJob: 0.12,
    /**
     * Income per industrial job: factories pay a trade rate, twice the
     * job rate. Per unit of energy a factory draws, its tax at the job
     * rate was the worst in the city — 75 energy units per money of tax
     * against 61 for a dense home, 37 for a shop and 30 for an office —
     * so a band was a loss wherever its night shift met biogas. At 0.24
     * (with the load one notch lower, see consumptionByZoneAndDensity)
     * a factory earns like a shop per unit: 28 units per money. Measured
     * in the second industrial probe (2026-10-05, the 560-building town,
     * 40 density-2 factories, 20 days): the band's year-one balance
     * against the town without it moved from -179_000 to -66_000 on
     * seed 11 and from -558_000 to -364_000 on seed 7, whose park burns
     * biogas every night; with 40 batteries bought for the band (60_000)
     * seed 11 breaks even in year one (-11_000) and keeps the tax
     * afterwards. Whether a band pays is still the park's call.
     */
    incomePerIndustrialJob: 0.24,
    /** Tax rate above which happiness starts to suffer. */
    happinessNeutralRate: 0.12,
  },

  energy: {
    /** Peak PV output per solar farm at full sun, clear sky. */
    solarPeakOutput: 150,
    /** Peak output per wind turbine at windSpeed = 1. */
    windPeakOutput: 120,
    /** Wind output is proportional to windSpeed^3 (capped), like real turbines. */
    windCutInSpeed: 0.1,
    /**
     * Normalised wind speed at which turbines feather their blades and
     * stop. Real turbines cut out in a storm; only a severe storm's gust
     * pushes the city's wind this high (see BALANCE.disasters.storm.gust),
     * so a moderate storm merely runs the fleet flat out.
     */
    windCutOutSpeed: 0.92,
    /** Energy a single battery can store. */
    batteryCapacity: 3_000,
    /** Max charge/discharge rate per battery per tick. */
    batteryPowerLimit: 120,
    /** Round-trip efficiency applied on charge. */
    batteryChargeEfficiency: 0.92,
    /** Dispatchable biogas output per plant per tick. */
    biogasMaxOutput: 90,
    /** Run-of-river output per plant per tick at full river flow. */
    hydroPeakOutput: 40,
    /**
     * Tidal plant output per plant per tick at peak current. Tuned from a
     * 20-day headless probe (scripts/probe-tidal.mjs, deleted after use):
     * tideFactor averages ~0.5 and the site factor on a typical coastal
     * tile averages ~1.23, so two tidal plants land close to two
     * run-of-river plants at typical flow (per-plant average ~21.5 EU vs
     * ~22 EU) — a visible but not dominating share, as steady generation
     * rather than a bigger one. (Was 110, which made two tidal plants
     * out-generate the rest of a small city's plant mix combined.)
     */
    tidalPeakOutput: 35,
    /**
     * Geothermal output per plant per tick at quality factor 1 and a full
     * reservoir — constant, with no weather, daylight or tide factor, so
     * this is both the peak and the mean.
     *
     * Confirmed (not changed) by a 20-day headless probe over five seeds
     * (scripts/probe-geothermal.mjs, deleted after use). Per plant it
     * lands between the two other site-bound plants' measured daily
     * averages — tidal 22.3 EU, geothermal q2 24.0 EU, run-of-river
     * 25.5 EU — and one field drilled to capacity covers 10.0 % of a
     * mid-game city's generation against hydro's 5.7 % plus tidal's
     * 5.0 %: the intended "as big as those two together, never bigger".
     *
     * Ceiling, deliberately left standing: a 64×64 map carries six
     * fields, and a player who drills every one of them reaches 30 % of
     * generation — ~330 EU/tick of firm baseload for ~42_000 money plus
     * power lines to six scattered spots. That is the reward for a
     * map-wide effort, not the default outcome.
     */
    geothermalPeakOutput: 24,
    /** Pumped storage: one plant's capacity, power limit and efficiency. */
    pumpedStorageCapacity: 12_000,
    pumpedStoragePowerLimit: 200,
    pumpedStorageChargeEfficiency: 0.78,
    /**
     * Tiles around an energised line tile or a supply plant that count as
     * connected (Chebyshev distance).
     */
    lineSupplyRadius: 3,
    /**
     * Supply radius before power lines existed; only used to migrate saves
     * without a line layer.
     */
    legacySupplyRadius: 14,
    /**
     * Rooftop PV grows automatically with density: peak output per
     * building by density level 1..3 (only connected buildings feed in).
     */
    rooftopSolarPeakByDensity: [0, 0, 2, 6],
    /** Base consumption per building by zone and density level 1..3. */
    consumptionByZoneAndDensity: {
      [Zone.Residential]: [0, 2, 4.5, 8],
      [Zone.Commercial]: [0, 3, 6.5, 11],
      [Zone.Retail]: [0, 2.5, 5, 9],
      /**
       * Factories draw more than offices of the same density. Measured in
       * the industrial probe (a 64×64 town of 560 density-3 buildings,
       * 40 density-2 factories, a 405-plant park, 20 days, contract on):
       * at [4, 9, 16] the band raised deficit ticks from 210 to 327 on
       * the seed whose weather never diverged (11) and cost 209_000 of
       * the city's 939_000 net money, mostly biogas burnt for the night
       * shift. One notch down, [3.5, 8, 14], trims that to 306 ticks and
       * 178_000 and keeps every level above the offices. No notch makes
       * the band lower deficits: the contract can shed at most 60 % of
       * the load the band adds, and only four hours a day.
       *
       * Second probe (2026-10-05, with the trade tax rate, see
       * tax.incomePerIndustrialJob): one more notch to [3, 6, 11] — the
       * density-3 level still tops the offices' 11 over the day because
       * of the night shift — takes the band's extra biogas from 509_000
       * to 400_000 on seed 7 and 167_000 to 123_000 on seed 11, and its
       * extra deficit ticks from 767 to 448 and 96 to 58. The contract
       * still sheds 164_000-190_000 against 77_000-88_000 without the
       * band: the night pool keeps its bite.
       */
      [Zone.Industrial]: [0, 3, 6, 11],
    } as Record<Zone, number[]>,
    /**
     * Hourly load profile per zone (24 factors, index = hour). Residential
     * peaks in the morning and evening, commercial during office hours,
     * retail from daytime into the evening.
     */
    loadProfileByZone: {
      [Zone.Residential]: [
        0.3, 0.25, 0.22, 0.22, 0.25, 0.35, 0.6, 0.85, 0.7, 0.5, 0.45, 0.45, 0.5, 0.45, 0.45, 0.5,
        0.6, 0.8, 0.95, 1.0, 0.95, 0.8, 0.6, 0.4,
      ],
      [Zone.Commercial]: [
        0.15, 0.12, 0.12, 0.12, 0.15, 0.2, 0.4, 0.7, 0.95, 1.0, 1.0, 1.0, 0.95, 1.0, 1.0, 0.95,
        0.85, 0.6, 0.4, 0.3, 0.25, 0.2, 0.18, 0.15,
      ],
      [Zone.Retail]: [
        0.12, 0.1, 0.1, 0.1, 0.12, 0.15, 0.25, 0.45, 0.7, 0.9, 1.0, 1.0, 0.95, 0.95, 1.0, 1.0, 1.0,
        0.95, 0.9, 0.8, 0.6, 0.35, 0.2, 0.15,
      ],
      /**
       * Two-shift plant: 0.7 through the night, ramps at 5 and 22 h, full
       * load from 6 to 21 h — the only zone with real night-time load.
       */
      [Zone.Industrial]: [
        0.7, 0.7, 0.7, 0.7, 0.7, 0.85, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0.85, 0.7,
      ],
    } as Record<Zone, number[]>,
  },

  market: {
    /**
     * Each **substation** on a grid island is a limited transmission
     * link from that island to the wider (green) grid: imports cover
     * small deficits at a steep price, exports earn a little instead
     * of curtailing. Big shortfalls still black out, and an island
     * with no substation has no link at all (see islandBalance.ts,
     * where the capacities below are multiplied by the island's
     * substation count).
     *
     * Both figures were confirmed (unchanged) by the two-island probe
     * described on costs.plant[Substation]. 60 in is deliberately not
     * the binding constraint on reliability: the probe's short island
     * ran 1_009 deficit ticks a year averaging ~700 EU deep — twelve
     * links' worth — while curtailing 29_130_834 EU in the same year.
     * Widening the link would therefore buy very little, and buy it at
     * 0.4 x spot per unit; storage and generation are the fix, which is
     * the lesson the island is meant to teach. 80 out keeps a single
     * substation exactly the city-wide link the game had before grid
     * islands existed, so a one-island city is unchanged by the
     * feature.
     */
    importCapacity: 60,
    importCostPerEnergyUnit: 0.4,
    exportCapacity: 80,
    exportRevenuePerEnergyUnit: 0.03,
    /**
     * The spot price: both link prices scale with a common factor driven
     * by regional demand (time of day) and regional renewable supply
     * (weather fronts are regional, so the city's weather is the proxy):
     * factor = 1 + spotSwing * (demand - supply), clamped below.
     */
    spotSwing: 1.2,
    spotMin: 0.25,
    spotMax: 2.5,
    /** Regional renewable mix weights (sum to 1). */
    spotSolarShare: 0.55,
    spotWindShare: 0.45,
    trading: {
      /** Storage sells into the link at or above this spot factor... */
      sellThreshold: 1.6,
      /**
       * ...but only the charge above this state of charge, and only
       * while the city is running a surplus that will refill it (see
       * energyStep). Both conditions together make a sale a time-shift
       * of energy the city was going to export or curtail anyway into an
       * expensive hour — worth exportRevenue * spot now against
       * exportRevenue * (the lower) spot when the surplus arrives — and
       * keep the reserve proper untouched. (Was 0.7, which sold nearly a
       * third of the reserve on any price spike, for 0.03 * 1.6 = 0.048
       * per energy unit against the 0.4 * 1.6 = 0.64 the same unit saves
       * by covering a later import: switching market trading on made the
       * player strictly worse off, and it emptied the reserve exactly
       * when a multi-day Dunkelflaute was about to need it.)
       */
      sellFloor: 0.95,
      /** Storage buys from the link at or below this spot factor... */
      buyThreshold: 0.55,
      /** ...and only up to this state of charge. Keeping the bands
       *  disjoint (buyCeiling < sellFloor) makes buy-low-sell-high
       *  wash-trading of the same energy impossible. */
      buyCeiling: 0.6,
    },
  },

  hydrogen: {
    /**
     * A hydrogen plant bundles electrolyser, tank and fuel cell. It
     * absorbs surplus that batteries and pumped storage cannot take —
     * ahead of the export link, because a stored unit later displaces an
     * import instead of earning the link's thin margin — and
     * re-electrifies in a deficit after the other storages ran dry. Once
     * the tanks are full the electrolysers keep running for direct sale
     * whenever that pays better than exporting (see energyStep).
     */
    /** Hydrogen one plant's tank can store (energy units). */
    capacity: 30_000,
    /** Max electrolyser input per plant per tick (charging or selling). */
    electrolyserPowerLimit: 100,
    /** Max fuel-cell output per plant per tick. */
    fuelCellPowerLimit: 80,
    /** Electricity-to-hydrogen efficiency, applied on charge (the fuel
     *  cell then releases stored units 1:1, like the other pools). */
    chargeEfficiency: 0.5,
    /** Revenue per stored-hydrogen unit sold once the tanks are full. */
    saleRevenuePerEnergyUnit: 0.08,
  },

  /**
   * District heating. A heat plant is a large heat pump that injects
   * heat into the road network; a heat store is a hot-water tank the
   * surplus cascade fills through the pumps. Heat never turns back
   * into electricity, so the store is a one-way flexible load.
   *
   * Every value below was confirmed (none changed) by a headless probe
   * (src/sim/heat.probe.test.ts, deleted after use): one four-street
   * town of 72 dense buildings run through a winter, with and without
   * the network. Two well-placed plants serve 86 % of it and cut the
   * electricity for heat to 0.52 of the individual-heating case
   * (0.48 over a full year). That is the expected mix: the unserved
   * share still heats itself 1:1 and the served share pays 1/COP, so
   * (1 − 0.86) + 0.86 / 2.42 = 0.50 at the mean winter COP of 2.42,
   * plus the store's standing loss and the heat the pumps could not
   * make.
   */
  heat: {
    /**
     * Road tiles (4-neighbour hops) the network extends from a plant.
     * Probe sweep at 60 pump power, two plants: 8 hops serves 44 % of
     * the town (ratio 0.75, no fallback at all), 12 serves 86 %
     * (ratio 0.52), 16 serves 100 % but starves the pumps (24 % of the
     * coldest hours fall back). 12 is the one that leaves a well-placed
     * second and third plant worth buying.
     */
    reachHops: 12,
    /** At or above this °C the COP is copWarm. */
    copWarmTemperature: 10,
    /** Heat units per electricity unit in mild weather. */
    copWarm: 3.5,
    /** At or below this °C the COP is copCold. */
    copColdTemperature: -10,
    /**
     * COP in deep cold. The default climate bottoms out near −7 °C, so
     * the probe never saw the floor itself (lowest measured COP 2.06);
     * pulling copColdTemperature up to −7 or −5 to make it bite pushed
     * the winter ratio to 0.57 and 0.62 and the coldest hours' fallback
     * to 20 % and 25 % — out of the intended band, so the curve keeps
     * its honest endpoints and only its middle is in play.
     */
    copCold: 1.8,
    /**
     * Electricity one plant can draw per tick (serving plus charging).
     * Deliberately just under what a full reach needs in the coldest
     * hours: at 60 the probe's two plants left 9 % of the coldest hours'
     * heat to the buildings themselves, which a third plant removes
     * entirely. 45 starved them (33 %), 75 removed every fallback tick
     * and with it the reason to ever build a third plant.
     */
    pumpPowerLimit: 60,
    /**
     * Heat units one store holds. The probe's tank filled to capacity on
     * windy nights, drained to empty on calm ones (~11 cycles per
     * in-game day with one store) and carried more charge through the evening peak
     * (mean 2 466) than through the morning (1 049).
     */
    storeCapacity: 6_000,
    /** Heat units one store releases per tick. */
    storeDischargeLimit: 150,
    /** Share of the stored heat lost per tick (~38 % left after two in-game days). */
    storeLossPerTick: 0.0005,
  },

  /** Settling an imported town (src/import/rasterise.ts). */
  osmImport: {
    /**
     * OpenStreetMap building centroids a zoned, road-served land tile
     * needs to start with a density 1 / 2 / 3 building. Confirmed by the
     * settling probe (2026-10-26, Schwabmünchen, 3.5 km): at 96 tiles
     * the town settles 467 / 232 / 48 buildings, 5_936 residents and a
     * base load of 2_443 EU/tick (old-town scenario: 96 buildings,
     * 1_216 residents, 584 EU/tick) and earns 39_200 a day in tax
     * against 13_500 of road and rail upkeep from day 1 on, so it pays
     * its own way and needs no founding grant (at 64: 199 buildings,
     * 2_128 residents, 15_400 against 7_300). Covering the base load
     * costs about three days of net income either way (16 solar farms
     * at peak for 25_700 a day, four for the old town's 8_900). Break-even
     * is roughly one settled building per eight road tiles; the synthetic
     * fixture (20 on 605) runs 950 against 4_200 and is broke on day 8.
     */
    buildingsPerDensity: [1, 3, 6] as const,
    /**
     * Grace before unsupplied buildings of an imported town start to
     * decay, in days (replaces growth.abandonAfterTicks while
     * state.origin is set). A real town arrives with hundreds of
     * settled buildings and no grid; with the one-day free-play grace
     * the first plant emptied Schwabmünchen within three days
     * (5_936 → ~120 residents). Fifteen days: the town now arrives with
     * its grid and a founding grant, so the clock only has to outlast a
     * player who builds in bursts rather than every day (the scripted
     * probe of 2026-10-28 never saw decay at five days either, but a
     * real player drags lines to the ring sites first).
     */
    abandonAfterDays: 15,
    /**
     * Founding grant per settled building by density level, paid on top
     * of the difficulty's starting money: the town arrives with its load
     * fully grown and only the grid along its streets, so the treasury
     * has to buy the first plants and storage before tax income does.
     */
    foundingGrantByDensity: [0, 60, 120, 240] as const,
  },

  forest: {
    /** Growth stages of a wooded tile: 1 sapling .. maxStage mature. */
    maxStage: 3,
    /** Value-noise cell size of the generated woods, in tiles. */
    noiseCellSize: 9,
    /** Noise level above which generated land starts out wooded
     *  (measured: ~20 % of the land, in a handful of coherent patches). */
    noiseThreshold: 0.7,
    /** Cost of planting one sapling tile. */
    plantCost: 60,
    /** Felling cost per growth stage, charged when building on woods. */
    fellingCostPerStage: 45,
    /** Ticks one growth stage takes (also the sweep period). */
    growthIntervalTicks: 2 * TICKS_PER_DAY,
    /** Chebyshev radius in which buildings count as having woods nearby. */
    coverRadius: 5,
    /** Max happiness bonus when every building has woods in reach. */
    coverBonus: 0.06,
    /** Wind turbines: radius scanned for sheltering woods... */
    windPenaltyRadius: 2,
    /** ...output lost per fully grown wooded tile in it... */
    windPenaltyPerTile: 0.0125,
    /** ...capped here (a turbine in closed forest). */
    maxWindPenalty: 0.3,
  },

  water: {
    /** River entry/exit stay this many tiles away from map corners. */
    edgeMargin: 4,
    /** Lateral meander amplitude as a fraction of the map size (two waves). */
    meanderAmplitudes: [0.12, 0.05] as const,
    /** Meander wave counts along the river. */
    meanderPeriods: [1.5, 3.2] as const,
    /** Per-row chance that a two-tile-wide section starts, and its length. */
    wideSectionChance: 0.08,
    wideSectionLength: 4,
    /** Lake diameter range in tiles. */
    lakeDiameter: [5, 9] as const,
    /** The lake sits this far (fraction) along the river. */
    lakePositionRange: [0.2, 0.8] as const,
    /** Evenly spaced lake position candidates within the range. */
    lakeCandidates: 13,
    /** Per-tile radius noise on the lake edge (0 = perfect ellipse). */
    lakeEdgeNoise: 0.3,
    /** Rain falls (and river flow rises) above this cloud cover. */
    rainCloudThreshold: 0.72,
    /** Flow gain per tick at full rain intensity. */
    rainRate: 0.003,
    /** Per-tick fraction of the distance to the dry baseline recovered. */
    dryRate: 0.001,
    dryBaselineFlow: 0.25,
    initialFlow: 0.5,
    /** Run-of-river output fraction at zero flow. */
    minFlowFactor: 0.4,
  },

  sea: {
    /** Depth of the coastal band in tiles, per column (seeded noise). */
    depthRange: [3, 7] as const,
    /** Noise cell size along the coast, in tiles (large = long smooth bays). */
    depthCellSize: 10,
    /** The band never shrinks below this depth. */
    minDepth: 2,
    /** Extra depth at the river mouth, tapering over estuaryTaper columns. */
    estuaryWidening: 3,
    estuaryTaper: 6,
    /** The sea never covers more than this share of the map. */
    maxSeaFraction: 0.12,
    /** Chebyshev radius in which buildings count as having a sea view. */
    coastRadius: 4,
    /** Max happiness bonus when every building has the sea in reach. */
    coastBonus: 0.05,
    /** Two tidal constituents; their beat produces spring and neap tides. */
    tide: {
      /** Lunar semidiurnal (M2) period in in-game hours. */
      lunarPeriodHours: 12.42,
      /** Solar semidiurnal (S2) period in in-game hours. */
      solarPeriodHours: 12.0,
      /** Weight of the solar constituent; sets the neap depth to (1-w)/(1+w). */
      solarWeight: 0.29,
    },
    tidal: {
      /** Output bonus at full narrowness (all 8 neighbours are land). */
      currentBonus: 0.6,
      /** Extra bonus when a river tile lies within estuaryRadius. */
      estuaryBonus: 0.35,
      estuaryRadius: 2,
      /**
       * Cap on the combined site factor. Deliberate headroom, not a
       * currently reachable limit: with currentBonus 0.6 and estuaryBonus
       * 0.35 the strongest legal site tops out at 1.95, just under this
       * cap. Keeps the formula safe if either bonus is tuned up later
       * without silently producing an unbounded site factor.
       */
      maxSiteFactor: 2.0,
    },
    /**
     * Wind turbine output bonus offshore (free wind, no shelter). Just
     * above the best possible land bonus (windBonusPerLevel * maxLevel =
     * 0.045 * 7 = 0.315) — offshore is the strongest single site, but only
     * just.
     */
    offshoreWindBonus: 0.35,
    /**
     * Construction cost multiplier for building on a sea tile. Tuned so
     * an offshore turbine's raw output/cost ratio lands close to a decent
     * (not exceptional) hilltop turbine's — offshore is attractive on its
     * own, but the power line needed to reach it (often a long, expensive
     * water crossing — see the probe's connectability findings) is what
     * decides whether it beats a good hilltop once actually built. (Was
     * 1.5, which made offshore worse than a turbine on flat land even
     * before counting the line.)
     */
    offshoreCostFactor: 1.2,
  },

  geothermal: {
    /** One hotspot field per this many map tiles, before the clamp. */
    tilesPerSpot: 700,
    /** Field count is clamped into this range (target, not a guarantee). */
    minSpots: 3,
    maxSpots: 8,
    /** Chebyshev distance kept between two field seeds. */
    minSpotDistance: 8,
    /** A field grows to this many tiles (inclusive). */
    clusterSizeRange: [2, 5] as const,
    /** Elevation from which a tile counts as highland. */
    highlandLevel: 3,
    /** How much more often a highland tile is drawn as a field seed. */
    highlandWeight: 4,
    /** Output factor by quality; index 0 is unused (0 = no hotspot). */
    qualityFactor: [0, 0.7, 1.0, 1.3],
    /** Wells one field tile sustains before the reservoir starts cooling. */
    sustainablePerTile: 0.5,
    /**
     * Heat recovered per tick toward a full reservoir. 1/recharge = 1250
     * ticks ≈ 1.3 in-game days, so a field that lost its excess wells is
     * measurably back (probe-measured, from the 76.9 % equilibrium:
     * 89 % after one day, 95 % after two, 99 % after four) without the
     * loss having been meaningless.
     *
     * recharge and drain only ever appear as a *pair*: their ratio fixes
     * every equilibrium (see drain), their absolute size fixes how fast
     * the reservoir gets there. Both were scaled up by 1.6 from the
     * hand-derived 0.0005 / 0.00015 — same ratio, same equilibria, but
     * the cooling now lands inside a session: the probe measured only
     * 61 % of the drop within the first one and a half in-game days at
     * the old values, 78 % at these. Scale the pair, never one alone.
     */
    recharge: 0.0008,
    /**
     * Heat drawn per tick per well above capacity. One excess well settles
     * a field at recharge/(recharge+drain) = 76.9 % (probe-measured:
     * 85 % after one day, 82 % after one and a half, settled from day
     * seven on); total field output rises with every extra well but flattens
     * toward recharge/drain ≈ 3.3 well-equivalents, so overdrilling
     * wastes capital, never destroys. Measured on a four-tile,
     * capacity-two field: 2.00 well-equivalents at two wells, 2.31 at
     * three, 2.50 at four — drilling the field out yields a quarter more
     * energy for twice the plants.
     */
    drain: 0.00024,
  },

  terrain: {
    /** Highest elevation level; levels run 0..maxLevel. */
    maxLevel: 7,
    /** Value-noise cell size in tiles (large = broad hills). */
    noiseCellSize: 12,
    /** Octave weights; octave i uses cell size noiseCellSize / 2^i. */
    octaveWeights: [1, 0.35] as const,
    /** Exponent shaping the height distribution toward low levels. */
    noiseExponent: 1.6,
    /** Levels of seed-chosen edge-to-edge tilt (ridges toward one edge). */
    tiltLevels: 3,
    /** Box-blur passes over the raw height field. */
    smoothingPasses: 2,
    /** Height (in levels) above which the terrain steepens into cliffs. */
    cliffLevel: 3,
    /** Vertical stretch of the field above cliffLevel; makes mountain
     *  flanks exceed maxBuildSlope so tooSteep is a real constraint
     *  (1 disables). */
    cliffFactor: 5,
    /** Required fraction of land tiles with slope <= maxBuildSlope. */
    minBuildableFraction: 0.7,
    /** Extra blur passes tried before the flatten fallback kicks in. */
    maxSmoothingAttempts: 6,
    /** Largest slope (level difference to a neighbour) that stays buildable. */
    maxBuildSlope: 1,
    /** Cost multiplier for building on a sloped (slope >= 1) tile. */
    slopeCostFactor: 1.25,
    /** Wind turbine output bonus per elevation level of its tile. */
    windBonusPerLevel: 0.045,
    /** Run-of-river output bonus per level of drop at the plant tile. */
    hydroDropBonus: 0.2,
    /** Pumped-storage capacity/power bonus per level of head above the lake. */
    headBonusPerLevel: 0.12,
    /** Chebyshev radius scanned for the pumped-storage head (nearby hilltop). */
    headRadius: 2,
  },

  growth: {
    /** How many growth attempts happen per tick (seeded random tiles). */
    attemptsPerTick: 3,
    /** Demand must exceed this for a zone to spawn/densify buildings. */
    growthDemandThreshold: 0.05,
    /** Population/jobs provided per building by zone and density level 1..3. */
    populationByDensity: [0, 5, 12, 26],
    jobsByZoneAndDensity: {
      [Zone.Residential]: [0, 0, 0, 0],
      [Zone.Commercial]: [0, 4, 10, 22],
      [Zone.Retail]: [0, 3, 6, 12],
      /**
       * Floor space per worker is large: fewer jobs per tile than offices.
       * In the industrial probe the 40 density-2 factories (320 jobs) add
       * 51_600 tax over 20 days, 2_580 a day — the 200 money of zoning is
       * back within the first in-game hours. Tax is not what decides
       * whether a factory band pays: in the probe park its night shift
       * cost 171_000 in extra biogas and import (seed 11), 3.3 times its
       * tax, so the bill depends on the generation the player builds for
       * it, not on this table. Unchanged by both probes; the second one
       * raised the rate these jobs are taxed at instead
       * (tax.incomePerIndustrialJob), which leaves growth untouched.
       */
      [Zone.Industrial]: [0, 3, 8, 18],
    } as Record<Zone, number[]>,
    /** Jobs the city can sustain per resident (service jobs etc. abstracted). */
    jobsPerResident: 0.65,
    /**
     * Residents a brand-new city attracts before any jobs exist, so growth
     * can bootstrap.
     */
    pioneerPopulation: 30,
    /**
     * Growth targets are scaled up by this factor so residential and
     * commercial demand can never BOTH fall under growthDemandThreshold at
     * the same time (which froze cities at ~300 residents). Must exceed
     * 1 / (1 - growthDemandThreshold).
     */
    demandHeadroom: 1.08,
    /** Retail floor space supported per resident + per job. */
    retailPerResident: 0.1,
    retailPerJob: 0.08,
    /** Industrial jobs the city wants per retail job (factories follow the shops they stock). */
    industrialPerRetailJob: 1.0,
    /** Ticks a building must be fully supplied before it can densify. */
    densifyMinAge: TICKS_PER_DAY / 4,
    /** Chance (0..1) that an eligible growth attempt succeeds. */
    growthChance: 0.6,
    /**
     * Abandonment: after this many ticks without full supply a building
     * starts to decay (one density level at a time, eventually emptying).
     * Only active once the energy system is in play (a plant exists).
     */
    abandonAfterTicks: TICKS_PER_DAY,
    /** Per-tick chance that an eligible troubled building decays. */
    abandonChancePerTick: 0.01,
    /**
     * Visual age stages (render only, no gameplay effect): ticks of
     * buildingAge at which a building turns lived-in, then weathered.
     * One season, then one year.
     */
    ageStageTicks: [
      DAYS_PER_SEASON * TICKS_PER_DAY,
      SEASON_ORDER.length * DAYS_PER_SEASON * TICKS_PER_DAY,
    ] as [number, number],
  },

  /**
   * Smart-meter rollout: paced installation and the flexible load it
   * unlocks.
   *
   * Confirmed (not changed) by a headless probe
   * (src/sim/_smartMetersProbe.test.ts, deleted after use): a
   * 144-building, 960-resident town on 16 plants (7 wind, 6 PV, 2
   * batteries, 1 biogas) on two weather seeds, plus a 298-building,
   * 1_766-resident city on 35 plants, each run a full in-game year
   * (20 days, all four seasons) per configuration against the same city
   * with the rollout paused. No value moved; the figures behind each one
   * are below.
   */
  smartMeters: {
    /**
     * Money per installed meter (billed as the crews install). At
     * installsPerDay that is 900 money a day while the crews work —
     * 4.2-4.5 % of either probe city's daily tax income — and 60 money
     * per building in total: 8_640 for the small town (about five
     * batteries' worth of capital), 18_000 for the 298-building city.
     * A year at full coverage then came out 20_000-34_000 money ahead of
     * the paused town (import 10-13 % lower), so the programme repays
     * its capital inside a year of full coverage while costing more than
     * it earns in the year it is being built.
     */
    costPerMeter: 60,
    /**
     * Meters the crews install per in-game day while the rollout is
     * active. 15 takes the 298-building probe city — a mid-size city on
     * the default 64x64 map — from nothing to 98 % coverage over a
     * 20-day year, the intended "roughly one in-game year"; the small
     * 144-building town is done in ten days. 8/day left that same city
     * at 51 % after a year, two in-game years for a mechanic the player
     * pays for up front.
     */
    installsPerDay: 15,
    /**
     * Share of a metered building's base load that can wait for surplus.
     * With heatingFlexShare this puts the flexible pool at 11-13 % of
     * the town's load in summer (household load only) and 21-23 % in
     * winter, which moves the served load 10-25 % away from the
     * unshifted line hour by hour. 0.2/0.35 cut import by a further
     * 8 percentage points but made a quarter of all city load flexible
     * and pushed the worst one-tick recovery spike to 1.9-2.3x the
     * unshifted peak.
     */
    householdFlexShare: 0.15,
    /** Share of a metered building's on-site electric heating that can wait (thermal inertia). */
    heatingFlexShare: 0.3,
    /**
     * Hours of flexible demand the backlog may hold before comfort wins.
     * 4 hours recovers 2.1-2.2 % of a full-coverage year's consumption
     * (up to 6.4 % on a single day) and leaves the batteries their job
     * (mean state of charge 0.42 / 0.54 against the paused town's
     * 0.46 / 0.50, and 0.553 against 0.553 on the larger city).
     * 2 hours lets 87 % of all deferred energy overflow
     * under the comfort rule, so the mechanic barely does anything
     * (1.2 %); 6-8 hours grows the backlog to 57_000-77_000 energy units
     * — ten times the town's battery fleet — and drops the mean state of
     * charge to 0.38-0.40, i.e. the pool takes over storage's job.
     */
    backlogHours: 4,
    /**
     * At night the comfort window stretches to an hour past the coming
     * sunrise, at most this many hours, so load deferred in the evening
     * can reach the morning sun instead of overflowing in the dark
     * (comfortWindowHours in smartMeters.ts). The first probe found
     * three quarters of all deferred energy served under the 4-hour
     * comfort rule, because a night is longer than the window. Measured
     * on the 560-building town at full coverage, 20 days, two seeds, 160
     * and 60 batteries: against the fixed 4 hours the stretched window
     * recovers 3.1 % / 2.6 % of load instead of 2.9 % / 2.2 %, burns
     * 4-13 % less biogas, lifts net money 6-27 % and leaves the mean
     * state of charge unchanged (0.715 -> 0.718, 0.772 -> 0.774); on
     * seed 11 deficit ticks fall from 181 to 45 (226 to 66 with 60
     * batteries). The price: the backlog peaks at twice the old bound
     * (500_000 against 245_000) and on seed 7, whose park burns biogas
     * every night, the backlog released at dawn meets a sun that is not
     * up yet — unserved energy rises from 293_000 to 534_000 at the
     * same 300 deficit ticks. A rule that never deferred at night
     * unless sunrise lay within the 4 hours was worse on every figure
     * (biogas +2-8 %, net -2…-15 %): a deferral that overflows in the
     * dark still shifts load off the evening peak into the battery
     * hours. 10 hours reaches sunrise from 21:00 in the default season.
     */
    maxBacklogHours: 10,
    /**
     * Cap on the backlog drained per tick — recovered plus overflow —
     * as a share of the unshifted load, so a shrinking pool empties
     * over several ticks instead of one. The comfort bound scales with
     * the *current* flexible pool, so anything that shrinks that pool
     * at once (buying insulation halves the heating load, a heat plant
     * coming online, storm damage, a mass bulldoze) would otherwise
     * leave the whole backlog above the new bound and serve it in a
     * single tick — a city-wide deficit out of nowhere. 0.35 is above
     * the pool's own share of the load (at most householdFlexShare /
     * heatingFlexShare of it, so under 0.3), which is what guarantees
     * the backlog still shrinks every tick while it sits above the
     * bound instead of stalling at a level it can never drain.
     */
    maxDrainShare: 0.35,
    /** Coverage the flexibleCity goal requires. */
    goalCoverage: 0.8,
  },

  /**
   * Demand response: a contract with the commercial and retail zones
   * under which a share of their base load is shed in a deficit. Called
   * automatically inside the cascade (after biogas, before import)
   * when a call is cheaper than importing at the tick's spot price, or
   * when the shortfall exceeds the import link.
   *
   * Frozen by a 20-day headless probe over two weather seeds
   * (src/sim/_demandResponseProbe.test.ts, deleted after use). The probe
   * city: 288 density-3 buildings in six banded rows, 96 of them
   * commercial and retail, smart meters on, against a 158-plant park (36
   * wind, 36 solar, 64 batteries, 16 biogas, 6 hydrogen) — generation
   * 3_723 EU/tick mean against 2_106 EU of load, so a well-supplied city
   * that still runs dry on a Dunkelflaute: 13-14 of its 20 days need no
   * call at all and the deficits all sit in the dark, calm hours. Every
   * figure below is that city measured against itself with the contract
   * off. (A thinner 122-plant park was measured too, as a stretched
   * city; its numbers are in the spec, but the trajectories part company
   * once a day blacks out hard enough to abandon buildings, because the
   * abandonment roll only draws from the Rng for a chronically troubled
   * building, so the two runs' weather streams desynchronise. The
   * well-supplied city never diverges and is what the values are tuned
   * on.)
   */
  demandResponse: {
    /**
     * Share of the commercial and retail base load the contract may shed.
     * At 0.4 the pool is 212 EU/tick on the probe city — a tenth of its
     * load, and 37 % of the 568 EU mean depth of the deficits it is
     * called into, which is why the contract thins blackouts rather than
     * ending them: 8-10 % fewer deficit ticks over a year (790 -> 711 and
     * 1_505 -> 1_382 on the two seeds), 10-15 % less unserved energy and
     * 8.7-10.2 % less import money. 0.6 buys 14-17 % fewer deficit ticks for
     * 27-29 % more contract money and sheds 60 % of a shop district's base
     * load, which the design prices at nothing (the daily allowance is
     * the only comfort rule); 0.2 halves the effect to 4-6 % fewer
     * deficit ticks, at which point the retainer buys almost nothing.
     * The deep shortfalls stay deep at every share: no plausible pool
     * reaches the spec's hoped-for halving of blackout ticks, because a
     * dark, calm night takes the whole city off its generation, not a
     * tenth of it.
     *
     * The pool itself is shedShare of the businesses' pre-flex base
     * load (businessDemand, read before smart meters shift anything).
     * Under full smart-meter coverage the flexible pool defers part of
     * that same line, so against what the businesses actually draw
     * after the shift the contract can shed up to ≈47 % rather than
     * 40 % — a modelling inexactness, not a bug: the adjusted line
     * stays >= 0.85 x raw while the shed stays <= 0.4 x raw, so nothing
     * goes negative.
     */
    shedShare: 0.4,
    /**
     * Share of the industrial base load the contract may shed. Process
     * load is more flexible than office lighting and IT, and it is the
     * only load of any size on a dark, calm night — the gap the
     * commercial pool could not fill. In the industrial probe the
     * contract with 40 factories in it sheds 192_000 over 20 days
     * against 88_000 for the businesses alone (seed 11) and saves 146
     * deficit ticks instead of 101 (452 -> 306, -32 %; 55 % less
     * unserved energy). On seed 7, over the 16 days before the two
     * runs' weather diverges, it halves the deficit ticks (250 -> 127)
     * where the business pool alone takes 27 % off (120 -> 88). 0.7,
     * measured with the old [4, 9, 16] load, saved another 18 ticks
     * (327 -> 309) for 2_500 more contract money — not worth giving
     * up more of a factory's day.
     */
    industrialShedShare: 0.6,
    /**
     * Retainer per contracted business building and in-game day, paid
     * while the contract runs. 96 businesses at 6 is 576 money a day —
     * 2.4 % of the probe city's daily net income, and 11_520 over a year
     * against a measured import saving of 3_600-5_700 (avoided
     * abandonment was not measured). That is the intended shape: the
     * contract leaves a well-supplied city 4.8-8.6 % behind on the year's
     * net income, so signing it is a decision about reliability, not a
     * free upgrade. The spec's 20 put the retainer at 38_400 a year and
     * left this city 12.0 % behind (and the stretched one up to 21.5 %)
     * — more than the whole mechanic is worth, and the retainer alone
     * was 63 % of the bill.
     */
    retainerPerBuildingPerDay: 6,
    /**
     * Paid per energy unit shed. Below market.importCostPerEnergyUnit, so
     * a call beats importing whenever spot >= activationPrice / importCost
     * (0.5 at these values) — normal and scarce prices, not abundance
     * (market.spotMin clamps the spot at 0.25, though the weather model
     * never actually gets there: the cheapest the link gets is a sunny,
     * windy 11 am, at a factor of ≈0.355-0.3625 depending on the season
     * (import price ≈0.14-0.145) — still well under the 0.2 premium and
     * never spotMin; see the abundance-price test in energy.test.ts).
     *
     * In practice this is a cost knob, not a dispatch knob: the import
     * link carries only market.importCapacity = 60 EU/tick, so nearly
     * every deficit the probe city sees is deeper than the link and the
     * security rule calls the pool whatever the price. The premium
     * therefore decides how much of the call is insurance the city pays
     * for rather than import it avoids — 15_300 of the year's 26_800
     * contract bill on the quiet seed. The spec's 0.3 (threshold 0.75)
     * cost 28 % more for the same shedding — 34_465 instead of 26_816 on
     * that seed; 0.15 would drop the threshold to 0.375 — below every
     * import price the weather model can produce bar the single cheapest
     * hour (0.145), so the contract would be calling businesses even
     * when the regional grid is all but giving energy away.
     */
    activationPricePerEnergyUnit: 0.2,
    /**
     * Hours of full-pool shedding the contract allows per in-game day.
     * 4 rations the mechanic exactly where it is meant to: the probe
     * city spends 9.5-18.5 call hours over a whole 20-day year, uses
     * none at all on 13-14 of the 20 days, and runs the allowance flat
     * out on the two worst winter days. 6 h a day is affordable
     * (454_898 / 292_516 net money against 458_952 / 294_798) and on one
     * seed nearly doubles the blackout aversion (711 -> 648 deficit
     * ticks), but on the other it changes nothing at all (1_382 either
     * way) — so it buys a seed-dependent extra at the price of letting a
     * shop district sit shed for a quarter of the day, and the daily
     * allowance is the only comfort rule the design has. Kept at 4.
     */
    maxCallHoursPerDay: 4,
    /**
     * Cumulative shed energy the loadManager goal requires. A contracted
     * probe city sheds 76_000-110_000 energy units over a 20-day year
     * (77_000-197_000 on the stretched park), so 20_000 is about a
     * quarter of the quietest year: reachable inside one in-game year of
     * holding the contract through a winter, but not on a single windless
     * evening. The spec's 2_000 was one Dunkelflaute day's shedding —
     * the goal would have unlocked with the toggle.
     */
    goalShedEnergy: 20_000,
  },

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
    /**
     * Inertia floor as seconds × load, so an island without machines
     * stays finite. 1 → 2 in the 60-day probe: an idle biogas fleet
     * (ramping after 1 s) held 10 of 33 random trips instead of 3 of
     * 26; an island with no reserve still goes dark.
     */
    minInertiaSeconds: 2,
    inertiaSeconds: { biogas: 4, geothermal: 4, hydro: 3, pumped: 3, tidal: 2 },
    /** The outer grid behind a substation: H seconds × its link support. */
    linkInertiaSeconds: 6,
    /**
     * Primary frequency response of the outer grid through one
     * substation (EU/tick, instant), independent of the import
     * contract: a substation steadies its island even while it imports
     * at full capacity.
     */
    linkSupportPerSubstation: 150,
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
    sheddingTicks: 20,
    blackStartTicks: 60,
    restoreSteps: 4,
    restoreStepTicks: 10,
    bisectionIterations: 12,
    logSize: 20,
  },

  happiness: {
    /** Smoothing factor per tick toward the target happiness. */
    smoothing: 0.02,
    base: 0.75,
    taxPenaltyWeight: 2.0,
    undersupplyPenaltyWeight: 0.6,
    /**
     * Max happiness bonus when every building has a park nearby; the
     * actual bonus scales with the share of buildings within parkRadius
     * (Chebyshev) of any park.
     */
    parksAndLightsBonus: 0.08,
    parkRadius: 6,
    /**
     * Homes within this Chebyshev radius of a factory count as disturbed.
     * In the industrial probe a home band whose two sides stood 3 and 5
     * tiles from the factories counted only its near side (coverage
     * 0.10); moved one tile closer, 2 and 4 tiles, it counted both
     * (0.20). Kept at 4: a street of homes right across from a factory
     * is disturbed, the next block is not.
     */
    industryRadius: 4,
    /**
     * Max happiness penalty when every home has a factory nearby; scales
     * with the share of residential buildings within industryRadius.
     * Above the park bonus, so a factory among the homes costs more than
     * a park next door buys back. In the industrial probe a fifth of the
     * homes sits in reach of the factory band: at 0.1 mean happiness
     * fell 0.019 and 0.014 below the town without industry (seeds 7, 11),
     * the second just short of the 0.015-0.03 aimed for; at 0.12 it falls
     * 0.024 and 0.018 — felt, but a city stays content, so placement
     * is a decision rather than a wall.
     */
    industryPenaltyWeight: 0.12,
    /**
     * Commute penalty: when the average commute takes this factor
     * longer than free flow, happiness starts to suffer (scaled by
     * weight, capped).
     */
    commuteCongestionThreshold: 1.25,
    commutePenaltyWeight: 0.25,
    commuteMaxPenalty: 0.15,
    /** Below this happiness, growth stops entirely. */
    growthMinimum: 0.35,
  },

  cycling: {
    /** A commuter walks when home and work lie this many road tiles apart or fewer. */
    walkTiles: 4,
    /** A commuter cycles when a route over bike lanes / pedestrian streets of at most this many tiles joins home and work. */
    bikeTiles: 20,
  },

  vehicles: {
    /** One visible vehicle per this many (population + jobs). */
    citizensPerVehicle: 18,
    maxVehicles: 220,
    /** Tiles per second at 1x speed. */
    speedTilesPerSecond: 1.6,
    /** Energy drawn per tick by one actively charging vehicle. */
    chargingEnergyPerVehicle: 1.5,
    /** State-of-charge gained per tick while charging (0..1 scale). */
    chargeRatePerTick: 0.0012,
    /** State of charge consumed per road tile driven. */
    batteryDrainPerTile: 0.02,
    /** Below this SoC, smart charging charges regardless of surplus. */
    smartChargeFloor: 0.35,
    /** A hub serves workplaces within this Chebyshev radius. */
    hubRadius: 5,
    /** Vehicles per road tile AND direction (one lane each way) before followers must wait. */
    maxPerRoadTile: 2,
    /**
     * Ticks a blocked vehicle waits before it squeezes past anyway. Breaks
     * gridlocks (rings of full tiles) that would otherwise never clear.
     */
    maxWaitTicks: 40,
    /** Vehicles per lane on an avenue tile. */
    avenueMaxPerTile: 4,
    /** Avenue tiles are driven this much faster than streets. */
    avenueSpeedFactor: 1.5,
    /** Route cost multiplier applied per tile at full traffic load. */
    routeLoadPenalty: 2,
    /** Traffic load smoothing per tick (EMA weight of the current tick). */
    trafficLoadSmoothing: 0.05,
    /**
     * Commuting: vehicles drive home -> workplace in the morning and
     * back in the evening (hours of the in-game day). Departures are
     * spread over the window so traffic ramps up naturally.
     */
    commute: {
      morningStartHour: 6.5,
      eveningStartHour: 17.25,
      departureWindowHours: 1.5,
    },
    /** Vehicles one charging hub can serve simultaneously. */
    vehiclesPerHub: 25,
  },

  weather: {
    /** How fast cloud cover drifts (per tick). */
    cloudDrift: 0.003,
    windDrift: 0.002,
    /**
     * Multi-day pressure systems ("fronts") slowly shift the mean the
     * short-term weather noise reverts to. Two incommensurate periods per
     * quantity so calm sunny spells and dark doldrums (Dunkelflaute)
     * emerge naturally when the waves align. Periods in in-game days.
     */
    fronts: {
      cloud: { periodsDays: [2.6, 4.3] as const, amplitudes: [0.28, 0.12] as const, base: 0.45 },
      wind: { periodsDays: [3.4, 5.7] as const, amplitudes: [0.3, 0.1] as const, base: 0.5 },
    },
  },

  seasons: {
    /** A year has seasonsPerYear × daysPerSeason in-game days. */
    daysPerSeason: DAYS_PER_SEASON,
    /** Seasonal mean temperature swings between these (°C). */
    winterLow: -4,
    summerHigh: 24,
    /** Year phase of the warmest seasonal mean (late summer lag). */
    warmestPhase: 0.35,
    /** Diurnal cycle: ± this many °C, coldest at coldestTime (fraction of day). */
    diurnalAmplitude: 3,
    coldestTime: 0.2,
    /** Overcast daytime is cooler by up to this many °C. */
    cloudDamping: 2,
    /** Day length in hours at the shortest and longest day. */
    dayLengthHours: { shortest: 9.5, longest: 14.5 },
    /** Year phase of the longest day. */
    longestDayPhase: 0.3,
    /** Sun elevation factor at the shortest day (1 at the longest). */
    winterSolarStrength: 0.45,
    /** Front base offsets: +amplitude in winter, −amplitude in summer. */
    cloudBiasAmplitude: 0.12,
    windBiasAmplitude: 0.12,
    /** Precipitation below this temperature falls as snow (°C). */
    snowTemperature: 0,
    /** Snowpack melts above this temperature, meltRate per tick per °C. */
    meltTemperature: 2,
    meltRate: 0.0001,
    heating: {
      /** No heating above this temperature; full heating heatingRange below it. */
      comfortTemperature: 16,
      heatingRange: 20,
      /** Heating load at full cold as a multiple of the zone's base consumption. */
      weightByZone: {
        [Zone.Residential]: 0.8,
        [Zone.Commercial]: 0.45,
        [Zone.Retail]: 0.45,
        [Zone.Industrial]: 0.3,
      } as Record<Zone, number>,
      /** Heating multiplier once building insulation is bought. */
      insulationFactor: 0.5,
    },
    cooling: {
      /** No cooling at or below this temperature; full cooling coolingRange above it. */
      comfortTemperature: 20,
      coolingRange: 8,
      /** Cooling load at full heat as a multiple of the zone's base consumption. */
      weightByZone: {
        [Zone.Residential]: 0.26,
        [Zone.Commercial]: 0.45,
        [Zone.Retail]: 0.45,
        [Zone.Industrial]: 0.3,
      } as Record<Zone, number>,
      /** Cooling multiplier once building insulation is bought. */
      insulationFactor: 0.5,
    },
  },

  services: {
    fire: {
      /** Chebyshev radius (tiles) a fire station covers. */
      radius: 7,
    },
    police: {
      /** Chebyshev radius (tiles) a police station covers. */
      radius: 8,
    },
    /** Energy drawn per tick by one connected station. */
    stationConsumption: 2,
    /** Police consequences (happiness, tax) apply from this population on. */
    minPopulation: 100,
    /** Tax multiplier for buildings without police coverage. */
    uncoveredTaxFactor: 0.7,
    /** Max happiness penalty when no building has police coverage. */
    policePenaltyWeight: 0.1,
    /** Coverage share (per service) the safe-city goal requires. */
    goalCoverage: 0.9,
  },

  /**
   * Tuned from a headless probe (scripts/disaster-probe.mjs, deleted after
   * use): eight seeds x three intensity levels x 20 in-game days, on one
   * scripted city per seed grown for a warm-up year with the disasters off
   * — ~700 residents, ~95 buildings, ~130 power-line tiles, 8 turbines /
   * 8 solar farms / 4 batteries / biogas / hydrogen, one fire station
   * covering 30-64 % of the buildings, and a riverside quarter of ~30 lots
   * in the floodplain.
   *
   * What the numbers below buy at intensity 1 (per 20 in-game days, mean
   * over the eight seeds):
   *
   *   storms  4.3 (one every 4.7 days), 58 damaged tiles and 2_390 money
   *           each, 17 of 34 ridden out with no deficit tick at all and
   *           the stormProof goal reached by all eight cities
   *   fires   4.1 (one every 4.9 days), 4 of 5 fires that started on
   *           covered ground stayed a single tile, against uncovered ones
   *           spreading over 18 tiles
   *   floods  1.3, seven of ten of them in the first three days of spring
   *           (the melt peak), ~14 damaged tiles and 1_810 money each
   *   repairs 13_110 against 207_750 of tax income = 6.3 %, with the
   *           treasury still gaining 3_410/day
   *
   * Per 20 days at intensity 0.5 / 1 / 1.6 the counts came out as storms
   * 2.5 / 4.3 / 4.6, fires 2.9 / 4.1 / 5.9, floods 0.6 / 1.3 / 1.4, and
   * the repair bill as 5.3 % / 6.3 % / 7.4 % of tax income: rising at
   * every step, but the storm's 1 → 1.6 step is nearly flat, because the
   * kinds are rolled in order with a shared `cooldownTicks` and once
   * events are frequent the cooldown, not the risk, is the limit. Read
   * these counts as Poisson samples: eight seeds is 34 storms, so ±6 is
   * noise, and the per-season split is noisier still (see
   * `storm.winterFactor` for the noise-free answer on seasonality).
   */
  disasters: {
    /**
     * Ticks after one event is scheduled before another may be rolled
     * (half an in-game day), so a storm, a fire and a flood never pile
     * onto the same evening by accident.
     *
     * It also holds the realised event counts well under what the risks
     * alone predict — measured ~0.75x for storms and ~0.4x for floods
     * (which are rolled last, so a storm or fire usually claims the
     * cooldown first). Raise any baseRisk with that discount in mind.
     */
    cooldownTicks: 480,
    repair: {
      /** Damage points a tile heals per tick (1 point = 1 tick of work). */
      pointsPerTick: 1,
      /**
       * Money per healed damage point. Was 0.5. The storm's strike count
       * came down when `hitsPerTick` became a real rate (80 tiles a storm
       * to 58) and the flood stopped writing off everything it touched, so
       * the whole bill fell to 4.5 % of tax income; 0.7 puts it back at
       * 6.3 % over 20 days with one storm costing ~2_390 and one flood
       * ~1_810 — a day or two of a healthy city's net income, paid in one
       * go. Measured at 5.3 % / 6.3 % / 7.4 % across the three intensity
       * levels, with the treasury still gaining ~3_400/day.
       */
      costPerPoint: 0.7,
    },
    /** Happiness: standing penalty weight on the damaged-building share. */
    damagedPenaltyWeight: 0.35,
    /** Happiness: acute penalty while any event is active. */
    activeEventPenalty: 0.05,
    storm: {
      /**
       * Risk per tick at the highest wind mean, before the intensity
       * scale. Was 0.0008, which gave one storm every 10 in-game days —
       * too rare to be the headline event. The probe integrates
       * `sum(stormRisk / baseRisk)` to ~2_950 per 20 days, so 0.002 lands
       * a storm every 4.7 days measured (every 8.0 at intensity 0.5,
       * every 4.3 at 1.6 — see the block comment on why that last step is
       * nearly flat).
       */
      baseRisk: 0.002,
      /** Front wind mean from which a storm becomes possible at all. */
      windThreshold: 0.6,
      /**
       * Risk factor in winter. Confirmed by the probe's storm almanac,
       * which integrates the risk over a year with no city and no rng and
       * so answers "more often in winter" free of event-count noise:
       * winter carries 42.4 % of the year's storm risk against autumn's
       * 29.5 %, spring's 18.7 % and summer's 9.4 %. That is 1.7x the
       * uniform share — this factor plus the seasonal wind bias.
       */
      winterFactor: 1.5,
      /**
       * Warning lead and duration in ticks (4 h / 3 h), both as the spec
       * asks. An earlier pass shortened the storm to 2 h to cut how much
       * it wrecked, because `hitsPerTick` was inert: it rounded up to one
       * strike per tick, `targets` never offers the same tile twice, and
       * so a storm damaged exactly `durationTicks` tiles whatever its
       * severity or the city's size. The rate is a real rate now (see
       * `hitsPerTick`), so the duration is free to be the storm's length
       * again rather than its blast radius.
       */
      warnTicks: 160,
      durationTicks: 120,
      severityRange: [0.4, 1] as const,
      /**
       * Added to the wind speed while the storm blows (× severity). Was
       * 0.6: since a storm only rolls above `windThreshold`, that pushed
       * even the mildest storm past `energy.windCutOutSpeed` and the whole
       * fleet feathered every time. At 0.35 severity decides — measured
       * 27 % of storm ticks in deficit and 17 of 34 storms ridden out with
       * none at all, so `stormProof` was reached by all eight probe cities
       * at every intensity level. (Half the storms costing a deficit tick
       * is the price of the 3 h duration: a longer cut-out drains more
       * storage than the 2 h version this was first measured at, where 23
       * of 35 came through clean.)
       */
      gust: 0.35,
      /**
       * Tiles struck per tick at severity 1 — a rate, and deliberately
       * below one: `strikesThisTick` differences a running total, so 0.7
       * strikes on seven ticks in ten instead of rounding up to every
       * tick. Was 3, with a `max(1, …)` floor that made severity irrelevant
       * to a storm's breadth; at 3 hits over 120 ticks a storm damaged all
       * ~250 damageable tiles of this city at once (measured 206-218) and
       * ground the population from ~690 to ~500 over 20 days.
       *
       * At 0.7 over 120 ticks severity decides the footprint: 33 tiles at
       * the mildest severity, 84 at the worst, measured mean 58 — about a
       * quarter of this city's damageable tiles, repaired in ~90 ticks
       * (2 in-game hours) of parallel work for ~2_390 money.
       */
      hitsPerTick: 0.7,
      /**
       * Draw weights of the target pool. Unchanged, but worth knowing what
       * they mean once a city is wired: line tiles outnumber everything
       * else (~130 against ~95 buildings, 8 turbines and ~14 other plants
       * here), so ~78 % of strikes land on pylons and a storm reads as a
       * grid event. That is why the aftermath is islanded districts rather
       * than rubble.
       */
      weights: { line: 4, turbine: 4, plant: 2, building: 1 },
      /**
       * Damage points per strike, before severity. Unchanged: at the
       * measured mean severity of ~0.7 a storm writes ~4_400 points over
       * its 80 tiles, so the wreckage is cleared in ~90 ticks (2 in-game
       * hours) of parallel repair for ~2_180 money.
       */
      damage: { line: 90, turbine: 120, plant: 60, building: 30 },
    },
    fire: {
      /**
       * Confirmed (not changed): the probe integrates
       * `sum(fireRisk / baseRisk)` to ~2_500 per 20 days, and 0.0022
       * lands 4.1 fires per 20 days measured — one every 4.9 in-game days
       * — against 2.9 at intensity 0.5 and 5.9 at 1.6.
       *
       * Fires are rolled after storms, and one event per tick claims the
       * shared `cooldownTicks`, so raising the storm risk measurably
       * crowds fires out: an earlier pass that tripled `storm.baseRisk`
       * alone left the fire count flat at 3.1 between intensity 0.5 and 1
       * even though the fire risk itself had doubled. Budget the two
       * together rather than one at a time.
       */
      baseRisk: 0.0022,
      /** Fires strike without warning — that is why fire stations pay off. */
      warnTicks: 0,
      /** Hard cap (~2 h): nothing burns forever. */
      durationTicks: 80,
      severityRange: [0.5, 1] as const,
      /** Temperature (°C) at which the city starts drying out, and the span to full dryness. */
      dryTemperature: 8,
      dryTemperatureSpan: 14,
      /** Cloud cover from which nothing is dry any more. */
      dryCloudCeiling: 0.6,
      /**
       * Ignition draw weight per density level, covered and uncovered.
       * Were 1 and 4. The ratio is what matters and it is unchanged — a
       * covered lot is a quarter as likely to catch — but the absolute
       * size does too: `fireCandidates` also puts every mature forest tile
       * in the pool at weight 1, and a 64×64 map carries several hundred
       * of them. At 1/4 the buildings were only ~30 % of the pool, so the
       * measured damage was 0.7 tiles per fire: almost every fire was a
       * woodland fire that cleared trees and cost the city nothing. At
       * 3/12 the city is about half the pool and a fire damages 3.8 tiles.
       */
      coveredIgnitionWeight: 3,
      uncoveredIgnitionWeight: 12,
      /**
       * Candidate pool size at which the exposure factor saturates at 1.
       * Was 400, which the forest alone exceeds on any map — the factor
       * was a constant 1 and did nothing. The probe measures ~2_030 for a
       * mid-game city plus its woods, so 2_000 keeps the risk of this
       * reference city where it was (exposure ~1) while a young, small or
       * sparsely wooded city genuinely burns less often, which is what
       * this factor is for.
       */
      exposureSaturation: 2_000,
      /**
       * Ticks one tile burns; a covered tile loses this many per tick
       * instead of one. `extinguishCovered` was 4 (a 6-tick burn), which
       * held covered fires to a single tile 5 times out of 7; at 6 (a
       * 4-tick burn) the probe measured 5 of 6 at intensity 1 and 10 of 10
       * at 1.6, against uncovered fires spreading over 10-15 tiles.
       */
      burnTicks: 24,
      extinguishCovered: 6,
      /** Per-neighbour ignition chance per tick (× severity). */
      spreadChance: 0.06,
      spreadChanceCovered: 0.01,
      /** Damage points a burning tile takes per tick (× severity). */
      damagePerTick: 4,
    },
    flood: {
      /**
       * Was 0.0018. The flood is the one kind whose count does not follow
       * its risk: the risk lives in two short flow peaks a year, and
       * within a peak the 480-tick cooldown lets at most one or two
       * through, so raising this mostly makes the spring flood *certain*
       * rather than frequent. Measured 1.3 floods per 20 days at 0.0016 —
       * seven of ten of them in the first three days of spring — against
       * 0.6 at intensity 0.5 and 1.4 at 1.6.
       */
      baseRisk: 0.0016,
      /** River flow from which a flood becomes possible. */
      flowThreshold: 0.75,
      /**
       * Risk factor while a snowpack is melting. Was 2, which left only
       * 69 % of the year's flood risk in the melt and sprinkled the rest
       * over the autumn rains. At 4 the melt carries 73 % of it (probe:
       * 937 of a 1_290 risk integral), which is what "roughly once per
       * spring melt" means; the autumn peak survives as the rarer second
       * chance, not as a second season of floods.
       */
      meltFactor: 4,
      /**
       * Warning lead and duration in ticks (6 h / 8 h), both as the spec
       * asks. An earlier pass cut the flood to 4.5 h because `addDamage`
       * floored every call at one point, so anything under water for more
       * than MAX_DAMAGE ticks was written off whatever `damagePerTick`
       * said. `floodSpec.apply` accumulates a sub-point rate itself now,
       * so the duration is the flood's length again.
       */
      warnTicks: 240,
      durationTicks: 320,
      severityRange: [0.4, 1] as const,
      /**
       * Elevation levels the water rises above its bed at severity 1
       * (`max(1, round(maxRise * severity))`, so 1 at the mildest flood and
       * 2 at the worst) — and, because `floodArea` spends one level of head
       * per tile of land it crosses, also how many tiles it reaches over
       * dead-flat ground. The single dial on the floodplain: there is no
       * separate lateral limit, which is what keeps the area monotone in
       * severity (verified over 16 seeds x severity 0.01..1.00 in 0.01
       * steps, no step losing a tile).
       *
       * Measured floodplain at 2: 32 tiles at the mildest severity up to
       * 235 at the worst, i.e. 0.9-6.5 % of a map's land, in a band along
       * the river and the lake.
       */
      maxRise: 2,
      /**
       * Damage points per tick (× severity), plus this much per level of
       * depth. Was 2, which said "a flood is a strike every tick" and, with
       * addDamage's old one-point floor, could not say anything else — each
       * flood saturated every tile it covered at MAX_DAMAGE (measured
       * exactly: 255 x 41 tiles). At 0.8 standing water is a soak: a tile
       * at the edge of the plain ends around 180 points after 8 hours and
       * is repairable, while the deep middle still saturates. Measured
       * ~186 points over ~14 damaged tiles = ~1_810 money a flood.
       */
      damagePerTick: 0.8,
      depthFactor: 0.5,
    },
  },

  deliveries: {
    /** Vans stationed at one depot. */
    vansPerDepot: 3,
    /**
     * Shops one tour visits at most. Tuned down from 5 by the headless
     * balance probe: at 5 stops a single depot still served 30 shops
     * across a whole shopping street, so a second depot was never worth
     * building.
     */
    stopsPerTour: 3,
    /** Route cost from the depot a stop must be within (tiles on empty streets). */
    maxRouteTiles: 60,
    /** Hours of the in-game day in which tours may start. */
    windowStartHour: 7,
    windowEndHour: 19,
    /** Ticks a van spends at the depot between tours. */
    turnaroundTicks: 20,
    /** Ticks a van unloads at a stop. */
    unloadTicks: 8,
    /** Ticks a van loads at a factory before its shop leg. */
    loadTicks: 8,
    /**
     * Paid per tour a depot starts without a powered factory in reach:
     * the goods are imported. In the industrial probe eight depots keep
     * 80 shops fully supplied on 27 tours a day; without factories every
     * tour imports, 6_500 over 20 days (325 a day, 0.7 % of the town's
     * net income), and with the factory band in reach not one does. The
     * fee pays back the 200 money of zoning 40 factory tiles in under a
     * day on its own; a 10-20-day payback would need a fee near 1,
     * which makes imported goods free, so the fee stays a steady nudge
     * and the localGoods goal is the carrot. The factories' energy bill,
     * not the fee, decides whether a band pays (see jobsByZoneAndDensity).
     */
    importFeePerTour: 12,
    /** Vans drive this fraction of the car speed (streets and avenues alike). */
    speedFactor: 0.8,
    /** A van needs at least this state of charge to start a tour. */
    minTripCharge: 0.3,
    /** Energy drawn per tick by one charging van. */
    chargingEnergyPerVan: 3,
    /** State of charge gained per tick while charging (0..1). */
    chargeRatePerTick: 0.0012,
    /** A shop counts as supplied for this long after a delivery. */
    supplyWindowDays: 1.5,
    /** The overlay and inspector call a shop "due" after this long. */
    dueAfterDays: 1,
    /** Share of shops that must be supplied for the well-stocked goal. */
    goalSuppliedShare: 0.95,
    /** Retail buildings the well-stocked goal requires. */
    goalMinShops: 20,
    /** Shops the localGoods goal requires, with at least goalSuppliedShare of them supplied. */
    goalLocalMinShops: 10,
    /** Factories the localGoods goal requires. */
    goalLocalMinFactories: 3,
  },

  transit: {
    /** Buses stationed at one depot. */
    busesPerDepot: 3,
    /** Stops one tour visits at most. */
    stopsPerTour: 5,
    /** Route cost from the depot a stop must be within (tiles on empty streets). */
    maxRouteTiles: 60,
    /** Hours of the in-game day in which tours may start. */
    windowStartHour: 5,
    windowEndHour: 23,
    /** Ticks a bus spends at the depot between tours. */
    turnaroundTicks: 12,
    /** Ticks a bus halts at a stop. */
    dwellTicks: 6,
    /** Buses drive this fraction of the car speed (streets and avenues alike). */
    speedFactor: 0.8,
    /** A bus needs at least this state of charge to start a tour. */
    minTripCharge: 0.3,
    /** Energy drawn per tick by one charging bus. */
    chargingEnergyPerBus: 4,
    /** State of charge gained per tick while charging (0..1). */
    chargeRatePerTick: 0.0012,
    /** A stop counts as served for this long after a bus halted there. */
    serviceWindowDays: 0.4,
    /** The overlay and inspector call a stop "due" after this long. */
    dueAfterDays: 0.28,
    /** Road tiles within this Chebyshev radius of a served stop are covered. */
    stopRadius: 4,
    /** Share of commuters that must ride for the modal-shift goal. */
    goalRiderShare: 0.3,
    /** Population the modal-shift goal requires. */
    goalMinPopulation: 300,
  },

  rail: {
    /** Trains one yard fields for its network. */
    passengerTrainsPerYard: 2,
    freightTrainsPerYard: 1,
    /** Stations a passenger tour visits at most. */
    stationsPerTour: 4,
    /** Unloading terminals a freight tour visits at most (after its one loading halt). */
    terminalsPerTour: 2,
    /** Hours of the in-game day in which tours may start. */
    windowStartHour: 5,
    windowEndHour: 23,
    /** Ticks a train waits at the yard between tours. */
    turnaroundTicks: 16,
    /** Ticks a passenger train halts at a station. */
    dwellTicks: 8,
    /** Ticks a freight train halts to load / unload. */
    loadTicks: 12,
    unloadTicks: 12,
    /**
     * Tiles per second at 1x speed. Trains carry the remainder of a
     * tick's step across tile centres (see `advanceTrain`), so this is
     * the real train speed. Cars snap at each tile centre and lose the
     * remainder instead (see `advanceAlongPath`), so they effectively
     * run about 0.33 tiles/tick at 1x even though
     * `BALANCE.vehicles.speedTilesPerSecond` is 1.6 — making the train
     * about 2.4x faster than a car in practice, not exactly twice.
     * 3.2 tiles/s is 0.8 tiles a tick at 1x. The railway probe kept
     * this value as configured and did not retune or measure it; its
     * effect on the rider share is untested.
     */
    speedTilesPerSecond: 3.2,
    /** A station counts as served for this long after a train halted there. */
    serviceWindowDays: 0.5,
    /** The overlay and inspector call a station "due" after this long. */
    dueAfterDays: 0.35,
    /**
     * Road tiles within this Chebyshev radius of a served station are
     * covered. Frozen at 8 by the railway probe (two districts 40 tiles
     * apart, 25x14 and 29x10 tiles, one seed-year, seeds 7 / 11): one
     * station per district covers 0.41 / 0.38 of the cross-town
     * commuters and 0.39 / 0.36 ride; radius 10 would lift that to
     * 0.59 / 0.54, a bare majority, while two stations per district at
     * radius 8 cover all of them and 0.92 / 0.94 ride. A station stays
     * a neighbourhood (twice a bus stop's radius) and placing the
     * second one stays the player's decision.
     */
    stationRadius: 8,
    /** Factories and depots within this Chebyshev radius of a terminal are its customers. */
    freightRadius: 6,
    /**
     * Catenary load per running train per tick (compare: a charging bus
     * draws 4). Frozen unchanged by the railway probe: the two passenger
     * trains drew 90_000-92_000 EU a year, their marginal import 1_400
     * on a well-stored island, while the commuters they carried left
     * 1.4 million EU of charging undone and the island's import fell by
     * 7_700-9_300 (evening charging peak 132 -> 59 and 104 -> 49,
     * commute congestion 1.17 -> 1.01 and 1.22 -> 1.02). The freight
     * train adds 70_000 EU and 1_300 of import for the 1_044 of goods
     * fees it saves. With the yard on the biogas-burning island instead
     * the same trains cost 24_500 (biogas and import), stand stalled in
     * 16 % of their running ticks against 2-4 %, and their island
     * sees 1_870-1_885 deficit ticks between 17 h and 22 h against the
     * well-stored one's 118-255 — the designed signal to put the yard
     * on the well-stored island.
     */
    tractionLoadPassenger: 5,
    tractionLoadFreight: 8,
    /**
     * A train this far from a level crossing along the track closes it:
     * the barriers come down (render/railMesh.ts) and road traffic waits
     * (sim/crossings.ts). Probe on a town whose every commute crosses the
     * track, two trains running, over two in-game days: at three tiles a
     * crossing is shut 17-19 % of all ticks and the commute congestion
     * rises 3-8 % (worst tick 6-15 %) with mean happiness unmoved; at
     * 1.5 tiles it is 9-11 % of ticks and 2-5 %. Three it is: half that
     * gives barely a second of warning to watch at 1x speed, and the
     * measured cost is a nuisance, not a penalty.
     */
    crossingApproachTiles: 3,
    /** … and only while the train is this close to the track's centre line. */
    crossingLateralTiles: 0.6,
    /**
     * Distance between a wagon and the locomotive (while pulling, behind
     * it; while pushing after a reversal, ahead of it), centre to centre,
     * in tiles: half a locomotive (0.26) plus half a wagon (0.25) plus a
     * coupler's slack, so the two carriages run coupled instead of a
     * body-length apart. The drawn lengths live in render/vehicles/models.ts,
     * whose test holds this value to them.
     */
    wagonGap: 0.55,
    /** Wagons behind a passenger locomotive (drawn; the sim trails them along the track). */
    passengerWagons: 3,
    /** Wagons behind a freight locomotive. */
    freightWagons: 4,
  },

  traffic: {
    /** Congestion factor (commute time over free flow) up to which traffic counts as flowing. */
    flowing: 1.15,
    /** Above this factor the HUD calls it a jam. */
    jammed: 1.5,
    /** Population the free-flow goal requires. */
    goalMinPopulation: 300,
  },

  goals: {
    districtGrid: {
      /** Islands with at least this many buildings need a substation for the districtGrid goal. */
      minBuildings: 20,
    },
    railCity: {
      /** Population the railCity goal requires. */
      minPopulation: 300,
      /** Share of commuters riding the train for the railCity goal. */
      riderShare: 0.15,
    },
    activeCity: {
      /** Population the activeCity goal requires. */
      minPopulation: 150,
      /** Share of commuters walking or cycling for the activeCity goal. */
      share: 0.25,
    },
  },
  scenarios: {
    /** Cash (money on hand, debt ignored) at or below which any scenario is lost. */
    bankruptMoney: -5_000,
    /** Longest metric window any scenario uses; samples beyond it are dropped. */
    maxSamples: 365,
    island: {
      seed: 11,
      size: 48,
      startingMoney: 30_000,
      deadlineDays: 4 * DAYS_PER_SEASON,
      /**
       * Probe (2026-10-17, scripted plan: wind, solar and batteries bought
       * from income, two new blocks zoned): the town grew to 448 residents.
       * About 80 % of that. Was 300.
       */
      population: 360,
      /**
       * The deficit window is the closing season — winter, since the run
       * starts in spring. The probe's plan ran 554 deficit ticks in it;
       * the limit is about 1.5 times that. Was 0 over 30 days, which no
       * plan without an import link met: the window spanned the whole
       * 20-day run, the first night and the winter included.
       */
      deficitWindowDays: DAYS_PER_SEASON,
      maxDeficitTicks: 800,
    },
    dunkelflaute: {
      seed: 12,
      size: 48,
      startingMoney: 20_000,
      deadlineDays: 90,
      /**
       * Over the whole run. Probe (2026-10-17): a plan reinvesting all
       * income in wind and batteries ran 3_614 deficit ticks, 2_533 of
       * them in the first 20 days before the fleet was built; about
       * 1.5 times that. Was 200, which that plan missed by 18 times.
       * Ignored, the town runs ~52_000 and shrinks to 360 residents.
       */
      maxDeficitTicks: 5_400,
      /**
       * About 90 % of the stamped start population (573, confirmed by the
       * probe): residents may not leave. The planned run ended at 643.
       */
      population: 510,
    },
    oldTown: {
      seed: 13,
      size: 48,
      startingMoney: 35_000,
      deadlineDays: 180,
      /**
       * Confirmed by the probe (2026-10-17): lines along the roads, solar,
       * wind and batteries bought from income (no substation: imports
       * bankrupted the first plan) end at 1.00 supplied and 1.00
       * renewable. Ignored, the town stays dark (0.00).
       */
      suppliedShare: 0.95,
      renewableShare: 0.8,
    },
    stormSeason: {
      seed: 14,
      size: 48,
      startingMoney: 25_000,
      disasterScale: 1.6,
      deadlineDays: 120,
      /**
       * Confirmed by the probe (2026-10-17): a second line, a fire
       * station, and batteries, solar and wind near the town bought from
       * income ran 189 deficit ticks in the last 30 days (limit about 1.5
       * times that), and its worst day was 0.59 supplied. Ignored, the
       * town falls under minSuppliedShare on day 8.
       */
      maxDeficitTicks: 300,
      deficitWindowDays: 30,
      minSuppliedShare: 0.5,
    },
  },
  /**
   * City ordinances: each costs `dailyCost` a day in administration,
   * moves happiness by `happiness` while active and changes one sim
   * parameter.
   *
   * Tuned by a headless probe: the dunkelflaute scenario town (48x48,
   * solar only, autumn) given a substation so shortfalls become imports,
   * smart-meter rollout on, 10 days to settle, then 20 days measured per
   * ordinance. Without a policy it averages 0.41 happiness, ~6_800 tax
   * and ~20_400 import cost a day; run-to-run noise in import cost is
   * ~300 a day, so the savings below are only 1-2x the noise. Every
   * ordinance (and every pair) costs far below a day's tax income.
   */
  policies: {
    /**
     * Unchanged. The stamped town is full, so in 20 days only 1 building
     * spawned under the mandate; with an extra residential block zoned
     * 5 spawned (11 with the speed limit on). The +2 peak each is lost in
     * the weather noise of rooftop generation (±2_000 a day between runs
     * without a policy), so no import saving is measurable at this size.
     * Probe cost on the zoned run: 77.5 a day including subsidies.
     */
    rooftopPvMandate: {
      dailyCost: 40,
      happiness: -0.02,
      /** Paid once per building that spawns under the mandate. */
      subsidyPerBuilding: 150,
      /** Rooftop peak of a density-1 building built under the mandate. */
      mandatePeakDensity1: 2,
    },
    /**
     * dailyCost 30 -> 60. Without smart meters (plain cars) evening
     * (18:00-22:00) charging falls 60 -> 41 per tick (-32 %) and the
     * night share of charging rises 0.64 -> 0.78. With every building
     * metered the cars already follow the surplus, so only the larger
     * flex share acts: deferred load 54_000 -> 62_000 a day, import cost
     * -590 a day (-2.9 %); 60 is ~10 % of that saving.
     */
    nightTariff: {
      dailyCost: 60,
      happiness: 0.02,
      nightStartHour: 22,
      nightEndHour: 6,
      /** Multiplies smartMeters.householdFlexShare. */
      flexShareFactor: 1.5,
    },
    /**
     * dailyCost 10 -> 50, happiness -0.03 -> -0.02. Charging energy
     * -5.7 % metered (22_400 -> 21_100 a day) and -11 % unmetered
     * (31_900 -> 28_400), commute congestion 1.02 -> 1.07 (1.03 -> 1.10
     * unmetered), import cost -360 to -440 a day; 50 is 11-14 % of it.
     * At -0.03 the metered run averaged 0.38 and lost a third of its
     * residents (643 -> 430); at -0.02 it averages 0.39 and keeps 643.
     */
    speedLimit: {
      dailyCost: 50,
      happiness: -0.02,
      speedFactor: 0.75,
      drainFactor: 0.8,
    },
    /**
     * dailyCost unchanged, happiness -0.03 -> -0.02. With the rollout
     * started at the same time, metered buildings after 5 days rise
     * 75 -> 111 of 111 (full coverage ~3 days earlier) and the city pays
     * half of 111 x 60; no import saving shows above the noise. The worst
     * pairs stay above growthMinimum (0.35): speed limit + mandate 0.39,
     * PV mandate + speed limit 0.37 on average.
     */
    smartMeterMandate: {
      /**
       * Standing cost of the ordinance: still charged while the rollout is
       * paused or coverage is full (only the unrest stops then).
       */
      dailyCost: 20,
      /** Applies only while the rollout runs and metered coverage is below 1. */
      happiness: -0.02,
      installFactor: 2,
      /** Share of costPerMeter the city pays; households pay the rest. */
      cityCostShare: 0.5,
    },
  },

  /**
   * Credit, overdraft interest, the credit rating, the renewable
   * investment grant and the grid fee (see src/sim/finance.ts). Rates
   * are per in-game year (seasons × daysPerSeason days) and applied per
   * tick as simple interest on the outstanding amount.
   *
   * Tuned by a headless probe (2026-10-19): the dunkelflaute scenario
   * town (48x48, 643 residents, ~6_800 tax a day at the default rate, its
   * 14 solar farms and battery) given a substation and a starter fleet —
   * 8 wind turbines + 4 batteries ("supplied") or 4 + 2 ("import-heavy")
   * — over 20 days (one year) on 8 weather seeds, the random draws
   * re-seeded per tick so every variant of a seed sees the same weather.
   * Daily operating income swings from -21_000 (calm, importing) to
   * +7_000 (windy, exporting); over the year the supplied town averages
   * +300 a day (a 16 + 8 fleet +1_300), the import-heavy one -3_000.
   */
  finance: {
    credit: {
      /** Amortising: an equal principal share per tick, repayable early without fee. */
      loan: {
        amounts: [5_000, 10_000, 20_000],
        termDays: 10,
        ratePerYear: 0.08,
        repayable: true,
      },
      /**
       * Interest only; the full principal is due at maturity. Measured:
       * a 50_000 bond taken as soon as it was on offer (after two days on average)
       * and spent on 10 plants (~32_000 of wind and batteries) ended the
       * year at net worth 1_800 in the import-heavy town against 1_300
       * for the same plants bought from cash as it came in (baseline
       * -45_900); a 16-plant build -5_800 against -7_100. In the supplied
       * town the cash build catches up within days and the bond's
       * interest (2_250 a year) cancels the head start: 13_600 against
       * 14_100 (baseline 25_600). Borrowing to build past the town's
       * demand loses — 100_000 on 25 plants ended at -60_000, the surplus
       * only earns the export price.
       */
      bond: { amounts: [50_000, 100_000], termDays: 40, ratePerYear: 0.05, repayable: false },
      /** Credits open at once. */
      maxCredits: 4,
      /**
       * Total debt may not exceed this many days of average income
       * (averageDailyIncome: the rating window's mean with days not yet
       * played counted as 0, so one windy first day — 5_000 in the probe —
       * opens no bond). A new city gets 30_000 of loans; the smallest
       * bond needs 1_667 a day, the largest 3_333. The supplied town's
       * first five days averaged 1_800-5_600 on 6 of 8 seeds: the 50_000
       * bond came on offer after 2-3 days, the 100_000 one after ~11. A
       * town importing at a loss (-9_500 a day) never gets a bond — it
       * borrows loans: 20_000 + 10_000 after the first day for 9 plants ended at
       * 3_100 in the import-heavy town, ahead of cash (1_300).
       */
      debtCapDays: 30,
      /** Income floor for the debt cap and the rating, so a new city can borrow. */
      minIncomeBase: 1_000,
      /**
       * Sanity bound for credits read from a save: a principal above this
       * multiple of the largest amount on offer is dropped as corrupt
       * (headroom for amounts trimmed by a later balance change).
       */
      savedPrincipalFactor: 10,
    },
    /**
     * Charged on a negative treasury. Measured: a 20_000 loan burnt on
     * nothing put the supplied town 21_500 behind its baseline at the
     * year's end (25_600 -> 4_100) and down to D in 3 of 8 seeds.
     */
    overdraftRatePerYear: 0.25,
    rating: {
      /** Trailing days of operating income the rating averages. */
      windowDays: 5,
      /** Added to the base rate of new credit; D gets none. */
      spread: { A: 0, B: 0.02, C: 0.05 },
      /** Highest debt per rating, in days of average income. */
      maxDebtRatio: { A: 10, B: 20, C: 30 },
      /** Most consecutive days ending in the red per rating. */
      maxOverdraftDays: { A: 0, B: 1, C: 3 },
    },
    grant: {
      /**
       * Grant money per in-game year: about three solar farms' build
       * price — the 30 % grant on ~11 solar farms or 3 wind turbines — so
       * it helps the first build-out and fades as the city grows. Was
       * 15_000, which never ran dry for a small city (10 plants drew
       * ~11_000) and acted as a flat 30 % discount. Measured with a cash
       * build buying wind and batteries whenever it could, pot 0 / 4_000
       * / 15_000 / 30_000: 11 / 14 / 18 / 19 plants by the year's end,
       * import 4_500 / 4_100 / 3_600 / 3_450 a day, net worth within
       * 1_000 of each other.
       */
      annualPot: 4_000,
      /**
       * Share of the build price (slope or offshore multiplier included,
       * felling excluded) paid from the pot, per plant. Renewables and
       * storage only; biogas burns fuel and gets none.
       */
      shareByPlant: {
        [PlantType.SolarFarm]: 0.3,
        [PlantType.WindTurbine]: 0.3,
        [PlantType.RunOfRiver]: 0.3,
        [PlantType.TidalPlant]: 0.3,
        [PlantType.GeothermalPlant]: 0.3,
        [PlantType.Battery]: 0.2,
        [PlantType.PumpedStorage]: 0.2,
      } as Partial<Record<PlantType, number>>,
    },
    gridFee: {
      /** Money per EU billed. */
      maxRate: 0.02,
      step: 0.001,
      /** Smart-metered buildings pay this share less. */
      smartMeterDiscount: 0.5,
      /**
       * Happiness lost per unit of grid fee. Unchanged: buildings draw
       * ~386_000 EU a day against a tax base (income per unit of tax rate)
       * of ~67_600, so a fee raising the same money as a tax increase
       * costs 0.88 times its happiness without smart meters. Measured
       * from tax 0.12: fee 0.002 / 0.005 / 0.01 raised 773 / 1_933 /
       * 3_865 a day and cost 0.020 / 0.050 / 0.100 happiness; the tax at
       * 0.131 / 0.149 / 0.177 raised the same and cost 0.023 / 0.057 /
       * 0.114. Fully metered, the fee raises half as much for the same
       * happiness (1.75 times the tax's cost per money); parity holds
       * within 20 % up to about half coverage. maxRate 0.02 raises ~7_700
       * a day unmetered, about the town's whole tax income.
       */
      happinessWeight: 10,
    },
  },
} as const;
