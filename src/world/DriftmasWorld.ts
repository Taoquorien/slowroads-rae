import {
  AmbientLight,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  Object3D,
  PlaneGeometry,
  Vector3,
} from "three";
import type { MeshBasicMaterial, PerspectiveCamera, Scene } from "three";
import { url } from "../assets/Assets";
import type { AudioManager, LoopAudio } from "../audio/AudioManager";
import { audioSettings } from "../config/AudioSettings";
import { debugLog } from "../config/DebugLog";
import { DriftmasConfig } from "../config/DriftmasConfig";
import type { DriftmasLookup } from "../config/DriftmasConfig";
import { resolveDriftmasStyle } from "../config/DriftmasStyle";
import type { DriftmasStyle } from "../config/DriftmasStyle";
import { DRIFTMAS_GRAPHICS_PRESETS, deriveGraphicsConstants, deriveRoadWidthConstants, graphicsSettings } from "../config/GraphicsSettings";
import type { GraphicsConstants, GraphicsSelection, RoadWidthConstants } from "../config/GraphicsSettings";
import { worldSettings } from "../config/WorldSettings";
import { CycleFloat } from "../core/Random";
import { AtmosphereFog, assignSceneFog } from "../environment/Atmosphere";
import type { TimeId, WeatherId } from "../environment/Presets";
import type { SeasonId } from "../environment/Seasons";
import { Snow } from "../environment/Snow";
import { Stars } from "../environment/Stars";
import {
  driftmasStyleSettings,
  liveStyle,
  offLiveConfigChanged,
  onLiveConfigChanged,
} from "../environment/StyleSettings";
import { CatsEyesController } from "../road/CatsEyesController";
import { DriftmasBridgeController } from "../road/driftmas/DriftmasBridgeController";
import { driftmasRoadsideLibrary } from "../road/driftmas/DriftmasRoadsideLibrary";
import { DriftmasSignController } from "../road/driftmas/DriftmasSignController";
import { SnowSpray } from "../road/driftmas/SnowSpray";
import type { SnowSprayContext } from "../road/driftmas/SnowSpray";
import { createDriftmasWallConfig } from "../road/driftmas/DriftmasWallConfig";
import type { DriftmasWallContext } from "../road/driftmas/DriftmasWallContext";
import { DriftmasRoadPath } from "../road/DriftmasRoadPath";
import { DriftmasRoadSegment } from "../road/DriftmasRoadSegment";
import { RoadMesh } from "../road/RoadMesh";
import { RoadTileIndex } from "../road/TileIndex";
import { RoadsideObjectManager } from "../road/walls/RoadsideObjects";
import { WallController } from "../road/walls/WallController";
import type { WallContext } from "../road/walls/WallTypes";
import { DriftmasHeightmap } from "../terrain/DriftmasHeightmap";
import { DriftmasTreeDistribution } from "../terrain/DriftmasTreeDistribution";
import { HeightmapLayerState } from "../terrain/HeightmapLayerState";
import type { HeightmapLayers } from "../terrain/HeightmapLayerState";
import type { LoadQueue } from "../terrain/tiles/LoadQueue";
import { DriftmasTileTerrain } from "../terrain/tiles/DriftmasTileTerrain";
import type { DriftmasTerrainContext } from "../terrain/tiles/DriftmasTileTerrain";
import { DriftmasTreeImposterMesh, TreeImposterManager } from "../terrain/vegetation/ImposterManager";
import { TreeManager } from "../terrain/vegetation/TreeManager";
import type { Vehicle } from "../vehicle/Vehicle";
import { DriftmasSurface } from "./DriftmasSurface";
import { lo, so, To } from "./driftmas/assets";
import { DriftmasBushManager } from "./driftmas/DriftmasBushManager";
import { DriftmasGrassManager } from "./driftmas/DriftmasGrassManager";
import { createDriftmasMaterials } from "./driftmas/DriftmasMaterials";
import type { DriftmasMaterials } from "./driftmas/DriftmasMaterials";
import { resolveDriftmasMaterialStyle } from "./driftmas/DriftmasStyle";
import { Ui } from "./driftmas/styleTable";

/**
 * The Driftmas scene — the reconstruction's port of the scene class `Ed`
 * (`SettingsManager.a31845d6.js:33690-34562`).
 *
 * It is a world like `World` (the Hills scene) built from the Driftmas
 * chunk's own pieces: the peak heightmap (`K6`), the Driftmas midline
 * generator (`ba`), the Driftmas tile terrain (`td`), the wall, bridge and
 * sign controllers of that chunk, the Driftmas materials and the snow spray.
 * Its style comes from the Driftmas table (`Ui`), not from the Hills presets,
 * and it has one season.
 *
 * The constructor follows the original's `initialise` → `initialiseLoad`: the
 * graphics presets, the bundled world config, the road width and the style;
 * the heightmap, the tree density map and the road; the vegetation managers;
 * the lights; the sky, clouds, snowfall and stars; the tile index and the
 * terrain; the walls, bridges, roadside objects and signs; the road surface;
 * and the fog. The cats-eyes, the snow spray and the sun's shadow frustum
 * need the vehicle and are created by `attachVehicle`, which the original
 * does in `initialiseLoad` from the global vehicle.
 *
 * What the original keeps in module-level singletons (the config module, the
 * live style, the shared ground interface `x0`) is passed in here: one
 * `DriftmasConfig` per world and a `DriftmasSurface` as the ground.
 */

/** `Tn` — the smoothing window trails the tail by 11 nodes. */
const SMOOTH_LAG = 11;

/** `o8 = new f0(w0.seed, 251)` — the grass and bush stream. */
const SPRITE_STREAM_LENGTH = 251;

/**
 * Recovered `o8` (`SettingsManager.a31845d6.js:20004`): a module-level stream
 * that lives for the page and is never reset. It takes the World store's
 * `seed` as it stands when the module is evaluated — the random default
 * `Ka()` (`DevMidlineGenerator.7013ef99.js:4838-4846`), because the address
 * bar's share code is loaded afterwards (`w0.load(L6, …)`, 34576-34578). The
 * Driftmas grass and bush scatter therefore starts from a new random seed on
 * every page load, exactly as the Hills far stream `x3` does
 * (`src/terrain/fields/FieldManager.ts`).
 */
const spriteRand = new CycleFloat(worldSettings.get("seed"), SPRITE_STREAM_LENGTH);

/** `new T9(4000, 2, …)` — the star dome. */
const STAR_COUNT = 4000;
const STAR_DENSITIES = 2;

/** `f2`'s own colour, used when the live style has no snow block. */
const SNOW_SPRAY_COLOUR = 11383491;

/** `_8.style.winter[time][weather].snow.col`. */
const SNOW_BLOCKS = Ui as unknown as Record<string, Record<string, { snow: { col: number } }> | undefined>;
function snowColour(time: string, weather: string): number {
  return SNOW_BLOCKS[time]?.[weather]?.snow.col ?? SNOW_SPRAY_COLOUR;
}

export interface DriftmasWorldOptions {
  scene: Scene;
  loadQueue: LoadQueue;
  /** The selected view-distance / detail levels (`resolveGraphicsSelection`). */
  selection: GraphicsSelection;
  audio: AudioManager;
  /**
   * The road width from the Gameplay `roadWidth` setting; omitted or null is
   * AUTO, the scene's own width (`V6(E0.roadWidth)`).
   */
  roadWidth?: number | null;
  /** The game's `onMidlineReady` (`nodes/3.da2ad8c8.js:6833-6835`), queued right after the midline job. */
  onMidlineReady?: () => boolean;
  /** The game's `onSceneReady`, queued as the scene's blocking job after `initialiseLoad`. */
  onSceneReady?: () => boolean;
}

export class DriftmasWorld {
  /** Every generated object is added here; the application adds it to the scene. */
  readonly container = new Group();
  /** The selected view-distance / detail levels. */
  readonly selection: GraphicsSelection;
  /** Recovered `Mp`/`cf`/`df` constants for the selected presets. */
  readonly graphics: GraphicsConstants;
  /** The scene's config module (`Wn`), one instance per world. */
  readonly config = new DriftmasConfig();
  readonly materials: DriftmasMaterials;
  /** The Driftmas scene has one season (`J2`). */
  readonly season = "winter" as SeasonId;
  conditions: { time: TimeId; weather: WeatherId };
  style: DriftmasStyle;
  /** Recovered `Rp` constants for the scene's road width. */
  readonly roadWidth: RoadWidthConstants;
  /** Recovered `ke`: the shared head-side heightmap layer state. */
  readonly heightmapLayerState = new HeightmapLayerState([0, 0]);
  /** Recovered `K6`: the peak heightmap. */
  readonly heightmap: DriftmasHeightmap;
  /** Recovered `y1` (`ge`): the tree density map. */
  readonly treeDistribution: DriftmasTreeDistribution;
  /** Recovered `ba` (`jn`): the midline generator. */
  readonly road: DriftmasRoadPath;
  /** Recovered `m3`: the per-tile midline index (created by `initialiseLoad`). */
  tileIndex!: RoadTileIndex;
  /** The ground interface `x0` is bound to. */
  readonly surface: DriftmasSurface;
  /** Recovered `Wn` (`SimpleRoad`): the pooled road surface segments (created by `initRoad`). */
  roadMesh!: RoadMesh;
  /** Recovered `M8`: the bridge controller (created by `initialiseLoad`). */
  bridgeController!: DriftmasBridgeController;
  /** Recovered `td`: the streamed terrain (created by `initTerrain`). */
  terrain!: DriftmasTileTerrain;
  /** Recovered `a2` — the near (3D) tree manager. */
  readonly trees = new TreeManager();
  /** Recovered `ht` — the grass sprite manager. */
  readonly grass: DriftmasGrassManager;
  /** Recovered `ot` — the bush sprite manager. */
  readonly bushes: DriftmasBushManager;
  /** Recovered `Z0`: the roadside object manager (created by `initWalls`). */
  roadsideObjects!: RoadsideObjectManager;
  /** Recovered `u8`: the sign controller (created by `initialiseLoad`). */
  signController!: DriftmasSignController;
  /** Recovered `W8`: the cats-eyes controller (created by `initialiseLoad`). */
  catsEyes!: CatsEyesController;
  /** Recovered `rd`: the snow spray (created by `initialiseLoad`). */
  snowSpray!: SnowSpray;

  private readonly scene: Scene;
  private readonly loadQueue: LoadQueue;
  private readonly audioManager: AudioManager;
  private wallController!: WallController;
  private readonly sunLight: DirectionalLight;
  private readonly sunOffset = new Vector3(0, 10, 0);
  /** Stands in for the original's `sunLight.target = P`. */
  private readonly sunTarget = new Object3D();
  private readonly ambLight: AmbientLight;
  private readonly hemiLight: HemisphereLight;
  private readonly sky: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly clouds: Mesh<PlaneGeometry, MeshBasicMaterial>;
  private readonly snow: Snow;
  private readonly stars: Stars;
  /** The scene's fog object; a style change installs a new one (`updateSky`). */
  private fog!: AtmosphereFog;
  private vehicle: Vehicle | null = null;
  /** The camera the sky, snowfall, stars and fog follow (the original's global `Y`). */
  private camera: PerspectiveCamera | null = null;
  private readonly cameraWorld = new Vector3();
  /** Recovered `A3.appTime`: drives the snowfall. */
  private appTime = 0;
  private readonly audio: { ambiance: LoopAudio | null; wind: LoopAudio | null } = { ambiance: null, wind: null };
  /** Recovered `audioIndex`: a loop that finishes loading after a newer style change is stopped. */
  private audioIndex = 0;
  private audioLerp = 0;
  /** Recovered `checkedMidlineIndex`: the index the roadside streams last ran for. */
  private checkedMidlineIndex = -5;
  /** Recovered `curVehicleShadow`. */
  private curVehicleShadow = 0;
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

  private readonly onSnowEffectsChanged = (snowEffects: boolean): void => {
    this.snow.container.visible = snowEffects && this.config.hasSnow;
  };

  /** Recovered `onVehicleChangedBound`: `P.addEventListener(ModelChanged, …)` (`33763`). */
  private readonly onVehicleChangedBound = (): void => {
    this.onVehicleChanged();
  };

  constructor(options: DriftmasWorldOptions) {
    const { scene, loadQueue, selection, audio } = options;
    this.scene = scene;
    this.loadQueue = loadQueue;
    this.selection = selection;
    this.audioManager = audio;
    this.container.name = "driftmas";
    // Recovered scene `initLoad()`: a new scene starts with the queue's
    // background lane undistributed.
    loadQueue.distribute = false;

    // Recovered `initialise` (33925-34030): the graphics presets, the bundled
    // world config, the road width, then the style.
    const config = this.config;
    this.graphics = deriveGraphicsConstants(selection, DRIFTMAS_GRAPHICS_PRESETS);
    config.loadGraphicsSettings(this.graphics);
    config.loadWorldSettings();
    config.loadRoadWidth(options.roadWidth ?? null);
    this.roadWidth = deriveRoadWidthConstants(config.roadWidth);
    this.conditions = { time: driftmasStyleSettings.get("time"), weather: driftmasStyleSettings.get("weather") };
    this.materials = createDriftmasMaterials({ singleTrack: config.roadIsSingleTrack });
    this.materials.registerFogChunks();
    // `za(X.viewDistance, X.detail)` → `Kr` (the sea) and `qr` (the dissolve distances).
    this.materials.applyGraphics({
      detail: { sea: { depth: this.graphics.waterDepth, waves: this.graphics.waterWaves } },
      viewDistance: {
        lod0Horizon: this.graphics.lod0Horizon,
        lod1Horizon: this.graphics.lod1Horizon,
        cloudAltitude: this.graphics.cloudAltitude,
      },
    });

    // The heightmap, the tree density map and the midline generator.
    const seed = worldSettings.get("seed");
    this.heightmap = new DriftmasHeightmap({ seed, ...config.heightmap, maxCached: config.heightmapMaxCached });
    this.heightmapLayerState.addListener(this.onLayersChanged);
    this.treeDistribution = new DriftmasTreeDistribution(this.heightmapLayerState, selection.detail);
    this.treeDistribution.init(seed, { ...config.treemap, maxCached: config.heightmapMaxCached });
    this.road = new DriftmasRoadPath(
      this.heightmap,
      this.heightmapLayerState,
      {
        ...config.midline,
        startNode: worldSettings.get("startNode"),
        // `x` — the generator samples tree shadows this far to each side and
        // the road surface is built with it as its half-width.
        halfWidth: config.roadWidth,
        smoothLag: SMOOTH_LAG,
        markings: false,
      },
      (x, z) => this.treeDistribution.getShadowDensityAt(x, z),
    );
    // Recovered `v.tail.i`: the default deadline of a job added without one.
    loadQueue.midlineTail = () => this.road.tail.i;

    // Recovered `initialise` job list (33985-34011): the midline loads in the
    // urgent lane; the callbacks and `initialiseLoad` follow as blocking jobs.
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
    loadQueue.addJob(
      () => {
        debugLog.add("DRIFTMAS: Scene ready in " + (Date.now() - this.initTime));
        return true;
      },
      1,
      "AfterSceneReady",
      "Scene",
      true,
    );

    // The three vegetation managers are added to the container in near-tree,
    // grass, bush order, and sized from the graphics presets
    // (`loadGraphicsSettings`, 33860-33875).
    this.grass = new DriftmasGrassManager(this.road, this.materials.grass, 3, "grass");
    this.bushes = new DriftmasBushManager(this.road, this.materials.bushes, 3, "bush");
    this.container.add(this.trees.container, this.grass.container, this.bushes.container);
    this.loadVegetation();

    // The lights (`initialise`, 33928-33941).
    this.sunLight = new DirectionalLight(0xffffff, 2.5);
    this.container.add(this.sunLight, this.sunTarget);
    this.ambLight = new AmbientLight(0xffffff, 1);
    this.container.add(this.ambLight);
    this.hemiLight = new HemisphereLight(0xffffff, 0, 1);
    this.hemiLight.position.set(10, 10, 0);
    this.container.add(this.hemiLight);

    // `onSceneSettingsChanged` with `hasInit` still false: the config and the
    // materials take the style, the audio loops are requested.
    this.style = resolveDriftmasStyle(this.season, this.conditions.time, this.conditions.weather);
    this.applyStyle();

    // The sky is a camera-child plane; it is attached by `attachCamera`.
    this.sky = new Mesh(new PlaneGeometry(1, 1, 1, 1), this.materials.sky);
    this.sky.name = "sky";
    this.sky.scale.set(1e5, 1e4, 1e4);
    this.sky.renderOrder = -10;
    this.sky.frustumCulled = false;
    this.sky.position.z = -(config.viewDistance - 0.1);

    this.clouds = new Mesh(
      new PlaneGeometry(1, 1, Math.round(config.cloudRes), Math.round(config.cloudRes)),
      this.materials.clouds,
    );
    this.clouds.name = "clouds";
    this.clouds.scale.set(config.cloudScale, config.cloudScale, 1);
    this.clouds.frustumCulled = false;
    this.clouds.rotation.x = Math.PI / 2;
    this.clouds.renderOrder = -9;
    this.clouds.visible = config.hasClouds && selection.detail > 0;
    this.container.add(this.clouds);

    this.snow = new Snow(this.materials.unusedNoise, this.materials.noiseFiner);
    this.snow.container.visible = config.hasSnow && graphicsSettings.get("snowEffects");
    if (config.hasSnow && config.snowConfig) this.snow.setConfig(config.snowConfig);
    this.container.add(this.snow.container);

    this.stars = new Stars(STAR_COUNT, STAR_DENSITIES, config.starConfig);
    this.stars.container.visible = config.hasStars;
    this.container.add(this.stars.container);

    // The ground interface `x0` (bound to the surface) exists before the
    // terrain; the terrain itself is created by `initialiseLoad`.
    this.surface = new DriftmasSurface(config, this.road);
    graphicsSettings.addListener("snowEffects", this.onSnowEffectsChanged);
  }

  /**
   * Recovered `Ed.initialiseLoad()` (`SettingsManager.a31845d6.js:34046-34076`),
   * a blocking job: the tile index, the terrain, the walls, the bridges, the
   * cats-eyes, the snow spray, the roadside objects, the signs, the sky and the
   * sun's shadow frustum, the road surface and the `SceneHasLoaded` job.
   */
  private initialiseLoad(): boolean {
    const config = this.config;
    const loadQueue = this.loadQueue;
    this.tileIndex = new RoadTileIndex(this.road, config.tileSize, loadQueue);
    this.tileIndex.initialise(config.midlineIndexMargin);
    this.initTerrain();
    this.initWalls();
    this.bridgeController = new DriftmasBridgeController({
      road: this.road,
      loadQueue,
      config,
      deckMaterial: this.materials.bridge,
      shadowMaterial: this.materials.bridgeShadow,
    });
    this.container.add(this.bridgeController.container);

    const vehicle = this.vehicle;
    if (!vehicle) throw new Error("DriftmasWorld.initialiseLoad requires an attached vehicle");
    this.catsEyes = new CatsEyesController(this.road, vehicle);
    this.container.add(this.catsEyes.container);
    loadQueue.addJob(() => this.catsEyes.initialise(config.roadWidth * 2), 0, "catsEyes", "Cats eyes", true);
    this.catsEyes.setEnabled(config.showCatsEyes);
    this.snowSpray = new SnowSpray(this.snowSprayContext(vehicle));
    this.container.add(this.snowSpray.points);
    this.snowSpray.setEnabled(this.selection.detail > 1);

    this.roadsideObjects.initialise(
      driftmasRoadsideLibrary({
        vergeMarkerSrc: so,
        driftmasMarkerSrc: lo,
        vergeMarkerMaterials: { ...this.materials.markers },
        driftmasMarkerMaterials: { ...this.materials.driftmasMarkers },
      }),
    );
    this.container.add(this.roadsideObjects.container);

    this.signController = new DriftmasSignController({
      road: this.road,
      objects: this.roadsideObjects,
      config,
      roadStyle: worldSettings.get("roadStyle"),
      material: this.materials.signs,
    });
    loadQueue.addJob(() => this.signController.initialise(), 0, "signController", "Signs", true);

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
    this.sunLight.position.copy(vehicle.position).add(this.sunOffset);

    this.initRoad();
    loadQueue.addJob(() => ((this.hasLoaded = true), true), 1, "SceneHasLoaded", "Scene", true);
    this.materials.terrainUniforms.vehicleIndex.value = this.road.vehicleIndex;
    this.hasInit = true;
    return true;
  }

  /** Recovered `Ed.initTerrain()`: the streamed terrain and its blocking job. */
  private initTerrain(): void {
    const config = this.config;
    const context: DriftmasTerrainContext = {
      treeDistribution: this.treeDistribution,
      seaMaterial: this.materials.sea,
      createImposterManager: () =>
        new TreeImposterManager(
          () => new DriftmasTreeImposterMesh(config.treeSpriteInstanceSize, this.materials.imposters),
          "tree",
        ),
      getSnowDepth: (height, m, x, z) => config.getSnowDepth(height, m, x, z),
      trees: this.trees,
      grass: this.grass,
      bushes: this.bushes,
      rand: spriteRand,
      trees3D: config.treeHas3D,
      grassMargin: config.grassSpriteMargin,
      grassDensity: config.grassSpriteDensity,
      lowestDetail: config.skipFoliage,
    };
    this.terrain = new DriftmasTileTerrain({
      tileSize: config.tileSize,
      cellSize: config.cellSize,
      cellRes: config.cellRes,
      seaRes: config.seaRes,
      lod1Horizon: config.lod1Horizon,
      levels: 2,
      heightmap: this.heightmap,
      material: this.materials.terrain,
      roadWidth: config.roadWidth,
      getRoadBlendedHeight: (h, m, x, z) => config.getRoadBlendedHeight(h, m as DriftmasLookup, x, z),
      loadQueue: this.loadQueue,
      path: this.road,
      tileIndex: this.tileIndex,
      driftmas: context,
    });
    this.container.add(this.terrain.container);
    this.surface.attachTerrain(this.terrain);
    this.loadQueue.addJob(() => this.terrain.init(), 1, "TileTerrain", "Environment", true);
  }

  /** Recovered `Ed.initWalls()`: the roadside objects and the wall controller with its blocking job. */
  private initWalls(): void {
    const config = this.config;
    const wallHorizon = config.lod0Horizon;
    this.roadsideObjects = new RoadsideObjectManager(this.road);
    const wallContext: DriftmasWallContext = {
      road: this.road,
      loadQueue: this.loadQueue,
      detail: this.selection.detail,
      terrain: { getRoadsideHeight: (x, z, node, fine) => this.surface.roadsideHeight(x, z, node, fine) },
      objects: this.roadsideObjects,
      config,
      materials: {
        parapet: this.materials.seaWall,
        fence: this.materials.fence,
        drystone: this.materials.drystone,
      },
    };
    this.wallController = new WallController(
      wallContext as unknown as WallContext,
      createDriftmasWallConfig(),
      wallHorizon + config.maxWallLength + config.wallLengthBackfill + 2,
      wallHorizon,
      wallHorizon * 0.25,
    );
    this.container.add(this.wallController.container);
    this.loadQueue.addJob(() => this.wallController.initialise(), 0, "wallController", "Walls", true);
  }

  /**
   * Recovered `Ed.initRoad()`: the pooled road surface segments, a blocking
   * `SimpleRoad.init` job and `SimpleRoad.load` on the background lane.
   */
  private initRoad(): void {
    const config = this.config;
    this.roadMesh = new RoadMesh(
      this.road,
      this.materials.road,
      config.roadNodes,
      (count, material, width) => new DriftmasRoadSegment(count, material, width),
    );
    this.roadMesh.mesh.frustumCulled = false;
    this.container.add(this.roadMesh.mesh);
    this.loadQueue.addJob(() => this.roadMesh.init(), 1, "SimpleRoad.init", "Road surface", true);
    this.loadQueue.addJob(() => this.roadMesh.load(), 1, "SimpleRoad.load", "Road surface");
  }

  /**
   * The `vehicleManager.init()` half of the original's `OnSceneReady` job: the
   * vehicle is put on the share code's start node once the midline has loaded.
   */
  private placeVehicleOnStart(): void {
    const vehicle = this.vehicle;
    if (!vehicle) return;
    vehicle.placeAt(
      this.road.fineIndexOfMid(this.road.config.startNode),
      vehicle.physics.autodriver.driveLaneOffset,
      this.road.startHeading(this.road.config.startNode),
    );
  }

  /** The road is driven as one lane (`M4.setMany({ width: S0, lanes: 1 })`). */
  get roadLanes(): number {
    return 1;
  }

  /**
   * The scene is attached to the game's vehicle: the autodriver reads the
   * scene's road width and friction and the vehicle is rebound to the new
   * surface and road. The midline is still generating at this point
   * (`Midline.load` is an urgent job); `initialiseLoad` creates the
   * vehicle-bound controllers (cats-eyes, snow spray, the sun's shadow) and
   * the `OnSceneReady` job puts the car on the start node once the road
   * exists, as the original's `vehicleManager.init()` does.
   */
  attachVehicle(vehicle: Vehicle): void {
    this.vehicle = vehicle;
    this.vehicle.removeEventListener("modelChanged", this.onVehicleChangedBound);
    this.vehicle.addEventListener("modelChanged", this.onVehicleChangedBound);
    vehicle.rebind(this.surface, this.road);
    this.applyHeadlights();
  }

  /** The camera the sky, snowfall, stars and fog follow (the original's global `Y`). */
  attachCamera(camera: PerspectiveCamera): void {
    this.camera = camera;
    camera.add(this.sky);
    camera.far = Math.max(this.config.viewDistance, this.config.cloudScale);
    camera.updateProjectionMatrix();
  }

  /** Recovered `lookupTreeDensity`, for the vehicle shadow. */
  lookupTreeDensity(x: number, z: number): number {
    return this.terrain.lookupTreeDensity(x, z);
  }

  /**
   * Recovered `onVehicleChanged`: the shadow camera covers `P.shadowMapSize`
   * (`wheelBase * 1.5`) to each side. The original runs it when the vehicle
   * model changes; `attachVehicle` runs it with `force`.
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

  /**
   * Recovered `onSceneSettingsChanged`: a live style change re-reads the
   * Driftmas table, applies it to the config and the materials, reloads the
   * audio loops and — once the scene has been initialised — re-lights the
   * scene and installs a new fog object. Nothing is rebuilt.
   */
  applyStyle(): void {
    if (this.destroyed) return;
    const time = driftmasStyleSettings.get("time");
    const weather = driftmasStyleSettings.get("weather");
    this.conditions = { time, weather };
    this.style = resolveDriftmasStyle(this.season, time, weather);
    const config = this.config;
    config.loadAestheticSettings(this.style);
    this.materials.applySeason(this.season, resolveDriftmasMaterialStyle(time, weather));
    this.applyAudio();
    if (this.hasInit) {
      this.updateSky();
      this.stars.container.visible = config.hasStars;
      if (config.hasStars) this.stars.setConfig(config.starConfig);
      this.snow.container.visible = config.hasSnow && graphicsSettings.get("snowEffects");
      if (config.hasSnow && config.snowConfig) this.snow.setConfig(config.snowConfig);
      this.clouds.visible = config.hasClouds && this.selection.detail > 0;
    }
    this.applyHeadlights();
  }

  /**
   * Recovered `this.update`: the scene's load update (`updateLoad`) until the
   * job queue has been completely empty, then its live update (`updateLive`).
   */
  update(dt: number): void {
    if (this.live) this.updateLive(dt);
    else this.updateLoad(dt);
  }

  private updateLoad(dt: number): void {
    if (this.loadQueue.noneQueued) {
      this.loadQueue.distribute = true;
      debugLog.add("SCENE: Load complete in " + (Date.now() - this.initTime));
      this.updateSky();
      this.live = true;
    }
    this.updateAlways(dt);
  }

  /** One generator step, the tile index when the midline grew, then the terrain, the road surface, the walls and the cats-eyes. */
  private updateLive(dt: number): void {
    if (this.road.update()) this.tileIndex.update();
    this.terrain.update();
    this.roadMesh.update();
    this.wallController.update();
    this.catsEyes.update();
    this.updateAlways(dt);
  }

  /** Recovered `updateAlways` (34360-34440). */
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
    this.appTime += dt;
    if (config.hasStars) this.stars.update(this.cameraWorld);
    if (config.hasSnow && graphicsSettings.get("snowEffects")) this.snow.update(camera, this.appTime, vehicle);
    this.materials.seaUniforms.camPos.value.copy(this.cameraWorld);
    if (config.animateWater) this.materials.seaUniforms.time.value += dt;
    if (this.hasLoaded) {
      // The roadside objects, bridges and signs only stream when the vehicle's
      // midline index has advanced.
      if (this.checkedMidlineIndex < this.road.vehicleIndex) {
        this.roadsideObjects.update();
        this.bridgeController.update();
        this.signController.update();
        this.materials.terrainUniforms.vehicleIndex.value = this.road.vehicleIndex;
        this.checkedMidlineIndex = this.road.vehicleIndex;
      }
      this.catsEyes.updateAlways();
      this.updateVehicleShadow(vehicle);
      this.snowSpray.update(dt);
    }
    // Recovered `this.useFog && this.hasInit && (...)` (34385): the fog and
    // the underwater lighting wait for `initialiseLoad` to install the fog.
    if (this.hasInit) this.updateFog(vehicle);
  }

  /** The frame's LOD pass, before the scene is drawn. */
  render(camPos: Vector3, _frameDt: number, vehicle: Vehicle): void {
    this.terrain.updateLod(camPos.x, camPos.z, vehicle.onRoad, 1);
  }

  /** Recovered `updateSky` (33885-33913): the lights, the sky plane and a new fog object. */
  private updateSky(): void {
    const { lights } = this.style;
    this.sunLight.intensity = lights.sun.intensity;
    this.sunLight.color.setHex(lights.sun.col);
    this.ambLight.intensity = lights.ambient.intensity;
    this.ambLight.color.setHex(lights.ambient.col);
    this.hemiLight.intensity = lights.ambient.intensity;
    this.hemiLight.color.setHex(lights.sun.col);
    // The original blends the ground colour and then sets it to black.
    this.hemiLight.groundColor.lerpColors(this.ambLight.color, this.sunLight.color, 0.25);
    this.hemiLight.groundColor.setHex(0);
    this.sky.position.z = -(this.config.viewDistance - 0.1);
    this.sky.updateMatrixWorld();
    const config = this.config;
    this.fog = new AtmosphereFog({
      colorA: config.fogColA,
      colorB: config.fogColB,
      colorC: config.fogColC,
      nearFactor: config.fogNearFactor,
      farFactor: config.fogFarFactor,
      hazeHeight: config.fogHazeHeight,
      hazeIntensity: config.fogHazeIntensity,
      viewDistance: config.viewDistance,
      exp2: config.fogExp2,
      underwater: config.underwaterCol,
      waterBody: config.waterBodyCol,
    });
    assignSceneFog(this.scene, this.fog);
  }

  /** Recovered `updateFog` (34452-34482) with the haze branch of `updateAlways`. */
  private updateFog(vehicle: Vehicle): void {
    const config = this.config;
    const wasUnderwater = this.fog.underwater;
    this.fog.update(this.cameraWorld.y);
    const { lights } = this.style;
    if (this.fog.underwater) {
      if (!wasUnderwater) {
        this.clouds.visible = false;
        this.stars.container.visible = false;
        this.snow.container.visible = false;
        vehicle.setHeadlightIntensity(500);
      }
      this.sunLight.intensity = lights.sun.intensity * (1 - this.fog.depthFactor);
    } else if (wasUnderwater) {
      this.clouds.visible = config.hasClouds && this.selection.detail > 0;
      this.stars.container.visible = config.hasStars;
      this.snow.container.visible = config.hasSnow && graphicsSettings.get("snowEffects");
      vehicle.setHeadlightIntensity(lights.headlights.intensity);
      this.sunLight.intensity = lights.sun.intensity;
    }
  }

  /** Recovered `updateVehicleShadow` (34441-34449): the tree shade on the vehicle. */
  private updateVehicleShadow(vehicle: Vehicle): void {
    const config = this.config;
    const m = this.surface.fineLookupAt(vehicle.position.x, vehicle.position.z, this.road.vehicleNode);
    let ms = 0;
    if (m.d < config.roadWidth + 10) {
      const md = Math.min(m.d * 1.1, config.roadWidth);
      const ml = ((md / config.roadWidth) * m.s) / 2 + 0.5;
      const node = m.n;
      // The original reads `m.n.next` unguarded.
      const next = node.next ?? node;
      const sl = node.shadowLeft * (1 - m.t) + next.shadowLeft * m.t;
      const sr = node.shadowRight * (1 - m.t) + next.shadowRight * m.t;
      ms = sl * ml + sr * (1 - ml);
    } else {
      ms = this.terrain.lookupTreeDensity(vehicle.position.x, vehicle.position.z);
    }
    const y = vehicle.position.y;
    if (y < 4) ms = y < 0 ? Math.min(1, y / -2) : Math.min(ms, y / 4);
    if (ms != this.curVehicleShadow) {
      this.curVehicleShadow = ms;
      // `E8` is the shared shadow factor the materials' `applySeason` writes.
      vehicle.setShadow(ms * this.materials.shadowFactor.value);
    }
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

  /** Recovered `updateAudio`: the wind loop fades in with speed, the ambiance out. */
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

  /** The style's headlights, and the cats-eyes that follow them. */
  private applyHeadlights(): void {
    const vehicle = this.vehicle;
    if (!vehicle) return;
    const { headlights } = this.style.lights;
    vehicle.setHeadlights(headlights.on);
    vehicle.setHeadlightIntensity(headlights.intensity);
    // `P.setHeadlightColour(c1.headlights.col)` (33877): an absent colour
    // takes the setter's own default.
    vehicle.setHeadlightColour(headlights.col);
    // `M4.setMany({ width: u1, lanes: 1, friction: D3 })`
    // (`SettingsManager.a31845d6.js:18812`): the road style store's "any"
    // listener (`DevMidlineGenerator.7013ef99.js:5687`) re-derives the lane
    // offset and the caution.
    const autodriver = vehicle.physics.autodriver;
    autodriver.roadWidth = this.config.roadWidth;
    autodriver.roadLanes = this.roadLanes;
    autodriver.roadFriction = this.config.roadFriction;
    autodriver.onDriveLaneChanged();
    this.catsEyes?.updateVisibility();
  }

  /** Recovered `loadGraphicsSettings`' vegetation half: the tree, grass and bush budgets. */
  private loadVegetation(): void {
    const config = this.config;
    if (config.treeHas3D) {
      const models = To.map((type) => type.map(url));
      if (config.treeTypeCount === 1) {
        this.trees.init([models[0]!], [this.materials.trees[0]], config.treeModelInstanceSize);
      } else {
        this.trees.init(models, this.materials.trees, config.treeModelInstanceSize);
      }
    } else {
      this.trees.reset();
    }
    this.grass.reset();
    this.grass.init(config.grassSpriteInstanceSize);
    this.grass.container.visible = config.grassSpriteDensity > 0;
    this.bushes.reset();
    this.bushes.init(config.bushInstanceSize);
    // `Uo` is 0.5: the bush layer is always shown.
    this.bushes.container.visible = true;
  }

  /** What the snow spray reads from the scene: the vehicle, the graphics settings and the live style. */
  private snowSprayContext(vehicle: Vehicle): SnowSprayContext {
    return {
      material: this.materials.snowSpray,
      vehicle: {
        controller: vehicle.physics,
        get speedLerp() {
          return vehicle.speedLerp;
        },
        com: vehicle.physics.com,
        addEventListener: (type, listener) => vehicle.addEventListener(type, listener),
        removeEventListener: (type, listener) => vehicle.removeEventListener(type, listener),
      },
      graphics: graphicsSettings,
      settings: {
        get liveConfig() {
          return liveStyle.settings;
        },
        addListener: (_key, listener) => onLiveConfigChanged(listener),
        removeListener: (_key, listener) => offLiveConfigChanged(listener),
      },
      snowColor: (live) => snowColour(live.time, live.weather),
    };
  }

  /** Recovered scene teardown (34185-34240): the container leaves the scene and everything it owns is released. */
  destroy(): void {
    this.destroyed = true;
    graphicsSettings.removeListener("snowEffects", this.onSnowEffectsChanged);
    this.heightmapLayerState.removeListener(this.onLayersChanged);
    this.loadQueue.clear();
    this.vehicle?.removeEventListener("modelChanged", this.onVehicleChangedBound);
    this.vehicle?.setShadow(0);
    this.trees.reset();
    this.grass.reset();
    this.bushes.reset();
    // `initialiseLoad` may not have run yet when the scene is torn down
    // during the midline load.
    this.terrain?.destroy();
    this.roadMesh?.dispose();
    this.wallController?.destroy();
    this.bridgeController?.destroy();
    this.signController?.destroy();
    this.catsEyes?.destroy();
    this.snowSpray?.destroy();
    this.stars.dispose();
    this.snow.dispose();
    this.roadsideObjects?.destroy();
    this.sky.removeFromParent();
    this.sky.geometry.dispose();
    this.clouds.geometry.dispose();
    this.sunLight.dispose();
    this.ambLight.dispose();
    this.hemiLight.dispose();
    for (const material of [
      this.materials.terrain,
      this.materials.road,
      this.materials.sky,
      this.materials.clouds,
      this.materials.sea,
      ...this.materials.trees,
      this.materials.imposters,
      this.materials.grass,
      this.materials.bushes,
      this.materials.barrier,
      this.materials.seaWall,
      this.materials.fence,
      this.materials.drystone,
      this.materials.drystoneOuter,
      ...Object.values(this.materials.markers),
      ...Object.values(this.materials.driftmasMarkers),
      this.materials.signs,
      this.materials.bridge,
      this.materials.bridgeShadow,
      this.materials.snowSpray,
    ]) {
      material.dispose();
    }
    this.audio.ambiance?.stop();
    this.audio.wind?.stop();
    this.container.removeFromParent();
    this.container.clear();
  }
}
