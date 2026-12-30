import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { DisasterKind } from '../shared/types.ts';

export type Locale = 'en' | 'de';

const en = {
  'boot.loading': 'Voltopia is loading…',
  'webgl.fallback': '3D view unavailable (WebGL not supported here) — simulation keeps running.',

  'hud.funds': 'funds',
  'hud.funds.unlimited': 'Unlimited money (sandbox)',
  'hud.sandbox': 'Sandbox',
  'hud.residents': 'residents',
  'hud.jobs': 'jobs',
  'hud.happiness': 'happiness',
  'hud.traffic': 'traffic',
  'hud.traffic.title': '{label} · {driving} cars on the road · {avenues} % avenues',
  'hud.deliveries': 'deliveries',
  'hud.deliveries.title':
    "{supplied} of {shops} shops supplied · {vans} vans on the road · {factories} factories · {local} % of today's tours loaded locally",
  'hud.transit': 'transit',
  'hud.transit.title':
    '{riders} commuters without a car ({walkRiders} on foot · {bikeRiders} by bike · {busRiders} by bus · {railRiders} by train) · {buses} buses and {trains} trains on the move · {served} of {stops} stops served',
  'traffic.flowing': 'flowing',
  'traffic.slow': 'slow',
  'traffic.jammed': 'jammed',
  'hud.day': 'Day {n}',
  'hud.weather.title': 'Season and temperature · cloud cover / wind speed',
  'season.spring': 'Spring',
  'season.summer': 'Summer',
  'season.autumn': 'Autumn',
  'season.winter': 'Winter',
  'hud.season': '{season} {day}/{days} · {temperature} °C',
  'hud.tide': 'tide',
  'hud.tide.title': 'Tide: {state} · current {percent} %',
  'tide.rising': 'rising',
  'tide.falling': 'falling',
  'tide.high': 'high water',
  'tide.low': 'low water',
  'hud.demand.title': 'Demand: residential / commercial / retail / industrial',
  'hud.details': 'Details',
  'hud.districtInDeficit': '{count} district in deficit',
  'hud.districtsInDeficit': '{count} districts in deficit',
  'hud.section.city': 'City',
  'hud.osmAttribution': '© OpenStreetMap contributors',

  'speed.pause': 'Pause',
  'speed.normal': 'Normal speed',
  'speed.fast': 'Fast (3x)',
  'speed.veryFast': 'Very fast (6x)',

  'tool.select': 'Select / pan',
  'tool.road': 'Road',
  'tool.avenue': 'Avenue',
  'tool.power-line': 'Power line',
  'tool.bus-stop': 'Bus stop',
  'tool.rail': 'Track',
  'tool.bike-lane': 'Bike lane',
  'tool.pedestrian': 'Pedestrian street',
  'tool.remove-lane': 'Remove lane',
  'tool.remove-lane.desc':
    'Clear bike lanes and reopen pedestrian streets to traffic on the dragged roads. Free.',
  'tool.bike-lane.desc':
    'Paint a bike lane on existing roads. A commuter with a lane route of at most {bike} tiles between home and work cycles and leaves the car at home.',
  'tool.pedestrian.desc':
    'Close an existing road to cars, vans and buses; they drive around it. Counts as a bike route, and anyone within {walk} tiles of work walks anyway. Not on bus stops, bridges, level crossings or overpass ramps.',
  'inspect.roadLane': 'Lane',
  'inspect.roadLane.bike': 'Bike lane',
  'inspect.roadLane.pedestrian': 'Pedestrian street — closed to motor traffic',
  'help.cycling.title': 'Cycling and walking',
  'help.cycling.body':
    'Short car trips are the most avoidable load on your grid. A commuter who lives within four road tiles of work walks whatever you build. Paint Bike lanes on existing streets and avenues: a commuter whose home and workplace are joined by a lane route of at most twenty tiles cycles instead of driving. A Pedestrian street counts as a bike route and is closed to cars, vans and buses, which drive around it — so it cannot carry a bus stop, a bridge, a level crossing or an overpass ramp, and a shop on it is stocked only if a neighbouring motor street also touches it. Every walker or cyclist is a car that stays parked all day and never plugs in at dusk, which is where the evening charging peak comes from.',
  'tool.overpass': 'Overpass',
  'tool.zone-residential': 'Residential',
  'tool.zone-commercial': 'Commercial',
  'tool.zone-retail': 'Retail',
  'tool.zone-industrial': 'Industrial',
  'tool.plant-solar': 'Solar farm',
  'tool.plant-wind': 'Wind turbine',
  'tool.plant-battery': 'Battery',
  'tool.plant-biogas': 'Biogas plant',
  'tool.plant-hub': 'Charging hub',
  'tool.plant-park': 'Park',
  'tool.plant-fire': 'Fire station',
  'tool.plant-police': 'Police station',
  'tool.plant-depot': 'Logistics depot',
  'tool.plant-busdepot': 'Bus depot',
  'tool.plant-hydro': 'Run-of-river plant',
  'tool.plant-pumped': 'Pumped storage',
  'tool.plant-hydrogen': 'Hydrogen plant',
  'tool.plant-tidal': 'Tidal plant',
  'tool.plant-geothermal': 'Geothermal plant',
  'tool.plant-heat': 'Heat plant',
  'tool.plant-heatstore': 'Heat store',
  'tool.plant-substation': 'Substation',
  'tool.plant-station': 'Train station',
  'tool.plant-terminal': 'Freight terminal',
  'tool.plant-railyard': 'Rail yard',
  'tool.plant-forest': 'Plant woods',
  'inspector.forest': 'Woods',
  'inspector.forest.mature': 'mature · felling {fee} ⌁',
  'inspector.forest.growing': 'growing · felling {fee} ⌁',
  'hud.nature': 'nature',
  'hud.nature.title': '{share} % of the land is wooded',
  'tool.bulldoze': 'Bulldozer',
  'tool.undo': 'Undo',
  'tool.undo.title': 'Undo last build action',
  'tool.perTile': '{cost}/tile',

  // Build bar: category tabs and the tooltip body per tool.
  'build.category.basics': 'Basics',
  'build.category.zones': 'Zones',
  'build.category.energy': 'Energy',
  'build.category.services': 'Services',
  'tool.select.desc': 'Click a tile to inspect it, drag to pan the camera.',
  'tool.road.desc':
    'Roads connect the city. Drag to build a line. Across the river it becomes a bridge (pricier per tile), not across a lake or the sea.',
  'tool.avenue.desc':
    'Twice the lane capacity and faster driving. Drag over a street to upgrade it. Across the river it becomes a bridge (pricier per tile), not across a lake or the sea.',
  'tool.power-line.desc':
    'Carries power from plants along roads. Buildings within three tiles of a connected line get supplied.',
  'tool.bus-stop.desc':
    'Mark a stop on a road. Commuters near a served stop at home and at work leave the car at home.',
  'tool.rail.desc':
    'Lay railway track. Crosses roads and, as a bridge (pricier per tile), the river, not lakes or the sea. Stations, terminals and a rail yard go beside it.',
  'tool.overpass.desc':
    'Carry a road over the track. Click a straight level crossing with plain straight road on either side for the ramps (two tiles each where there is room, else one); the barriers go and traffic never waits.',
  'tool.zone-residential.desc': 'Homes. Residents move in once the lot has a road and power.',
  'tool.zone-commercial.desc': 'Offices. Provide jobs for your residents.',
  'tool.zone-retail.desc': 'Shops. Keep residents happy and add jobs.',
  'tool.zone-industrial.desc':
    'Factories. Grow with your shops, add jobs and night-time load, hand their goods to the delivery vans — and bother the homes next door.',
  'tool.plant-solar.desc': 'Generates with sunlight — peaks at noon, nothing at night.',
  'tool.plant-wind.desc':
    'Generates with wind speed, day and night. Offshore turbines catch free wind for a bonus, at a construction surcharge.',
  'tool.plant-battery.desc': 'Stores surplus and releases it when generation drops.',
  'tool.plant-biogas.desc': 'Dispatchable generation, but burns fuel that costs money.',
  'tool.plant-hub.desc': 'Charges EVs in its service radius. Pairs with smart charging.',
  'tool.plant-park.desc': 'Raises happiness nearby. Generates nothing.',
  'tool.plant-fire.desc':
    'Buildings in its ring may reach the top density. Needs a road and power.',
  'tool.plant-police.desc': 'Keeps happiness and taxes up in its ring. Needs a road and power.',
  'tool.plant-depot.desc':
    'Sends electric vans to the shops. Shops without deliveries stop growing. Needs a road and power to charge.',
  'tool.plant-busdepot.desc':
    'Sends three electric buses on tours over your stops. Needs a road and power to charge.',
  'tool.plant-hydro.desc': 'Built on the river. Output follows the river flow.',
  'tool.plant-pumped.desc': 'Large storage on a lake shore. Pumps up on surplus.',
  'tool.plant-hydrogen.desc':
    'Electrolyses surplus that batteries and pumped storage cannot take into hydrogen, re-electrifies it in a lull and sells the overflow once the tank is full.',
  'tool.plant-tidal.desc':
    'Built on the coast, generating from the tidal current: two high waters a day, four generation ' +
    'peaks and four slack-water gaps in between. Fully predictable, but drifts against the clock. ' +
    'Narrow water and the river mouth run faster.',
  'tool.plant-geothermal.desc':
    'Drilled into a geothermal hotspot. It generates the same amount day and night, in any weather ' +
    'and any season — the only true baseload in the city. Each field sustains a limited number of ' +
    'wells; drill more and its reservoir cools over days, dragging every well on it down until you ' +
    'take the load off again.',
  'tool.plant-heat.desc':
    'A large heat pump feeding district heating along the roads touching it, 12 road tiles out. ' +
    'Buildings beside those roads get their heat from the network at the pump’s COP instead ' +
    'of heating themselves — the colder it gets, the lower the COP. Needs grid power.',
  'tool.plant-heatstore.desc':
    'A hot-water tank. Surplus fills it through the heat plants while the nights are cold, ' +
    'and it covers the evening heat peak later. Heat never turns back into electricity.',
  'tool.plant-substation.desc':
    'The gate of a grid island to the outer grid. Only an island with a substation can import in a shortfall or export its surplus; each one adds a link of ' +
    '{importCapacity} in and {exportCapacity} out per tick. Islands are the separate networks your lines and plants form — see the Grid overlay.',
  'tool.plant-station.desc':
    'Passenger halt beside a track with a road link. Commuters within eight tiles of two served stations on one network leave the car at home.',
  'tool.plant-terminal.desc':
    'Freight halt beside a track. Loads from factories within six tiles, unloads to logistics depots within six tiles — a depot supplied by rail imports nothing.',
  'tool.plant-railyard.desc':
    "Fields two passenger trains and a freight train for its track network. Running trains draw power from the yard's grid island; a deficit there stalls them.",
  'tool.plant-forest.desc':
    'Plant saplings by the patch. They grow over a few days, raise happiness nearby — and slow the wind for turbines standing in them.',
  'tool.bulldoze.desc': 'Clears roads, zones and plants. Drag to clear an area.',
  'tool.undo.desc': 'Undo the last build action.',

  'energy.title': 'Energy',
  'energy.solar': '☀️ Solar',
  'energy.wind': '🌀 Wind',
  'energy.hydro': '💧 Hydro (flow {flow}%)',
  'energy.tidal': '🌊 Tidal',
  'energy.geothermal': '♨️ Geothermal',
  'energy.biogas': '♻️ Biogas',
  'energy.standby': 'standby',
  'energy.rooftop': '🏠 Rooftop PV',
  'energy.consumption': '🏙 Consumption',
  'energy.charging': '🔌 EV charging',
  'energy.traction': 'Rail traction',
  'energy.heating': '🔥 Heating',
  'energy.cooling': '❄️ Cooling',
  'energy.surplus': 'Surplus',
  'energy.deficit': 'Deficit',
  'energy.curtailed': 'Curtailed',
  'energy.import': '⤵️ Grid import',
  'energy.export': '⤴️ Grid export',
  'energy.storage': 'Storage (SoC)',
  'energy.pumpedStorage': 'Pumped storage (SoC)',
  'energy.fuelCell': 'Fuel cell',
  'energy.electrolysis': 'Electrolysis',
  'energy.heatPumpsIdle': '♨️ Heat pumps',
  'energy.heatPumps': '♨️ Heat pumps (COP {cop})',
  'energy.networkHeat': '🏘 District heat (heat units)',
  'energy.hydrogenSold': 'Hydrogen sold',
  'energy.hydrogenStorage': 'Hydrogen tank',
  'energy.heatStorage': 'Heat store',
  'energy.spot': 'Spot price',
  'energy.legend.price': 'Spot price',
  'energy.graph.label': 'Generation and consumption over the last day',
  'energy.legend.generation': 'generation',
  'energy.legend.consumption': 'consumption',
  'energy.legend.unshifted': 'without shifting',
  'energy.smartMeters': '📟 Smart meters',
  'energy.flexRecovered': '↪ Load shifted',
  'energy.flexBacklog': '⏳ Deferred',
  'energy.shed': '✂ Load shed',
  'energy.districts': 'Districts ({count})',
  'energy.districts.none': 'No grid yet — place a plant.',
  'energy.districts.select': 'Highlight this district on the map',
  'energy.districts.figures': '{generation} in / {consumption} out',
  'energy.districts.ok': 'ok',
  'energy.districts.reserve': 'holds −{loss}',
  'energy.districts.reserve.hint':
    'Largest sudden loss this district rides through. Its largest unit: {unit}.',
  'energy.districts.outage.shedding': 'load shedding {time}',
  'energy.districts.outage.blackout': 'blackout {time}',
  'frequency.toast.shedding':
    '{source} tripped in district #{district}: {nadir} Hz, {share} % of buildings shed',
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
  'help.frequency.body':
    'In a city with grid frequency, a plant can trip without warning, and storms or taking a plant or line off the grid cause the same sudden loss. The district must ride through it: spinning machines (biogas, river, pumped storage, geothermal, tidal) give inertia, batteries answer within a fraction of a second, demand response within seconds, and a substation lends the outer grid. Below 49 Hz a share of buildings is shed for half an hour; below 47.5 Hz the district blacks out and restarts in steps. The district list shows how large a loss each district survives.',
  'energy.districts.deficit': 'deficit',
  'energy.districts.curtailing': 'curtailing',

  'tax.label': 'Tax rate',
  'gridFee.label': 'Grid fee',
  'gridFee.happiness': '{value} happiness',
  'smartMeters.label': 'Smart-meter rollout',
  'smartMeters.coverage': '{percent} % · {metered}/{buildings}',
  'smartMeters.title':
    'Crews install {perDay} meters a day at {cost} each. Metered buildings charge cars on surplus and shift part of their load and heating into sunny, windy hours.',
  'demandResponse.label': 'Demand-response contract',
  'demandResponse.figure': '{pool} sheddable · {hours} h left',
  'demandResponse.title':
    'Commercial and retail buildings sign up to shed up to {share} % of their base load, factories a larger share, for {retainer} per business and day plus {price} per energy unit shed. Called automatically for at most {hours} h a day — when a call is cheaper than importing, or the link alone cannot carry the shortfall.',
  'marketTrading.label': '📈 Market trading',
  'marketTrading.title':
    'Storage works the spot market: sells its top slice at scarcity prices while a surplus refills it, buys cheap regional surplus',
  'insulation.label': '🏠 Building insulation',
  'insulation.title':
    'One-off upgrade: halves the electric heating and cooling load of every building',
  'insulation.buy': 'Buy for {cost} ⌁',
  'insulation.bought': 'installed',
  'policies.title': 'Ordinances',
  'policies.cost': '{cost}/day',
  'policies.happiness': '{value} happiness',
  'policy.rooftopPvMandate.title': 'Rooftop-PV mandate',
  'policy.rooftopPvMandate.body':
    'New buildings get rooftop panels from the first storey. The city pays a subsidy per building.',
  'policy.nightTariff.title': 'Night tariff',
  'policy.nightTariff.body':
    'Cars without a smart meter charge at home only at night; metered households shift more load.',
  'policy.speedLimit.title': 'Speed limit',
  'policy.speedLimit.body':
    'Cars drive slower and use less energy per trip, but commutes take longer.',
  'policy.smartMeterMandate.title': 'Mandatory smart meters',
  'policy.smartMeterMandate.body':
    'Households pay half of every meter and crews install twice as fast while the rollout runs.',
  'newGame.title': 'New city',
  'newGame.mapSize': 'Map size',
  'newGame.difficulty': 'Difficulty',
  'newGame.difficulty.easy': 'Easy',
  'newGame.difficulty.normal': 'Normal',
  'newGame.difficulty.hard': 'Hard',
  'newGame.disasters': 'Disasters',
  'newGame.disasters.off': 'Off',
  'newGame.disasters.mild': 'Mild',
  'newGame.disasters.normal': 'Normal',
  'newGame.disasters.harsh': 'Harsh',
  'newGame.disasters.hint':
    'Storms, fires and floods damage your city; repairs cost money over time. Existing cities keep playing without them.',
  'newGame.sandbox': 'Sandbox – unlimited money, no goals',
  'newGame.sandbox.hint':
    'Difficulty does not apply: money is unlimited. Disasters are off by default but can be switched on.',
  'newGame.gridFrequency': 'Grid frequency – plants can trip; reserve keeps the lights on',
  'newGame.gridFrequency.hint':
    'Inertia, batteries, demand response and substations catch sudden losses. Too little reserve sheds load or blacks out a district.',
  'newGame.seed': 'Seed',
  'newGame.seedPlaceholder': 'random',
  'newGame.start': 'Found city',
  'newGame.cancel': 'Cancel',
  'newGame.warning': 'Starting a new city erases the current one.',
  'newGame.import.title': 'Import a town',
  'newGame.import.intro':
    'Start on a real town from OpenStreetMap: search a place, choose the excerpt and load it — or import an exported .osm file.',
  'newGame.import.searchPlaceholder': 'Town or village',
  'newGame.import.search': 'Search',
  'newGame.import.searching': 'Searching…',
  'newGame.import.noResults': 'No place found — try another spelling or add the region.',
  'newGame.import.chip': '{name} ({type}) · {lat}, {lon}',
  'newGame.import.side': '{km} km',
  'newGame.import.metresPerTile': 'About {metres} m per tile at {size}×{size}',
  'newGame.import.load': 'Load town',
  'newGame.import.cancel': 'Cancel',
  'newGame.import.progress.connecting': 'Connecting to Overpass…',
  'newGame.import.progress.downloading': 'Downloading…',
  'newGame.import.progress.parsing': 'Reading data…',
  'newGame.import.progress.rasterising': 'Rasterising map…',
  'newGame.import.progress.reading': 'Reading file…',
  'newGame.import.progress.label': '{phase} · {percent} %',
  'newGame.import.progress.labelBytes': '{phase} · {percent} % · {mb} MB',
  'newGame.import.serviceNote':
    'Searching and loading contact openstreetmap.org services (Nominatim, Overpass).',
  'newGame.import.serviceNoteLink': 'What is sent',
  'newGame.import.fileSummary': 'Import a file instead',
  'newGame.import.fileLabel': 'OpenStreetMap XML export (.osm, .xml)',
  'newGame.import.loaded': 'Loaded: {name}',
  'newGame.import.unnamed': 'unnamed town',
  'newGame.import.report':
    '{metres} m per tile · {roads} road tiles · {zones} zone tiles · {buildings} buildings · {dropped} zone tiles dropped (no road)',
  'newGame.import.seedNote':
    'An imported town takes a random seed; it only places the geothermal spots and picks building variants.',
  'newGame.import.error.searchFailed':
    'The place search is not reachable right now. Try again in a moment.',
  'newGame.import.error.fetchFailed':
    'The town could not be downloaded (service busy or timed out). Try again, or import a file instead.',
  'newGame.import.error.aborted': 'Loading was cancelled.',
  'newGame.import.error.notOsm': 'This is not an OpenStreetMap XML file.',
  'newGame.import.error.boxTooLarge':
    'The area is wider than {km} km; export a smaller one or pick a smaller excerpt.',
  'newGame.import.error.empty': 'Nothing to build on here: the area has no roads or buildings.',
  'newGame.import.error.unknown': 'The import failed unexpectedly.',
  'newCity.label': 'New city',
  'newCity.confirm': 'Start a new city? The current one will be erased.',

  'overlay.label': 'Overlay',
  'overlay.off': 'Off',
  'overlay.supply': 'Supply',
  'overlay.demand': 'Demand',
  'overlay.off.title': 'No overlay',
  'overlay.supply.title':
    'Supply status: green = supplied, orange = undersupplied, red = not connected',
  'overlay.demand.title': 'Growth demand per zone: red = none, green = high',
  'overlay.services': 'Services',
  'overlay.services.title': 'Fire and police coverage of every building',
  'overlay.traffic': 'Traffic',
  'overlay.traffic.title': 'Traffic load per road tile: green = free, red = jammed',
  'overlay.deliveries': 'Deliveries',
  'overlay.deliveries.title':
    'Shops by delivery state: green = supplied, orange = due, red = unsupplied; depots blue',
  'overlay.transit': 'Transit',
  'overlay.transit.title': 'Bus coverage: green = covered, stops by service state',
  'overlay.damage': 'Damage',
  'overlay.damage.title':
    'Damage: buildings and plants always shown intact / damaged / wrecked; any other tile only lights up once it is hit',
  'overlay.heat': 'Heat',
  'overlay.heat.title':
    'District heating: orange roads carry the network, red buildings are served, blue buildings heat themselves',
  'overlay.grid': 'Grid',
  'overlay.grid.title':
    'Grid islands: one colour per island, red-tinted while it is in deficit, dimmed when it has no substation',

  'rejection.notEnoughMoney': 'Not enough money',
  'rejection.tileOccupied': 'This tile is already occupied',
  'rejection.nothingToUndo': 'Nothing to undo',
  'rejection.noPlantSelected': 'No plant selected',
  'rejection.needsRiverTile': 'Run-of-river plants must stand on a river tile',
  'rejection.needsLakeShore': 'Pumped storage must stand on the lake shore',
  'rejection.needsSeaTile': 'Tidal plants must stand on a sea tile',
  'rejection.needsCoast': 'Tidal plants need the shore: pick a sea tile touching land',
  'rejection.needsHotspot': 'A geothermal plant needs a hotspot tile',
  'rejection.cannotBuildOnWater': 'Cannot build on water',
  'rejection.needsLineSite': 'Power lines need free land, a road or water',
  'rejection.needsRoad': 'Needs a road next to it',
  'rejection.needsRoadTile': 'Bus stops go on road tiles',
  'rejection.needsExistingRoad': 'Bike lanes and pedestrian streets go on existing roads',
  'rejection.pedestrianBlocked':
    'A pedestrian street cannot take a bus stop, a bridge, a level crossing or an overpass ramp',
  'rejection.needsRailSite': 'Track cannot go through buildings or plants',
  'rejection.needsLevelCrossing': 'Overpasses go on a straight level crossing',
  'rejection.needsStraightCrossing': 'The road must run straight across the track',
  'rejection.needsRampRoom':
    'Needs at least one plain straight road tile on each side of the crossing for the ramps',
  'rejection.needsRailAccess': 'Needs a track next to it',
  'rejection.creditRefused': 'The lenders refuse credit at this rating',
  'rejection.creditLimit': 'Debt limit or the maximum number of credits reached',
  'rejection.invalidAmount': 'This amount is not on offer',
  'rejection.notRepayable': 'Bonds cannot be repaid early',
  'rejection.unknownCredit': 'No such credit',
  'rejection.sandbox': 'No credit needed in sandbox mode',
  'rejection.alreadyInsulated': 'Building insulation is already installed',
  'rejection.tooSteep': 'Too steep to build on',
  'rejection.damaged': 'This tile is damaged; repair it or bulldoze it first',

  'footer.hint': 'right mouse/WASD: pan · wheel: zoom · Q/E: rotate',
  'footer.help': 'Help',
  'footer.imprint': 'Imprint',

  'help.title': 'How to play',
  'help.intros.title': 'Introductions',
  'help.intros.body':
    'Short guided introductions start by themselves when a system becomes relevant. Start one again here at any time.',
  'help.intros.tutorial': 'First city tutorial',
  'help.intros.start': 'Start',
  'help.intros.reset': 'Reset introductions',
  'help.intros.resetDone': 'All introductions will show again.',
  'help.goal.title': 'Goal',
  'help.goal.body':
    'Grow a happy city powered entirely by renewable energy. Generation fluctuates with sun and wind — keep it in balance with consumption, or buildings go dark, happiness drops and growth stops.',
  'help.build.title': 'Building',
  'help.build.body':
    'Drag roads, then paint residential, commercial, retail and industrial zones next to them. Buildings appear on their own when there is demand (see the R/C/S/I bars) and densify over time — but only while they are fully supplied with energy.',
  'help.energy.title': 'Energy',
  'help.energy.body':
    'Plants supply only what power lines connect to them (see Grid and power lines). Solar peaks at noon and suffers under clouds; wind follows the weather day and night. Batteries store the midday surplus for the evening; the biogas plant is dispatchable backup — reliable but expensive to run, and it only fires when sun, wind, water and storage cannot cover the load, so it usually sits on standby. Dense buildings add rooftop PV automatically. The hydrogen plant electrolyses surplus that batteries and pumped storage cannot absorb — ahead of the export link, because a unit kept in the tank later replaces an expensive import: it fills a large tank, re-electrifies through its fuel cell in a lull, and once the tank is full keeps the electrolysers running to sell hydrogen whenever that pays better than exporting — curtailed energy becomes income. The transmission link trades at a spot price that follows the region: sunny, windy hours are cheap, calm overcast evenings dear — the dashed amber line in the energy graph. With market trading on, your storage sells at scarcity prices — but only the top slice of a nearly full pool, and only while a surplus is refilling it, so the sale shifts energy you were about to export or curtail into an expensive hour and the reserve itself stays for the Dunkelflaute — and buys cheap regional surplus. A tidal plant on the coast is fully predictable — four generation peaks and four slack-water gaps a day, drifting slowly against the clock — so storage is what bridges the slack. The same coast also carries offshore wind turbines and raises the happiness of buildings with a sea view. A geothermal plant only builds on a hotspot and generates the same output day and night in any weather — the one true baseload — but each hotspot sustains only a limited number of wells before its reservoir starts cooling and drags every well on it down. Smart meters are rolled out building by building; metered buildings charge their cars on surplus and defer part of their load and heating until the sun or wind returns — the faint dashed line in the consumption colour shows what consumption would have been without that. A demand-response contract lets your commercial, retail and industrial buildings shed part of their load in a deficit — for a daily retainer plus a premium per unit shed, called automatically when that beats importing or the link is full, a few hours a day at most; shed load widens the gap under the dashed line too.',
  'help.grid.title': 'Grid and power lines',
  'help.grid.body':
    'Power lines tie plants and buildings into grid islands — a plant supplies only its own island. Draw power lines (⚡, key L) from a plant along your streets — they run over roads and across water. Every energised line tile and every plant connects buildings within three tiles. A line that does not touch a plant carries nothing; the supply overlay shows what is connected. Cities from before power lines got lines along their roads for free.',
  'help.districts.title': 'Grid islands and substations',
  'help.districts.body':
    "Your lines and plants form grid islands — every connected network is one. A plant serves only its island; what it cannot use there is stored, exported or curtailed, never carried to another island. Import and export run through substations (🏗, key X): an island without one is on its own. The Grid overlay colours the islands, the energy drawer lists them, and the inspector names a tile's district. Cities built before districts: your park may now be an island of its own — draw a line to the town and add a substation.",
  'help.water.title': 'Water and hydro',
  'help.water.body':
    'Every map has a river, a lake and a sea along one edge. Roads cross the river as bridges (pricier per tile) but stop at the coast. A run-of-river plant on the river generates day and night — more after rainy spells, less in a drought. Pumped storage on the lake shore is a large but slower store that fills after your batteries.',
  'help.seasons.title': 'Seasons, heating and cooling',
  'help.seasons.body':
    'A year has four seasons of five days each. Summer brings long days and strong sun; winter brings short days, weak PV, more cloud and wind, and cold. Every building heats electrically, so the heating load rises with the cold — the winter evening is the hardest hour of the year. In summer every building cools electrically, so the cooling load peaks in the late afternoon as PV fades. Snow that falls in winter melts into the river in spring. Building insulation is a one-off upgrade that halves the heating and cooling load.',
  'help.heat.title': 'District heating',
  'help.heat.body':
    'A heat plant is a large heat pump. It feeds heat into the roads touching it, 12 road tiles out, and every building beside those roads takes its heat from the network instead of heating itself. The pump’s COP — heat units per electricity unit — is about 3.5 in mild weather and falls towards 1.8 in deep cold, so winter stays hard, but a served building costs a fraction of the electricity. A heat store is a hot-water tank: while the nights are cold, surplus that batteries and pumped storage cannot take fills it through the heat plants before anything is exported, and it covers the evening heat peak later. Heat never turns back into electricity. If the plants and the store cannot cover the network, the rest of the heat is made the old way, on site. Both plants need grid power; the Heat overlay shows the network and who is on it.',
  'help.ev.title': 'E-mobility',
  'help.ev.body':
    'Your citizens drive EVs. Home charging peaks in the evening — right when solar is gone. Charging hubs shift the load into the sunny midday, and the smart-charging upgrade follows the surplus automatically.',
  'help.traffic.title': 'Traffic',
  'help.traffic.body':
    'Every car commutes: home to work in the morning, back in the evening, along the fastest route it can find. A lane holds two cars; queues form behind full tiles and long commutes cost happiness. Avenues carry four cars per lane at higher speed and can be drawn over existing streets. The traffic overlay shows where it jams.',
  'help.deliveries.title': 'Deliveries',
  'help.deliveries.body':
    'Shops need goods. A logistics depot sends three electric vans on tours along the roads; a shop that has not seen a van for a day and a half stops growing. Vans queue in traffic like cars and charge at the depot, so keep it powered and in reach of your retail streets. The deliveries overlay shows who is due. Vans load at a powered factory in reach before their shop leg; a depot without one imports the goods and pays a fee per tour. Factories follow your shops, run day and night — and homes within a few tiles of one are less happy.',
  'help.transit.title': 'Transit',
  'help.transit.body':
    'Mark bus stops on your roads and build a bus depot. Three electric buses tour the stops that have waited longest; a stop a bus visited recently counts as served and covers the roads around it. A commuter with a served stop near home and near work leaves the car at home, which eases traffic and the evening charging peak. Too many stops for one depot leave some unserved.',
  'help.rail.title': 'Railways',
  'help.rail.body':
    "Lay track with the Track tool; it may cross roads (level crossings) and the river (bridges). A train three tiles from a level crossing brings its barriers down and road traffic waits in front of them, so a street that crosses a busy line pays for it in commuting time — a train stalled on the crossing for want of power is eventually squeezed past, but it holds the street up until then. An Overpass on a straight crossing carries the road over the track, so that street never waits. Put a train station beside a track and a road, and a rail yard beside the track: the yard sends two passenger trains to the stations that have waited longest. A commuter whose home and workplace each lie within eight tiles of a different served station on the same network rides the train instead of driving — fewer cars, a smaller evening charging peak. A freight terminal near factories loads goods; one near a logistics depot unloads them, and a depot supplied by rail sends its vans out without the factory leg or the import fee. Trains run on the catenary fed from the yard's grid island: a deficit there slows them, a blackout stops them, so put the yard on a well-supplied island with a substation.",
  'help.services.title': 'City services',
  'help.services.body':
    'Fire and police stations protect every building within their ring, but only while connected to the grid. Buildings need fire cover to reach the highest density; without police cover, happiness and tax income fall once the city has 100 residents. The services overlay shows who is covered.',
  'help.controls.title': 'Controls',
  'help.controls.body':
    'Left mouse: use the selected tool (drag for roads and zones). Right or middle mouse drag: pan. Mouse wheel: zoom. Q/E: rotate the view. WASD/arrows: pan. Ctrl+S: quick-save. The game autosaves every 30 seconds.',
  'help.saves.title': 'Saves',
  'help.saves.body':
    'The running city lives in the autosave (Ctrl+S saves it at once). Under Saves in the footer you keep any number of named cities: save the current one, then load, overwrite, rename, export or delete an entry; an imported save file is added to the list without being loaded.',
  'help.icons.title': 'Warning icons',
  'help.icons.body':
    'A red bolt above a building means it is not connected to any plant; an orange bolt means the grid cannot cover its demand right now. A blue-grey bolt above a plant means it reaches no building: its output still counts, but nobody nearby uses it — draw a power line toward your homes.',
  'help.nature.title': 'Woods and nature',
  'help.nature.body':
    'Every map starts with woodland. Building through it fells the trees for a fee that scales with how grown they are, so a road through the forest costs more than one over open land — the bulldozer clears bare woods for the same fee. Woods within five tiles of a building raise happiness, on top of parks. You can plant new woods by the patch (🌲); saplings take a few in-game days to mature. The catch: trees slow the wind, so a turbine standing in closed forest loses up to 30 % of its output. Plant the woods where people live, keep them clear of your wind park.',
  'help.terrain.title': 'Hills and slopes',
  'help.terrain.body':
    'Every map has hills. Steep slopes cannot be built on, and building on a gentle slope costs extra. Wind turbines generate more on high ground, run-of-river plants gain from a drop in the river, and pumped storage stores more the higher it sits above the lake.',
  'help.disasters.title': 'Disasters',
  'help.disasters.body':
    'Storms warn you a few hours ahead, then feather every wind turbine past its cut-out speed and strike pylons, turbines, plants and buildings across the city. Fires give no warning: the chance grows with drought and with dense buildings a fire station cannot reach, and in a drought a mature wood can catch by itself, then spreads to neighbouring buildings and mature woods — roads and water stop it, and coverage both slows the spread and puts it out faster. River floods warn you further ahead and cover the same low ground by the river and the lake every time, so building on the floodplain is a choice. A damaged tile is out of service — plants stop generating, lines stop conducting, buildings go dark, stations stop covering — until it is repaired, which costs money over time and stalls once the treasury is empty; the bulldozer clears a wrecked tile instead. Pick the intensity when you found a city; existing cities keep playing without disasters.',

  'imprint.title': 'Imprint',
  'imprint.according': 'Information in accordance with § 5 DDG',
  'imprint.contact': 'Contact',
  'imprint.responsible': 'Responsible for content',
  'imprint.disclaimer.title': 'Disclaimer',
  'imprint.disclaimer.body':
    'This is a free, open-source browser game (MIT license). Despite careful review, no liability is assumed for external links; their content is the sole responsibility of their operators.',
  'imprint.osm.title': 'Map data from OpenStreetMap',
  'imprint.osm.data':
    'Imported towns are built from OpenStreetMap data, © OpenStreetMap contributors, licensed under the Open Database License (ODbL). Details:',
  'imprint.osm.requests':
    'When you import a town, your search text and the chosen coordinates are sent to the OpenStreetMap Foundation services Nominatim (place search) and Overpass (map data) — and, as with any web request, your IP address; if the first Overpass server is busy, the fallback overpass.kumi.systems receives the coordinates instead. Voltopia stores none of it: the downloaded data stays in your browser.',

  'modal.close': 'Close',

  'smallScreen.title': 'Voltopia needs a bigger screen',
  'smallScreen.body':
    'Voltopia is built for tablets, laptops and desktops. On a phone the map, the build menu and the energy panel do not fit, so building a city is no fun. Please open it on a larger display.',
  'smallScreen.continue': 'Continue anyway',

  'tutorial.welcome.title': 'Welcome to Voltopia!',
  'tutorial.welcome.body':
    'Your city will run entirely on renewable energy. Let’s get the first neighborhood powered up.',
  'tutorial.road.title': 'Build a road',
  'tutorial.road.body':
    'Open the build menu at the bottom, pick the road tool (🛣 or key 2) and drag a line across the grass. Everything grows along roads.',
  'tutorial.zone.title': 'Zone some homes',
  'tutorial.zone.body':
    'Pick the residential tool (🏠 or key 3) and drag a small rectangle next to your road.',
  'tutorial.power.title': 'Provide power',
  'tutorial.power.body':
    'From the Energy tab, place a wind turbine (🌀, key 7) or a solar farm (☀️, key 6) next to your road. The ring shows how far it reaches on its own — just a few tiles.',
  'tutorial.grid.title': 'Connect the grid',
  'tutorial.grid.body':
    'Draw a power line (⚡, key L) from the plant along your road. Buildings within three tiles of a connected line get power.',
  'tutorial.substation.title': 'Build a substation',
  'tutorial.substation.body':
    'Your network is a grid island. Give it a gate to the outer grid: place a substation (🏗, key X) next to your lines so a shortfall can import and a surplus can export.',
  'tutorial.rail.title': 'Connect two districts by rail',
  'tutorial.rail.body':
    'Lay track between two districts, put a station beside the track and a road in each, and a rail yard on a powered island. When both stations are served, their commuters leave the car at home.',
  'tutorial.growth.title': 'Watch it grow',
  'tutorial.growth.body':
    'With demand, roads and power in place, the first houses will appear on their own. Give it a moment (▶▶▶ speeds things up).',
  'tutorial.night.title': 'Survive the night',
  'tutorial.night.body':
    'Solar dies at sunset — add a battery (🔋) to store the midday surplus, and check the energy panel. Good luck, mayor!',
  'tutorial.next': 'Next',
  'tutorial.done': 'Let’s go!',
  'tutorial.skip': 'Skip tutorial',
  'tutorial.waiting': '… waiting',

  'intro.close': 'Close',
  'intro.done': 'Got it',
  'intro.smartMeters.1.title': 'Smart meters',
  'intro.smartMeters.1.body':
    'Your city is big enough for flexible load to matter. Metered buildings charge their cars on surplus and defer part of their load and heating until sun or wind return. Open Details and, under City, tick “Smart-meter rollout” to send out the crews.',
  'intro.smartMeters.2.title': 'Coverage grows day by day',
  'intro.smartMeters.2.body':
    'The crews install a fixed number of meters per in-game day, and every meter has a price — the figure beside the switch shows the coverage. In the energy graph, the faint dashed line shows what consumption would have been without the shifted load.',
  'intro.demandResponse.1.title': 'Evening peak: demand response',
  'intro.demandResponse.1.body':
    'Your grid runs short at the evening peak load and has to import or leave demand unserved. With the “Demand-response contract” (Details → City) your businesses shed part of their load in a deficit — for a daily retainer per building plus a price per unit shed, a few call hours a day. Sign it to shave the peak.',
  'intro.demandResponse.2.title': 'Watch the first call',
  'intro.demandResponse.2.body':
    'The contract is called automatically whenever shedding is cheaper than importing or the link is full. “✂ Load shed” in the energy panel shows how much load your businesses dropped.',
  'intro.islands.1.title': 'Your grid has split',
  'intro.islands.1.body':
    'No power line joins your districts, so they form separate grid islands. Each island has to balance on its own — its own generation, its own storage, its own deficit. The Grid overlay and “Districts” in the energy panel show them.',
  'intro.islands.2.title': 'Join them or give each a gate',
  'intro.islands.2.body':
    'Draw a power line (⚡, key L) between the districts to merge them into one island, or place a substation (🏗, key X) in every island so each can import in a shortfall and export its surplus.',
  'intro.frequency.1.title': 'Catch the next trip',
  'intro.frequency.1.body':
    'A plant dropped out and the frequency fell too far, so buildings were shed. Batteries answer within a fraction of a second, demand response within seconds, and biogas, river and pumped storage add inertia. Build reserve until every district holds its largest unit (green in the district list).',
  'intro.frequency.2.title': 'Borrow the outer grid',
  'intro.frequency.2.body':
    'A substation links a district to the outer grid, whose inertia and fast response catch a plant trip even while the district imports; a second substation also covers the link itself. Isolated districts have to carry their own reserve.',
  'intro.hydrogen.1.title': 'Curtailment: surplus goes to waste',
  'intro.hydrogen.1.body':
    'Your plants generate more than the city consumes and your storage can absorb, so the surplus is curtailed. A hydrogen plant (🫧, Energy tab) electrolyses it into hydrogen and keeps it for windless weeks. Build one beside your power lines.',
  'intro.hydrogen.2.title': 'From surplus to hydrogen and back',
  'intro.hydrogen.2.body':
    'Surplus now feeds the electrolysers (“Electrolysis” in the energy panel). In a lull the fuel cell re-electrifies the stored hydrogen, and once the tank is full the overflow is sold.',
  'intro.heat.1.title': 'Winter heating load',
  'intro.heat.1.body':
    'Heating is now a large share of your consumption, because every building heats electrically on its own. A heat plant (🔥, Energy tab) is one large heat pump with a better COP that feeds district heating along the roads touching it. Build one beside a busy road.',
  'intro.heat.2.title': 'Store heat, cut the load',
  'intro.heat.2.body':
    'A heat store (🛢) fills through the heat plants in surplus hours and covers the evening heat peak, shifting heat-pump load out of the peak. “🏠 Building insulation” (Details → City) halves the heating load for good.',

  'win.title': 'Voltopia shines!',
  'win.body':
    'Every goal achieved: your city runs on sun, wind and clever planning. Keep building — or start a bigger map and do it again on hard.',
  'win.continue': 'Keep playing',
  'scenarios.title': 'Scenarios',
  'scenarios.open': 'Scenarios',
  'scenarios.start': 'Start scenario',
  'scenarios.deadline': 'Deadline: {n} days',
  'scenarios.best.won': 'Best: won on day {n}',
  'scenarios.best.failed': 'Best: lost on day {n}',
  'scenarios.best.none': 'Not played yet',
  'scenarios.win': 'Win',
  'scenarios.fail': 'Lose if',
  'scenario.island.title': 'Island without an import link',
  'scenario.island.teaser':
    'No substation can bring power in. Grow the town and get it through the closing winter with few blackouts.',
  'scenario.dunkelflaute.title': 'Survive a winter Dunkelflaute',
  'scenario.dunkelflaute.teaser':
    'A solar town on the edge of winter. Storage and wind decide who keeps the lights on.',
  'scenario.oldTown.title': 'Electrify an old town',
  'scenario.oldTown.teaser':
    'A dense town with no plant and no line. Supply it, mostly from renewables.',
  'scenario.stormSeason.title': 'Storm season',
  'scenario.stormSeason.teaser':
    'A wind fleet on one long line, harsh weather ahead. Harden the grid and ride it out.',
  'scenario.condition.population': 'Residents',
  'scenario.condition.money': 'Net worth',
  'scenario.condition.cash': 'Funds',
  'scenario.condition.deficitTicks': 'Deficit ticks',
  'scenario.condition.importedEnergy': 'Imported energy',
  'scenario.condition.renewableShare': 'Renewable share',
  'scenario.condition.suppliedShare': 'Buildings supplied',
  'scenario.panel.day': 'Day {day} of {total}',
  'scenario.cond.atLeast': 'at least {v}',
  'scenario.cond.atMost': 'at most {v}',
  'scenario.window.lastDays': 'over the last {n} days',
  'scenario.window.wholeRun': 'over the whole run',
  'scenario.status.running': 'Running',
  'scenario.status.won': 'Won',
  'scenario.status.failed': 'Lost',
  'scenario.end.won.title': 'Scenario won',
  'scenario.end.failed.title': 'Scenario lost',
  'scenario.end.day': 'Ended on day {n}',
  'scenario.end.continue': 'Keep playing',
  'scenario.end.retry': 'Retry',
  'scenario.end.scenarios': 'Scenarios',
  'stats.title': 'City statistics',
  'stats.empty': 'Come back after your first full day — statistics are recorded daily.',
  'stats.population': 'Population & jobs',
  'stats.energy': 'Energy (daily average per tick)',
  'stats.money': 'Treasury',
  'stats.happiness': 'Happiness',
  'stats.temperature': 'Temperature (daily mean, °C)',
  'stats.compare': 'Compare with',
  'stats.compare.none': 'no other city',
  'stats.compare.option': '{name} · day {day}',
  'stats.compare.hint': 'Dashed lines: the compared city, founding under founding.',
  'stats.csvDays': 'CSV (days)',
  'stats.csvYears': 'CSV (years)',
  'stats.annual': 'Annual report',
  'stats.annual.running': 'running · {days} of {total} days',
  'stats.col.year': 'Year',
  'stats.col.population': 'Residents',
  'stats.col.jobs': 'Jobs',
  'stats.col.happiness': 'Happiness',
  'stats.col.generation': 'Generation',
  'stats.col.consumption': 'Consumption',
  'stats.col.renewable': 'Renewable',
  'stats.col.import': 'Import',
  'stats.col.export': 'Export',
  'stats.col.deficit': 'Deficit ticks',
  'stats.col.money': 'Treasury',
  'stats.col.moneyDelta': 'Δ Treasury',
  'stats.gridTrade': 'Grid import & export (daily average per tick)',
  'stats.deficit': 'Deficit ticks per day',
  'energy.legend.import': 'import',
  'energy.legend.export': 'export',
  'footer.stats': 'Statistics',
  'settings.title': 'Settings',
  'settings.sound': 'Sound',
  'settings.soundEnabled': 'Sound effects',
  'settings.volume': 'Volume',
  'settings.graphics': 'Graphics',
  'settings.shadows': 'Shadows',
  'settings.ambientOcclusion': 'Ambient occlusion',
  'settings.ambientOcclusion.hint':
    'Soft shading in corners and under objects. Turn off if the game stutters.',
  'settings.reducedMotion': 'Reduce motion',
  'settings.diagnostics': 'Diagnostics panel (frame time, draw calls, tick cost)',
  'settings.gameplay': 'Gameplay',
  'settings.introsEnabled': 'Show introductions',
  'diagnostics.title': 'Diagnostics',
  'diagnostics.frame': 'Frame',
  'diagnostics.tick': 'Sim tick',
  'diagnostics.draws': 'Draw calls',
  'diagnostics.triangles': 'triangles',
  'diagnostics.instances': 'Instances',
  'diagnostics.meshes': 'meshes',
  'diagnostics.memory': 'Geometries · textures · programs',
  'diagnostics.city': 'Map · buildings · cars · trains',
  'settings.theme': 'HUD theme',
  'settings.theme.dark': 'Dark',
  'settings.theme.light': 'Light',
  'footer.settings': 'Settings',
  'footer.saves': 'Saves',
  'saves.title': 'Saves',
  'saves.current': 'Save current city',
  'saves.nameLabel': 'Save name',
  'saves.defaultName': '{city} – day {day}',
  'saves.saveNew': 'Save as new',
  'saves.list': 'Saved cities',
  'saves.empty': 'No saves yet. Save the current city above to come back to it later.',
  'saves.details': 'Day {day} · {population} residents · {money} · {map}',
  'saves.load': 'Load',
  'saves.overwrite': 'Overwrite',
  'saves.confirmOverwrite': 'Really overwrite?',
  'saves.rename': 'Rename',
  'saves.export': 'Export',
  'saves.delete': 'Delete',
  'saves.confirmDelete': 'Really delete?',
  'saves.incompatible': 'Saved with an older version of the game; it can only be deleted.',
  'saves.nameRequired': 'A save needs a name.',
  'saves.loadFailed': 'This save could not be loaded.',
  'saves.saved': 'Saved "{name}".',
  'saves.deleted': 'Deleted "{name}".',
  'saves.imported': 'Imported "{name}". Load it from the list.',
  'saves.importedName': 'Imported city',
  'saves.transfer': 'Backup',
  'saves.exportCurrent': 'Export current city',
  'saves.import': 'Import save file',

  'share.button': 'Share city',
  'share.copied': 'Link copied ({size} KB).',
  'share.long': 'Some apps shorten long links.',
  'share.copyFailed': 'Copying failed – copy the link below.',
  'share.linkLabel': 'Share link',
  'share.openLabel': 'Paste a city link',
  'share.open': 'Open',
  'share.invalid': 'This link does not contain a valid city.',
  'share.dialogTitle': 'Load shared city?',
  'share.dialogDetails': 'Map {map} · day {day} · {population} residents',
  'share.sandbox': 'Sandbox',
  'share.keepNote': 'Your current city is kept as a save.',
  'share.load': 'Load',
  'share.cancel': 'Cancel',
  'share.keptName': 'Before shared city – {date}',
  'share.loadFailed': 'The shared city could not be loaded. Please try again.',

  'goals.title': 'Goals',
  'goals.sandbox': 'Goals are off in sandbox mode.',
  'goal.firstPower.title': 'Switched on',
  'goal.firstPower.body': 'Build your first power plant.',
  'goal.population100.title': 'Village',
  'goal.population100.body': 'Reach 100 residents.',
  'goal.population500.title': 'Town',
  'goal.population500.body': 'Reach 500 residents.',
  'goal.cleanDay.title': 'Self-sufficient',
  'goal.cleanDay.body': 'A full day without deficits or grid imports (50+ residents).',
  'goal.evFleet.title': 'Electric avenue',
  'goal.evFleet.body': '30 electric vehicles on your roads.',
  'goal.exporter.title': 'Power exporter',
  'goal.exporter.body': 'Export 20,000 energy units to the grid.',
  'goal.hydroPower.title': 'Blue power',
  'goal.hydroPower.body': 'Build a run-of-river plant on the river.',
  'goal.tidalPower.title': 'Tidal power',
  'goal.tidalPower.body': 'Build a tidal plant on the coast.',
  'goal.geothermalBaseload.title': 'Baseload',
  'goal.geothermalBaseload.body': 'Cover 15 % of your generation from geothermal for a full day.',
  'goal.gridBuilder.title': 'Grid builder',
  'goal.gridBuilder.body': 'Build your first power line.',
  'goal.winterResilience.title': 'Winter-proof',
  'goal.winterResilience.body':
    'Get through a whole winter without a single undersupplied tick (50+ residents).',
  'goal.summerResilience.title': 'Heat-proof',
  'goal.summerResilience.body':
    'Get through a whole summer without a single undersupplied tick (50+ residents).',
  'goal.safeCity.title': 'Safe city',
  'goal.safeCity.body': 'Fire and police cover 90% of buildings (100+ residents).',
  'goal.safeCity.progress': 'Fire {fire} % · Police {police} %',
  'goal.freeFlow.title': 'Free flow',
  'goal.freeFlow.body': 'A whole day of commutes under 1.15× free flow (300+ residents).',
  'goal.wellStocked.title': 'Well stocked',
  'goal.wellStocked.body': 'A whole day with 95% of shops supplied (20+ shops).',
  'goal.modalShift.title': 'Modal shift',
  'goal.modalShift.body':
    'A whole day with 30% of commuters leaving the car at home (bus, train, foot or bike) (300+ residents).',
  'goal.stormProof.title': 'Storm-proof',
  'goal.stormProof.body': 'Ride out a whole storm without a single undersupplied tick.',
  'goal.warmWinter.title': 'Warm winter',
  'goal.warmWinter.body':
    'Carry at least half of your heat over the district network for a full winter day, with nobody falling back to their own heating.',
  'goal.flexibleCity.title': 'Flexible city',
  'goal.flexibleCity.body':
    'Shift load for half a day with smart meters on 80% of your buildings (50+ residents).',
  'goal.loadManager.title': 'Load manager',
  'goal.loadManager.body':
    'Shed 20,000 energy units of business load under a demand-response contract.',
  'goal.localGoods.title': 'Made locally',
  'goal.localGoods.body':
    'A whole day in which every delivery tour loaded at your own factories (10+ stocked shops, 3+ factories).',
  'goal.districtGrid.title': 'Every district on the grid',
  'goal.districtGrid.body':
    'Every grid island with at least 20 buildings has a substation, and no island saw a deficit all day.',
  'goal.stableGrid.title': 'Stable grid',
  'goal.stableGrid.body': 'A whole day without load shedding or blackout.',
  'goal.railCity.title': 'Rail city',
  'goal.railCity.body':
    'A whole day with at least 15% of commuters riding the train and a depot supplied by rail, in a city of 300+.',
  'goal.activeCity.title': 'Active city',
  'goal.activeCity.body':
    'A whole day with at least 25% of commuters walking or cycling to work, in a town of 150+.',

  // Budget panel and tile inspector.
  'budget.title': 'Budget',
  'budget.dayUnit': 'day',
  'budget.income': 'Income',
  'budget.expenses': 'Upkeep & costs',
  'budget.tax': 'Taxes',
  'budget.export': 'Grid export',
  'budget.hydrogen': 'Hydrogen sales',
  'budget.roads': 'Roads, lines & tracks',
  'budget.avenues': 'Avenues',
  'budget.busStops': 'Bus stops',
  'budget.biogasFuel': 'Biogas fuel',
  'budget.repair': 'Repairs',
  'budget.smartMeters': 'Smart meters',
  'budget.demandResponse': 'Demand response',
  'budget.policies': 'Ordinances',
  'budget.goodsImport': 'Goods import',
  'budget.import': 'Grid import',
  'budget.gridFees': 'Grid fees',
  'budget.interest': 'Interest',
  'budget.repayment': 'Repayment (cash flow)',
  'finance.title': 'Finance',
  'finance.debt': 'Debt',
  'finance.cap': 'cap',
  'finance.rating': 'Rating',
  'finance.grant': 'Renewable grant left',
  'finance.granted': 'grant',
  'finance.noCredits': 'No open credits.',
  'credit.loan': 'Loan',
  'credit.bond': 'Bond',
  'credit.take': 'Borrow {amount} ⌁',
  'credit.repay': 'Repay',
  'credit.daysLeft': '{days} d left',
  'credit.term': '{days} d term',
  'credit.rate': '{rate} p.a.',
  'rating.A': 'A: solid finances — credit at the base rate',
  'rating.B': 'B: some debt or a day in the red — credit costs a little more',
  'rating.C': 'C: heavy debt or repeated deficits — expensive credit',
  'rating.D': 'D: over-indebted — no new credit',
  'budget.note': 'Upkeep is a money cost only — it does not consume energy.',

  'inspect.bridge': 'Bridge',
  'costPreview.bridge': '🌉 {count} bridge tile',
  'costPreview.bridges': '🌉 {count} bridge tiles',
  'inspect.plant': 'Plant',
  'inspect.density': 'density',
  'inspect.vacantLot': 'vacant lot',
  'inspect.river': 'River',
  'inspect.lake': 'Lake',
  'inspect.sea': 'Sea',
  'inspect.empty': 'Open land',
  'inspect.section.money': 'Money',
  'inspect.section.energy': 'Energy',
  'inspect.section.growth': 'Demand & growth',
  'inspect.section.services': 'Services',
  'inspect.section.traffic': 'Traffic',
  'inspect.section.deliveries': 'Deliveries',
  'inspect.section.transit': 'Transit',
  'inspect.section.rail': 'Railway',
  'inspect.section.goods': 'Goods',
  'inspect.roadClass': 'Road',
  'inspect.street': 'Street',
  'inspect.avenue': 'Avenue',
  'inspect.trafficLoad': 'Load',
  'inspect.laneCapacity': 'Cars per lane',
  'inspect.deliveryState': 'Status',
  'inspect.delivery.supplied': 'supplied',
  'inspect.delivery.due': 'due',
  'inspect.delivery.unsupplied': 'not supplied',
  'inspect.lastDelivery': 'Last delivery',
  'inspect.lastDelivery.daysAgo': '{days} days ago',
  'inspect.lastDelivery.never': 'never',
  'inspect.factory.goods': 'Goods',
  'inspect.factory.supplying': 'Supplies depots in reach',
  'inspect.factory.unpowered': 'No power — depots import instead',
  'inspect.depot.vans': 'Vans',
  'inspect.depot.vansValue': '{driving} on the road · {charging} charging · {total} total',
  'inspect.depot.shopsInReach': 'Shops in reach',
  'inspect.depot.factoriesInReach': 'Factories in reach',
  'inspect.depot.goodsSource': 'Goods',
  'inspect.depot.goodsLocal': 'Loaded locally, nearest factory {tiles} tiles',
  'inspect.depot.goodsImported': 'Imported, {fee} per tour',
  'inspect.busStop': 'Bus stop',
  'inspect.stopState': 'Service',
  'inspect.stop.served': 'served',
  'inspect.stop.due': 'due',
  'inspect.stop.unserved': 'unserved',
  'inspect.lastBus': 'Last bus',
  'inspect.lastBus.hoursAgo': '{hours} h ago',
  'inspect.transitCovered': 'Covered',
  'inspect.buses': 'Buses',
  'inspect.buses.value': '{driving} on the road · {charging} charging · {total} total',
  'inspect.stopsInReach': 'Stops in reach',
  'inspect.railNetwork': 'Network',
  'inspect.railNetwork.value': '{tiles} tiles of track · {trains} trains',
  'inspect.overpass': 'Crossing',
  'inspect.overpass.value': 'Road overpass — traffic never waits here',
  'inspect.railNetwork.tiles': '{tiles} tiles of track',
  'inspect.lastTrain': 'Last train',
  'inspect.coveredCommuters': 'Commuters in reach',
  'inspect.terminalLoads': 'Loads goods',
  'inspect.terminalUnloads': 'Unloads goods',
  'inspect.depotsInReach': 'Depots in reach',
  'inspect.trains': 'Trains',
  'inspect.trains.value':
    '{passenger} passenger · {freight} freight · {running} running · {stalled} stalled',
  'inspect.catenary': 'Catenary',
  'inspect.catenary.fed': 'fed by the grid',
  'inspect.catenary.none': 'no grid connection',
  'inspect.inNetwork': 'In network',
  'inspect.inNetwork.value': '{stations} stations · {terminals} terminals',
  'inspect.upkeep': 'Upkeep',
  'inspect.tax': 'Tax contribution',
  'inspect.net': 'Net',
  'inspect.consumption': 'Consumption',
  'inspect.nowPeak': 'now / peak load of this tile',
  'inspect.loadFactor': 'Load profile now',
  'inspect.generation': 'Generation',
  'inspect.nowNameplate': 'now / nameplate output',
  'inspect.tideFactor': 'Tidal current',
  'inspect.siteFactor': 'Site factor',
  'inspect.storedEnergy': 'State of charge',
  'inspect.supplyStatus': 'Supply',
  'inspect.connected': 'Grid connection',
  'inspect.yes': 'yes',
  'inspect.no': 'no',
  'inspect.lineAttached': 'On the grid',
  'inspect.serves': 'Serves',
  'inspect.servesNearby': 'buildings nearby',
  'inspect.servesNothing': 'no building',
  'inspect.servesNothingHint':
    'Its output still counts — draw a power line toward your homes or to a plant that has one.',
  'inspect.demand': 'Zone demand',
  'inspect.residents': 'Residents',
  'inspect.troubled': 'Ticks undersupplied',
  'inspect.growthOk': 'Nothing blocks growth here',
  'inspect.supply.notConnected': 'not connected',
  'inspect.supply.undersupplied': 'undersupplied',
  'inspect.supply.supplied': 'supplied',
  'inspect.fire': 'Fire cover',
  'inspect.police': 'Police cover',
  'inspect.covered': 'covered',
  'inspect.uncovered': 'not covered',
  'inspect.stationStatus': 'Station',
  'inspect.stationActive': 'active',
  'inspect.stationUnpowered': 'unpowered, covers nothing',
  'inspect.blocker.noRoad': 'No road next to this tile',
  'inspect.blocker.lowDemand': 'Too little demand for this zone',
  'inspect.blocker.notConnected': 'No connected power line in reach',
  'inspect.blocker.undersupplied': 'Not enough energy right now',
  'inspect.blocker.tooYoung': 'Building too young to densify',
  'inspect.blocker.maxDensity': 'Already at maximum density',
  'inspect.blocker.cityUnhappy': 'City too unhappy to grow',
  'inspect.blocker.notLand': 'Cannot build on water',
  'inspect.blocker.noFireCoverage': 'No fire station in reach for the next density',
  'inspect.blocker.noDeliveries': 'No deliveries — needs a powered logistics depot in reach',
  'inspector.elevation': 'Elevation',
  'inspector.steepSlope': 'Steep slope — cannot be built on',
  'inspector.terrain': 'Terrain',
  'inspector.terrainBonus': 'Terrain bonus',
  'inspect.hotspot': 'Geothermal hotspot',
  'inspect.hotspotQuality': 'Quality',
  'inspect.hotspotWells': 'Wells / capacity',
  'inspect.hotspotHint': 'Hotspot quality and the reservoir temperature of its field.',
  'inspect.heatReach': 'Heat network',
  'inspect.heatReachHint':
    'Road tiles reached · buildings served. The network follows the roads touching the plant.',
  'inspect.heatCop': 'Heat pump COP',
  'inspect.heatActive': 'heating',
  'inspect.heatInactive': 'off — not connected or damaged',
  'inspect.heatNoRoad': 'No road touches this plant, so it heats nobody',
  'inspect.heating': 'Heating',
  'inspect.heatNetwork': 'district heating',
  'inspect.heatOwn': 'own heating',
  'inspect.district': 'District',
  'inspect.districtBalance': 'Balance',
  'inspect.districtFigures': '{generation} in, {consumption} out',
  'inspect.districtDeficit': 'in deficit',
  'inspect.substationLink': 'Link',
  'inspect.substationFlow': 'import {importValue} / export {exportValue}',
  'inspect.substationCapacity': 'Link capacity',
  'inspect.substationCapacityValue': '{importCapacity} in / {exportCapacity} out per tick',
  'disaster.storm': 'Storm',
  'disaster.fire': 'Fire',
  'disaster.flood': 'Flood',
  'disaster.warning': 'warning · strikes in {hours} h {minutes} min',
  'disaster.active': 'under way · {hours} h {minutes} min left',
  'disaster.toast': '{kind} is hitting the city',
  'inspector.damage': 'damage',
  'inspector.damage.value': '{points} points · out of service, repairs cost money over time',
  'inspector.damage.frozen':
    '{points} points · out of service, repairs waiting until the {event} passes',
} as const;

export type TranslationKey = keyof typeof en;

const de: Record<TranslationKey, string> = {
  'boot.loading': 'Voltopia lädt…',
  'webgl.fallback':
    '3D-Ansicht nicht verfügbar (WebGL wird hier nicht unterstützt) — die Simulation läuft weiter.',

  'hud.funds': 'Guthaben',
  'hud.funds.unlimited': 'Unbegrenztes Geld (Sandbox)',
  'hud.sandbox': 'Sandbox',
  'hud.residents': 'Einwohner',
  'hud.jobs': 'Jobs',
  'hud.happiness': 'Zufriedenheit',
  'hud.traffic': 'Verkehr',
  'hud.traffic.title': '{label} · {driving} Autos unterwegs · {avenues} % Alleen',
  'hud.deliveries': 'Lieferungen',
  'hud.deliveries.title':
    '{supplied} von {shops} Läden beliefert · {vans} Lieferwagen unterwegs · {factories} Fabriken · {local} % der heutigen Touren lokal beladen',
  'hud.transit': 'ÖPNV',
  'hud.transit.title':
    '{riders} Pendler ohne Auto ({walkRiders} zu Fuß · {bikeRiders} Rad · {busRiders} Bus · {railRiders} Bahn) · {buses} Busse und {trains} Züge unterwegs · {served} von {stops} Halten bedient',
  'traffic.flowing': 'fließend',
  'traffic.slow': 'zäh',
  'traffic.jammed': 'Stau',
  'hud.day': 'Tag {n}',
  'hud.weather.title': 'Jahreszeit und Temperatur · Bewölkung / Windgeschwindigkeit',
  'season.spring': 'Frühling',
  'season.summer': 'Sommer',
  'season.autumn': 'Herbst',
  'season.winter': 'Winter',
  'hud.season': '{season} {day}/{days} · {temperature} °C',
  'hud.tide': 'Tide',
  'hud.tide.title': 'Tide: {state} · Strömung {percent} %',
  'tide.rising': 'auflaufend',
  'tide.falling': 'ablaufend',
  'tide.high': 'Hochwasser',
  'tide.low': 'Niedrigwasser',
  'hud.demand.title': 'Nachfrage: Wohnen / Gewerbe / Handel / Industrie',
  'hud.details': 'Details',
  'hud.districtInDeficit': '{count} Bezirk im Defizit',
  'hud.districtsInDeficit': '{count} Bezirke im Defizit',
  'hud.section.city': 'Stadt',
  'hud.osmAttribution': '© OpenStreetMap-Mitwirkende',

  'speed.pause': 'Pause',
  'speed.normal': 'Normale Geschwindigkeit',
  'speed.fast': 'Schnell (3x)',
  'speed.veryFast': 'Sehr schnell (6x)',

  'tool.select': 'Auswählen / bewegen',
  'tool.road': 'Straße',
  'tool.avenue': 'Allee',
  'tool.power-line': 'Stromleitung',
  'tool.bus-stop': 'Haltestelle',
  'tool.rail': 'Gleis',
  'tool.bike-lane': 'Radweg',
  'tool.pedestrian': 'Fußgängerzone',
  'tool.remove-lane': 'Spur entfernen',
  'tool.remove-lane.desc':
    'Entfernt Radwege und öffnet Fußgängerzonen auf den gezogenen Straßen wieder für den Verkehr. Kostenlos.',
  'tool.bike-lane.desc':
    'Markiere einen Radweg auf bestehenden Straßen. Pendler mit einer Radwegroute von höchstens {bike} Kacheln zwischen Wohnung und Arbeit fahren Rad und lassen das Auto stehen.',
  'tool.pedestrian.desc':
    'Sperre eine bestehende Straße für Autos, Lieferwagen und Busse; sie fahren außen herum. Zählt als Radroute, und wer ohnehin binnen {walk} Kacheln zur Arbeit wohnt, geht zu Fuß. Nicht auf Haltestellen, Brücken, Bahnübergängen oder Überführungsrampen.',
  'inspect.roadLane': 'Spur',
  'inspect.roadLane.bike': 'Radweg',
  'inspect.roadLane.pedestrian': 'Fußgängerzone – für Kraftverkehr gesperrt',
  'help.cycling.title': 'Rad und Fuß',
  'help.cycling.body':
    'Kurze Autofahrten sind die vermeidbarste Last in deinem Netz. Wer binnen vier Straßenkacheln von der Arbeit wohnt, geht zu Fuß, egal was du baust. Markiere Radwege auf bestehenden Straßen und Alleen: Pendler, deren Wohnung und Arbeitsplatz eine Radwegroute von höchstens zwanzig Kacheln verbindet, fahren Rad statt Auto. Eine Fußgängerzone zählt als Radroute und ist für Autos, Lieferwagen und Busse gesperrt, die außen herum fahren – deshalb verträgt sie keine Haltestelle, Brücke, keinen Bahnübergang und keine Überführungsrampe, und ein Laden dort wird nur beliefert, wenn auch eine benachbarte Straße für Kraftverkehr an ihn grenzt. Jeder Fußgänger oder Radler ist ein Auto, das den ganzen Tag steht und abends nicht lädt – und genau daher kommt die Abendladespitze.',
  'tool.overpass': 'Überführung',
  'tool.zone-residential': 'Wohngebiet',
  'tool.zone-commercial': 'Gewerbe',
  'tool.zone-retail': 'Einzelhandel',
  'tool.zone-industrial': 'Industrie',
  'tool.plant-solar': 'Solarpark',
  'tool.plant-wind': 'Windrad',
  'tool.plant-battery': 'Batteriespeicher',
  'tool.plant-biogas': 'Biogasanlage',
  'tool.plant-hub': 'Ladepark',
  'tool.plant-park': 'Park',
  'tool.plant-fire': 'Feuerwehr',
  'tool.plant-police': 'Polizei',
  'tool.plant-depot': 'Logistikdepot',
  'tool.plant-busdepot': 'Busdepot',
  'tool.plant-hydro': 'Laufwasserkraftwerk',
  'tool.plant-pumped': 'Pumpspeicher',
  'tool.plant-hydrogen': 'Wasserstoffanlage',
  'tool.plant-tidal': 'Gezeitenkraftwerk',
  'tool.plant-geothermal': 'Geothermiekraftwerk',
  'tool.plant-heat': 'Heizwerk',
  'tool.plant-heatstore': 'Wärmespeicher',
  'tool.plant-substation': 'Umspannwerk',
  'tool.plant-station': 'Bahnhof',
  'tool.plant-terminal': 'Güterbahnhof',
  'tool.plant-railyard': 'Betriebswerk',
  'tool.plant-forest': 'Wald pflanzen',
  'inspector.forest': 'Wald',
  'inspector.forest.mature': 'ausgewachsen · Rodung {fee} ⌁',
  'inspector.forest.growing': 'wächst · Rodung {fee} ⌁',
  'hud.nature': 'Natur',
  'hud.nature.title': '{share} % des Landes sind bewaldet',
  'tool.bulldoze': 'Abriss',
  'tool.undo': 'Rückgängig',
  'tool.undo.title': 'Letzte Bauaktion rückgängig machen',
  'tool.perTile': '{cost}/Feld',

  // Baumenü: Kategorie-Reiter und Tooltip-Text je Werkzeug.
  'build.category.basics': 'Basis',
  'build.category.zones': 'Gebiete',
  'build.category.energy': 'Energie',
  'build.category.services': 'Service',
  'tool.select.desc': 'Feld anklicken zum Inspizieren, ziehen bewegt die Kamera.',
  'tool.road.desc':
    'Straßen verbinden die Stadt. Ziehen baut eine Linie. Über den Fluss wird sie zur Brücke (teurer pro Feld), über See oder Meer nicht.',
  'tool.avenue.desc':
    'Doppelte Spurkapazität und schnellere Fahrt. Über eine Straße ziehen, um sie auszubauen. Über den Fluss wird sie zur Brücke (teurer pro Feld), über See oder Meer nicht.',
  'tool.power-line.desc':
    'Führt Strom von Anlagen entlang der Straßen. Gebäude im Umkreis von drei Feldern einer angeschlossenen Leitung werden versorgt.',
  'tool.bus-stop.desc':
    'Haltestelle auf einer Straße. Pendler mit bedienter Haltestelle nahe Wohnung und Arbeit lassen das Auto stehen.',
  'tool.rail.desc':
    'Eisenbahngleis verlegen. Kreuzt Straßen und, als Brücke (teurer pro Feld), den Fluss, nicht Seen oder das Meer. Bahnhöfe, Güterbahnhöfe und ein Betriebswerk kommen daneben.',
  'tool.overpass.desc':
    'Führt eine Straße über das Gleis. Auf einen geraden Bahnübergang klicken, der beidseitig freie, gerade Straße für die Rampen hat (je zwei Kacheln, wo Platz ist, sonst eine); die Schranken verschwinden, der Verkehr wartet nie.',
  'tool.zone-residential.desc': 'Wohnhäuser. Bewohner ziehen ein, sobald Straße und Strom da sind.',
  'tool.zone-commercial.desc': 'Büros. Schaffen Arbeitsplätze für deine Bewohner.',
  'tool.zone-retail.desc': 'Läden. Halten Bewohner zufrieden und schaffen Arbeitsplätze.',
  'tool.zone-industrial.desc':
    'Fabriken. Wachsen mit deinen Läden, bringen Jobs und Nachtlast, beladen die Lieferwagen — und stören die Nachbarn.',
  'tool.plant-solar.desc': 'Erzeugt mit Sonnenlicht — Spitze mittags, nachts nichts.',
  'tool.plant-wind.desc':
    'Erzeugt mit Windgeschwindigkeit, Tag und Nacht. Offshore-Anlagen fangen freien Wind für einen Bonus ein, gegen einen Aufpreis beim Bau.',
  'tool.plant-battery.desc': 'Speichert Überschuss und gibt ihn ab, wenn die Erzeugung fällt.',
  'tool.plant-biogas.desc': 'Regelbare Erzeugung, verbraucht aber kostenpflichtigen Brennstoff.',
  'tool.plant-hub.desc': 'Lädt E-Autos im Umkreis. Passt zum Smart Charging.',
  'tool.plant-park.desc': 'Erhöht die Zufriedenheit in der Nähe. Erzeugt nichts.',
  'tool.plant-fire.desc':
    'Gebäude in ihrem Ring dürfen die höchste Dichte erreichen. Braucht Straße und Strom.',
  'tool.plant-police.desc':
    'Hält Zufriedenheit und Steuern in ihrem Ring hoch. Braucht Straße und Strom.',
  'tool.plant-depot.desc':
    'Schickt E-Lieferwagen zu den Läden. Läden ohne Lieferung wachsen nicht weiter. Braucht Straße und Strom zum Laden.',
  'tool.plant-busdepot.desc':
    'Schickt drei Elektrobusse über deine Haltestellen. Braucht Straße und Strom zum Laden.',
  'tool.plant-hydro.desc': 'Am Fluss gebaut. Leistung folgt dem Abfluss.',
  'tool.plant-pumped.desc': 'Großer Speicher am Seeufer. Pumpt bei Überschuss hoch.',
  'tool.plant-hydrogen.desc':
    'Elektrolysiert Überschuss, den Batterien und Pumpspeicher nicht aufnehmen, zu Wasserstoff, verstromt ihn in der Flaute und verkauft den Überlauf bei vollem Tank.',
  'tool.plant-tidal.desc':
    'An der Küste gebaut, erzeugt Strom aus der Gezeitenströmung: zwei Hochwasser am Tag ergeben ' +
    'vier Erzeugungsspitzen und vier Flauten dazwischen. Genau vorhersehbar, wandert aber gegen die ' +
    'Uhr. Enge Fahrwasser und die Flussmündung strömen schneller.',
  'tool.plant-geothermal.desc':
    'Wird in einen Geothermie-Hotspot gebohrt. Erzeugt Tag und Nacht, bei jedem Wetter und in jeder ' +
    'Jahreszeit gleich viel — die einzige echte Grundlast der Stadt. Jedes Feld trägt nur eine ' +
    'begrenzte Zahl Bohrungen; bohrst du mehr hinein, kühlt das Reservoir über Tage aus und zieht ' +
    'alle Anlagen darauf mit, bis du die Last wieder wegnimmst.',
  'tool.plant-heat.desc':
    'Eine große Wärmepumpe, die Fernwärme entlang der Straßen am Heizwerk 12 Straßenkacheln weit ' +
    'einspeist. Gebäude an diesen Straßen beziehen ihre Wärme aus dem Netz mit dem COP der Pumpe, ' +
    'statt selbst zu heizen — je kälter, desto niedriger der COP. Braucht Netzstrom.',
  'tool.plant-heatstore.desc':
    'Ein Warmwasserspeicher. Überschuss füllt ihn über die Heizwerke, solange die Nächte kalt sind, ' +
    'und er deckt später die abendliche Wärmespitze. Wärme wird nie wieder zu Strom.',
  'tool.plant-substation.desc':
    'Das Tor einer Netzinsel zum Außennetz. Nur eine Insel mit Umspannwerk kann im Defizit importieren oder Überschuss exportieren; jedes Werk bringt einen Link von ' +
    '{importCapacity} Einheiten hinein und {exportCapacity} hinaus pro Tick. Inseln sind die getrennten Netze, die deine Leitungen und Anlagen bilden – siehe Overlay „Netz“.',
  'tool.plant-station.desc':
    'Personenhalt am Gleis mit Straßenanschluss. Pendler im Umkreis von acht Kacheln um zwei bediente Bahnhöfe desselben Netzes lassen das Auto stehen.',
  'tool.plant-terminal.desc':
    'Güterhalt am Gleis. Lädt bei Fabriken im Umkreis von sechs Kacheln, entlädt bei Logistikdepots im selben Umkreis — ein per Bahn versorgtes Depot importiert nichts.',
  'tool.plant-railyard.desc':
    'Stellt zwei Personenzüge und einen Güterzug für sein Gleisnetz. Fahrende Züge ziehen Strom von der Netzinsel des Werks; ein Defizit dort lässt sie stehen.',
  'tool.plant-forest.desc':
    'Pflanzt Setzlinge flächenweise. Sie wachsen über einige Tage, heben die Zufriedenheit in der Nähe — und bremsen den Wind für Turbinen, die darin stehen.',
  'tool.bulldoze.desc': 'Entfernt Straßen, Gebiete und Anlagen. Ziehen räumt eine Fläche.',
  'tool.undo.desc': 'Macht die letzte Bauaktion rückgängig.',

  'energy.title': 'Energie',
  'energy.solar': '☀️ Solar',
  'energy.wind': '🌀 Wind',
  'energy.hydro': '💧 Wasserkraft (Abfluss {flow}%)',
  'energy.tidal': '🌊 Gezeiten',
  'energy.geothermal': '♨️ Geothermie',
  'energy.biogas': '♻️ Biogas',
  'energy.standby': 'Bereitschaft',
  'energy.rooftop': '🏠 Dach-PV',
  'energy.consumption': '🏙 Verbrauch',
  'energy.charging': '🔌 E-Auto-Laden',
  'energy.traction': 'Bahnstrom',
  'energy.heating': '🔥 Heizung',
  'energy.cooling': '❄️ Kühlung',
  'energy.surplus': 'Überschuss',
  'energy.deficit': 'Defizit',
  'energy.curtailed': 'Abgeregelt',
  'energy.import': '⤵️ Netzbezug',
  'energy.export': '⤴️ Einspeisung',
  'energy.storage': 'Speicher (Ladestand)',
  'energy.pumpedStorage': 'Pumpspeicher (Ladestand)',
  'energy.fuelCell': 'Brennstoffzelle',
  'energy.electrolysis': 'Elektrolyse',
  'energy.heatPumpsIdle': '♨️ Wärmepumpen',
  'energy.heatPumps': '♨️ Wärmepumpen (COP {cop})',
  'energy.networkHeat': '🏘 Fernwärme (Wärmeeinheiten)',
  'energy.hydrogenSold': 'Wasserstoff verkauft',
  'energy.hydrogenStorage': 'Wasserstofftank',
  'energy.heatStorage': 'Wärmespeicher',
  'energy.spot': 'Spotpreis',
  'energy.legend.price': 'Spotpreis',
  'energy.graph.label': 'Erzeugung und Verbrauch des letzten Tages',
  'energy.legend.generation': 'Erzeugung',
  'energy.legend.consumption': 'Verbrauch',
  'energy.legend.unshifted': 'ohne Verschiebung',
  'energy.smartMeters': '📟 Smart Meter',
  'energy.flexRecovered': '↪ Verschobene Last',
  'energy.flexBacklog': '⏳ Aufgeschoben',
  'energy.shed': '✂ Abgeworfene Last',
  'energy.districts': 'Bezirke ({count})',
  'energy.districts.none': 'Noch kein Netz – setze eine Anlage.',
  'energy.districts.select': 'Diesen Bezirk auf der Karte hervorheben',
  'energy.districts.figures': '{generation} rein / {consumption} raus',
  'energy.districts.reserve': 'hält −{loss}',
  'energy.districts.reserve.hint':
    'Größter plötzlicher Ausfall, den dieser Bezirk übersteht. Größte Einheit: {unit}.',
  'energy.districts.outage.shedding': 'Lastabwurf {time}',
  'energy.districts.outage.blackout': 'Blackout {time}',
  'frequency.toast.shedding':
    '{source} in Bezirk #{district} ausgefallen: {nadir} Hz, {share} % der Gebäude abgeworfen',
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
  'help.frequency.body':
    'In einer Stadt mit Netzfrequenz kann ein Kraftwerk ohne Vorwarnung ausfallen; Stürme oder das Abklemmen eines Kraftwerks oder einer Leitung verursachen denselben plötzlichen Verlust. Der Bezirk muss ihn abfangen: rotierende Maschinen (Biogas, Fluss, Pumpspeicher, Geothermie, Gezeiten) liefern Schwungmasse, Batterien reagieren in Sekundenbruchteilen, Lastmanagement in Sekunden, und ein Umspannwerk leiht das äußere Netz. Unter 49 Hz wird ein Teil der Gebäude für eine halbe Stunde abgeworfen; unter 47,5 Hz fällt der Bezirk aus und startet stufenweise neu. Die Bezirksliste zeigt, welchen Ausfall jeder Bezirk übersteht.',
  'energy.districts.ok': 'ok',
  'energy.districts.deficit': 'Defizit',
  'energy.districts.curtailing': 'abgeregelt',

  'tax.label': 'Steuersatz',
  'gridFee.label': 'Netzentgelt',
  'gridFee.happiness': '{value} Zufriedenheit',
  'smartMeters.label': 'Smart-Meter-Ausbau',
  'smartMeters.coverage': '{percent} % · {metered}/{buildings}',
  'smartMeters.title':
    'Teams installieren {perDay} Zähler pro Tag zu je {cost}. Gebäude mit Zähler laden Autos bei Überschuss und verschieben einen Teil von Last und Heizung in sonnige, windige Stunden.',
  'demandResponse.label': 'Demand-Response-Vertrag',
  'demandResponse.figure': '{pool} abschaltbar · {hours} h übrig',
  'demandResponse.title':
    'Gewerbe und Einzelhandel verpflichten sich, bis zu {share} % ihrer Grundlast abzuwerfen, Fabriken einen größeren Anteil, für {retainer} je Betrieb und Tag plus {price} je abgeworfener Energieeinheit. Wird automatisch abgerufen, höchstens {hours} h am Tag — wenn das günstiger ist als Import oder die Netzleitung allein das Defizit nicht trägt.',
  'marketTrading.label': '📈 Stromhandel',
  'marketTrading.title':
    'Speicher handeln an der Strombörse: verkaufen ihre Spitzenladung zu Knappheitspreisen, solange Überschuss nachfüllt, kaufen billigen regionalen Überschuss',
  'insulation.label': '🏠 Gebäudedämmung',
  'insulation.title':
    'Einmaliges Upgrade: halbiert die elektrische Heiz- und Kühllast aller Gebäude',
  'insulation.buy': 'Kaufen für {cost} ⌁',
  'insulation.bought': 'installiert',
  'policies.title': 'Verordnungen',
  'policies.cost': '{cost}/Tag',
  'policies.happiness': '{value} Zufriedenheit',
  'policy.rooftopPvMandate.title': 'Dach-PV-Pflicht',
  'policy.rooftopPvMandate.body':
    'Neue Gebäude bekommen ab dem ersten Stockwerk Dachpaneele. Die Stadt zahlt einen Zuschuss pro Gebäude.',
  'policy.nightTariff.title': 'Nachttarif',
  'policy.nightTariff.body':
    'Autos ohne Smart Meter laden zu Hause nur nachts; gemessene Haushalte verschieben mehr Last.',
  'policy.speedLimit.title': 'Tempolimit',
  'policy.speedLimit.body':
    'Autos fahren langsamer und brauchen weniger Energie pro Fahrt, aber der Arbeitsweg dauert länger.',
  'policy.smartMeterMandate.title': 'Smart-Meter-Pflicht',
  'policy.smartMeterMandate.body':
    'Haushalte zahlen die Hälfte jedes Zählers, und die Trupps installieren doppelt so schnell, solange der Rollout läuft.',
  'newGame.title': 'Neue Stadt',
  'newGame.mapSize': 'Kartengröße',
  'newGame.difficulty': 'Schwierigkeit',
  'newGame.difficulty.easy': 'Leicht',
  'newGame.difficulty.normal': 'Normal',
  'newGame.difficulty.hard': 'Schwer',
  'newGame.disasters': 'Katastrophen',
  'newGame.disasters.off': 'Aus',
  'newGame.disasters.mild': 'Sanft',
  'newGame.disasters.normal': 'Normal',
  'newGame.disasters.harsh': 'Hart',
  'newGame.disasters.hint':
    'Stürme, Brände und Hochwasser beschädigen deine Stadt; Reparaturen kosten über die Zeit Geld. Bestehende Städte spielen ohne sie weiter.',
  'newGame.sandbox': 'Sandbox – unbegrenztes Geld, keine Ziele',
  'newGame.sandbox.hint':
    'Die Schwierigkeit entfällt: Geld ist unbegrenzt. Katastrophen sind zunächst aus, lassen sich aber einschalten.',
  'newGame.gridFrequency': 'Netzfrequenz – Kraftwerke können ausfallen; Reserve hält das Licht an',
  'newGame.gridFrequency.hint':
    'Schwungmasse, Batterien, Lastmanagement und Umspannwerke fangen plötzliche Ausfälle ab. Zu wenig Reserve führt zu Lastabwurf oder Blackout im Bezirk.',
  'newGame.seed': 'Startwert (Seed)',
  'newGame.seedPlaceholder': 'zufällig',
  'newGame.start': 'Stadt gründen',
  'newGame.cancel': 'Abbrechen',
  'newGame.warning': 'Eine neue Stadt löscht die aktuelle Stadt.',
  'newGame.import.title': 'Stadt importieren',
  'newGame.import.intro':
    'Beginne auf einer echten Stadt aus OpenStreetMap: Ort suchen, Ausschnitt wählen und laden — oder eine exportierte .osm-Datei importieren.',
  'newGame.import.searchPlaceholder': 'Stadt oder Dorf',
  'newGame.import.search': 'Suchen',
  'newGame.import.searching': 'Suche…',
  'newGame.import.noResults':
    'Kein Ort gefunden — probiere eine andere Schreibweise oder ergänze die Region.',
  'newGame.import.chip': '{name} ({type}) · {lat}, {lon}',
  'newGame.import.side': '{km} km',
  'newGame.import.metresPerTile': 'Etwa {metres} m pro Kachel bei {size}×{size}',
  'newGame.import.load': 'Stadt laden',
  'newGame.import.cancel': 'Abbrechen',
  'newGame.import.progress.connecting': 'Verbinde mit Overpass…',
  'newGame.import.progress.downloading': 'Lade herunter…',
  'newGame.import.progress.parsing': 'Lese Daten…',
  'newGame.import.progress.rasterising': 'Rastere Karte…',
  'newGame.import.progress.reading': 'Lese Datei…',
  'newGame.import.progress.label': '{phase} · {percent} %',
  'newGame.import.progress.labelBytes': '{phase} · {percent} % · {mb} MB',
  'newGame.import.serviceNote':
    'Suche und Laden kontaktieren Dienste von openstreetmap.org (Nominatim, Overpass).',
  'newGame.import.serviceNoteLink': 'Was gesendet wird',
  'newGame.import.fileSummary': 'Stattdessen eine Datei importieren',
  'newGame.import.fileLabel': 'OpenStreetMap-XML-Export (.osm, .xml)',
  'newGame.import.loaded': 'Geladen: {name}',
  'newGame.import.unnamed': 'Ort ohne Namen',
  'newGame.import.report':
    '{metres} m pro Kachel · {roads} Straßenkacheln · {zones} Zonenkacheln · {buildings} Gebäude · {dropped} Zonenkacheln verworfen (keine Straße)',
  'newGame.import.seedNote':
    'Eine importierte Stadt bekommt einen zufälligen Startwert; er setzt nur die Geothermie-Stellen und wählt Gebäudevarianten.',
  'newGame.import.error.searchFailed':
    'Die Ortssuche ist gerade nicht erreichbar. Versuche es gleich noch einmal.',
  'newGame.import.error.fetchFailed':
    'Die Stadt ließ sich nicht herunterladen (Dienst ausgelastet oder Zeitüberschreitung). Versuche es erneut oder importiere eine Datei.',
  'newGame.import.error.aborted': 'Das Laden wurde abgebrochen.',
  'newGame.import.error.notOsm': 'Das ist keine OpenStreetMap-XML-Datei.',
  'newGame.import.error.boxTooLarge':
    'Das Gebiet ist breiter als {km} km; exportiere ein kleineres oder wähle einen kleineren Ausschnitt.',
  'newGame.import.error.empty':
    'Hier lässt sich nichts bauen: das Gebiet hat weder Straßen noch Gebäude.',
  'newGame.import.error.unknown': 'Der Import ist unerwartet fehlgeschlagen.',
  'newCity.label': 'Neue Stadt',
  'newCity.confirm': 'Eine neue Stadt beginnen? Die aktuelle Stadt wird gelöscht.',

  'overlay.label': 'Overlay',
  'overlay.off': 'Aus',
  'overlay.supply': 'Versorgung',
  'overlay.demand': 'Nachfrage',
  'overlay.off.title': 'Kein Overlay',
  'overlay.supply.title':
    'Versorgungsstatus: grün = versorgt, orange = unterversorgt, rot = nicht angeschlossen',
  'overlay.demand.title': 'Wachstumsnachfrage pro Zone: rot = keine, grün = hoch',
  'overlay.services': 'Dienste',
  'overlay.services.title': 'Feuerwehr- und Polizeiabdeckung jedes Gebäudes',
  'overlay.traffic': 'Verkehr',
  'overlay.traffic.title': 'Verkehrslast pro Straßenkachel: grün = frei, rot = Stau',
  'overlay.deliveries': 'Lieferungen',
  'overlay.deliveries.title':
    'Läden nach Lieferstatus: grün = beliefert, orange = fällig, rot = unversorgt; Depots blau',
  'overlay.transit': 'ÖPNV',
  'overlay.transit.title': 'Busabdeckung: grün = abgedeckt, Haltestellen nach Bedienung',
  'overlay.damage': 'Schäden',
  'overlay.damage.title':
    'Schäden: Gebäude und Anlagen sind immer heil / beschädigt / zerstört eingefärbt; andere Felder leuchten erst auf, wenn sie getroffen wurden',
  'overlay.heat': 'Wärme',
  'overlay.heat.title':
    'Fernwärme: orange Straßen tragen das Netz, rote Gebäude sind versorgt, blaue Gebäude heizen selbst',
  'overlay.grid': 'Netz',
  'overlay.grid.title':
    'Netzinseln: eine Farbe je Insel, rot getönt im Defizit, abgedunkelt ohne Umspannwerk',

  'rejection.notEnoughMoney': 'Nicht genug Geld',
  'rejection.tileOccupied': 'Dieses Feld ist bereits belegt',
  'rejection.nothingToUndo': 'Nichts rückgängig zu machen',
  'rejection.noPlantSelected': 'Keine Anlage ausgewählt',
  'rejection.needsRiverTile': 'Laufwasserkraftwerke müssen auf einem Flussfeld stehen',
  'rejection.needsLakeShore': 'Pumpspeicher müssen am Seeufer stehen',
  'rejection.needsSeaTile': 'Gezeitenkraftwerke müssen auf einem Meeresfeld stehen',
  'rejection.needsCoast':
    'Gezeitenkraftwerke brauchen die Küste: ein Meeresfeld mit Landkontakt wählen',
  'rejection.needsHotspot': 'Ein Geothermiekraftwerk braucht ein Hotspot-Feld',
  'rejection.cannotBuildOnWater': 'Auf Wasser kann nicht gebaut werden',
  'rejection.needsLineSite': 'Leitungen brauchen freies Land, eine Straße oder Wasser',
  'rejection.needsRoad': 'Braucht eine Straße daneben',
  'rejection.needsRoadTile': 'Haltestellen gehören auf Straßenkacheln',
  'rejection.needsExistingRoad': 'Radwege und Fußgängerzonen gehören auf bestehende Straßen',
  'rejection.pedestrianBlocked':
    'Eine Fußgängerzone verträgt keine Haltestelle, Brücke, keinen Bahnübergang und keine Überführungsrampe',
  'rejection.needsRailSite': 'Gleise führen nicht durch Gebäude oder Anlagen',
  'rejection.needsLevelCrossing': 'Überführungen gehören auf einen geraden Bahnübergang',
  'rejection.needsStraightCrossing': 'Die Straße muss gerade über das Gleis führen',
  'rejection.needsRampRoom':
    'Braucht auf jeder Seite des Übergangs mindestens eine freie, gerade Straßenkachel für die Rampen',
  'rejection.needsRailAccess': 'Braucht ein Gleis daneben',
  'rejection.creditRefused': 'Bei dieser Bonität gibt es keinen Kredit',
  'rejection.creditLimit': 'Schuldenlimit oder Höchstzahl an Krediten erreicht',
  'rejection.invalidAmount': 'Dieser Betrag wird nicht angeboten',
  'rejection.notRepayable': 'Anleihen lassen sich nicht vorzeitig tilgen',
  'rejection.unknownCredit': 'Diesen Kredit gibt es nicht',
  'rejection.sandbox': 'Im Sandbox-Modus braucht es keinen Kredit',
  'rejection.alreadyInsulated': 'Die Gebäudedämmung ist bereits installiert',
  'rejection.tooSteep': 'Zu steil zum Bebauen',
  'rejection.damaged': 'Dieses Feld ist beschädigt; erst reparieren oder abreißen',

  'footer.hint': 'rechte Maustaste/WASD: bewegen · Mausrad: zoomen · Q/E: drehen',
  'footer.help': 'Hilfe',
  'footer.imprint': 'Impressum',

  'help.title': 'Spielanleitung',
  'help.intros.title': 'Einführungen',
  'help.intros.body':
    'Kurze geführte Einführungen starten von selbst, sobald ein System wichtig wird. Hier kannst du jede jederzeit erneut starten.',
  'help.intros.tutorial': 'Tutorial der ersten Stadt',
  'help.intros.start': 'Starten',
  'help.intros.reset': 'Einführungen zurücksetzen',
  'help.intros.resetDone': 'Alle Einführungen werden wieder angezeigt.',
  'help.goal.title': 'Ziel',
  'help.goal.body':
    'Baue eine zufriedene Stadt, die vollständig mit erneuerbarer Energie läuft. Die Erzeugung schwankt mit Sonne und Wind — halte sie mit dem Verbrauch im Gleichgewicht, sonst werden Gebäude dunkel, die Zufriedenheit sinkt und das Wachstum stoppt.',
  'help.build.title': 'Bauen',
  'help.build.body':
    'Ziehe Straßen und male daneben Wohn-, Gewerbe-, Einzelhandels- und Industriezonen. Gebäude entstehen von selbst, wenn Nachfrage besteht (siehe die R/C/S/I-Balken), und verdichten sich mit der Zeit — aber nur, solange sie vollständig mit Energie versorgt sind.',
  'help.energy.title': 'Energie',
  'help.energy.body':
    'Anlagen versorgen nur, was Stromleitungen mit ihnen verbinden (siehe Netz und Leitungen). Solar liefert mittags am meisten und leidet unter Wolken; Wind folgt dem Wetter, Tag und Nacht. Batterien speichern den Mittagsüberschuss für den Abend; die Biogasanlage ist regelbare Reserve — zuverlässig, aber teuer im Betrieb, und sie springt nur an, wenn Sonne, Wind, Wasser und Speicher die Last nicht decken; meist steht sie in Bereitschaft. Dichte Gebäude bekommen automatisch Dach-PV. Die Wasserstoffanlage elektrolysiert Überschuss, den Batterien und Pumpspeicher nicht aufnehmen können — noch vor der Netzeinspeisung, denn eine im Tank gehaltene Einheit ersetzt später einen teuren Import: Sie füllt einen großen Tank, verstromt in der Flaute über ihre Brennstoffzelle und lässt bei vollem Tank die Elektrolyseure weiterlaufen, um Wasserstoff zu verkaufen, wann immer das mehr einbringt als der Export — abgeregelte Energie wird zu Einnahmen. Die Netzleitung handelt zum Spotpreis, der der Region folgt: sonnige, windige Stunden sind billig, windstille bedeckte Abende teuer — die gestrichelte bernsteinfarbene Linie im Energie-Graphen. Mit aktiviertem Stromhandel verkaufen deine Speicher zu Knappheitspreisen — aber nur die Spitzenladung eines fast vollen Speichers und nur, solange Überschuss sie nachfüllt, sodass der Verkauf Energie, die du ohnehin exportiert oder abgeregelt hättest, in eine teure Stunde verschiebt und die eigentliche Reserve für die Dunkelflaute erhalten bleibt — und kaufen billigen regionalen Überschuss. Ein Gezeitenkraftwerk an der Küste ist vollständig vorhersagbar — vier Erzeugungsspitzen und vier Stillwasserphasen am Tag, die langsam gegen die Uhr wandern — deshalb überbrückt der Speicher die Flaute. Dieselbe Küste trägt auch Offshore-Windräder und steigert die Zufriedenheit von Gebäuden mit Meerblick. Ein Geothermiekraftwerk baut nur auf einem Hotspot und erzeugt Tag und Nacht bei jedem Wetter dieselbe Menge — die einzige echte Grundlast —, aber jeder Hotspot trägt nur eine begrenzte Zahl Bohrungen, bevor sein Reservoir auszukühlen beginnt und jede Bohrung darauf mit hinunterzieht. Smart Meter werden Gebäude für Gebäude ausgerollt; Gebäude mit Zähler laden ihre Autos bei Überschuss und verschieben einen Teil von Last und Heizung, bis Sonne oder Wind zurück sind — die blasse gestrichelte Linie in der Verbrauchsfarbe zeigt, wie hoch der Verbrauch ohne diese Verschiebung wäre. Ein Demand-Response-Vertrag lässt Gewerbe, Einzelhandel und Industrie im Defizit einen Teil ihrer Last abwerfen — gegen eine tägliche Bereitstellungsprämie plus eine Abrufprämie je Einheit, automatisch abgerufen, wenn das günstiger ist als Import oder die Leitung voll ist, höchstens ein paar Stunden am Tag; abgeworfene Last vergrößert ebenfalls die Lücke unter der gestrichelten Linie.',
  'help.grid.title': 'Netz und Leitungen',
  'help.grid.body':
    'Stromleitungen verbinden Anlagen und Gebäude zu Netzinseln — eine Anlage versorgt nur ihre eigene Insel. Ziehe Stromleitungen (⚡, Taste L) von einer Anlage entlang deiner Straßen — sie laufen über Straßen und über Wasser. Jedes angeschlossene Leitungsfeld und jede Anlage versorgt Gebäude im Umkreis von drei Feldern. Eine Leitung ohne Anlage führt keinen Strom; das Versorgungs-Overlay zeigt, was angeschlossen ist. Städte aus der Zeit vor den Leitungen haben ihre Leitungen entlang der Straßen geschenkt bekommen.',
  'help.districts.title': 'Netzinseln und Umspannwerke',
  'help.districts.body':
    'Deine Leitungen und Anlagen bilden Netzinseln – jedes zusammenhängende Netz ist eine. Eine Anlage versorgt nur ihre Insel; was dort nicht gebraucht wird, wird gespeichert, exportiert oder abgeregelt, nie in eine andere Insel getragen. Import und Export laufen über Umspannwerke (🏗, Taste X): eine Insel ohne ist auf sich gestellt. Das Overlay „Netz“ färbt die Inseln, die Energie-Schublade listet sie, der Inspektor nennt den Bezirk einer Kachel. Städte von vor den Bezirken: dein Park kann jetzt eine eigene Insel sein – ziehe eine Leitung zur Stadt und setze ein Umspannwerk.',
  'help.water.title': 'Wasser und Wasserkraft',
  'help.water.body':
    'Jede Karte hat einen Fluss, einen See und ein Meer an einem Rand. Straßen überqueren den Fluss als Brücken (teurer pro Feld), enden aber an der Küste. Ein Laufwasserkraftwerk auf dem Fluss erzeugt Tag und Nacht Strom — mehr nach Regenphasen, weniger in Trockenzeiten. Ein Pumpspeicher am Seeufer ist ein großer, aber trägerer Speicher, der sich nach den Batterien füllt.',
  'help.seasons.title': 'Jahreszeiten, Heizung und Kühlung',
  'help.seasons.body':
    'Ein Jahr hat vier Jahreszeiten zu je fünf Tagen. Der Sommer bringt lange Tage und kräftige Sonne; der Winter kurze Tage, schwache PV, mehr Wolken und Wind — und Kälte. Alle Gebäude heizen elektrisch, die Heizlast steigt mit der Kälte: Der Winterabend ist die schwerste Stunde des Jahres. Im Sommer kühlen alle Gebäude elektrisch: Die Kühllast erreicht ihre Spitze am späten Nachmittag, wenn die PV nachlässt. Schnee aus dem Winter schmilzt im Frühling in den Fluss. Die Gebäudedämmung ist ein einmaliges Upgrade, das die Heiz- und Kühllast halbiert.',
  'help.heat.title': 'Fernwärme',
  'help.heat.body':
    'Ein Heizwerk ist eine große Wärmepumpe. Es speist Wärme in die Straßen ein, die es berühren, 12 Straßenkacheln weit, und jedes Gebäude an diesen Straßen bezieht seine Wärme aus dem Netz, statt selbst zu heizen. Der COP der Pumpe — Wärmeeinheiten je Stromeinheit — liegt bei mildem Wetter um 3,5 und fällt bei strenger Kälte Richtung 1,8; der Winter bleibt also hart, aber ein versorgtes Gebäude kostet nur einen Bruchteil des Stroms. Ein Wärmespeicher ist ein Warmwassertank: Solange die Nächte kalt sind, füllt ihn Überschuss, den Batterien und Pumpspeicher nicht aufnehmen, über die Heizwerke, bevor etwas exportiert wird — und er deckt später die abendliche Wärmespitze. Wärme wird nie wieder zu Strom. Reichen Heizwerke und Speicher nicht, entsteht der Rest der Wärme wie bisher vor Ort. Beide Anlagen brauchen Netzstrom; das Wärme-Overlay zeigt das Netz und wer daran hängt.',
  'help.ev.title': 'E-Mobilität',
  'help.ev.body':
    'Deine Bürger fahren E-Autos. Das Laden zu Hause hat abends seinen Höhepunkt — genau dann, wenn die Sonne weg ist. Ladeparks verschieben die Last in den sonnigen Mittag, und das Smart-Charging-Upgrade folgt dem Überschuss automatisch.',
  'help.traffic.title': 'Verkehr',
  'help.traffic.body':
    'Jedes Auto pendelt: morgens zur Arbeit, abends zurück, auf der schnellsten Route, die es findet. Eine Spur fasst zwei Autos; hinter vollen Kacheln bilden sich Staus, und lange Pendelzeiten kosten Zufriedenheit. Alleen fassen vier Autos pro Spur bei höherem Tempo und lassen sich über bestehende Straßen ziehen. Das Verkehrs-Overlay zeigt, wo es stockt.',
  'help.deliveries.title': 'Lieferverkehr',
  'help.deliveries.body':
    'Läden brauchen Waren. Ein Logistikdepot schickt drei E-Lieferwagen auf Touren über die Straßen; ein Laden, den anderthalb Tage kein Wagen erreicht hat, wächst nicht weiter. Lieferwagen stehen im Stau wie Autos und laden im Depot – also Strom anschließen und in Reichweite der Einkaufsstraßen bauen. Das Lieferungen-Overlay zeigt, wer fällig ist. Lieferwagen beladen vor der Ladentour an einer versorgten Fabrik in Reichweite; ein Depot ohne Fabrik importiert die Ware und zahlt pro Tour eine Gebühr. Fabriken folgen deinen Läden, laufen Tag und Nacht — und Wohnhäuser wenige Kacheln daneben sind weniger zufrieden.',
  'help.transit.title': 'ÖPNV',
  'help.transit.body':
    'Setze Haltestellen auf deine Straßen und baue ein Busdepot. Drei Elektrobusse fahren die Haltestellen ab, die am längsten warten; eine Haltestelle mit kürzlichem Bushalt gilt als bedient und deckt die Straßen ringsum ab. Pendler mit bedienter Haltestelle nahe Wohnung und Arbeit lassen das Auto stehen, was Verkehr und abendliche Ladespitze entlastet. Zu viele Haltestellen für ein Depot bleiben teils unbedient.',
  'help.rail.title': 'Eisenbahn',
  'help.rail.body':
    'Verlege Gleise mit dem Gleis-Werkzeug; sie dürfen Straßen (Bahnübergänge) und den Fluss (Brücken) kreuzen. Ein Zug drei Kacheln vor einem Bahnübergang schließt dessen Schranken, und der Straßenverkehr wartet davor — eine Straße quer über eine viel befahrene Strecke kostet also Pendelzeit. Ein mangels Strom auf dem Übergang liegengebliebener Zug wird irgendwann umfahren, hält die Straße bis dahin aber auf. Eine Überführung auf einem geraden Übergang führt die Straße über das Gleis; diese Straße wartet nie. Setze einen Bahnhof an Gleis und Straße und ein Betriebswerk ans Gleis: das Werk schickt zwei Personenzüge zu den Bahnhöfen, die am längsten warten. Ein Pendler, dessen Wohnung und Arbeitsplatz je im Umkreis von acht Kacheln um verschiedene bediente Bahnhöfe desselben Netzes liegen, fährt Bahn statt Auto — weniger Verkehr, kleinere Abendladespitze. Ein Güterbahnhof bei Fabriken lädt Güter; einer beim Logistikdepot entlädt sie, und ein per Bahn versorgtes Depot schickt seine Lieferwagen ohne Fabrik-Umweg und ohne Importgebühr los. Züge fahren an der Oberleitung, die die Netzinsel des Betriebswerks speist: ein Defizit dort bremst sie, ein Blackout stoppt sie — also das Werk auf eine gut versorgte Insel mit Umspannwerk.',
  'help.services.title': 'Stadtdienste',
  'help.services.body':
    'Feuerwehr und Polizei schützen jedes Gebäude in ihrem Ring, aber nur mit Netzanschluss. Für die höchste Dichte brauchen Gebäude Feuerwehrschutz; ohne Polizeischutz sinken Zufriedenheit und Steuereinnahmen, sobald die Stadt 100 Einwohner hat. Das Dienste-Overlay zeigt, wer abgedeckt ist.',
  'help.controls.title': 'Steuerung',
  'help.controls.body':
    'Linke Maustaste: gewähltes Werkzeug benutzen (für Straßen und Zonen ziehen). Rechte oder mittlere Maustaste ziehen: Ansicht bewegen. Mausrad: zoomen. Q/E: Ansicht drehen. WASD/Pfeile: bewegen. Strg+S: Schnellspeichern. Das Spiel speichert alle 30 Sekunden automatisch.',
  'help.saves.title': 'Spielstände',
  'help.saves.body':
    'Die laufende Stadt steckt im automatischen Spielstand (Strg+S speichert sofort). Unter „Spielstände“ in der Fußleiste behältst du beliebig viele benannte Städte: Speichere die aktuelle, dann kannst du Einträge laden, überschreiben, umbenennen, exportieren oder löschen; eine importierte Datei landet in der Liste, ohne geladen zu werden.',
  'help.icons.title': 'Warnsymbole',
  'help.icons.body':
    'Ein roter Blitz über einem Gebäude bedeutet: nicht an eine Anlage angeschlossen. Ein oranger Blitz: das Netz kann den Bedarf gerade nicht decken. Ein blaugrauer Blitz über einer Anlage: sie erreicht kein Gebäude. Ihre Erzeugung zählt trotzdem, aber niemand in der Nähe nutzt sie – ziehe eine Leitung zu den Häusern.',
  'help.nature.title': 'Wald und Natur',
  'help.nature.body':
    'Jede Karte startet mit Wald. Wer hindurchbaut, rodet ihn gegen eine Gebühr, die mit dem Wuchs steigt — eine Straße durch den Wald kostet also mehr als über offenes Land; die Planierraupe rodet reinen Wald zum selben Preis. Wald im Umkreis von fünf Feldern um ein Gebäude hebt die Zufriedenheit, zusätzlich zu Parks. Neuen Wald pflanzt du flächenweise (🌲); Setzlinge brauchen ein paar Spieltage bis zur Reife. Der Haken: Bäume bremsen den Wind, eine Turbine im geschlossenen Wald verliert bis zu 30 % Leistung. Pflanze den Wald dort, wo Menschen wohnen, und halte ihn vom Windpark fern.',
  'help.terrain.title': 'Hügel und Hänge',
  'help.terrain.body':
    'Jede Karte hat Hügel. Steilhänge sind nicht bebaubar, Bauen am Hang kostet einen Aufschlag. Windräder erzeugen auf Anhöhen mehr, Laufwasserkraft profitiert vom Gefälle des Flusses, und Pumpspeicher speichern umso mehr, je höher sie über dem See liegen.',
  'help.disasters.title': 'Katastrophen',
  'help.disasters.body':
    'Stürme kündigen sich einige Stunden vorher an, fahnen dann jede Windkraftanlage oberhalb ihrer Abschaltgeschwindigkeit und schlagen quer durch die Stadt in Masten, Turbinen, Anlagen und Gebäude ein. Brände kommen ohne Vorwarnung: Die Gefahr wächst mit Trockenheit und mit dichten Gebäuden, die keine Feuerwache erreicht, und bei Trockenheit kann reifer Wald auch von selbst Feuer fangen; das Feuer breitet sich dann auf Nachbargebäude und reifen Wald aus — Straßen und Wasser stoppen sie, und Feuerwehrabdeckung bremst die Ausbreitung und löscht schneller. Hochwasser kündigt sich noch früher an und überflutet jedes Mal dasselbe tiefe Land am Fluss und am See, sodass Bauen im Überschwemmungsgebiet eine bewusste Wahl ist. Ein beschädigtes Feld ist außer Betrieb — Anlagen erzeugen nicht mehr, Leitungen leiten nicht mehr, Gebäude bleiben dunkel, Wachen decken nicht mehr ab —, bis es repariert ist; das kostet über die Zeit Geld und stockt, sobald die Kasse leer ist, aber die Planierraupe räumt ein zerstörtes Feld auch so. Die Stärke wählst du beim Gründen einer Stadt; bestehende Städte spielen ohne Katastrophen weiter.',

  'imprint.title': 'Impressum',
  'imprint.according': 'Angaben gemäß § 5 DDG',
  'imprint.contact': 'Kontakt',
  'imprint.responsible': 'Verantwortlich für den Inhalt',
  'imprint.disclaimer.title': 'Haftungsausschluss',
  'imprint.disclaimer.body':
    'Dies ist ein kostenloses Open-Source-Browserspiel (MIT-Lizenz). Trotz sorgfältiger Prüfung wird keine Haftung für externe Links übernommen; für deren Inhalte sind ausschließlich die jeweiligen Betreiber verantwortlich.',
  'imprint.osm.title': 'Kartendaten von OpenStreetMap',
  'imprint.osm.data':
    'Importierte Städte entstehen aus OpenStreetMap-Daten, © OpenStreetMap-Mitwirkende, lizenziert unter der Open Database License (ODbL). Details:',
  'imprint.osm.requests':
    'Beim Import einer Stadt gehen dein Suchtext und die gewählten Koordinaten an die Dienste Nominatim (Ortssuche) und Overpass (Kartendaten) der OpenStreetMap Foundation — und, wie bei jeder Webanfrage, deine IP-Adresse; ist der erste Overpass-Server ausgelastet, erhält stattdessen der Ersatzserver overpass.kumi.systems die Koordinaten. Voltopia speichert nichts davon: die geladenen Daten bleiben in deinem Browser.',

  'modal.close': 'Schließen',

  'smallScreen.title': 'Voltopia braucht einen größeren Bildschirm',
  'smallScreen.body':
    'Voltopia ist für Tablets, Laptops und Desktops gebaut. Auf einem Smartphone passen Karte, Baumenü und Energiepanel nicht auf den Schirm, da macht Städtebau keinen Spaß. Bitte öffne es auf einem größeren Display.',
  'smallScreen.continue': 'Trotzdem fortfahren',

  'tutorial.welcome.title': 'Willkommen in Voltopia!',
  'tutorial.welcome.body':
    'Deine Stadt läuft komplett mit erneuerbarer Energie. Bringen wir das erste Viertel ans Netz.',
  'tutorial.road.title': 'Baue eine Straße',
  'tutorial.road.body':
    'Öffne unten das Baumenü, wähle das Straßenwerkzeug (🛣 oder Taste 2) und ziehe eine Linie übers Gras. Alles wächst entlang von Straßen.',
  'tutorial.zone.title': 'Weise Wohngebiete aus',
  'tutorial.zone.body':
    'Nimm das Wohngebiets-Werkzeug (🏠 oder Taste 3) und ziehe ein kleines Rechteck neben deine Straße.',
  'tutorial.power.title': 'Sorge für Strom',
  'tutorial.power.body':
    'Platziere aus dem Reiter Energie ein Windrad (🌀, Taste 7) oder einen Solarpark (☀️, Taste 6) neben deiner Straße. Der Ring zeigt, wie weit die Anlage allein reicht — nur ein paar Felder.',
  'tutorial.grid.title': 'Schließe das Netz an',
  'tutorial.grid.body':
    'Ziehe eine Stromleitung (⚡, Taste L) von der Anlage entlang deiner Straße. Gebäude im Umkreis von drei Feldern einer angeschlossenen Leitung bekommen Strom.',
  'tutorial.substation.title': 'Baue ein Umspannwerk',
  'tutorial.substation.body':
    'Dein Netz ist eine Netzinsel. Gib ihr ein Tor zum Außennetz: setze ein Umspannwerk (🏗, Taste X) neben deine Leitungen, damit ein Defizit importieren und ein Überschuss exportieren kann.',
  'tutorial.rail.title': 'Verbinde zwei Distrikte per Bahn',
  'tutorial.rail.body':
    'Verlege Gleise zwischen zwei Distrikten, setze in jedem einen Bahnhof an Gleis und Straße und ein Betriebswerk auf eine versorgte Insel. Sobald beide Bahnhöfe bedient werden, lassen ihre Pendler das Auto stehen.',
  'tutorial.growth.title': 'Sieh zu, wie es wächst',
  'tutorial.growth.body':
    'Mit Nachfrage, Straßen und Strom entstehen die ersten Häuser von selbst. Gib ihnen einen Moment (▶▶▶ beschleunigt).',
  'tutorial.night.title': 'Überstehe die Nacht',
  'tutorial.night.body':
    'Solar endet mit dem Sonnenuntergang — baue einen Batteriespeicher (🔋) für den Mittagsüberschuss und behalte das Energie-Panel im Blick. Viel Erfolg!',
  'tutorial.next': 'Weiter',
  'tutorial.done': 'Los geht’s!',
  'tutorial.skip': 'Tutorial überspringen',
  'tutorial.waiting': '… warte',

  'intro.close': 'Schließen',
  'intro.done': 'Verstanden',
  'intro.smartMeters.1.title': 'Smart Meter',
  'intro.smartMeters.1.body':
    'Deine Stadt ist groß genug, dass flexible Last zählt. Gebäude mit Smart Meter laden ihre Autos mit Überschuss und verschieben einen Teil ihres Verbrauchs und ihrer Heizung, bis Sonne oder Wind zurück sind. Öffne die Details und setze unter Stadt den Haken bei „Smart-Meter-Ausbau“, um die Montagetrupps loszuschicken.',
  'intro.smartMeters.2.title': 'Die Abdeckung wächst Tag für Tag',
  'intro.smartMeters.2.body':
    'Die Trupps installieren pro Spieltag eine feste Zahl Zähler, und jeder Zähler kostet Geld — die Zahl neben dem Schalter zeigt die Abdeckung. Die blasse gestrichelte Linie im Energiegraphen zeigt, wie hoch der Verbrauch ohne die verschobene Last gewesen wäre.',
  'intro.demandResponse.1.title': 'Abendspitze: Demand Response',
  'intro.demandResponse.1.body':
    'Zur abendlichen Spitzenlast wird dein Netz knapp und muss importieren oder Verbrauch unversorgt lassen. Mit dem „Demand-Response-Vertrag“ (Details → Stadt) werfen deine Betriebe im Defizit einen Teil ihrer Last ab — gegen eine tägliche Pauschale pro Gebäude plus einen Preis pro abgeworfener Einheit, für ein paar Abrufstunden am Tag. Schließ ihn ab, um die Spitze zu kappen.',
  'intro.demandResponse.2.title': 'Beobachte den ersten Abruf',
  'intro.demandResponse.2.body':
    'Der Vertrag wird automatisch abgerufen, sobald Abwerfen billiger ist als Importieren oder der Link voll ist. „✂ Abgeworfene Last“ im Energie-Panel zeigt, wie viel Last deine Betriebe abgeworfen haben.',
  'intro.islands.1.title': 'Dein Netz ist geteilt',
  'intro.islands.1.body':
    'Keine Stromleitung verbindet deine Bezirke, deshalb bilden sie getrennte Netzinseln. Jede Insel muss sich allein ausgleichen — mit eigener Erzeugung, eigenem Speicher, eigenem Defizit. Das Netz-Overlay und „Bezirke“ im Energie-Panel zeigen sie.',
  'intro.islands.2.title': 'Verbinde sie oder gib jeder ein Tor',
  'intro.islands.2.body':
    'Ziehe eine Stromleitung (⚡, Taste L) zwischen den Bezirken, um sie zu einer Insel zu verbinden, oder setze in jede Insel ein Umspannwerk (🏗, Taste X), damit jede bei Knappheit importieren und ihren Überschuss exportieren kann.',
  'intro.frequency.1.title': 'Den nächsten Ausfall abfangen',
  'intro.frequency.1.body':
    'Ein Kraftwerk ist ausgefallen und die Frequenz fiel zu tief, also wurden Gebäude abgeworfen. Batterien reagieren in Sekundenbruchteilen, Lastmanagement in Sekunden, und Biogas, Fluss- und Pumpspeicherkraftwerke bringen Schwungmasse. Baue Reserve, bis jeder Bezirk seine größte Einheit hält (grün in der Bezirksliste).',
  'intro.frequency.2.title': 'Das äußere Netz leihen',
  'intro.frequency.2.body':
    'Ein Umspannwerk verbindet einen Bezirk mit dem äußeren Netz, dessen Schwungmasse und schnelle Regelleistung einen Kraftwerksausfall abfangen, auch während der Bezirk importiert; ein zweites Umspannwerk sichert auch die Verbindung selbst ab. Inselbezirke müssen ihre Reserve selbst tragen.',
  'intro.hydrogen.1.title': 'Abregelung: Überschuss geht verloren',
  'intro.hydrogen.1.body':
    'Deine Anlagen erzeugen mehr, als die Stadt verbraucht und deine Speicher aufnehmen, also wird der Überschuss abgeregelt. Eine Wasserstoffanlage (🫧, Reiter Energie) elektrolysiert ihn zu Wasserstoff und hebt ihn für windstille Wochen auf. Baue eine neben deine Stromleitungen.',
  'intro.hydrogen.2.title': 'Vom Überschuss zum Wasserstoff und zurück',
  'intro.hydrogen.2.body':
    'Der Überschuss speist jetzt die Elektrolyseure („Elektrolyse“ im Energie-Panel). In der Flaute verstromt die Brennstoffzelle den gespeicherten Wasserstoff wieder, und bei vollem Tank wird der Überlauf verkauft.',
  'intro.heat.1.title': 'Heizlast im Winter',
  'intro.heat.1.body':
    'Die Heizung macht inzwischen einen großen Teil deines Verbrauchs aus, weil jedes Gebäude für sich elektrisch heizt. Ein Heizwerk (🔥, Reiter Energie) ist eine große Wärmepumpe mit besserem COP, die Fernwärme entlang der angrenzenden Straßen einspeist. Baue eines an eine belebte Straße.',
  'intro.heat.2.title': 'Wärme speichern, Last senken',
  'intro.heat.2.body':
    'Ein Wärmespeicher (🛢) füllt sich über die Heizwerke in Überschussstunden und deckt die abendliche Wärmespitze — so wandert Wärmepumpenlast aus der Spitze. „🏠 Gebäudedämmung“ (Details → Stadt) halbiert die Heizlast dauerhaft.',

  'win.title': 'Voltopia strahlt!',
  'win.body':
    'Alle Ziele erreicht: Deine Stadt läuft mit Sonne, Wind und kluger Planung. Bau weiter — oder starte eine größere Karte auf Schwer.',
  'win.continue': 'Weiterspielen',
  'scenarios.title': 'Szenarien',
  'scenarios.open': 'Szenarien',
  'scenarios.start': 'Szenario starten',
  'scenarios.deadline': 'Frist: {n} Tage',
  'scenarios.best.won': 'Bestes Ergebnis: gewonnen an Tag {n}',
  'scenarios.best.failed': 'Bestes Ergebnis: verloren an Tag {n}',
  'scenarios.best.none': 'Noch nicht gespielt',
  'scenarios.win': 'Gewinnen',
  'scenarios.fail': 'Verloren, wenn',
  'scenario.island.title': 'Insel ohne Importleitung',
  'scenario.island.teaser':
    'Kein Umspannwerk bringt Strom herein. Lass die Stadt wachsen und bring sie mit wenigen Blackouts durch den abschließenden Winter.',
  'scenario.dunkelflaute.title': 'Eine Winter-Dunkelflaute überstehen',
  'scenario.dunkelflaute.teaser':
    'Eine Solarstadt am Rand des Winters. Speicher und Wind entscheiden, wer das Licht anbehält.',
  'scenario.oldTown.title': 'Eine Altstadt elektrifizieren',
  'scenario.oldTown.teaser':
    'Eine dichte Stadt ohne Kraftwerk und Leitung. Versorge sie, überwiegend erneuerbar.',
  'scenario.stormSeason.title': 'Sturmsaison',
  'scenario.stormSeason.teaser':
    'Ein Windpark an einer langen Leitung, raues Wetter voraus. Härte das Netz und steh es durch.',
  'scenario.condition.population': 'Einwohner',
  'scenario.condition.money': 'Nettovermögen',
  'scenario.condition.cash': 'Kasse',
  'scenario.condition.deficitTicks': 'Defizit-Ticks',
  'scenario.condition.importedEnergy': 'Importierte Energie',
  'scenario.condition.renewableShare': 'Erneuerbarer Anteil',
  'scenario.condition.suppliedShare': 'Versorgte Gebäude',
  'scenario.panel.day': 'Tag {day} von {total}',
  'scenario.cond.atLeast': 'mindestens {v}',
  'scenario.cond.atMost': 'höchstens {v}',
  'scenario.window.lastDays': 'in den letzten {n} Tagen',
  'scenario.window.wholeRun': 'über die gesamte Laufzeit',
  'scenario.status.running': 'Läuft',
  'scenario.status.won': 'Gewonnen',
  'scenario.status.failed': 'Verloren',
  'scenario.end.won.title': 'Szenario gewonnen',
  'scenario.end.failed.title': 'Szenario verloren',
  'scenario.end.day': 'Beendet an Tag {n}',
  'scenario.end.continue': 'Weiterspielen',
  'scenario.end.retry': 'Nochmal',
  'scenario.end.scenarios': 'Szenarien',
  'stats.title': 'Stadtstatistik',
  'stats.empty':
    'Schau nach dem ersten vollen Tag wieder vorbei — Statistiken werden täglich erfasst.',
  'stats.population': 'Bevölkerung & Jobs',
  'stats.energy': 'Energie (Tagesdurchschnitt pro Tick)',
  'stats.money': 'Stadtkasse',
  'stats.happiness': 'Zufriedenheit',
  'stats.temperature': 'Temperatur (Tagesmittel, °C)',
  'stats.compare': 'Vergleichen mit',
  'stats.compare.none': 'keiner anderen Stadt',
  'stats.compare.option': '{name} · Tag {day}',
  'stats.compare.hint': 'Gestrichelt: die Vergleichsstadt, Gründung unter Gründung.',
  'stats.csvDays': 'CSV (Tage)',
  'stats.csvYears': 'CSV (Jahre)',
  'stats.annual': 'Jahresbericht',
  'stats.annual.running': 'laufend · {days} von {total} Tagen',
  'stats.col.year': 'Jahr',
  'stats.col.population': 'Einwohner',
  'stats.col.jobs': 'Jobs',
  'stats.col.happiness': 'Zufriedenheit',
  'stats.col.generation': 'Erzeugung',
  'stats.col.consumption': 'Verbrauch',
  'stats.col.renewable': 'EE-Anteil',
  'stats.col.import': 'Import',
  'stats.col.export': 'Export',
  'stats.col.deficit': 'Defizit-Ticks',
  'stats.col.money': 'Stadtkasse',
  'stats.col.moneyDelta': 'Δ Stadtkasse',
  'stats.gridTrade': 'Netzimport & -export (Tagesdurchschnitt pro Tick)',
  'stats.deficit': 'Defizit-Ticks pro Tag',
  'energy.legend.import': 'Import',
  'energy.legend.export': 'Export',
  'footer.stats': 'Statistik',
  'settings.title': 'Einstellungen',
  'settings.sound': 'Ton',
  'settings.soundEnabled': 'Soundeffekte',
  'settings.volume': 'Lautstärke',
  'settings.graphics': 'Grafik',
  'settings.shadows': 'Schatten',
  'settings.ambientOcclusion': 'Umgebungsverdeckung',
  'settings.ambientOcclusion.hint':
    'Weiche Schatten in Ecken und unter Objekten. Ausschalten, wenn das Spiel ruckelt.',
  'settings.reducedMotion': 'Bewegung reduzieren',
  'settings.diagnostics': 'Diagnose-Anzeige (Bildzeit, Draw Calls, Tick-Kosten)',
  'settings.gameplay': 'Spiel',
  'settings.introsEnabled': 'Einführungen anzeigen',
  'diagnostics.title': 'Diagnose',
  'diagnostics.frame': 'Bild',
  'diagnostics.tick': 'Sim-Tick',
  'diagnostics.draws': 'Draw Calls',
  'diagnostics.triangles': 'Dreiecke',
  'diagnostics.instances': 'Instanzen',
  'diagnostics.meshes': 'Meshes',
  'diagnostics.memory': 'Geometrien · Texturen · Programme',
  'diagnostics.city': 'Karte · Gebäude · Autos · Züge',
  'settings.theme': 'HUD-Design',
  'settings.theme.dark': 'Dunkel',
  'settings.theme.light': 'Hell',
  'footer.settings': 'Einstellungen',
  'footer.saves': 'Spielstände',
  'saves.title': 'Spielstände',
  'saves.current': 'Aktuelle Stadt speichern',
  'saves.nameLabel': 'Name des Spielstands',
  'saves.defaultName': '{city} – Tag {day}',
  'saves.saveNew': 'Als neuen Spielstand speichern',
  'saves.list': 'Gespeicherte Städte',
  'saves.empty':
    'Noch keine Spielstände. Speichere oben die aktuelle Stadt, um später zu ihr zurückzukehren.',
  'saves.details': 'Tag {day} · {population} Einwohner · {money} · {map}',
  'saves.load': 'Laden',
  'saves.overwrite': 'Überschreiben',
  'saves.confirmOverwrite': 'Wirklich überschreiben?',
  'saves.rename': 'Umbenennen',
  'saves.export': 'Exportieren',
  'saves.delete': 'Löschen',
  'saves.confirmDelete': 'Wirklich löschen?',
  'saves.incompatible':
    'Mit einer älteren Spielversion gespeichert; der Spielstand kann nur gelöscht werden.',
  'saves.nameRequired': 'Ein Spielstand braucht einen Namen.',
  'saves.loadFailed': 'Dieser Spielstand konnte nicht geladen werden.',
  'saves.saved': '„{name}“ gespeichert.',
  'saves.deleted': '„{name}“ gelöscht.',
  'saves.imported': '„{name}“ importiert. Lade ihn aus der Liste.',
  'saves.importedName': 'Importierte Stadt',
  'saves.transfer': 'Sicherung',
  'saves.exportCurrent': 'Aktuelle Stadt exportieren',
  'saves.import': 'Spielstand importieren',

  'share.button': 'Stadt teilen',
  'share.copied': 'Link kopiert ({size} KB).',
  'share.long': 'Manche Apps kürzen lange Links.',
  'share.copyFailed': 'Kopieren fehlgeschlagen – kopiere den Link unten.',
  'share.linkLabel': 'Link zum Teilen',
  'share.openLabel': 'Stadt-Link einfügen',
  'share.open': 'Öffnen',
  'share.invalid': 'Dieser Link enthält keine gültige Stadt.',
  'share.dialogTitle': 'Geteilte Stadt laden?',
  'share.dialogDetails': 'Karte {map} · Tag {day} · {population} Einwohner',
  'share.sandbox': 'Sandbox',
  'share.keepNote': 'Deine aktuelle Stadt bleibt als Spielstand erhalten.',
  'share.load': 'Laden',
  'share.cancel': 'Abbrechen',
  'share.keptName': 'Vor geteilter Stadt – {date}',
  'share.loadFailed': 'Die geteilte Stadt konnte nicht geladen werden. Bitte versuche es erneut.',

  'goals.title': 'Ziele',
  'goals.sandbox': 'Ziele sind im Sandbox-Modus aus.',
  'goal.firstPower.title': 'Eingeschaltet',
  'goal.firstPower.body': 'Baue dein erstes Kraftwerk.',
  'goal.population100.title': 'Dorf',
  'goal.population100.body': 'Erreiche 100 Einwohner.',
  'goal.population500.title': 'Stadt',
  'goal.population500.body': 'Erreiche 500 Einwohner.',
  'goal.cleanDay.title': 'Autark',
  'goal.cleanDay.body': 'Ein ganzer Tag ohne Defizit und Netzbezug (ab 50 Einwohnern).',
  'goal.evFleet.title': 'Unter Strom',
  'goal.evFleet.body': '30 Elektroautos auf deinen Straßen.',
  'goal.exporter.title': 'Stromexporteur',
  'goal.exporter.body': 'Speise 20.000 Energieeinheiten ins Netz ein.',
  'goal.hydroPower.title': 'Wasserkraft',
  'goal.hydroPower.body': 'Baue ein Laufwasserkraftwerk am Fluss.',
  'goal.tidalPower.title': 'Gezeitenkraft',
  'goal.tidalPower.body': 'Baue ein Gezeitenkraftwerk an der Küste.',
  'goal.geothermalBaseload.title': 'Grundlast',
  'goal.geothermalBaseload.body':
    'Decke einen ganzen Tag lang 15 % deiner Erzeugung mit Geothermie.',
  'goal.gridBuilder.title': 'Unter Strom',
  'goal.gridBuilder.body': 'Baue deine erste Stromleitung.',
  'goal.winterResilience.title': 'Winterfest',
  'goal.winterResilience.body':
    'Überstehe einen ganzen Winter ohne einen einzigen unterversorgten Tick (ab 50 Einwohnern).',
  'goal.summerResilience.title': 'Hitzefest',
  'goal.summerResilience.body':
    'Überstehe einen ganzen Sommer ohne einen einzigen unterversorgten Tick (ab 50 Einwohnern).',
  'goal.safeCity.title': 'Sichere Stadt',
  'goal.safeCity.body': 'Feuerwehr und Polizei decken 90 % der Gebäude ab (ab 100 Einwohnern).',
  'goal.safeCity.progress': 'Feuerwehr {fire} % · Polizei {police} %',
  'goal.freeFlow.title': 'Freie Fahrt',
  'goal.freeFlow.body':
    'Ein ganzer Tag mit Pendelzeiten unter dem 1,15-fachen der freien Fahrt (ab 300 Einwohnern).',
  'goal.wellStocked.title': 'Gut versorgt',
  'goal.wellStocked.body': 'Einen ganzen Tag lang 95 % der Läden beliefert (ab 20 Läden).',
  'goal.modalShift.title': 'Verkehrswende',
  'goal.modalShift.body':
    'Einen ganzen Tag lang lassen 30 % der Pendler das Auto zu Hause (Bus, Bahn, zu Fuß oder Rad) (ab 300 Einwohnern).',
  'goal.stormProof.title': 'Sturmfest',
  'goal.stormProof.body': 'Überstehe einen ganzen Sturm ohne einen einzigen unterversorgten Tick.',
  'goal.warmWinter.title': 'Warmer Winter',
  'goal.warmWinter.body':
    'Liefere einen ganzen Wintertag lang mindestens die Hälfte der Wärme über das Fernwärmenetz, ohne dass jemand auf die eigene Heizung zurückfällt.',
  'goal.flexibleCity.title': 'Flexible Stadt',
  'goal.flexibleCity.body':
    'Verschiebe einen halben Tag lang Last mit Smart Metern auf 80 % deiner Gebäude (ab 50 Einwohnern).',
  'goal.loadManager.title': 'Lastmanager',
  'goal.loadManager.body':
    'Wirf unter einem Demand-Response-Vertrag 20.000 Energieeinheiten Gewerbelast ab.',
  'goal.localGoods.title': 'Aus eigener Produktion',
  'goal.localGoods.body':
    'Ein ganzer Tag, an dem jede Liefertour in deinen eigenen Fabriken beladen wurde (ab 10 belieferten Läden und 3 Fabriken).',
  'goal.districtGrid.title': 'Jeder Bezirk am Netz',
  'goal.districtGrid.body':
    'Jede Netzinsel mit mindestens 20 Gebäuden hat ein Umspannwerk, und keine Insel hatte den ganzen Tag ein Defizit.',
  'goal.stableGrid.title': 'Stabiles Netz',
  'goal.stableGrid.body': 'Ein ganzer Tag ohne Lastabwurf oder Blackout.',
  'goal.railCity.title': 'Bahnstadt',
  'goal.railCity.body':
    'Ein ganzer Tag, an dem mindestens 15 % der Pendler mit dem Zug fahren und ein Depot per Bahn versorgt wird, in einer Stadt ab 300 Einwohnern.',
  'goal.activeCity.title': 'Aktive Stadt',
  'goal.activeCity.body':
    'Ein ganzer Tag, an dem mindestens 25 % der Pendler zu Fuß oder mit dem Rad zur Arbeit kommen, in einer Stadt ab 150 Einwohnern.',

  // Budget-Panel und Kachel-Inspektor.
  'budget.title': 'Budget',
  'budget.dayUnit': 'Tag',
  'budget.income': 'Einnahmen',
  'budget.expenses': 'Unterhalt & Kosten',
  'budget.tax': 'Steuern',
  'budget.export': 'Netzeinspeisung',
  'budget.hydrogen': 'Wasserstoffverkauf',
  'budget.roads': 'Straßen, Leitungen & Gleise',
  'budget.avenues': 'Alleen',
  'budget.busStops': 'Haltestellen',
  'budget.biogasFuel': 'Biogas-Brennstoff',
  'budget.repair': 'Reparaturen',
  'budget.smartMeters': 'Smart Meter',
  'budget.demandResponse': 'Demand Response',
  'budget.policies': 'Verordnungen',
  'budget.goodsImport': 'Güterimport',
  'budget.import': 'Netzbezug',
  'budget.gridFees': 'Netzentgelte',
  'budget.interest': 'Zinsen',
  'budget.repayment': 'Tilgung (Zahlungsfluss)',
  'finance.title': 'Finanzen',
  'finance.debt': 'Schulden',
  'finance.cap': 'Limit',
  'finance.rating': 'Bonität',
  'finance.grant': 'Förderung übrig',
  'finance.granted': 'Förderung',
  'finance.noCredits': 'Keine offenen Kredite.',
  'credit.loan': 'Darlehen',
  'credit.bond': 'Anleihe',
  'credit.take': '{amount} ⌁ leihen',
  'credit.repay': 'Tilgen',
  'credit.daysLeft': 'noch {days} T',
  'credit.term': '{days} T Laufzeit',
  'credit.rate': '{rate} p.a.',
  'rating.A': 'A: solide Finanzen – Kredit zum Basiszins',
  'rating.B': 'B: etwas Schulden oder ein Tag im Minus – Kredit etwas teurer',
  'rating.C': 'C: hohe Schulden oder wiederholte Defizite – teurer Kredit',
  'rating.D': 'D: überschuldet – kein neuer Kredit',
  'budget.note': 'Unterhalt kostet nur Geld – er verbraucht keine Energie.',

  'inspect.bridge': 'Brücke',
  'costPreview.bridge': '🌉 {count} Brückenfeld',
  'costPreview.bridges': '🌉 {count} Brückenfelder',
  'inspect.plant': 'Anlage',
  'inspect.density': 'Dichte',
  'inspect.vacantLot': 'unbebaut',
  'inspect.river': 'Fluss',
  'inspect.lake': 'See',
  'inspect.sea': 'Meer',
  'inspect.empty': 'Freies Land',
  'inspect.section.money': 'Geld',
  'inspect.section.energy': 'Energie',
  'inspect.section.growth': 'Nachfrage & Wachstum',
  'inspect.section.services': 'Dienste',
  'inspect.section.traffic': 'Verkehr',
  'inspect.section.deliveries': 'Lieferungen',
  'inspect.section.transit': 'ÖPNV',
  'inspect.section.rail': 'Eisenbahn',
  'inspect.section.goods': 'Güter',
  'inspect.roadClass': 'Straßenart',
  'inspect.street': 'Straße',
  'inspect.avenue': 'Allee',
  'inspect.trafficLoad': 'Auslastung',
  'inspect.laneCapacity': 'Autos pro Spur',
  'inspect.deliveryState': 'Status',
  'inspect.delivery.supplied': 'beliefert',
  'inspect.delivery.due': 'fällig',
  'inspect.delivery.unsupplied': 'unversorgt',
  'inspect.lastDelivery': 'Letzte Lieferung',
  'inspect.lastDelivery.daysAgo': 'vor {days} Tagen',
  'inspect.lastDelivery.never': 'nie',
  'inspect.factory.goods': 'Güter',
  'inspect.factory.supplying': 'Beliefert Depots in Reichweite',
  'inspect.factory.unpowered': 'Kein Strom — Depots importieren stattdessen',
  'inspect.depot.vans': 'Lieferwagen',
  'inspect.depot.vansValue': '{driving} unterwegs · {charging} laden · {total} gesamt',
  'inspect.depot.shopsInReach': 'Läden in Reichweite',
  'inspect.depot.factoriesInReach': 'Fabriken in Reichweite',
  'inspect.depot.goodsSource': 'Güter',
  'inspect.depot.goodsLocal': 'Lokal beladen, nächste Fabrik {tiles} Kacheln entfernt',
  'inspect.depot.goodsImported': 'Importiert, {fee} pro Tour',
  'inspect.busStop': 'Haltestelle',
  'inspect.stopState': 'Bedienung',
  'inspect.stop.served': 'bedient',
  'inspect.stop.due': 'fällig',
  'inspect.stop.unserved': 'unbedient',
  'inspect.lastBus': 'Letzter Bus',
  'inspect.lastBus.hoursAgo': 'vor {hours} h',
  'inspect.transitCovered': 'Abgedeckt',
  'inspect.buses': 'Busse',
  'inspect.buses.value': '{driving} unterwegs · {charging} laden · {total} gesamt',
  'inspect.stopsInReach': 'Haltestellen in Reichweite',
  'inspect.railNetwork': 'Netz',
  'inspect.railNetwork.value': '{tiles} Gleiskacheln · {trains} Züge',
  'inspect.overpass': 'Kreuzung',
  'inspect.overpass.value': 'Straßenüberführung – der Verkehr wartet hier nie',
  'inspect.railNetwork.tiles': '{tiles} Gleiskacheln',
  'inspect.lastTrain': 'Letzter Zug',
  'inspect.coveredCommuters': 'Pendler im Einzugsgebiet',
  'inspect.terminalLoads': 'Lädt Güter',
  'inspect.terminalUnloads': 'Entlädt Güter',
  'inspect.depotsInReach': 'Depots in Reichweite',
  'inspect.trains': 'Züge',
  'inspect.trains.value':
    '{passenger} Personen · {freight} Güter · {running} unterwegs · {stalled} stehend',
  'inspect.catenary': 'Oberleitung',
  'inspect.catenary.fed': 'vom Netz gespeist',
  'inspect.catenary.none': 'kein Netzanschluss',
  'inspect.inNetwork': 'Im Netz',
  'inspect.inNetwork.value': '{stations} Bahnhöfe · {terminals} Güterbahnhöfe',
  'inspect.upkeep': 'Unterhalt',
  'inspect.tax': 'Steuerbeitrag',
  'inspect.net': 'Saldo',
  'inspect.consumption': 'Verbrauch',
  'inspect.nowPeak': 'jetzt / Spitzenlast dieser Kachel',
  'inspect.loadFactor': 'Lastprofil jetzt',
  'inspect.generation': 'Erzeugung',
  'inspect.nowNameplate': 'jetzt / Nennleistung',
  'inspect.tideFactor': 'Gezeitenströmung',
  'inspect.siteFactor': 'Standortfaktor',
  'inspect.storedEnergy': 'Ladezustand',
  'inspect.supplyStatus': 'Versorgung',
  'inspect.connected': 'Netzanschluss',
  'inspect.yes': 'ja',
  'inspect.no': 'nein',
  'inspect.lineAttached': 'Am Netz',
  'inspect.serves': 'Versorgt',
  'inspect.servesNearby': 'Gebäude im Umkreis',
  'inspect.servesNothing': 'kein Gebäude',
  'inspect.servesNothingHint':
    'Die Erzeugung zählt trotzdem – ziehe eine Leitung zu den Häusern oder zu einer Anlage, die eine hat.',
  'inspect.demand': 'Zonennachfrage',
  'inspect.residents': 'Einwohner',
  'inspect.troubled': 'Ticks unterversorgt',
  'inspect.growthOk': 'Nichts blockiert das Wachstum hier',
  'inspect.supply.notConnected': 'nicht angeschlossen',
  'inspect.supply.undersupplied': 'unterversorgt',
  'inspect.supply.supplied': 'versorgt',
  'inspect.fire': 'Feuerwehrschutz',
  'inspect.police': 'Polizeischutz',
  'inspect.covered': 'abgedeckt',
  'inspect.uncovered': 'nicht abgedeckt',
  'inspect.stationStatus': 'Station',
  'inspect.stationActive': 'aktiv',
  'inspect.stationUnpowered': 'ohne Strom, deckt nichts ab',
  'inspect.blocker.noRoad': 'Keine Straße an dieser Kachel',
  'inspect.blocker.lowDemand': 'Zu wenig Nachfrage für diese Zone',
  'inspect.blocker.notConnected': 'Keine angeschlossene Stromleitung in Reichweite',
  'inspect.blocker.undersupplied': 'Gerade zu wenig Energie',
  'inspect.blocker.tooYoung': 'Gebäude zu jung zum Verdichten',
  'inspect.blocker.maxDensity': 'Bereits maximale Dichte',
  'inspect.blocker.cityUnhappy': 'Stadt zu unzufrieden zum Wachsen',
  'inspect.blocker.notLand': 'Bauen auf Wasser nicht möglich',
  'inspect.blocker.noFireCoverage': 'Keine Feuerwehr in Reichweite für die nächste Dichte',
  'inspect.blocker.noDeliveries':
    'Keine Lieferungen – braucht ein versorgtes Logistikdepot in Reichweite',
  'inspector.elevation': 'Höhenstufe',
  'inspector.steepSlope': 'Steilhang — nicht bebaubar',
  'inspector.terrain': 'Gelände',
  'inspector.terrainBonus': 'Geländebonus',
  'inspect.hotspot': 'Geothermie-Hotspot',
  'inspect.hotspotQuality': 'Ergiebigkeit',
  'inspect.hotspotWells': 'Bohrungen / Kapazität',
  'inspect.hotspotHint': 'Ergiebigkeit des Hotspots und Reservoirtemperatur seines Feldes.',
  'inspect.heatReach': 'Wärmenetz',
  'inspect.heatReachHint':
    'Erreichte Straßenkacheln · versorgte Gebäude. Das Netz folgt den Straßen, die das Heizwerk berühren.',
  'inspect.heatCop': 'Wärmepumpen-COP',
  'inspect.heatActive': 'heizt',
  'inspect.heatInactive': 'aus — nicht angeschlossen oder beschädigt',
  'inspect.heatNoRoad': 'Keine Straße berührt dieses Heizwerk, es versorgt niemanden',
  'inspect.heating': 'Heizung',
  'inspect.heatNetwork': 'Fernwärme',
  'inspect.heatOwn': 'eigene Heizung',
  'inspect.district': 'Bezirk',
  'inspect.districtBalance': 'Bilanz',
  'inspect.districtFigures': '{generation} rein, {consumption} raus',
  'inspect.districtDeficit': 'im Defizit',
  'inspect.substationLink': 'Link',
  'inspect.substationFlow': 'Import {importValue} / Export {exportValue}',
  'inspect.substationCapacity': 'Link-Kapazität',
  'inspect.substationCapacityValue': '{importCapacity} rein / {exportCapacity} raus pro Tick',
  'disaster.storm': 'Sturm',
  'disaster.fire': 'Brand',
  'disaster.flood': 'Hochwasser',
  'disaster.warning': 'Warnung · trifft in {hours} h {minutes} min ein',
  'disaster.active': 'läuft · noch {hours} h {minutes} min',
  'disaster.toast': '{kind} trifft die Stadt',
  'inspector.damage': 'Schaden',
  'inspector.damage.value': '{points} Punkte · außer Betrieb, Reparaturen kosten mit der Zeit Geld',
  'inspector.damage.frozen':
    '{points} Punkte · außer Betrieb, Reparatur wartet, bis {event} vorüber ist',
};

const translations: Record<Locale, Record<TranslationKey, string>> = { en, de };

/** Substitute `{name}` placeholders — the one definition for `t` and `englishText`. */
function fill(text: string, vars?: Record<string, string | number>): string {
  if (!vars) return text;
  let filled = text;
  for (const [name, value] of Object.entries(vars)) {
    filled = filled.replaceAll(`{${name}}`, String(value));
  }
  return filled;
}

/** English text of a key, for machine-facing output (agent tools, logs). */
export function englishText(key: TranslationKey, vars?: Record<string, string | number>): string {
  return fill(en[key], vars);
}

const LOCALE_STORAGE_KEY = 'voltopia.locale';

function detectLocale(): Locale {
  try {
    const stored = localStorage.getItem(LOCALE_STORAGE_KEY);
    if (stored === 'en' || stored === 'de') return stored;
  } catch {
    // storage unavailable (private mode etc.) — fall through
  }
  return navigator.language?.toLowerCase().startsWith('de') ? 'de' : 'en';
}

interface I18nContextValue {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(detectLocale);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    try {
      localStorage.setItem(LOCALE_STORAGE_KEY, next);
    } catch {
      // best effort only
    }
  }, []);

  const t = useCallback(
    (key: TranslationKey, vars?: Record<string, string | number>) => {
      const text: string = translations[locale][key] ?? en[key] ?? key;
      return fill(text, vars);
    },
    [locale],
  );

  const value = useMemo(() => ({ locale, setLocale, t }), [locale, setLocale, t]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const context = useContext(I18nContext);
  if (!context) throw new Error('useI18n must be used inside I18nProvider');
  return context;
}

/** Translate a rejection code from the simulation worker. */
export function rejectionKey(code: string): TranslationKey | null {
  const key = `rejection.${code}`;
  return key in en ? (key as TranslationKey) : null;
}

/**
 * i18n key for a disaster kind. Lives here (not in a UI component) because
 * more than one screen needs it — the tile inspector today, a warning
 * banner later — and the kind-to-key map must exist exactly once.
 */
export function disasterLabelKey(kind: DisasterKind): TranslationKey {
  return kind === DisasterKind.Storm
    ? 'disaster.storm'
    : kind === DisasterKind.Fire
      ? 'disaster.fire'
      : 'disaster.flood';
}
