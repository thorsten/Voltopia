# Voltopia Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan milestone-by-milestone. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** A browser city-builder with renewable-energy balancing as the core mechanic, per `docs/idea.md`.

**Architecture:** Deterministic fixed-tick simulation (4 ticks/s) running in a Web Worker over typed-array grid layers; the worker emits tile diffs + global stats to the main thread. Rendering with three.js (orthographic isometric camera, InstancedMesh everywhere); React 19 UI for HUD/tools; IndexedDB persistence behind a storage interface; PWA for offline play.

**Tech Stack:** React 19, Vite, TypeScript (strict), pnpm, three.js, Vitest (+ v8 coverage), Playwright, vite-plugin-pwa.

**Spec:** `docs/idea.md`

## Global Constraints

- TypeScript `strict: true`; pnpm as package manager
- `src/sim/` is pure logic: no DOM, no three.js imports (enforced by convention + tests run in node env)
- Simulation deterministic: all randomness via seeded RNG (`mulberry32`), including weather
- Worker → main messages carry only diffs of changed tiles + global values, never full state (exception: initial load/save snapshots)
- Grid 64×64 default, size configurable in one constant
- Fixed tick 4/s; speeds pause / 1× / 3× / 6×
- Vitest coverage of `src/sim/` ≥ 90%
- Correct energy terminology in code & UI (generation, consumption, state of charge, curtailment, peak load)
- No trademarks/assets/code from existing games

## Module Layout

```
src/
  shared/        # types, constants, message protocol, seeded RNG
    constants.ts   # tick rate + the central BALANCE tuning table (all numbers)
    grid.ts        # index<->xy helpers, direction masks
    daylight.ts    # seasonal daylight window shared by sim and render
    heap.ts        # binary heap for pathfinding
    messages.ts    # SimCommand / SimEvent discriminated unions
    rng.ts         # mulberry32 + helpers
    types.ts       # TileType, Zone, Terrain, PlantType, GlobalStats, SaveGame, ...
  sim/           # pure simulation (worker-side), no DOM/three
    state.ts       # SimState: typed-array layers, placement rules (incl. tooSteep), diff buckets (delivery, stop, age stage)
    terrain.ts     # seeded relief 0..maxLevel with cliff stretch, buildable guarantee
    water.ts       # river carved downhill, lake, bridges, shore rules
    sea.ts         # sea edge, tide clock, tidal site factor, coast happiness
    forest.ts      # woodland: generation, planting, growth, felling fee, wind shelter
    roads.ts       # road placement, street/avenue classes, bitmask auto-tiling
    routing.ts     # BFS/heap pathfinding on the road graph
    zones.ts       # zone painting, road adjacency
    growth.ts      # demand model, building spawn/densify/decay, abandonment, age-stage dirty marks
    economy.ts     # taxes, upkeep, construction costs, slope surcharge
    energy.ts      # plants (PV/wind/biogas/hydro/pumped/hydrogen), storage, balance
    storage.ts     # storage levels per plant tile
    smartMeters.ts # smart-meter rollout: coverage, paced installs, billing, vehicle gate
    market.ts      # spot price (regional weather + demand), storage trading
    powerGrid.ts   # connectivity: islands (connected components), energised tiles
    islandBalance.ts # the pure per-island cascade
    islandPools.ts # per-island flex backlog and call budget
    powerLines.ts  # pylon placement, water crossings
    weather.ts     # seeded fronts, cloud/wind/rain, Dunkelflaute, day/night clock
    seasons.ts     # season phase, snowpack, river flow
    vehicles.ts    # EV commutes on the road graph, charging load
    transit.ts     # bus stops, lines and ridership
    traffic.ts     # per-tile traffic load from trips
    deliveries.ts  # logistics depot, van tours, shop supply
    services.ts    # fire/police coverage
    happiness.ts   # happiness from supply/taxes/services/parks
    disasters.ts   # lifecycle: risk, warning, damage, repair
    storm.ts       # storm risk, gust, city-wide strikes
    fire.ts        # ignition, spread, extinguishing
    flood.ts       # flood risk and the computed floodplain
    goals.ts       # staged city goals
    inspect.ts     # per-tile inspector data
    tick.ts        # orchestrates one tick, produces diffs
    engine.ts      # headless SimEngine: init/commands/tick (worker + agent tools)
    worker.ts      # worker entry: command handling, tick scheduling, diff posting
  render/        # three.js, main thread
    scene.ts       # scene, lights, day/night lighting, palette
    camera.ts      # ortho isometric camera: rotate 90°, zoom, pan
    elevationField.ts # per-tile heights from diffs; ground triangles, normals
    terrain.ts     # height-field ground mesh + terrain-following grid overlay
    decal.ts       # boxes/prisms fitted flush onto the sloped ground triangles
    waterMesh.ts   # river/lake surfaces
    roadsMesh.ts   # instanced road pads/arms, avenue centre lines, bridges, lamps
    buildingsMesh.ts # one InstancedMesh per primitive kind, slot blocks per tile, windows, accent anchors
    buildingFxMesh.ts # chimney smoke, vent puffs, antenna beacons fed by the buildings mesh anchors
    buildings/       # recipes (zone/density/variant/tile → parts), palette, primitives, blocks, accents
    plantsMesh.ts  # plant meshes (wind rotors spin), storage, hubs
    powerLinesMesh.ts # pylons + catenary wires
    disasterMesh.ts # storm/fire/flood fx: decals, embers, smoke, flood water
    vehiclesMesh.ts# instanced cars/vans/buses + headlights, slope pitch
    zoneTilesMesh.ts # zone paint decals
    iconsMesh.ts   # floating status icons
    overlays.ts    # supply/services/traffic/deliveries/grid overlays
    weatherFx.ts   # rain, snow, cloud shadows
    minimapLayer.ts# minimap texture
    picking.ts     # pointer -> tile: analytic height-field raycast (2D DDA)
    renderer.ts    # ties it together, applies diffs, input handling
  ui/            # React 19; all strings via i18n.tsx (EN + DE)
    App.tsx, GameView.tsx, BuildBar.tsx, EnergyPanel.tsx, StatsPage.tsx,
    TileInspector.tsx, Tutorial.tsx, SettingsPage.tsx, HelpPage.tsx, ...
    useSimBridge.ts (worker hook), useTools.ts, sound.ts, settings.ts
  agent/         # WebMCP window.voltopia tools (docs/agent-tools.md)
    tools.ts       # DOM-free tool implementations against SimEngine
    tileMirror.ts  # main-thread mirror of tile state for tools
    webmcp.ts      # DOM/window wiring
  storage/
    storage.ts     # SaveStorage interface
    serialization.ts # SaveGame <-> SimState, SAVE_VERSION
    indexeddb.ts   # IndexedDB impl, autosave
  main.tsx
tests/ (vitest colocated as *.test.ts throughout src/)
e2e/   (playwright)
```

## Core Interfaces (stable across milestones)

```ts
// shared/messages.ts
type SimCommand =
  | { type: 'init'; seed: number; size: number; saved?: SaveGame }
  | { type: 'setSpeed'; speed: 0 | 1 | 3 }
  | { type: 'buildRoad'; tiles: number[] }
  | { type: 'paintZone'; tiles: number[]; zone: Zone }
  | { type: 'placeBuilding'; tile: number; building: PlantType }
  | { type: 'bulldoze'; tiles: number[] }
  | { type: 'undo' }
  | { type: 'setTaxRate'; rate: number }
  | { type: 'requestSave' };

type SimEvent =
  | { type: 'ready' }
  | { type: 'tick'; diffs: TileDiff[]; stats: GlobalStats; vehicles: VehicleState[] }
  | { type: 'saveData'; save: SaveGame }
  | { type: 'rejected'; reason: string }; // e.g. not enough money

interface GlobalStats {
  tick: number;
  money: number;
  population: number;
  jobs: number;
  happiness: number; // 0..1
  demand: { residential: number; commercial: number; retail: number }; // -1..1
  timeOfDay: number; // 0..1 (0 = midnight)
  weather: { cloudCover: number; windSpeed: number }; // 0..1
  energy: {
    generation: { solar: number; wind: number; biogas: number };
    consumption: { buildings: number; charging: number };
    batterySoC: number;
    batteryCapacity: number;
    curtailment: number;
    deficit: number; // MW-ish abstract units
    history: EnergyHistoryPoint[]; // last 24 in-game hours, ring buffer
  };
  taxRate: number;
}
```

Layers in `SimState` (all `Uint8Array`/`Float32Array` of length size²): `tileType` (empty/road/plant), `roadMask` (4-bit N/E/S/W), `zone`, `density` (0–3), `buildingVariant`, `supplied` (0/1/2 = unpowered/partial/full), `happiness`, `plantType`.

---

## Milestones

Milestone numbering follows `docs/idea.md` (Way of Working). Each milestone ends runnable (`pnpm dev`), tested (`pnpm test`), committed, and is followed by a short summary of what's done and what comes next.

### M1 — Project setup + grid + camera

- [x] Scaffold Vite + React 19 + TS strict + pnpm; add three.js, vitest, coverage
- [x] `shared/`: constants/balancing config, grid helpers, RNG, message protocol (tests: rng determinism, grid math)
- [x] `sim/state.ts` + `sim/worker.ts`: init, fixed 4/s tick with speed 0/1/3, posts tick events (tests: tick advance, speed changes, determinism)
- [x] `render/`: scene, terrain plane with grid overlay, ortho isometric camera with 90° rotation / zoom / pan; picking returns hovered tile
- [x] `ui/`: App shell, speed controls; `useSimBridge` worker hook
- [x] Deliverable: empty grid, camera navigation, running tick counter. Commit.

### M2 — Road building

- [x] `sim/roads.ts`: place road tiles, recompute 4-neighbor bitmask; cost per tile deducted; reject if broke (tests: bitmask for straights/curves/T/cross/dead-end, cost, rejection)
- [x] Drag-to-draw road lines (L-shaped preview), `render/roadsMesh.ts` instanced variants from bitmask
- [x] Undo for last build action (history in worker, tests); bulldozer for roads
- [x] Deliverable: draw roads with auto intersections. Commit + summary.

### M3 — Zones + worker simulation + growth

- [x] `sim/zones.ts`: paint residential/commercial/retail on empty tiles (tests)
- [x] `sim/growth.ts`: demand model (res needs jobs, jobs need residents, retail needs both), building spawn only on zoned + road-adjacent tiles, 3 density levels, seeded variation; population/jobs derived per density (tests: demand math, growth conditions, determinism)
- [x] `render/buildingsMesh.ts` + `render/buildings/`: procedural low-poly buildings from a primitive kit (boxes, gable and hip roofs, cylinders) with per-zone colour families, street-facing doors and awnings, supply tint, scale-in animation
- [x] Demand bars + population in HUD. Deliverable: paint zones, city grows. Commit + summary.

### M4 — Day/night + weather + lighting

- [x] `sim/weather.ts`: day/night clock (1 in-game day ≈ 4 min real time), smooth seeded cloud cover & wind speed (tests: bounds, smoothness, determinism)
- [x] `render/`: sun position/dusk lighting, warm window lights and streetlamps at night
- [x] HUD: time-of-day + weather display. Commit + summary.

### M5 — Generation, storage, energy balance + economy + HUD

- [x] `sim/energy.ts`: plants placeable (solar farm, wind turbine, battery, biogas); generation = f(sun, clouds) / f(wind); load profiles per zone by time of day; balance order: surplus → charge battery → curtail; deficit → discharge battery → biogas → undersupply; supply-radius connection; undersupplied buildings flagged, flicker/dark, happiness drops, growth stops (tests: balance matrix, SoC limits, curtailment accounting, radius)
- [x] `sim/economy.ts`: starting funds, construction costs, per-tick tax income, upkeep incl. plant operating costs, tax slider affects happiness (tests)
- [x] `render/`: plant meshes, wind rotors spinning ∝ output, battery SoC indicator
- [x] `ui/EnergyPanel.tsx`: per-source generation, consumption, SoC, surplus/deficit/curtailment, 24h mini history graph; HUD money/happiness; TaxSlider. Commit + summary.

### M6 — Electric vehicles + charging load + charging hubs

- [x] `sim/vehicles.ts`: EV count scales with population+jobs; random walk along road tiles (tests: stay on roads, count scaling, determinism); evening charging peak in residential; charging hubs shift load to daytime; smart-charging upgrade follows generation surplus (tests: load shapes)
- [x] `render/vehiclesMesh.ts`: instanced low-poly cars, smooth interpolation, headlights at night
- [x] Charging hub buildable; smart-charging toggle in UI. Commit + summary.

### M7 — Overlays + save/load + PWA

- [x] Supply overlay (supplied/undersupplied/not connected) + demand overlay; overlay toggle UI
- [x] `storage/`: `SaveStorage` interface; IndexedDB impl; serialize SimState (typed arrays → ArrayBuffers); autosave every 30s; load on boot; new-game button (tests: round-trip serialization)
- [x] PWA via vite-plugin-pwa (offline playable)
- [x] Playwright e2e: boot, draw road, paint zone, building appears, save/reload persists
- [x] Coverage check ≥90% on `src/sim`. Final commit + summary.

## Native app (macOS / iPadOS)

- [x] Tauri v2 shell in `src-tauri/` (opener/dialog/fs plugins, CSP, capabilities); PWA plugin skipped under `TAURI_ENV_PLATFORM`
- [x] Native save export through a dialog (`src/ui/platform.ts`)
- [x] Autosave on quit: `close-requested` handshake, 2 s JS snapshot timeout, 5 s Rust fallback
- [x] iPad viewport + safe-area aware HUD
- [x] CI workflow `.github/workflows/native.yml` builds the ad-hoc signed macOS app on tags and on demand
- [x] Mac: `pnpm tauri ios init`, set `TARGETED_DEVICE_FAMILY '2'`, commit `src-tauri/gen/apple`; simulator run OK
- [x] Mac: `pnpm tauri dev` runs; `Cargo.lock` committed
- [x] iOS minimum is 26.0 (`bundle.iOS.minimumSystemVersion` in `src-tauri/tauri.conf.json`, `deploymentTarget` in `src-tauri/gen/apple/project.yml`; macOS stays 12.0) — share links need `CompressionStream('deflate-raw')`
- [ ] Mac: regenerate the Xcode project (`IPHONEOS_DEPLOYMENT_TARGET` in the committed `.xcodeproj` still says 15.0) and run the iPad simulator on iOS 26
- [x] Mac: `pnpm tauri build` (2026-10-19)
- [ ] Mac: Cmd+Q save-then-relaunch check
- [ ] Follow-up: Developer ID signing + notarization

## Post-MVP

- [x] Scenarios: four fixed maps with win/fail conditions, a scenarios page, an objectives panel, an end screen and agent tools; targets tuned by a headless probe (spec: `docs/superpowers/specs/2026-10-16-scenarios-design.md`)
- [x] Ordinances: rooftop-PV mandate, night tariff, speed limit and smart-meter mandate as console switches with a daily cost, a happiness term and a sim effect; `set_policy` agent tool; costs tuned by a headless probe (spec: `docs/superpowers/specs/2026-10-17-policies-design.md`)
- [x] Finance: loans and bonds with fixed interest, overdraft interest and a credit rating A–D, a renewable investment grant from a yearly pot and a grid-fee slider; `take_credit`, `repay_credit`, `set_grid_fee` agent tools; scenario money goals measure net worth; tuned by a headless probe (spec: `docs/superpowers/specs/2026-10-19-finance-design.md`)
- [x] Sandbox mode and 6x speed: a new-game toggle founds a city with a pinned, unlimited treasury (∞), disasters off by default, no credit, grant, rating or goals; `start_new_city` takes `sandbox`; a 6x speed for every city (spec: `docs/superpowers/specs/2026-10-19-sandbox-mode-design.md`)
- [x] Share a city: the whole city as a link (`…/#city=<code>`, deflate-raw + base64url, ~5 KB for a grown 64² city); opening it asks first and keeps the current city as a named save; paste field on the saves page; `share_city` / `open_shared_city` agent tools; the JSON export now keeps policies, finance, rules and scenario (spec: `docs/superpowers/specs/2026-10-19-share-city-design.md`)
- [x] Annual report: energy outcome fields in the daily sample, a per-year table and two more charts on the statistics page, compare-with-save overlay, CSV export, `get_annual_report` agent tool (spec: `docs/superpowers/specs/2026-10-20-annual-report-design.md`)
- [x] Import a town from OpenStreetMap: Nominatim search + Overpass download (or an `.osm` file) rasterised onto the grid, settled buildings, ODbL attribution, `search_places` / `import_town` agent tools, Tauri CSP for the three hosts; probed on Schwabmünchen at 96 tiles (spec: `docs/superpowers/specs/2026-10-26-osm-import-design.md`)
- [x] Grid frequency: trips (seeded random, storms, disconnects) run a 30 s frequency simulation per island; inertia, batteries, demand response and substations decide between held, load shedding and blackout; new-game toggle, district reserve, toast, frequency chart, stableGrid goal, intro, get_frequency_events (spec: docs/superpowers/specs/2026-12-30-grid-frequency-design.md)
- [ ] Renderer on WebGPU: three r188 dropped the WebGL `GTAOPass`; ambient occlusion runs on a copy of r187's pass in `src/render/vendor/three-gtao/` (see its README). Move to `WebGPURenderer` with the TSL `GTAONode`, port the custom materials and the post chain, check WebGPU in Tauri's WKWebView (macOS 12 minimum) and on iPadOS 26, keep the SwiftShader e2e working, then delete the vendored pass

## Testing Strategy

- Sim is pure & deterministic → unit tests drive everything: same seed ⇒ identical state hashes after N ticks
- Worker tested by importing its handler functions directly (no real Worker in vitest)
- Render layer: smoke-tested via Playwright (canvas exists, no console errors) — not unit tested
- e2e uses `data-testid` on HUD values to assert sim progress through the real worker
