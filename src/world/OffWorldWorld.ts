import {
  AmbientLight,
  DirectionalLight,
  Group,
  Mesh,
  Object3D,
  PlaneGeometry,
  Vector3,
} from "three";
import type { MeshBasicMaterial, PerspectiveCamera, Scene } from "three";
import { url } from "../assets/Assets";
import type { AudioManager, LoopAudio } from "../audio/AudioManager";
import { audioSettings } from "../config/AudioSettings";
import { gameplaySettings } from "../config/ControlSettings";
import { debugLog } from "../config/DebugLog";
import { OffWorldConfig } from "../config/OffWorldConfig";
import type { OffWorldLookup } from "../config/OffWorldConfig";
import { deriveRoadWidthConstants, graphicsSettings } from "../config/GraphicsSettings";
import type { GraphicsSelection, RoadWidthConstants } from "../config/GraphicsSettings";
import { worldSettings } from "../config/WorldSettings";
import { AtmosphereFog, assignSceneFog } from "../environment/Atmosphere";
import type { TimeId, WeatherId } from "../environment/Presets";
import type { SeasonId } from "../environment/Seasons";
import { Stars } from "../environment/Stars";
import {
  liveStyle,
  offLiveConfigChanged,
  offworldStyleSettings,
  onLiveConfigChanged,
} from "../environment/StyleSettings";
import type { LiveStyleSettings } from "../environment/StyleSettings";
import { OffWorldDustSpray } from "../road/offworld/OffWorldDustSpray";
import type {
  OffWorldDustLiveConfig,
  OffWorldDustLiveConfigStore,
  OffWorldDustSprayContext,
} from "../road/offworld/OffWorldDustSpray";
import { createOffWorldWallConfig } from "../road/offworld/OffWorldWall";
import { OffWorldRoadPath } from "../road/OffWorldRoadPath";
import type { RoadConfig } from "../road/RoadPath";
import { RoadTileIndex } from "../road/TileIndex";
import { RoadsideObjectManager } from "../road/walls/RoadsideObjects";
import { WallController } from "../road/walls/WallController";
import type { WallContext } from "../road/walls/WallTypes";
import type { WallMaterials } from "../road/walls/WallMaterials";
import { HeightmapLayerState } from "../terrain/HeightmapLayerState";
import type { HeightmapLayers } from "../terrain/HeightmapLayerState";
import { OffWorldHeightmap } from "../terrain/OffWorldHeightmap";
import type { LoadQueue } from "../terrain/tiles/LoadQueue";
import { OffWorldTileTerrain } from "../terrain/tiles/OffWorldTileTerrain";
import { GROUND } from "../terrain/TerrainSurface";
import type { Vehicle } from "../vehicle/Vehicle";
import { OffWorldSurface } from "./OffWorldSurface";
import { OffWorldMaterials, createOffWorldMaterials } from "./offworld/OffWorldMaterials";
import { OffWorldRubble } from "./offworld/OffWorldRubble";
import { barrierMarkerObj, markerObj } from "./offworld/assets";
import { resolveOffWorldStyle } from "./offworld/styleTable";
import type { OffWorldLocation, OffWorldStyle, OffWorldTime } from "./offworld/styleTable";

/**
 * The Off-World scene — the reconstruction's port of the scene class `Rd`
 * (`SettingsManager.a31845d6.js:18707-19128`).
 *
 * It follows the original's `initialise` → `initialiseLoad` sequence: the
 * graphics presets, the lights, the road style, the road width and the style;
 * the sky plane and cloud shelves; the heightmap and the midline generator;
 * the lights' shadow frustum; and, in the blocking `initialiseLoad` job, the
 * terrain, the walls, the roadside markers, the rubble instances, the dust
 * spray, the stars, the earthrise plane and the fog.
 *
 * The scene's style (`{ location, time }`) comes from the Off-World store
 * `offworldStyleSettings` and the table `resolveOffWorldStyle`; the application
 * calls `applyStyle()` when the store reports a change.
 */

/** `new T9(1e5, 3, …)` — the Off-World star dome. */
const STAR_COUNT = 1e5;
const STAR_DENSITIES = 3;

/** Recovered `ve` — `MAX_WALL_LENGTH`, the wall horizon's extra lookahead. */
const MAX_WALL_LENGTH = 30;

/** The constants `li` derives from the graphics presets (the original's `n1`, `P2`, …). */
export interface OffWorldGraphics {
  /** `n1` — `FWD_VIEW_DISTANCE`: `tileSize * 2`. */
  fogDistance: number;
  /** `P2` — cloud plane size: `max(viewDistance * 2, cloudAltitude * 12)`. */
  cloudRange: number;
  cloudAltitude: number;
  cloudSegmentSize: number;
  fogExp2: boolean;
  fogDensity: number;
  roadNodes: number;
  tileSize: number;
  cellRes: number;
  lod0Horizon: number;
  lod1Horizon: number;
  shadowRes: number;
  rubbleMaxCount: number;
  heightmapMaxCached: number;
}

export interface OffWorldWorldOptions {
  scene: Scene;
  loadQueue: LoadQueue;
  /** The selected view-distance / detail levels (`resolveGraphicsSelection`). */
  selection: GraphicsSelection;
  audio: AudioManager;
  /**
   * The road width setting (`RoadWidth` enum from the Gameplay `roadWidth`
   * setting); omitted or null is AUTO, the scene's own width
   * (`p9(E0.roadWidth)`).
   */
  roadWidth?: number | null;
  /** Whether the scene installs fog and adds the sky plane to the camera (`n` of `Rd.initialise`). */
  useFog?: boolean;
  /** The game's `onMidlineReady`, queued right after the midline job. */
  onMidlineReady?: () => boolean;
  /** The game's `onSceneReady`, queued as the scene's blocking job after `initialiseLoad`. */
  onSceneReady?: () => boolean;
}

export class OffWorldWorld {
  /** Every generated object is added here; the application adds it to the scene. */
  readonly container = new Group();
  /** The selected view-distance / detail levels. */
  selection: GraphicsSelection;
  /** The constants `loadGraphicsSettings` derived from the presets. */
  graphics: OffWorldGraphics;
  /** The scene's config module, one instance per world. */
  readonly config = new OffWorldConfig();
  readonly materials: OffWorldMaterials;
  /** Off-World has no season; the HUD readout keeps the shape of the other worlds. */
  readonly season = "summer" as SeasonId;
  conditions: { time: TimeId; weather: WeatherId } = { time: "day" as TimeId, weather: "clear" as WeatherId };
  style!: OffWorldStyle;
  /** Recovered `g0` constants for the scene's road width. */
  roadWidth: RoadWidthConstants;
  /** Recovered `r8`: the shared head-side heightmap layer state. */
  readonly heightmapLayerState = new HeightmapLayerState([0, 0]);
  /** Recovered `q7`: the heightmap. */
  readonly heightmap: OffWorldHeightmap;
  /** Recovered `th`: the midline generator. */
  readonly road: OffWorldRoadPath;
  /**
   * Recovered `U1`: the per-tile midline index. The scene never calls
   * `initialise` on it — the original's shared `zn` is left empty for
   * Off-World — so only its empty lookups are ever read.
   */
  tileIndex!: RoadTileIndex;
  /** The ground interface `x0` is bound to. */
  readonly surface: OffWorldSurface;
  /** Recovered `L9`: the streamed terrain (created by `initTerrain`). */
  terrain!: OffWorldTileTerrain;
  /** Recovered `E9`: the wall controller (created by `initWalls`). */
  wallController!: WallController;
  /** Recovered `Z0`: the roadside object manager. */
  roadsideObjects!: RoadsideObjectManager;
  /** Recovered `F2`: the rubble instances. */
  readonly rubble: OffWorldRubble;
  /** Recovered `mo`: the dust spray (created by `initialiseLoad`). */
  dustSpray!: OffWorldDustSpray;
  /** Recovered `T9`: the stars (created by `initialiseLoad` when the style has them). */
  stars!: Stars;
  /** Recovered `yh` plane: the earthrise (created by `initialiseLoad`). */
  earthrise!: Mesh<PlaneGeometry, MeshBasicMaterial>;

  private readonly scene: Scene;
  private readonly loadQueue: LoadQueue;
  private readonly audioManager: AudioManager;
  private readonly useFog: boolean;
  private readonly sunLight: DirectionalLight;
  /** Stands in for the original's `sunLight.target = P`. */
  private readonly sunTarget = new Object3D();
  private readonly ambLight: AmbientLight;
  private readonly sky: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly clouds: Mesh<PlaneGeometry, MeshBasicMaterial>;
  /** The scene's fog object; a style change installs a new one (`updateSky`). */
  private fog!: AtmosphereFog;
  private vehicle: Vehicle | null = null;
  /** The camera the sky, stars, earthrise and clouds follow (the original's global `Y`). */
  private camera: PerspectiveCamera | null = null;
  private readonly cameraWorld = new Vector3();
  private readonly sunOffset = new Vector3();
  private readonly earthOffset = new Vector3();
  private readonly audio: { ambiance: LoopAudio | null; wind: LoopAudio | null } = { ambiance: null, wind: null };
  /** Recovered `audioIndex`: a loop that finishes loading after a newer style change is stopped. */
  private audioIndex = 0;
  private audioLerp = 0;
  /** Recovered `curViewDistance` / `curDetail` (`X.viewDistance` / `X.detail`). */
  private curViewDistance: number;
  private curDetail: number;
  /** Recovered `curRoadWidth`. */
  private curRoadWidth = 3;
  /** Recovered `initTime`: when the scene was built, for the load-complete log. */
  private readonly initTime = Date.now();
  /** Recovered `this.update`: the load update until the job queue has been empty once. */
  private live = false;
  /** Recovered `hasLoaded`: the `SceneHasLoaded` job has run. */
  private hasLoaded = false;
  /** Recovered `hasInit`: `initialiseLoad` has run. */
  private hasInit = false;
  private destroyed = false;

  private readonly onLayersChanged = (layers: HeightmapLayers): void => {
    this.heightmap.setLayers(layers);
  };

  /** Recovered `onVehicleChangedBound`: `P.addListener(ModelChanged, …)`. */
  private readonly onVehicleChangedBound = (): void => {
    this.onVehicleChanged();
  };

  constructor(options: OffWorldWorldOptions) {
    const { scene, loadQueue, selection, audio } = options;
    this.scene = scene;
    this.loadQueue = loadQueue;
    this.selection = { ...selection };
    this.audioManager = audio;
    this.useFog = options.useFog ?? true;
    this.container.name = "offworld";
    // Recovered scene `initLoad()`: a new scene starts with the queue's
    // background lane undistributed.
    loadQueue.distribute = false;

    const config = this.config;
    this.materials = createOffWorldMaterials();
    this.materials.registerFogChunks();

    // The lights (`initialise`, 18906-18911).
    this.sunLight = new DirectionalLight(0xffffff, 2.5);
    this.sunLight.target = this.sunTarget;
    this.container.add(this.sunLight, this.sunTarget);
    this.ambLight = new AmbientLight(0xffffff, 1);
    this.container.add(this.ambLight);

    this.curViewDistance = selection.viewDistance;
    this.curDetail = selection.detail;
    this.graphics = this.deriveGraphics();
    this.loadGraphicsSettings();

    // `ui(w0.roadStyle, w0.roadWidth)` and `p9(E0.roadWidth)`.
    config.loadWorldSettings(worldSettings.get("roadStyle"), null);
    config.loadRoadWidth(options.roadWidth ?? null);
    this.roadWidth = deriveRoadWidthConstants(config.roadWidth);
    this.curRoadWidth = config.roadWidth;

    // `onSceneSettingsChanged` with `hasInit` still false: the style is
    // applied to the config and the materials and the audio loops requested.
    this.onSceneSettingsChanged();

    // The sky is a camera-child plane; it is attached by `attachCamera`.
    this.sky = new Mesh(new PlaneGeometry(1, 1, 1, 1), this.materials.sky);
    this.sky.name = "sky";
    this.sky.scale.set(1e6, 1e5, 1e5);
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    this.sky.position.z = config.viewDistance - 0.1;

    this.clouds = new Mesh(
      new PlaneGeometry(1, 1, config.cloudRes, config.cloudRes),
      this.materials.clouds,
    );
    this.clouds.name = "clouds";
    this.clouds.scale.set(config.cloudRange, config.cloudRange, 1);
    this.clouds.frustumCulled = false;
    this.clouds.rotation.x = Math.PI / 2;
    this.clouds.renderOrder = -9;
    this.clouds.visible = config.hasClouds && this.selection.detail > 0;
    this.container.add(this.clouds);

    // `r = { seed: w0.seed, ...k9, maxCached: U9 }`, the heightmap, the
    // ground, the midline generator and the blocking job list.
    const seed = worldSettings.get("seed");
    this.heightmap = new OffWorldHeightmap(config.heightmapConfig(seed));
    this.heightmapLayerState.addListener(this.onLayersChanged);
    // `x0.seaLevel = -1e5`: Off-World has no water line.
    GROUND.seaLevel = -1e5;
    this.road = new OffWorldRoadPath(this.heightmap, this.heightmapLayerState, {
      ...config.midline,
      startNode: worldSettings.get("startNode"),
    } as Partial<RoadConfig>);
    this.surface = new OffWorldSurface(config, this.road);
    this.roadsideObjects = new RoadsideObjectManager(this.road);
    this.rubble = new OffWorldRubble(this.road, this.materials.rubble);
    this.rubble.init(config.rubbleMaxCount);
    // Recovered `v.tail.i`: the default deadline of a job added without one.
    loadQueue.midlineTail = () => this.road.tail.i;

    loadQueue.addJob(this.road.load.bind(this.road), 1, "Midline.load", "Road", true, true);
    loadQueue.addJob(options.onMidlineReady ?? (() => true), 1, "OnMidlineReady", "Road", true);
    loadQueue.addJob(this.initialiseLoad.bind(this), 1, "Scene.initialiseLoad", "Scene", true);
    loadQueue.addJob(
      () => {
        this.placeVehicleOnStart();
        return options.onSceneReady ? options.onSceneReady() : true;
      },
      1,
      "OnSceneReady",
      "Scene",
      true,
    );
  }

  /** The constants `li` derives from the active graphics presets. */
  private deriveGraphics(): OffWorldGraphics {
    const config = this.config;
    return {
      fogDistance: config.viewDistance,
      cloudRange: config.cloudRange,
      cloudAltitude: config.cloudAltitude,
      cloudSegmentSize: config.cloudRes,
      fogExp2: config.fogExp2,
      fogDensity: config.fogDensity,
      roadNodes: config.roadNodes,
      tileSize: config.tileSize,
      cellRes: config.cellRes,
      lod0Horizon: config.lod0Horizon,
      lod1Horizon: config.lod1Horizon,
      shadowRes: config.shadowRes,
      rubbleMaxCount: config.rubbleMaxCount,
      heightmapMaxCached: config.heightmapMaxCached,
    };
  }

  /**
   * Recovered `loadGraphicsSettings` (18752-18771): `li(X.viewDistance,
   * X.detail)`, the shadow map size, the cloud and dust visibility, the sky,
   * the camera far plane and the rubble instance budget.
   */
  private loadGraphicsSettings(): void {
    const config = this.config;
    config.loadGraphicsSettings(this.selection);
    this.graphics = this.deriveGraphics();
    this.materials.applyGraphics({ cloudAltitude: config.cloudAltitude, lod0Horizon: config.lod0Horizon });
    if (this.hasInit) {
      this.sunLight.shadow.mapSize.set(config.shadowRes, config.shadowRes);
      if (this.sunLight.shadow.map) {
        this.sunLight.shadow.map.dispose();
        this.sunLight.shadow.map = null;
      }
      this.clouds.visible = this.selection.detail > 0 && config.hasClouds;
      this.clouds.scale.set(config.cloudRange, config.cloudRange, 1);
      this.dustSpray.setEnabled(this.selection.detail > 1);
      this.updateSky();
    }
    if (this.camera) {
      this.camera.far = this.useFog ? Math.max(config.viewDistance, config.cloudRange) : 1e5;
      this.camera.updateProjectionMatrix();
    }
    this.rubble?.init(config.rubbleMaxCount);
  }

  /**
   * Recovered `Rd.initialiseLoad()` (`SettingsManager.a31845d6.js:18946-18972`),
   * a blocking job: the terrain, the walls, the roadside object library, the
   * rubble instances, the dust spray, the stars, the earthrise plane, the sky
   * and the sun's shadow frustum, and the `SceneHasLoaded` job.
   */
  private initialiseLoad(): boolean {
    const config = this.config;
    const loadQueue = this.loadQueue;
    this.initTerrain();
    this.initWalls();

    this.roadsideObjects.initialise({
      BarrierMarker: {
        src: barrierMarkerObj,
        materials: { black: this.materials.markers.black, reflect: this.materials.markers.reflect },
        retireMargin: 10,
      },
      Marker: {
        src: markerObj,
        materials: { black: this.materials.markers.black, reflect: this.materials.markers.reflect },
        retireMargin: 10,
      },
    });
    this.container.add(this.roadsideObjects.container);
    this.container.add(this.rubble.container);
    this.rubble.init(config.rubbleMaxCount);
    this.rubble.container.visible = config.hasRubble;

    const vehicle = this.vehicle;
    if (!vehicle) throw new Error("OffWorldWorld.initialiseLoad requires an attached vehicle");
    this.dustSpray = new OffWorldDustSpray(this.dustSprayContext(vehicle));
    this.dustSpray.setEnabled(this.selection.detail > 1);
    this.container.add(this.dustSpray.points);

    const stars = new Stars(STAR_COUNT, STAR_DENSITIES, config.starConfig || null);
    this.stars = stars;
    stars.container.visible = config.hasStars;
    if (this.useFog) this.container.add(stars.container);
    // Recovered: the original writes `stars.renderOrder = -2`, a property the
    // star class never reads.

    this.earthrise = new Mesh(new PlaneGeometry(10, 10, 1, 1), this.materials.earthrise);
    this.earthrise.renderOrder = -2;
    this.earthrise.rotation.y = -Math.PI / 8;
    this.earthrise.rotation.z = 0;
    this.earthrise.visible = config.hasEarth;
    this.container.add(this.earthrise);

    this.updateSky();
    // The sun's shadow frustum exists to shadow the car, not the landscape.
    const shadow = this.sunLight.shadow;
    this.sunLight.castShadow = true;
    shadow.radius = 5;
    shadow.camera.left = -4;
    shadow.camera.right = 4;
    shadow.camera.top = 4;
    shadow.camera.bottom = -4;
    shadow.camera.updateProjectionMatrix();
    this.onVehicleChanged(true);
    shadow.mapSize.set(config.shadowRes, config.shadowRes);
    shadow.camera.near = 0.5;
    shadow.camera.far = 50;
    this.sunLight.target = this.sunTarget;
    this.setSunOffset();
    this.sunLight.position.copy(vehicle.position).add(this.sunOffset);

    loadQueue.addJob(() => ((this.hasLoaded = true), true), 1, "SceneHasLoaded", "Scene", true);
    this.materials.terrainUniforms.vehicleIndex.value = this.road.vehicleIndex;
    this.hasInit = true;
    return true;
  }

  /** Recovered `Rd.initTerrain()`: the streamed terrain and its blocking job. */
  private initTerrain(): void {
    const config = this.config;
    if (this.terrain) {
      this.terrain.destroy();
      this.container.remove(this.terrain.container);
    }
    if (!this.tileIndex) this.tileIndex = new RoadTileIndex(this.road, config.tileSize, this.loadQueue);
    this.terrain = new OffWorldTileTerrain({
      tileSize: config.tileSize,
      cellSize: config.cellSize,
      cellRes: config.cellRes,
      seaRes: 0,
      lod1Horizon: config.lod1Horizon,
      levels: 2,
      heightmap: this.heightmap,
      material: this.materials.terrain,
      roadWidth: config.roadWidth,
      getRoadBlendedHeight: (h, m, x, z) => config.getRoadBlendedHeight(h, m as OffWorldLookup, x, z),
      loadQueue: this.loadQueue,
      path: this.road,
      tileIndex: this.tileIndex,
      offworld: { rubble: this.rubble },
    });
    this.container.add(this.terrain.container);
    this.surface.attachTerrain(this.terrain);
    this.loadQueue.addJob(() => this.terrain.init(), 1, "TileTerrain", "Environment", true);
  }

  /** Recovered `Rd.initWalls()`: the barrier wall controller and its blocking job. */
  private initWalls(): void {
    const config = this.config;
    if (this.wallController) {
      this.wallController.destroy();
      this.container.remove(this.wallController.container);
    }
    const world = this;
    const wallContext: WallContext = {
      road: this.road,
      loadQueue: this.loadQueue,
      get detail() {
        return world.selection.detail;
      },
      get roadWidth() {
        return world.roadWidth;
      },
      terrain: { getRoadsideHeight: (x, z, node, fine) => this.surface.roadsideHeight(x, z, node, fine) },
      materials: { barrier: this.materials.barrier } as unknown as WallMaterials,
      objects: this.roadsideObjects,
    };
    const wallHorizon = config.lod0Horizon;
    this.wallController = new WallController(
      wallContext,
      createOffWorldWallConfig(),
      wallHorizon + MAX_WALL_LENGTH + 2,
      wallHorizon,
      wallHorizon * 0.25,
    );
    this.container.add(this.wallController.container);
    this.loadQueue.addJob(() => this.wallController.initialise(), 0, "wallController", "Walls", true);
  }

  /** The `vehicleManager.init()` half of the `OnSceneReady` job: puts the vehicle on the start node. */
  private placeVehicleOnStart(): void {
    const vehicle = this.vehicle;
    if (!vehicle) return;
    vehicle.placeAt(
      this.road.fineIndexOfMid(this.road.config.startNode),
      vehicle.physics.autodriver.driveLaneOffset,
      this.road.startHeading(this.road.config.startNode),
    );
  }

  /** The road is driven as one lane (`M4.setMany({ width: u1, lanes: 1, friction: D3 })`). */
  get roadLanes(): number {
    return 1;
  }

  /** No trees in Off-World: the vehicle shadow has no tree shade to read. */
  lookupTreeDensity(_x: number, _z: number): number {
    return 0;
  }

  /**
   * The scene is attached to the game's vehicle: the autodriver reads the
   * scene's road width and friction, the vehicle is rebound to the new
   * surface and road, and the style's headlights are applied.
   */
  attachVehicle(vehicle: Vehicle): void {
    this.vehicle = vehicle;
    this.vehicle.removeEventListener("modelChanged", this.onVehicleChangedBound);
    this.vehicle.addEventListener("modelChanged", this.onVehicleChangedBound);
    vehicle.rebind(this.surface, this.road);
    this.applyHeadlights();
  }

  /** The camera the sky, stars, earthrise and clouds follow (the original's global `Y`). */
  attachCamera(camera: PerspectiveCamera): void {
    this.camera = camera;
    if (this.useFog) camera.add(this.sky);
    camera.far = this.useFog ? Math.max(this.config.viewDistance, this.config.cloudRange) : 1e5;
    camera.updateProjectionMatrix();
  }

  /**
   * Recovered `onVehicleChanged` (`18772-18782`): the shadow camera covers
   * `P.shadowMapSize` (`wheelBase * 1.5`) to each side.
   */
  onVehicleChanged(force = false): void {
    const vehicle = this.vehicle;
    if (!vehicle || (!this.hasInit && !force)) return;
    const extent = vehicle.physics.metrics.wheelBase * 1.5;
    const camera = this.sunLight.shadow.camera;
    camera.left = -extent;
    camera.right = extent;
    camera.top = extent;
    camera.bottom = -extent;
    camera.updateProjectionMatrix();
  }

  /** Recovered `onSceneSettingsChanged`: a live style change, or the first style. */
  applyStyle(): void {
    if (this.destroyed) return;
    this.onSceneSettingsChanged();
  }

  private onSceneSettingsChanged(): void {
    const location = offworldStyleSettings.get("location");
    const time = offworldStyleSettings.get("time");
    this.conditions = { time: time as unknown as TimeId, weather: "clear" as WeatherId };
    this.style = resolveOffWorldStyle(location, time);
    const config = this.config;
    config.loadAestheticSettings(this.style);
    this.materials.applyStyle(this.style);
    this.applyAudio();
    if (this.hasInit) {
      this.updateSky();
      this.rubble.container.visible = config.hasRubble;
      this.stars.container.visible = config.hasStars;
      if (config.hasStars) this.stars.setConfig(config.starConfig || null);
      this.earthrise.visible = config.hasEarth;
      this.earthrise.rotation.z = config.nightEarth * Math.PI;
      this.clouds.visible = config.hasClouds && this.selection.detail > 0;
    }
    this.applyHeadlights();
  }

  /**
   * Recovered `onGraphicsSettingsChanged` (`18783-18786`): a change of the
   * view distance or detail preset rebuilds the terrain and the walls.
   */
  onGraphicsSettingsChanged(): void {
    const selection: GraphicsSelection = {
      viewDistance: graphicsSettings.get("viewDistance"),
      detail: graphicsSettings.get("detail"),
    };
    if (this.curViewDistance === selection.viewDistance && this.curDetail === selection.detail) return;
    this.selection = selection;
    this.rebuildScene();
  }

  /** Recovered `onRoadWidthChanged` (`18787-18795`). */
  onRoadWidthChanged(): void {
    const setting = gameplaySettings.get("roadWidth");
    if (this.curRoadWidth === setting) return;
    this.config.loadRoadWidth(setting);
    this.roadWidth = deriveRoadWidthConstants(this.config.roadWidth);
    this.curRoadWidth = this.config.roadWidth;
    this.onSceneSettingsChanged();
    this.rebuildScene();
  }

  /**
   * Recovered `rebuildScene` (`18796-18812`): the new graphics constants and
   * terrain, and the walls re-initialised.
   */
  private rebuildScene(): void {
    this.live = false;
    this.loadGraphicsSettings();
    this.dustSpray?.reset();
    this.initTerrain();
    this.container.add(this.wallController.container);
    this.loadQueue.addJob(() => this.wallController.initialise(), 0, "wallController", "Walls", true);
    this.curViewDistance = this.selection.viewDistance;
    this.curDetail = this.selection.detail;
  }

  /** Recovered `onWorldSettingsChanged` (`18813-18819`); `reinitialise` is empty. */
  onWorldSettingsChanged(): void {
    this.live = false;
    this.heightmap.destroy();
    this.terrain?.reset();
  }

  /** Recovered `updateSky` (`18820-18838`): the lights, the sky plane and a new fog object. */
  private updateSky(): void {
    const { lights } = this.style;
    this.sunLight.intensity = lights.sun.intensity;
    this.sunLight.color.setHex(lights.sun.col);
    this.ambLight.intensity = lights.ambient.intensity;
    this.ambLight.color.setHex(lights.ambient.col);
    this.sky.position.z = -this.config.viewDistance + 0.1;
    this.sky.updateMatrixWorld();
    if (!this.useFog) return;
    const config = this.config;
    this.fog = new AtmosphereFog({
      colorA: config.fogColA,
      colorB: config.fogColB,
      colorC: config.fogColC,
      nearFactor: config.fogNearFactor,
      // `ue = n1`: the far distance is the view distance itself.
      farFactor: 1,
      hazeHeight: config.fogHazeHeight,
      hazeIntensity: config.fogHazeIntensity,
      viewDistance: config.viewDistance,
      exp2: config.fogExp2,
      underwater: 0,
      waterBody: 0,
    });
    assignSceneFog(this.scene, this.fog);
  }

  /**
   * Recovered `this.update`: the scene's load update (the base scene's
   * `updateLoad`) until the job queue has been completely empty, then
   * `updateLive`.
   */
  update(dt: number): void {
    if (this.live) this.updateLive(dt);
    else this.updateLoad(dt);
  }

  private updateLoad(dt: number): void {
    if (this.loadQueue.noneQueued) {
      this.loadQueue.distribute = true;
      debugLog.add("SCENE: Load complete in " + (Date.now() - this.initTime));
      this.live = true;
    }
    if (this.hasLoaded) this.updateAlways(dt);
  }

  /** Recovered `updateLive` (`19091-19097`): the midline, the terrain, the walls, then `updateAlways`. */
  private updateLive(dt: number): void {
    this.road.update();
    this.terrain.update();
    this.wallController.update();
    this.updateAlways(dt);
  }

  /** Recovered `updateAlways` (`19098-19119`). */
  private updateAlways(dt: number): void {
    const vehicle = this.vehicle;
    const camera = this.camera;
    if (!vehicle || !camera) return;
    const config = this.config;
    this.updateAudio(vehicle);
    this.sunTarget.position.copy(vehicle.position);
    this.sunTarget.updateMatrixWorld();
    this.sunLight.position.copy(vehicle.position).add(this.sunOffset);
    camera.getWorldPosition(this.cameraWorld);
    this.stars.update(this.cameraWorld);
    this.earthrise.position.copy(this.cameraWorld).add(this.earthOffset);
    this.earthrise.position.y -= this.cameraWorld.y * 0.001;
    this.dustSpray.update(dt);
    if (config.hasClouds) {
      this.clouds.position.copy(this.cameraWorld);
      this.clouds.position.y += config.cloudAltitude;
      const cloudUniforms = this.materials.cloudUniforms;
      cloudUniforms.camPos.value.copy(this.cameraWorld);
      cloudUniforms.time.value += dt * 20;
    }
    if (this.road.vehicleNodeDidChange) {
      this.roadsideObjects.update();
      this.materials.terrainUniforms.vehicleIndex.value = this.road.vehicleIndex;
    }
  }

  /** The frame's LOD pass, before the scene is drawn. */
  render(camPos: Vector3, _frameDt: number, vehicle: Vehicle): void {
    this.terrain.updateLod(camPos.x, camPos.z, vehicle.onRoad, 1);
  }

  /** The sun offset and earth offset vectors, from the style's lights and the fixed `ni`. */
  private setSunOffset(): void {
    const offset = this.style.lights.sun.offset;
    this.sunOffset.set(offset.x, offset.y, offset.z);
    const earth = this.config.earthOffset;
    this.earthOffset.set(earth.x, earth.y, earth.z);
  }

  /** Recovered `onSceneSettingsChanged`'s audio half: a style change reloads every loop whose sample differs. */
  private applyAudio(): void {
    const audio = this.config.audio;
    if (!audio) return;
    const index = ++this.audioIndex;
    for (const key of ["ambiance", "wind"] as const) {
      const source = audio[key];
      const existing = this.audio[key];
      if (existing?.userData.id === source.src) continue;
      existing?.stop();
      this.audioManager.getAudio(url(source.src), (loop) => {
        if (index !== this.audioIndex) {
          loop.stop();
          return;
        }
        loop.setLoop(true);
        loop.setLoopStart(source.loopStart);
        loop.setLoopEnd(loop.buffer!.duration - source.loopEnd);
        loop.setVolume(0);
        loop.play();
        loop.userData.id = source.src;
        this.audio[key] = loop;
      });
    }
  }

  /** Recovered `updateAudio` (`19120-19128`): the wind loop fades in with speed, the ambiance out. */
  private updateAudio(vehicle: Vehicle): void {
    const wind = Number(audioSettings.get("wind"));
    let t = Math.min(1, vehicle.speed / this.config.audioWindSpeed);
    t *= t;
    t *= wind;
    const interiorVol = vehicle.isInterior ? 0.33 : 1;
    this.audioLerp = 0.9 * this.audioLerp + 0.1 * t;
    this.audio.ambiance?.setVolume((1 - this.audioLerp) * interiorVol * Number(audioSettings.get("ambient")));
    this.audio.wind?.setVolume(this.audioLerp * this.config.audioWindVol * interiorVol * wind);
  }

  /** The style's headlights and the autodriver's road parameters (`M4.setMany`). */
  private applyHeadlights(): void {
    this.setSunOffset();
    const vehicle = this.vehicle;
    if (!vehicle) return;
    const { headlights } = this.style.lights;
    vehicle.setHeadlights(headlights.on);
    vehicle.setHeadlightIntensity(headlights.intensity);
    vehicle.setHeadlightColour(headlights.col);
    // `M4.set("friction", X6)` (`SettingsManager.a31845d6.js:33880`, the end
    // of `onSceneSettingsChanged`) and the constructor's `M4.setMany({ width:
    // S0, lanes: 1 })` (33954): the road style store's "any" listener
    // (`DevMidlineGenerator.7013ef99.js:5687`) re-derives the lane offset and
    // the caution.
    const autodriver = vehicle.physics.autodriver;
    autodriver.roadWidth = this.config.roadWidth;
    autodriver.roadLanes = this.roadLanes;
    autodriver.roadFriction = this.config.roadFriction;
    autodriver.onDriveLaneChanged();
  }

  /** What the dust spray reads from the scene: the vehicle, the live style store and the style's dust colour. */
  private dustSprayContext(vehicle: Vehicle): OffWorldDustSprayContext {
    return {
      material: this.materials.dustSpray,
      vehicle: {
        controller: vehicle.physics,
        get speedLerp() {
          return vehicle.speedLerp;
        },
        com: vehicle.physics.com,
        addEventListener: (type, listener) => vehicle.addEventListener(type, listener),
        removeEventListener: (type, listener) => vehicle.removeEventListener(type, listener),
      },
      settings: {
        get liveConfig() {
          return liveStyle.settings as unknown as OffWorldDustLiveConfigStore;
        },
        addListener: (_key, listener) =>
          onLiveConfigChanged(listener as unknown as (liveConfig: LiveStyleSettings | null) => void),
        removeListener: (_key, listener) =>
          offLiveConfigChanged(listener as unknown as (liveConfig: LiveStyleSettings | null) => void),
      },
      dustColor: (live: OffWorldDustLiveConfig) =>
        resolveOffWorldStyle(live.location as OffWorldLocation, live.time as OffWorldTime).dust,
    };
  }

  /** Recovered scene teardown (`19011-19045`). */
  destroy(): void {
    this.destroyed = true;
    this.heightmapLayerState.removeListener(this.onLayersChanged);
    this.loadQueue.clear();
    this.vehicle?.removeEventListener("modelChanged", this.onVehicleChangedBound);
    this.vehicle?.setShadow(0);
    this.heightmap.destroy();
    this.terrain?.destroy();
    this.wallController?.destroy();
    this.stars?.dispose();
    this.dustSpray?.destroy();
    this.clouds.geometry.dispose();
    this.clouds.material.dispose();
    this.earthrise?.geometry.dispose();
    this.earthrise?.material.dispose();
    this.rubble.reset();
    this.roadsideObjects?.destroy();
    this.audio.ambiance?.stop();
    this.audio.wind?.stop();
    this.sky.removeFromParent();
    this.sky.geometry.dispose();
    this.sunLight.dispose();
    this.ambLight.dispose();
    for (const material of [
      this.materials.terrain,
      this.materials.road,
      this.materials.sky,
      this.materials.barrier,
      this.materials.markers.black,
      this.materials.markers.reflect,
      this.materials.rubble,
      this.materials.dustSpray,
    ]) {
      material.dispose();
    }
    GROUND.seaLevel = 0;
    this.container.removeFromParent();
    this.container.clear();
  }
}
