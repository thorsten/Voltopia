import * as THREE from 'three';
import type { GlobalStats, TileDiff, VehicleState } from '../shared/types.ts';
import { DisasterKind, PlantType, Terrain, TileType } from '../shared/types.ts';
import { IsoCamera } from './camera.ts';
import { groundPointAtNdc, pickTile } from './picking.ts';
import { nightFactor, sunIntensity } from '../shared/daylight.ts';
import {
  createScene,
  PALETTE,
  type SceneLights,
  SUN_INTENSITY_BASE,
  SUN_INTENSITY_GAIN,
  AMBIENT_INTENSITY_BASE,
  AMBIENT_INTENSITY_GAIN,
} from './scene.ts';
import { PostChain } from './postprocessing.ts';
import { GroundMesh } from './terrain.ts';
import { ElevationField } from './elevationField.ts';
import { BALANCE } from '../shared/constants.ts';
import { RoadsMesh } from './roadsMesh.ts';
import { PowerLinesMesh } from './powerLinesMesh.ts';
import { RailMesh } from './railMesh.ts';
import { BuildingsMesh } from './buildingsMesh.ts';
import { BuildingFxMesh } from './buildingFxMesh.ts';
import { buildingHeight } from './buildings/recipes.ts';
import { PlantsMesh } from './plantsMesh.ts';
import { plantHeight } from './plants/models.ts';
import { FrameCounters, frameDeltas } from './frameTiming.ts';
import { VehiclesMesh } from './vehiclesMesh.ts';
import { OverlaysMesh } from './overlays.ts';
import { MinimapLayer } from './minimapLayer.ts';
import { WeatherFx } from './weatherFx.ts';
import { IconsMesh } from './iconsMesh.ts';
import type { OverlayMode } from '../shared/types.ts';
import { ForestMesh } from './forestMesh.ts';
import { ScatterMesh } from './nature/scatterMesh.ts';
import { GeothermalMesh } from './geothermalMesh.ts';
import { ZoneTilesMesh } from './zoneTilesMesh.ts';
import { WaterMesh } from './waterMesh.ts';
import { DisasterMesh } from './disasterMesh.ts';
import {
  fitShadowFrustum,
  viewGroundCorners,
  SHADOW_MAP_SIZE,
  SHADOW_MARGIN_TILES,
  SHADOW_MIN_HALF_EXTENT,
  SHADOW_DEPTH_PADDING,
  SHADOW_VIEW_MIN_Y,
  SHADOW_VIEW_MAX_Y,
} from './shadowFrustum.ts';

export interface PickedTile {
  index: number;
  x: number;
  y: number;
}

export interface RendererCallbacks {
  /** Hovered tile changed (null = left the grid). */
  onHover?: (tile: PickedTile | null) => void;
  /** Left button pressed on a tile. */
  onBuildStart?: (tile: PickedTile) => void;
  /** Pointer moved onto another tile while left button held. */
  onBuildDrag?: (tile: PickedTile) => void;
  /** Left button released (tile may be null when released off-grid). */
  onBuildEnd?: (tile: PickedTile | null) => void;
}

/** Stats-derived visual environment shared with render layers. */
export interface RenderEnvironment {
  /** 0 = bright day .. 1 = full night. */
  nightFactor: number;
  /** Sun intensity 0..1. */
  sunFactor: number;
  /** Current wind factor 0..1 (drives rotor speed). */
  windFactor: number;
  /** Tide water level, -1 (low water) .. 1 (high water). */
  tideLevel: number;
  /** Global zone demand, -1..1 each (drives the demand overlay). */
  demand: { residential: number; commercial: number; retail: number; industrial: number };
  /** Per-island deficit/substation state, for the Grid overlay. */
  islands: { number: number; deficit: boolean; substations: number }[];
  /** Year phase 0..1 (0 = first spring day). */
  phase: number;
  /** Air temperature in °C. */
  temperature: number;
  /** Snow cover 0..1 (whitens the ground). */
  snowCover: number;
  /** Seasonal sunrise/sunset fractions and sun elevation factor. */
  sunrise: number;
  sunset: number;
  solarStrength: number;
}

/** A renderable layer that reacts to sim tile diffs (roads, buildings, ...). */
export interface DiffLayer {
  applyDiffs(diffs: TileDiff[]): void;
  /** Optional per-frame hook for animations. */
  update?(deltaSeconds: number, nowSeconds: number): void;
  /** Optional hook for day/night and weather driven visuals. */
  setEnvironment?(environment: RenderEnvironment): void;
  /** Optional hook to disable non-essential animations. */
  setReducedMotion?(reduced: boolean): void;
}

const HOVER_COLOR = 0xffffff;
const SELECTION_COLOR = 0xffd166;
/** Headroom above the tile's content so the cage does not touch the roof. */
const SELECTION_HEADROOM = 0.12;
/** Cage height on flat tiles (roads, water, bare land). */
const SELECTION_MIN_HEIGHT = 0.3;
const SKY_DAY_COLOR = new THREE.Color(PALETTE.skyDay);
const SKY_NIGHT_COLOR = new THREE.Color(PALETTE.skyNight);
const SKY_DUSK_COLOR = new THREE.Color(0xf2a05e);
const SUN_DAY_COLOR = new THREE.Color(0xfff2dd);
const SUN_DUSK_COLOR = new THREE.Color(0xff9e5e);
const SUN_WINTER_COLOR = new THREE.Color(0xe8eefc);
const AMBIENT_DAY_COLOR = new THREE.Color(0xdfeef5);
const AMBIENT_NIGHT_COLOR = new THREE.Color(0x6a7aa6);
const WINTER_SOLAR_STRENGTH = BALANCE.seasons.winterSolarStrength;

/** How high whatever stands on a tile rises above the ground. */
function contentHeight(diff: TileDiff): number {
  if (diff.tileType === TileType.Plant && diff.plantType !== PlantType.None) {
    return plantHeight(diff.plantType);
  }
  if (diff.tileType === TileType.Empty && diff.density > 0) {
    return buildingHeight(diff.zone, diff.density, diff.variant, diff.index);
  }
  return 0;
}

/** Warm dusk tint peaks when the sun is low but not gone. */
function duskAmount(sunFactor: number, night: number): number {
  return Math.max(0, Math.min(1, sunFactor * 4)) * Math.min(1, night * 2);
}

export class GameRenderer {
  readonly scene: THREE.Scene;
  readonly lights: SceneLights;
  readonly isoCamera: IsoCamera;
  private readonly webgl: THREE.WebGLRenderer;
  private readonly postChain: PostChain;
  private readonly container: HTMLElement;
  private readonly gridSize: number;
  private readonly callbacks: RendererCallbacks;
  private readonly diffLayers: DiffLayer[] = [];
  /** Per-tile elevation, tracked from diffs; drives the ground height field. */
  private readonly elevation: ElevationField;
  private readonly groundMesh: GroundMesh;
  private readonly roadsMesh: RoadsMesh;
  private readonly railMesh: RailMesh;
  /** Per-tile terrain, tracked from diffs so tools can price bridges vs. roads. */
  private readonly terrain: Uint8Array;
  /** Per-tile forest stage, tracked from diffs so tools can price felling. */
  private readonly forest: Uint8Array;
  /** Per-tile world height of whatever stands there, tracked from diffs. */
  private readonly tileHeights: Float32Array;
  private readonly hoverMarker: THREE.Mesh;
  /** Highlight of the tile open in the inspector. */
  private readonly selectionMarker: THREE.Group;
  private selectedIndex: number | null = null;
  private readonly selectionFill: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly selectionOutline: THREE.LineSegments<
    THREE.BufferGeometry,
    THREE.LineBasicMaterial
  >;
  private previewMesh!: THREE.InstancedMesh;
  private radiusRing!: THREE.Mesh;
  /** Ring around the selected tile (what it supplies or serves). */
  private selectionRing!: THREE.Mesh;
  private selectionRadius = 0;
  private radiusTiles = 0;
  private vehiclesMesh!: VehiclesMesh;
  private overlays!: OverlaysMesh;
  /** One-pixel-per-tile city image for the UI minimap. */
  minimap!: MinimapLayer;
  private weatherFx!: WeatherFx;
  private disasters!: DisasterMesh;
  private readonly setGridVisible: (visible: boolean) => void;
  private readonly setTerrainEnvironment: (environment: RenderEnvironment) => void;
  private hoveredIndex: number | null = null;
  private buildPointerActive = false;
  private panPointer: { x: number; y: number } | null = null;
  /** Keys currently held for keyboard panning (WASD / arrows). */
  private readonly heldPanKeys = new Set<string>();
  private edgePanEnabled = true;
  private lastPointerClient: { x: number; y: number } | null = null;
  private pointerInside = false;
  /** All currently pressed pointers (for two-finger touch gestures). */
  private readonly activePointers = new Map<number, { x: number; y: number }>();
  private pinchState: { distance: number; centerX: number; centerY: number } | null = null;
  private animationFrame = 0;
  /** Direction light travels from the sun into the scene; drives shading and the shadow camera. */
  private readonly sunDirection = new THREE.Vector3(0, -1, 0);
  private lastFrameTime = 0;
  /** Draw-call and triangle counters kept across the post chain's passes (see frameTiming.ts). */
  private frameCounters!: FrameCounters;
  private frameListeners: Array<(deltaSeconds: number, nowSeconds: number) => void> = [];
  private disposed = false;
  private paused = false;

  constructor(container: HTMLElement, gridSize: number, callbacks: RendererCallbacks = {}) {
    this.container = container;
    this.gridSize = gridSize;
    this.callbacks = callbacks;
    this.terrain = new Uint8Array(gridSize * gridSize);
    this.forest = new Uint8Array(gridSize * gridSize);
    this.tileHeights = new Float32Array(gridSize * gridSize);

    const { scene, lights } = createScene();
    this.scene = scene;
    this.lights = lights;

    this.elevation = new ElevationField(gridSize);
    this.addDiffLayer(this.elevation); // MUST be the first diff layer
    this.groundMesh = new GroundMesh(gridSize, this.elevation);
    this.addDiffLayer(this.groundMesh);
    this.setGridVisible = (visible) => this.groundMesh.setGridVisible(visible);
    this.setTerrainEnvironment = (environment) => this.groundMesh.setEnvironment(environment);
    scene.add(this.groundMesh.group);

    this.addDiffLayer(new WaterMesh(scene, gridSize, this.elevation));
    this.roadsMesh = new RoadsMesh(scene, gridSize, this.elevation);
    this.addDiffLayer(new ForestMesh(scene, gridSize, this.elevation));
    this.addDiffLayer(new ScatterMesh(scene, gridSize, this.elevation));
    this.addDiffLayer(new GeothermalMesh(scene, gridSize, this.elevation));
    this.addDiffLayer(this.roadsMesh);
    this.addDiffLayer(new PowerLinesMesh(scene, gridSize, this.elevation));
    this.railMesh = new RailMesh(scene, gridSize, this.elevation);
    this.addDiffLayer(this.railMesh);
    this.addDiffLayer(new ZoneTilesMesh(scene, gridSize, this.elevation));
    const buildingFx = new BuildingFxMesh(scene, gridSize);
    this.addDiffLayer(new BuildingsMesh(scene, gridSize, this.elevation, buildingFx));
    this.addDiffLayer(buildingFx);
    this.addDiffLayer(new PlantsMesh(scene, gridSize, this.elevation));
    this.disasters = new DisasterMesh(scene, gridSize, this.elevation);
    this.addDiffLayer(this.disasters);
    this.vehiclesMesh = new VehiclesMesh(
      scene,
      this.elevation,
      (index) => this.terrainAt(index),
      (x, y) => this.roadsMesh.lift(x, y),
    );
    this.overlays = new OverlaysMesh(scene, gridSize, this.elevation);
    this.addDiffLayer(this.overlays);
    this.minimap = new MinimapLayer(gridSize);
    this.addDiffLayer(this.minimap);
    this.weatherFx = new WeatherFx(scene, gridSize, this.elevation);
    this.addDiffLayer(this.weatherFx);

    const radiusGeometry = new THREE.RingGeometry(0.95, 1, 48).rotateX(-Math.PI / 2);
    this.radiusRing = new THREE.Mesh(
      radiusGeometry,
      new THREE.MeshBasicMaterial({
        color: 0x58b7a4,
        transparent: true,
        opacity: 0.7,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.radiusRing.visible = false;
    scene.add(this.radiusRing);

    // Same shape as the hover ring, dimmer, so the two read as one idiom
    // ("this reaches that far") whether previewing or inspecting.
    this.selectionRing = new THREE.Mesh(
      radiusGeometry,
      new THREE.MeshBasicMaterial({
        color: 0x58b7a4,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.selectionRing.visible = false;
    scene.add(this.selectionRing);

    const previewGeometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const previewMaterial = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    });
    this.previewMesh = new THREE.InstancedMesh(
      previewGeometry,
      previewMaterial,
      gridSize * gridSize,
    );
    // Instance transforms live across the whole grid; the base geometry's
    // bounds would wrongly cull the mesh, so culling is disabled.
    this.previewMesh.frustumCulled = false;
    this.previewMesh.count = 0;
    scene.add(this.previewMesh);

    this.isoCamera = new IsoCamera(gridSize);
    this.addDiffLayer(new IconsMesh(scene, gridSize, this.isoCamera.camera, this.elevation));

    // No canvas MSAA: the PostChain's multisampled target antialiases the scene.
    this.webgl = new THREE.WebGLRenderer({ antialias: false });
    this.webgl.shadowMap.enabled = true;
    this.webgl.shadowMap.type = THREE.PCFShadowMap;
    // No tone curve (spec decision): the OutputPass only converts to sRGB.
    this.webgl.toneMapping = THREE.NoToneMapping;
    this.webgl.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.frameCounters = new FrameCounters(this.webgl.info);
    container.appendChild(this.webgl.domElement);
    this.postChain = new PostChain(this.webgl, this.scene, this.isoCamera.camera);

    const hoverGeometry = new THREE.PlaneGeometry(1, 1);
    const hoverMaterial = new THREE.MeshBasicMaterial({
      color: HOVER_COLOR,
      transparent: true,
      opacity: 0.25,
      depthWrite: false,
    });
    this.hoverMarker = new THREE.Mesh(hoverGeometry, hoverMaterial);
    this.hoverMarker.rotation.x = -Math.PI / 2;
    this.hoverMarker.visible = false;
    scene.add(this.hoverMarker);

    // Marker for the tile shown in the inspector: a filled square plus a
    // bright cage, pulsing so it reads against the city. The cage's unit
    // box sits on the ground so its y scale is the tile's height.
    this.selectionFill = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: SELECTION_COLOR,
        transparent: true,
        opacity: 0.3,
        depthWrite: false,
      }),
    );
    this.selectionOutline = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)),
      new THREE.LineBasicMaterial({ color: SELECTION_COLOR, transparent: true, depthTest: false }),
    );
    // Keep the fill clear of the ground and the road decals below it.
    this.selectionFill.position.y = 0.06;
    this.selectionOutline.renderOrder = 10;
    this.selectionMarker = new THREE.Group();
    this.selectionMarker.add(this.selectionFill, this.selectionOutline);
    this.selectionMarker.visible = false;
    scene.add(this.selectionMarker);

    this.handleResize();
    this.attachInput();
    window.addEventListener('resize', this.handleResize);
    this.lastFrameTime = performance.now();
    // Place the sun before the first frame, so it is never drawn at the
    // scene.ts default position while waiting for the first stats update.
    this.fitShadowToView();
    this.renderLoop(this.lastFrameTime);
  }

  addDiffLayer(layer: DiffLayer): void {
    this.diffLayers.push(layer);
  }

  /**
   * Register a per-frame callback. `deltaSeconds` is the measured time
   * since the previous frame, uncapped — a listener that animates should
   * clamp it itself (see MAX_ANIMATION_STEP_SECONDS in frameTiming.ts).
   */
  onFrame(listener: (deltaSeconds: number, nowSeconds: number) => void): void {
    this.frameListeners.push(listener);
  }

  /** Drop a callback registered with onFrame. */
  offFrame(listener: (deltaSeconds: number, nowSeconds: number) => void): void {
    this.frameListeners = this.frameListeners.filter((entry) => entry !== listener);
  }

  /**
   * What the last frame asked of the GPU, for the diagnostics panel. The
   * draw calls and triangles cover every pass of the frame (see
   * FrameCounters). `instances` counts the instances actually submitted: every instanced
   * mesh spans the whole grid and runs with frustum culling off, so this
   * is the number that grows with the map rather than with the view.
   */
  renderInfo(): {
    drawCalls: number;
    triangles: number;
    programs: number;
    geometries: number;
    textures: number;
    instances: number;
    instancedMeshes: number;
  } {
    const info = this.webgl.info;
    let instances = 0;
    let instancedMeshes = 0;
    this.scene.traverse((object) => {
      const mesh = object as THREE.InstancedMesh;
      if (!mesh.isInstancedMesh || !mesh.visible) return;
      instancedMeshes++;
      instances += mesh.count;
    });
    return {
      drawCalls: info.render.calls,
      triangles: info.render.triangles,
      programs: info.programs?.length ?? 0,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      instances,
      instancedMeshes,
    };
  }

  applyDiffs(diffs: TileDiff[]): void {
    let selectionChanged = false;
    for (const diff of diffs) {
      this.terrain[diff.index] = diff.terrain;
      this.forest[diff.index] = diff.forest;
      this.tileHeights[diff.index] = contentHeight(diff);
      if (diff.index === this.selectedIndex) selectionChanged = true;
    }
    for (const layer of this.diffLayers) layer.applyDiffs(diffs);
    // A building that grows (or is bulldozed) while selected resizes the cage.
    if (selectionChanged) this.setSelectedTile(this.selectedIndex);
  }

  /** Terrain of the given tile, tracked from diffs (build tools price bridges vs. roads). */
  terrainAt(index: number): Terrain {
    return this.terrain[index] as Terrain;
  }

  /** Forest growth stage of the tile (0 = none), for build tool cost previews. */
  forestAt(index: number): number {
    return this.forest[index];
  }

  /** RoadClass of the tile (-1 no road, 0 street, 1 avenue), for build tool cost previews. */
  roadClassAt(index: number): number {
    return this.roadsMesh.roadClassAt(index);
  }

  /** RoadLane of the tile (-1 no road), for build tool cost previews. */
  roadLaneAt(index: number): number {
    return this.roadsMesh.roadLaneAt(index);
  }

  /** Whether the tile lies on an overpass ramp, for the tool's cost preview. */
  overpassRampAt(index: number): boolean {
    return this.roadsMesh.isOverpassRamp(index);
  }

  /** Whether a bus stop is marked on the tile, for the tool's cost preview. */
  busStopAt(index: number): boolean {
    return this.roadsMesh.hasBusStop(index);
  }

  /** Whether a track is laid on this tile, for the tool's cost preview. */
  overpassAt(index: number): boolean {
    return this.roadsMesh.hasOverpass(index);
  }

  railAt(index: number): boolean {
    return this.railMesh.hasRail(index);
  }

  /** Elevation level of a tile, tracked from diffs. */
  levelAt(index: number): number {
    return this.elevation.levelAt(index);
  }

  /** Slope (max level difference to a neighbour), tracked from diffs. */
  slopeAt(index: number): number {
    return this.elevation.slopeAt(index);
  }

  /** Update day/night lighting and layer environments from sim stats. */
  setStats(stats: GlobalStats): void {
    const { sunrise, sunset, solarStrength } = stats.season;
    const sunFactor = sunIntensity(stats.timeOfDay, sunrise, sunset);
    const night = nightFactor(stats.timeOfDay, sunrise, sunset);
    const environment: RenderEnvironment = {
      nightFactor: night,
      sunFactor,
      // Gust-inclusive, matching effectiveWind() in the sim: turbines cut
      // out on windSpeed + gust, so the rotors must slow with the same
      // value or they'd keep spinning flat out through a storm while the
      // plant generates nothing underneath them.
      windFactor: Math.min(1, stats.weather.windSpeed + stats.weather.gust),
      tideLevel: stats.tide.level,
      demand: stats.demand,
      islands: stats.islands.map((i) => ({
        number: i.number,
        deficit: i.deficit > 0,
        substations: i.substations,
      })),
      phase: stats.season.phase,
      temperature: stats.season.temperature,
      snowCover: stats.weather.snowpack,
      sunrise,
      sunset,
      solarStrength,
    };

    // Sun travels east -> west across the grid during the (seasonal) day;
    // the arc stays lower in winter.
    const dayPhase = THREE.MathUtils.clamp((stats.timeOfDay - sunrise) / (sunset - sunrise), 0, 1);
    const azimuth = Math.PI * (1 - dayPhase);
    const elevation = 0.25 + 0.9 * solarStrength * Math.sin(Math.PI * dayPhase);
    const center = this.gridSize / 2;
    const radius = this.gridSize * 1.2;
    const sunPosition = new THREE.Vector3(
      center + radius * Math.cos(elevation) * Math.cos(azimuth),
      Math.max(6, radius * Math.sin(elevation) * sunFactor + 6),
      center + radius * Math.cos(elevation) * Math.sin(azimuth) * 0.5,
    );
    this.sunDirection.set(center, 0, center).sub(sunPosition).normalize();
    const cloudDimming = 1 - 0.45 * stats.weather.cloudCover;
    this.lights.sun.intensity =
      (SUN_INTENSITY_BASE + SUN_INTENSITY_GAIN * sunFactor) * cloudDimming;
    const warmth = (solarStrength - WINTER_SOLAR_STRENGTH) / (1 - WINTER_SOLAR_STRENGTH);
    this.lights.sun.color
      .copy(SUN_WINTER_COLOR)
      .lerp(SUN_DAY_COLOR, THREE.MathUtils.clamp(warmth, 0, 1))
      .lerp(SUN_DUSK_COLOR, duskAmount(sunFactor, night));
    this.lights.ambient.intensity = AMBIENT_INTENSITY_BASE + AMBIENT_INTENSITY_GAIN * sunFactor;
    this.lights.ambient.color.copy(AMBIENT_DAY_COLOR).lerp(AMBIENT_NIGHT_COLOR, night);

    const background = this.scene.background as THREE.Color;
    background
      .copy(SKY_DAY_COLOR)
      .lerp(SKY_NIGHT_COLOR, night)
      .lerp(SKY_DUSK_COLOR, duskAmount(sunFactor, night) * 0.5);

    for (const layer of this.diffLayers) layer.setEnvironment?.(environment);
    this.weatherFx.setCloudCover(stats.weather.cloudCover);
    this.setTerrainEnvironment(environment);
    this.vehiclesMesh.setEnvironment(environment);

    // Which tiles are inside which active event: the mesh needs the kind,
    // the tile diff channel only carries the damage.
    const kinds = new Map<number, DisasterKind>();
    for (const event of stats.disasters.active) {
      for (const index of event.tiles) kinds.set(index, event.kind);
    }
    this.disasters.setActiveKinds(kinds);
  }

  setVehicles(vehicles: VehicleState[]): void {
    this.vehiclesMesh.setVehicles(vehicles, performance.now() / 1000);
    // The level crossings watch the trains among them.
    this.railMesh.setTrains(vehicles);
  }

  /** Highlight tiles for a pending drag action (e.g. road preview). */
  setPreviewTiles(indices: number[]): void {
    const matrix = new THREE.Matrix4();
    const count = Math.min(indices.length, this.previewMesh.instanceMatrix.count);
    for (let i = 0; i < count; i++) {
      const index = indices[i];
      matrix.setPosition(
        (index % this.gridSize) + 0.5,
        0.06 + this.elevation.maxCornerY(index),
        Math.floor(index / this.gridSize) + 0.5,
      );
      this.previewMesh.setMatrixAt(i, matrix);
    }
    this.previewMesh.count = count;
    this.previewMesh.instanceMatrix.needsUpdate = true;
  }

  /**
   * Mark the tile the inspector is showing (null hides it), so the panel
   * and the world are visually connected. The cage grows with whatever
   * stands on the tile — a tower gets a tall cage, a road a flat one.
   */
  setSelectedTile(index: number | null): void {
    if (index === null || index < 0 || index >= this.gridSize * this.gridSize) {
      this.selectedIndex = null;
      this.selectionMarker.visible = false;
      this.selectionRing.visible = false;
      return;
    }
    this.selectedIndex = index;
    this.selectionMarker.visible = true;
    const x = (index % this.gridSize) + 0.5;
    const z = Math.floor(index / this.gridSize) + 0.5;
    const decalY = this.elevation.maxCornerY(index);
    this.selectionMarker.position.set(x, 0.02 + decalY, z);
    this.selectionRing.position.set(x, 0.04 + decalY, z);
    this.updateSelectionRing();
    this.selectionOutline.scale.y = Math.max(
      SELECTION_MIN_HEIGHT,
      this.tileHeights[index] + SELECTION_HEADROOM,
    );
  }

  /**
   * Radius (in tiles) of the ring drawn around the selected tile — what a
   * plant supplies, a hub serves, a park cheers up. 0 hides it.
   */
  setSelectionRadius(tiles: number): void {
    this.selectionRadius = tiles;
    this.updateSelectionRing();
  }

  private updateSelectionRing(): void {
    const show = this.selectedIndex !== null && this.selectionRadius > 0;
    this.selectionRing.visible = show;
    if (show) this.selectionRing.scale.setScalar(this.selectionRadius);
  }

  setOverlayMode(mode: OverlayMode): void {
    this.overlays.setMode(mode);
  }

  /** Highlight one island in the Grid overlay (0 = none selected). */
  setSelectedIsland(n: number): void {
    this.overlays.setSelection(n);
  }

  /**
   * Stop or resume the render loop. Paused, the canvas keeps its last
   * frame and input still reaches the camera, but nothing is drawn. Used
   * by the end-to-end tests: software WebGL draws a frame in about a
   * second, and the queued frames hold up every page navigation.
   */
  setPaused(paused: boolean): void {
    if (this.paused === paused || this.disposed) return;
    this.paused = paused;
    cancelAnimationFrame(this.animationFrame);
    if (!paused) {
      this.lastFrameTime = performance.now();
      this.animationFrame = requestAnimationFrame(this.renderLoop);
    }
  }

  /** Toggle shadow mapping (quality setting). */
  setShadows(enabled: boolean): void {
    if (this.webgl.shadowMap.enabled === enabled) return;
    this.webgl.shadowMap.enabled = enabled;
    this.lights.sun.castShadow = enabled;
    // Materials must recompile for the shadow-map change to apply.
    this.scene.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (mesh.material) {
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const material of materials) material.needsUpdate = true;
      }
    });
  }

  /** Toggle the ambient-occlusion pass (quality setting). */
  setAmbientOcclusion(enabled: boolean): void {
    this.postChain.setAmbientOcclusion(enabled);
  }

  /** Disable non-essential animations (accessibility setting). */
  setReducedMotion(reduced: boolean): void {
    for (const layer of this.diffLayers) layer.setReducedMotion?.(reduced);
  }

  /**
   * Show a supply-radius ring following the hovered tile (0 disables).
   * The ring approximates the Chebyshev radius as a circle.
   */
  setHoverRadius(tiles: number): void {
    this.radiusTiles = tiles;
    if (tiles <= 0) this.radiusRing.visible = false;
  }

  showBuildGrid(visible: boolean): void {
    this.setGridVisible(visible);
  }

  setHoverVisible(visible: boolean): void {
    if (!visible) this.hoverMarker.visible = false;
  }

  private attachInput(): void {
    const el = this.webgl.domElement;
    el.style.touchAction = 'none';
    el.addEventListener('contextmenu', (e) => e.preventDefault());

    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture(e.pointerId);
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      // A second finger turns the interaction into a pinch/pan gesture
      // and cancels any pending build drag.
      if (this.activePointers.size === 2) {
        if (this.buildPointerActive) {
          this.buildPointerActive = false;
          this.callbacks.onBuildEnd?.(null);
        }
        this.pinchState = this.computePinch();
        return;
      }

      if (e.button === 0) {
        const tile = this.pick(e);
        if (tile) {
          this.buildPointerActive = true;
          this.callbacks.onBuildStart?.(tile);
        }
      } else {
        this.panPointer = { x: e.clientX, y: e.clientY };
      }
    });

    el.addEventListener('pointermove', (e) => {
      this.lastPointerClient = { x: e.clientX, y: e.clientY };
      if (this.activePointers.has(e.pointerId)) {
        this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }
      if (this.pinchState && this.activePointers.size >= 2) {
        const pinch = this.computePinch();
        if (pinch && this.pinchState.distance > 0) {
          this.isoCamera.zoomByFactor(pinch.distance / this.pinchState.distance);
          this.isoCamera.pan(
            pinch.centerX - this.pinchState.centerX,
            pinch.centerY - this.pinchState.centerY,
            el.clientHeight,
          );
          this.pinchState = pinch;
        }
        return;
      }
      if (this.panPointer) {
        this.isoCamera.pan(
          e.clientX - this.panPointer.x,
          e.clientY - this.panPointer.y,
          el.clientHeight,
        );
        this.panPointer = { x: e.clientX, y: e.clientY };
        return;
      }
      const tile = this.pick(e);
      const index = tile?.index ?? null;
      if (index !== this.hoveredIndex) {
        this.hoveredIndex = index;
        this.updateHoverMarker(tile);
        this.callbacks.onHover?.(tile);
        if (tile && this.buildPointerActive) this.callbacks.onBuildDrag?.(tile);
      }
    });

    const endPointer = (e: PointerEvent): void => {
      this.activePointers.delete(e.pointerId);
      if (this.pinchState) {
        if (this.activePointers.size < 2) this.pinchState = null;
        return;
      }
      if (this.panPointer && e.button !== 0) {
        this.panPointer = null;
        return;
      }
      if (e.button === 0 && this.buildPointerActive) {
        this.buildPointerActive = false;
        this.callbacks.onBuildEnd?.(this.pick(e));
      }
    };
    el.addEventListener('pointerup', endPointer);
    el.addEventListener('pointercancel', (e) => {
      this.activePointers.delete(e.pointerId);
      if (this.activePointers.size < 2) this.pinchState = null;
      this.panPointer = null;
      this.buildPointerActive = false;
    });

    el.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.isoCamera.zoomBy(e.deltaY);
      },
      { passive: false },
    );

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    el.addEventListener('pointerenter', () => {
      this.pointerInside = true;
    });
    el.addEventListener('pointerleave', () => {
      this.pointerInside = false;
      this.lastPointerClient = null;
    });
  }

  /** Distance and centroid of the first two active pointers. */
  private computePinch(): {
    distance: number;
    centerX: number;
    centerY: number;
  } | null {
    const points = [...this.activePointers.values()];
    if (points.length < 2) return null;
    const [a, b] = points;
    return {
      distance: Math.hypot(a.x - b.x, a.y - b.y),
      centerX: (a.x + b.x) / 2,
      centerY: (a.y + b.y) / 2,
    };
  }

  private static readonly PAN_KEYS = new Set([
    'w',
    'a',
    's',
    'd',
    'arrowup',
    'arrowdown',
    'arrowleft',
    'arrowright',
  ]);

  private handleKeyDown = (e: KeyboardEvent): void => {
    const target = e.target as HTMLElement | null;
    if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
    if (e.ctrlKey || e.metaKey) return; // e.g. Ctrl+S quick-save
    if (e.key === 'q' || e.key === 'Q') this.isoCamera.rotate(1);
    if (e.key === 'e' || e.key === 'E') this.isoCamera.rotate(-1);
    const key = e.key.toLowerCase();
    if (GameRenderer.PAN_KEYS.has(key)) this.heldPanKeys.add(key);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.heldPanKeys.delete(e.key.toLowerCase());
  };

  private pick(e: PointerEvent): PickedTile | null {
    return pickTile(
      e.clientX,
      e.clientY,
      this.webgl.domElement,
      this.isoCamera.camera,
      this.gridSize,
      this.elevation,
    );
  }

  private updateHoverMarker(tile: PickedTile | null): void {
    if (!tile) {
      this.hoverMarker.visible = false;
      this.radiusRing.visible = false;
      return;
    }
    this.hoverMarker.visible = true;
    const decalY = this.elevation.maxCornerY(tile.index);
    this.hoverMarker.position.set(tile.x + 0.5, 0.03 + decalY, tile.y + 0.5);
    if (this.radiusTiles > 0) {
      this.radiusRing.visible = true;
      this.radiusRing.position.set(tile.x + 0.5, 0.05 + decalY, tile.y + 0.5);
      this.radiusRing.scale.setScalar(this.radiusTiles);
    }
  }

  private handleResize = (): void => {
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    this.webgl.setSize(width, height);
    this.postChain.setSize(width, height, this.webgl.getPixelRatio());
    this.isoCamera.setViewport(width, height);
  };

  private renderLoop = (now: number): void => {
    if (this.disposed) return;
    // Animations take a capped step so a stall never makes them jump; the
    // frame listeners get the real duration, so the diagnostics panel can
    // show the stall.
    const { measuredSeconds, animationSeconds } = frameDeltas(now, this.lastFrameTime);
    this.lastFrameTime = now;
    this.isoCamera.update(animationSeconds);
    this.applyContinuousPan(animationSeconds);
    for (const layer of this.diffLayers) layer.update?.(animationSeconds, now / 1000);
    this.vehiclesMesh.update(now / 1000);
    for (const listener of this.frameListeners) listener(measuredSeconds, now / 1000);
    if (this.selectionMarker.visible) {
      const pulse = 0.5 + 0.5 * Math.sin((now / 1000) * 3);
      this.selectionFill.material.opacity = 0.18 + 0.22 * pulse;
      this.selectionOutline.material.opacity = 0.55 + 0.45 * pulse;
    }
    this.fitShadowToView();
    this.frameCounters.beginFrame();
    this.postChain.render();
    if (!this.paused) this.animationFrame = requestAnimationFrame(this.renderLoop);
  };

  /** Place the sun and its shadow camera around what the camera sees (cheap: 8 points). */
  private fitShadowToView(): void {
    const fit = fitShadowFrustum({
      points: viewGroundCorners(this.isoCamera.camera, SHADOW_VIEW_MIN_Y, SHADOW_VIEW_MAX_Y),
      sunDirection: this.sunDirection,
      mapSize: SHADOW_MAP_SIZE,
      margin: SHADOW_MARGIN_TILES,
      minHalfExtent: SHADOW_MIN_HALF_EXTENT,
      depthPadding: SHADOW_DEPTH_PADDING,
      casterHeight: SHADOW_VIEW_MAX_Y - SHADOW_VIEW_MIN_Y,
      bounds: {
        minX: 0,
        maxX: this.gridSize,
        minY: SHADOW_VIEW_MIN_Y,
        maxY: SHADOW_VIEW_MAX_Y,
        minZ: 0,
        maxZ: this.gridSize,
      },
    });
    const { sun } = this.lights;
    sun.position.set(fit.position.x, fit.position.y, fit.position.z);
    sun.target.position.set(fit.target.x, fit.target.y, fit.target.z);
    sun.target.updateMatrixWorld();
    const cam = sun.shadow.camera;
    // Must match the basis fitShadowFrustum snapped the centre against, or three's internal
    // lookAt (camera.up defaults to +Y) would re-derive a different basis and undo the snap.
    cam.up.set(fit.up.x, fit.up.y, fit.up.z);
    cam.left = -fit.halfWidth;
    cam.right = fit.halfWidth;
    cam.top = fit.halfHeight;
    cam.bottom = -fit.halfHeight;
    cam.near = 0;
    cam.far = fit.far;
    cam.updateProjectionMatrix();
  }

  /** Keyboard (WASD/arrows) and screen-edge panning, applied per frame. */
  private applyContinuousPan(deltaSeconds: number): void {
    const PAN_SPEED_PX_PER_S = 600;
    const EDGE_PX = 16;
    let dx = 0;
    let dy = 0;
    if (this.heldPanKeys.has('a') || this.heldPanKeys.has('arrowleft')) dx += 1;
    if (this.heldPanKeys.has('d') || this.heldPanKeys.has('arrowright')) dx -= 1;
    if (this.heldPanKeys.has('w') || this.heldPanKeys.has('arrowup')) dy += 1;
    if (this.heldPanKeys.has('s') || this.heldPanKeys.has('arrowdown')) dy -= 1;

    if (
      this.edgePanEnabled &&
      this.pointerInside &&
      this.lastPointerClient &&
      !this.buildPointerActive &&
      !this.panPointer &&
      !this.pinchState
    ) {
      const rect = this.webgl.domElement.getBoundingClientRect();
      const p = this.lastPointerClient;
      if (p.x - rect.left < EDGE_PX) dx += 1;
      if (rect.right - p.x < EDGE_PX) dx -= 1;
      if (p.y - rect.top < EDGE_PX) dy += 1;
      if (rect.bottom - p.y < EDGE_PX) dy -= 1;
    }

    if (dx !== 0 || dy !== 0) {
      const amount = PAN_SPEED_PX_PER_S * deltaSeconds;
      this.isoCamera.pan(dx * amount, dy * amount, this.webgl.domElement.clientHeight);
    }
  }

  setEdgePanEnabled(enabled: boolean): void {
    this.edgePanEnabled = enabled;
  }

  /** Move the camera target to a tile-space position (minimap click). */
  panTo(x: number, z: number): void {
    this.isoCamera.setTarget(x, z);
  }

  /** Camera target in tile space. */
  getCameraTarget(): { x: number; z: number } {
    return this.isoCamera.getTarget();
  }

  /**
   * The patch of ground the viewport shows, as its four corners in tile
   * space (top-left, top-right, bottom-right, bottom-left on screen). An
   * orthographic isometric camera always hits the ground, so this follows
   * zoom, rotation and window aspect — the minimap draws it as the
   * viewfinder.
   */
  getViewFootprint(): Array<{ x: number; z: number }> {
    const camera = this.isoCamera.camera;
    const corners: Array<[number, number]> = [
      [-1, 1],
      [1, 1],
      [1, -1],
      [-1, -1],
    ];
    const points: Array<{ x: number; z: number }> = [];
    for (const [nx, ny] of corners) {
      const point = groundPointAtNdc(nx, ny, camera);
      if (!point) return [];
      points.push(point);
    }
    return points;
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.animationFrame);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    this.postChain.dispose();
    this.webgl.dispose();
    this.webgl.domElement.remove();
  }
}
