import { Group, MeshLambertMaterial, Vector3 } from "three";
import type { PerspectiveCamera, Scene, WebGLRenderer } from "three";
import { HILLS_AUDIO_WIND_SPEED, HILLS_AUDIO_WIND_VOL, hillsAudio, loadSeasonAssets, url } from "../assets/Assets";
import type { CommonAssets, SeasonAssets } from "../assets/Assets";
import type { AudioManager, LoopAudio } from "../audio/AudioManager";
import { audioSettings } from "../config/AudioSettings";
import { cameraState } from "../config/ControlSettings";
import { DEFAULT_ROAD_STYLE, ROAD_STYLES } from "../config/RoadStyles";
import type { RoadStyleDefinition } from "../config/RoadStyles";
import { debugLog } from "../config/DebugLog";
import { deriveGraphicsConstants, deriveRoadWidthConstants } from "../config/GraphicsSettings";
import type { GraphicsConstants, GraphicsSelection, RoadWidthConstants } from "../config/GraphicsSettings";
import { worldSettings } from "../config/WorldSettings";
import { Environment } from "../environment/Environment";
import { getEnvironmentPreset } from "../environment/Presets";
import type { EnvironmentPreset, TimeId, WeatherId } from "../environment/Presets";
import { SEASONS, SEASON_FRICTION } from "../environment/Seasons";
import type { SeasonId, SeasonPalette } from "../environment/Seasons";
import { styleSettings } from "../environment/StyleSettings";
import { BridgeController } from "../road/BridgeController";
import { CatsEyesController } from "../road/CatsEyesController";
import { RoadCorridor } from "../road/RoadCorridor";
import { createRoadMaterial } from "../road/RoadMaterial";
import type { RoadMaterialUniforms, RoadTextureSet } from "../road/RoadMaterial";
import { RoadMesh } from "../road/RoadMesh";
import { RoadPath } from "../road/RoadPath";
import { RoadTileIndex } from "../road/TileIndex";
import { SignController, createSignMaterial } from "../road/signs/SignController";
import { RoadsideObjectManager, vergeMarkerLibrary } from "../road/walls/RoadsideObjects";
import { WallController } from "../road/walls/WallController";
import { createWallConfig } from "../road/walls/WallConfig";
import { createWallMaterials } from "../road/walls/WallMaterials";
import type { WallMaterials } from "../road/walls/WallMaterials";
import { WALL_MAX_BACKTRACK, WALL_MAX_LENGTH } from "../road/walls/WallTypes";
import type { WallContext } from "../road/walls/WallTypes";
import { HeightField } from "../terrain/HeightField";
import { HeightmapLayerState } from "../terrain/HeightmapLayerState";
import { SeaMaterial } from "../terrain/SeaMaterial";
import { createTerrainMaterial } from "../terrain/TerrainMaterial";
import type { TerrainMaterialUniforms } from "../terrain/TerrainMaterial";
import { TREE_TYPE_COUNT, TreeDistribution } from "../terrain/TreeDistribution";
import { TerrainSurface, applyGroundFriction } from "../terrain/TerrainSurface";
import { LoadQueue } from "../terrain/tiles/LoadQueue";
import type { DevContext } from "../terrain/tiles/DevTile";
import { DevTileTerrain } from "../terrain/tiles/DevTileTerrain";
import { FieldManager, resetFieldWorld } from "../terrain/fields/FieldManager";
import type { FieldContext } from "../terrain/fields/FieldManager";
import { createFieldWallMaterials, wallShadowFactor } from "../terrain/fields/FieldWallMaterial";
import type { FieldWallMaterials } from "../terrain/fields/FieldWallMaterial";
import { createBushMaterial } from "../terrain/vegetation/BushMaterial";
import type { BushMaterialHandles } from "../terrain/vegetation/BushMaterial";
import { createGrassMaterial } from "../terrain/vegetation/GrassMaterial";
import type { GrassMaterialHandles } from "../terrain/vegetation/GrassMaterial";
import { TreeImposterManager, TreeImposterMesh } from "../terrain/vegetation/ImposterManager";
import { BushManager, GrassManager } from "../terrain/vegetation/SpriteManager";
import { TreeManager } from "../terrain/vegetation/TreeManager";
import { createTreeImposterMaterial } from "../terrain/vegetation/TreeImposterMaterial";
import type { TreeImposterMaterialHandles } from "../terrain/vegetation/TreeImposterMaterial";
import { createTreeMaterial } from "../terrain/vegetation/TreeMaterial";
import type { TreeMaterialHandles } from "../terrain/vegetation/TreeMaterial";
import type { Vehicle } from "../vehicle/Vehicle";

/**
 * One generated world — the reconstruction's scene manager.
 *
 * The original's `SettingsManager` builds a scene (`new Scene(renderer,
 * renderScene)`) for the share code's scene / road style / seed / start node,
 * adds its container to the render scene, and throws the whole thing away when
 * GENERATE asks for a different world (`setScene`, `nodes/3.da2ad8c8.js:
 * 6626-6675`). Everything a world owns lives here: the heightmap layers, the
 * road, the tile index, the terrain, the walls and fields, the vegetation, the
 * sky and the blocking jobs that load them. The vehicle, the camera, the HUD
 * and the input outlive a world; `attachVehicle` points them at a new one.
 *
 * A style change does not rebuild anything. `applyStyle()` is the recovered
 * `onSceneSettingsChanged` / `updateSky` / `hf()` path: it re-lights the scene,
 * installs a new fog object, rewrites the palette uniforms and swaps the
 * season's maps in place once they have loaded.
 */

export interface WorldOptions {
  scene: Scene;
  renderer: WebGLRenderer;
  loadQueue: LoadQueue;
  /** The selected view-distance / detail levels (`resolveGraphicsSelection`). */
  selection: GraphicsSelection;
  common: CommonAssets | null;
  seasonAssets: SeasonAssets | null;
  /** The shared audio layer (`re` in the original's scene manager). */
  audio: AudioManager;
  /**
   * The road width from the Gameplay `roadWidth` setting (`Rp`,
   * `DevMidlineGenerator.7013ef99.js:21866-21886`); omitted or null is AUTO,
   * the road style's own width.
   */
  roadWidth?: number | null;
  /**
   * The game's `onMidlineReady` (`nodes/3.da2ad8c8.js:6676-6680`), queued as
   * a blocking job right after the midline job (`OnMidlineReady`).
   */
  onMidlineReady?: () => boolean;
  /**
   * The game's `onSceneReady` (`nodes/3.da2ad8c8.js:6836-6850`), queued as
   * the scene's blocking job right after `Scene.initialiseLoad`.
   */
  onSceneReady?: () => boolean;
}

export class World {
  /** Every generated object is added here; the application adds it to the scene. */
  readonly container = new Group();
  style: RoadStyleDefinition;
  /** The live style (`styleSettings`); a change rewrites it in place. */
  season: SeasonId;
  conditions: { time: TimeId; weather: WeatherId };
  palette: SeasonPalette;
  preset: EnvironmentPreset;
  /** The selected view-distance / detail levels. */
  readonly selection: GraphicsSelection;
  /** Recovered `Mp`/`cf`/`df` constants for the selected presets. */
  readonly graphics: GraphicsConstants;
  /** Recovered `Rp` constants for the style's road width. */
  readonly roadWidth: RoadWidthConstants;
  /** Recovered `tt`: the shared head-side heightmap layer state. */
  readonly heightmapLayerState: HeightmapLayerState;
  readonly heightField: HeightField;
  /** Recovered `P0`: the tree density map, shared by terrain, road and fields. */
  readonly treeDistribution: TreeDistribution;
  readonly road: RoadPath;
  /** Recovered `U1`: the per-tile midline index (created by `initialiseLoad`). */
  tileIndex!: RoadTileIndex;
  /** Recovered `_p`: the road corridor blend. */
  readonly corridor: RoadCorridor;
  readonly surface: TerrainSurface;
  /** Recovered `Y`: the road surface material. */
  readonly roadMaterial: MeshLambertMaterial;
  /** Recovered `Qr`: the pooled road surface segments (created by `initRoad`). */
  roadMesh!: RoadMesh;
  /** Recovered `Y7`: the bridge controller (created by `initialiseLoad`). */
  bridgeController!: BridgeController;
  /** Recovered `a5`: the ground material shared by every tile and chunk. */
  readonly terrainMaterial: MeshLambertMaterial;
  /** Recovered `q5`: the sea material shared by every tile. */
  readonly seaMaterial: SeaMaterial;
  /** Recovered `U1`-fed `Zr`: the streamed terrain (created by `initTerrain`). */
  terrain!: DevTileTerrain;
  /** Recovered `s2` — the near (3D) tree manager. */
  readonly trees: TreeManager;
  /** Recovered `st` — the grass sprite manager. */
  readonly grass: GrassManager;
  /** Recovered `at` — the bush sprite manager. */
  readonly bushes: BushManager;
  readonly environment: Environment;
  /** Recovered `W8`: the cats-eyes controller (created by `initialiseLoad`). */
  catsEyes!: CatsEyesController;
  /** Recovered `N7`; created by `initialiseLoad`; absent when the asset bundle failed to load. */
  signController!: SignController | null;
  /** Recovered `E9`: the wall controller (created by `initWalls`). */
  private wallController!: WallController;
  /** Recovered `Z0`: the roadside object manager (created by `initWalls`). */
  roadsideObjects!: RoadsideObjectManager;
  private readonly scene: Scene;
  private readonly renderer: WebGLRenderer;
  private readonly loadQueue: LoadQueue;
  private readonly common: CommonAssets | null;
  private readonly audioManager: AudioManager;
  /** The maps of the season currently shown; a live style change swaps them. */
  seasonAssets: SeasonAssets | null;
  /** Recovered `this.audio = { ambiance: null, weather: null, wind: null }` (the unused `weather` slot omitted). */
  private readonly audio: { ambiance: LoopAudio | null; wind: LoopAudio | null } = { ambiance: null, wind: null };
  /** Recovered `audioIndex`: a loop that finishes loading after a newer style change is stopped. */
  private audioIndex = 0;
  private audioLerp = 0;
  private vehicle: Vehicle | null = null;
  private destroyed = false;

  private readonly terrainUniforms: TerrainMaterialUniforms | null;
  private readonly roadUniforms: RoadMaterialUniforms | null;
  private readonly grassHandles: GrassMaterialHandles | null;
  private readonly bushHandles: BushMaterialHandles | null;
  private readonly treeHandles: TreeMaterialHandles[];
  private readonly imposterHandles: TreeImposterMaterialHandles | null;
  /** The material every imposter mesh shares (`imposterHandles.material`, or the hidden fallback). */
  private readonly imposterMaterial: MeshLambertMaterial;
  private wallMaterials!: WallMaterials;
  private readonly fieldWallMaterials: FieldWallMaterials;
  private readonly signMaterial: MeshLambertMaterial | null;
  /** Recovered `b1.userData.vehiclePos` — shared by the grass and bush materials. */
  private readonly vegetationVehiclePos = { value: new Vector3() };
  /**
   * Recovered `b1.userData.flatten` — shared by the grass and bush materials.
   * It follows the recovered interior-camera flag (`C_2.isInterior`,
   * `SettingsManager.a31845d6.js:16008-16009`).
   */
  private readonly vegetationFlatten = { value: false };
  /** Camera-position uniforms three r155 does not feed by itself. */
  private readonly vegetationCameraUniforms: { value: { x: number; y: number; z: number } }[] = [];
  private readonly vegetationMaterials: MeshLambertMaterial[] = [];
  /** Recovered `checkedMidlineIndex`: the index the roadside streams last ran for. */
  private checkedMidlineIndex = -5;
  /** Recovered `initTime`: when the scene was built, for the load-complete log. */
  private readonly initTime = Date.now();
  /** Recovered `this.update`: the load update until the job queue has been empty once. */
  private live = false;
  /** Recovered `hasLoaded`: the `SceneHasLoaded` job has run. */
  private hasLoaded = false;
  /** Recovered `hasInit`: `initialiseLoad` has run. */
  private hasInit = false;
  /** Recovered `b5`: `detail.trees.has3D` with the tree assets present. */
  private readonly trees3D: boolean;
  /** The camera the environment follows (the original's global `Y`). */
  private camera: PerspectiveCamera | null = null;
  /** Recovered `Y.visibilityFactor`: the tile LOD radius shrinks in deep tree shadow. */
  private visibilityFactor = 1;
  /** The sea colours and defines last written, so an unchanged style does not recompile. */
  private seaKey = "";

  constructor(options: WorldOptions) {
    const { scene, renderer, loadQueue, selection, common, seasonAssets, audio } = options;
    this.scene = scene;
    this.renderer = renderer;
    this.loadQueue = loadQueue;
    this.selection = selection;
    this.common = common;
    this.audioManager = audio;
    this.seasonAssets = seasonAssets;
    this.container.name = "world";
    // Recovered scene `initLoad()` (`SettingsManager.a31845d6.js:15886-15894`):
    // a new scene starts with the queue's background lane undistributed, so
    // the jobs left after the blocking lanes still run on the plain budget.
    loadQueue.distribute = false;

    // The share code (the World store) drives the whole world, not just the
    // centreline: heightmap tiles are seeded per layer from the same string.
    const baseStyle =
      ROAD_STYLES.find((style) => style.sourceIndex === worldSettings.get("roadStyle")) ??
      DEFAULT_ROAD_STYLE;
    const seed = worldSettings.get("seed");
    this.style = {
      ...baseStyle,
      // Recovered `pa = e.midline` (`DevMidlineGenerator.7013ef99.js:21865`):
      // the generator is built from the style's midline config as it is. The
      // world seed does not go into it — `r = { seed: w0.seed, ...ds }` seeds
      // the heightmap and `initialise(w0.seed, …)` the generator's own stream.
      road: { ...baseStyle.road },
      heightmap: { ...baseStyle.heightmap, seed },
    };
    this.season = styleSettings.get("season");
    this.conditions = { time: styleSettings.get("time"), weather: styleSettings.get("weather") };
    this.palette = SEASONS[this.season];
    this.preset = getEnvironmentPreset(this.season, this.conditions.time, this.conditions.weather);
    const palette = this.palette;
    const environmentPreset = this.preset;
    this.graphics = deriveGraphicsConstants(selection);

    // Recovered `tt`: the shared head-side heightmap layer state. The scene
    // heightmap (and the tree density map, below) follow it; the midline
    // generator steers through its own heightmap with the tail-side layers.
    this.heightmapLayerState = new HeightmapLayerState([0, 0]);
    // Recovered `{ seed, ...HEIGHTMAP, maxCached }` (`SettingsManager:15637`):
    // the cached-tile count is the view-distance preset's `Dn`.
    this.heightField = new HeightField({
      ...this.style.heightmap,
      maxCached: this.graphics.heightmapMaxCached,
    });
    this.heightmapLayerState.addListener((layers) => this.heightField.setLayers(layers));
    this.treeDistribution = new TreeDistribution(
      // Recovered `P0.init(w0.seed, { ...TREEMAP, maxCached })` (15644): the
      // world seed and the style's own tree density map.
      seed,
      selection.detail,
      this.heightmapLayerState,
      { ...this.style.treemap, maxCached: this.graphics.heightmapMaxCached },
    );
    this.roadWidth = deriveRoadWidthConstants(options.roadWidth ?? this.style.road.halfWidth ?? 3.2);
    // The share code's start node (`Od`: `floor(km * 100 / unit)`, 10 m nodes)
    // parks the vehicle that far along the generated road.
    const startNode = worldSettings.get("startNode");
    this.road = new RoadPath(
      this.heightField,
      this.heightmapLayerState,
      {
        ...this.style.road,
        fineHorizon: this.graphics.midlineFineHorizon,
        startNode,
      },
      // Recovered `Mr.extendFine`: node shadows come from the tree density map,
      // and the fine chain is already extended while the road is loaded.
      (x, z) => this.treeDistribution.shadowDensityAt(x, z),
    );
    this.corridor = new RoadCorridor(this.roadWidth.roadWidth);
    this.surface = new TerrainSurface(this.heightField, this.road, this.corridor, !this.graphics.waterWaves);
    // Recovered `v.tail.i`: the default deadline of a job added without one.
    loadQueue.midlineTail = () => this.road.tail.i;
    // Recovered `initialise` job list (`SettingsManager.a31845d6.js:15649-15673`):
    // the midline loads in the urgent lane; the callbacks and `initialiseLoad`
    // follow as blocking jobs.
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
        debugLog.add("HILLS: Scene ready in " + (Date.now() - this.initTime));
        return true;
      },
      1,
      "AfterSceneReady",
      "Scene",
      true,
    );
    // Recovered `Cp`: the style's friction table replaces the ground defaults.
    applyGroundFriction(SEASON_FRICTION[this.season]);
    // Recovered `hf()`: `Mt` (the shared shadow factor) is the season's
    // `effects.shadowFactor`, and `cH = aL < 2.25` picks the single-track
    // road texture set.
    wallShadowFactor.value = palette.shadowFactor;
    const roadAssets = seasonAssets?.road ?? null;
    const single = this.roadWidth.narrow;
    const roadTextures: RoadTextureSet | null = roadAssets
      ? {
          base: single ? roadAssets.singleBase : roadAssets.base,
          // `hf()`: `hasPaint = !!e.paintDashed` for the chosen set `e`, and
          // `maps.roadSingle` carries no paint maps at all (only `base`,
          // `overlay` and `stretch`), so a single-track road is unpainted.
          dashed: single ? null : roadAssets.paintDashed,
          solid: single ? null : roadAssets.paintSolid,
          solidLeft: single ? null : roadAssets.paintSolidLeft,
          solidRight: single ? null : roadAssets.paintSolidRight,
          mergeLeft: single ? null : roadAssets.paintMergeLeft,
          mergeRight: single ? null : roadAssets.paintMergeRight,
          overlay: single ? roadAssets.singleOverlay : roadAssets.overlay,
          stretch: single ? roadAssets.singleStretch : 1,
        }
      : null;
    this.roadMaterial = roadTextures
      ? createRoadMaterial({
          textures: roadTextures,
          hasPaint: !!roadTextures.dashed,
          radiance: environmentPreset.radiance,
          fresnelIntensity: environmentPreset.fresnelFactor,
          shadowFactor: wallShadowFactor,
        })
      : new MeshLambertMaterial({ color: 0x55555a });
    // `createRoadMaterial` keeps its uniform objects in `userData`; the
    // fallback material has none.
    const roadUserData = this.roadMaterial.userData as Partial<RoadMaterialUniforms>;
    this.roadUniforms = roadUserData.roadCameraPos ? (roadUserData as RoadMaterialUniforms) : null;
    // Recovered `this.signController = new N7`'s material; the controller and
    // its blocking load job are created by `initialiseLoad`.
    this.signMaterial = common ? createSignMaterial(common.signs) : null;

    this.terrainMaterial = seasonAssets && common
      ? createTerrainMaterial({
          palette,
          textures: {
            grass: seasonAssets.ground,
            sand: seasonAssets.groundSand,
            rock: seasonAssets.groundRock,
            rockBump: seasonAssets.groundRockBump,
            gravel: seasonAssets.groundGravel,
            forest: seasonAssets.groundForest,
            heather: seasonAssets.groundHeather,
            detailNear: common.groundDetailNear,
            detailFar: seasonAssets.groundDetailFar,
            variation: common.groundVariation,
            noise: common.groundNoise,
          },
          radiance: environmentPreset.radiance,
          fresnelFactor: environmentPreset.fresnelFactor,
          // Recovered `vh(c)`: `$.userData.sinkDist.value = c.lod0Horizon`
          // (`SettingsManager.a31845d6.js:16776`; the Driftmas chunk does
          // the same at `DriftmasMidlineGenerator.13fc1bad.js:4934`).
          sinkDist: this.graphics.lod0Horizon,
        })
      : new MeshLambertMaterial({ color: 0x7a8b5a });
    this.terrainUniforms =
      (this.terrainMaterial.userData.terrainUniforms as TerrainMaterialUniforms | undefined) ?? null;
    this.seaMaterial = new SeaMaterial({
      waves: common?.seaWaves ?? null,
      base: environmentPreset.waterBase,
      body: environmentPreset.waterBody,
      highlight: environmentPreset.waterHighlight,
      depth: this.graphics.waterDepth,
      wavesEnabled: this.graphics.waterWaves,
    });
    // Recovered `initTerrain` (`SettingsManager.a31845d6.js:15750-15779`) and
    // the field manager's module state (`n9.reset(ss)`, `X0`).
    // The field tile size follows the view-distance preset
    // (`bQ = e.fieldMapScale`, `DevMidlineGenerator.7013ef99.js:21850`;
    // `n9.reset(bQ)`, `SettingsManager.a31845d6.js:15490`), so the layout grid
    // scales with the preset rather than staying at its 1000 m default.
    resetFieldWorld(this.graphics.tileSize, this.graphics.fieldMapScale);
    this.fieldWallMaterials = createFieldWallMaterials(seasonAssets?.wallDrystone ?? null);

    // Recovered `bI()` / `hf()` (`DevMidlineGenerator.7013ef99.js:22684-22825`
    // and 23465-23496) and the scene wiring (`SettingsManager.a31845d6.js:
    // 15431-15433`): the vegetation materials, the uniforms they share and the
    // three managers, added to the world container in near-tree, grass, bush
    // order. Without the asset bundle nothing is drawn: the materials are
    // invisible and near trees are switched off.
    const radiance = environmentPreset.radiance;
    // Recovered `oe.radiance`: half the ground radiance, 0 when there is none.
    const treeRadiance = radiance ? radiance / 2 : 0;
    // Recovered `oe.discolourationFactor` / `oe.hasSnow`.
    const treeDiscolouration = palette.treeDiscolouration ? palette.treeDiscolouration : 1;
    const hiddenMaterial = new MeshLambertMaterial({ visible: false });
    this.grassHandles = seasonAssets && common
      ? createGrassMaterial(seasonAssets.grassSprite, {
          detail: {
            noise: common.groundNoise,
            variation: common.groundVariation,
            detailFar: seasonAssets.groundDetailFar,
          },
          palette,
          radiance,
          shadowFactor: wallShadowFactor,
          fresnelFactor: environmentPreset.fresnelFactor,
          sproutNear: this.graphics.grassSproutNear,
          sproutFar: this.graphics.grassSproutFar,
          vehiclePos: this.vegetationVehiclePos,
          flatten: this.vegetationFlatten,
        })
      : null;
    this.bushHandles = seasonAssets && common
      ? createBushMaterial(
          seasonAssets.bushSprite,
          common.noiseFiner,
          radiance,
          wallShadowFactor,
          this.vegetationVehiclePos,
          this.vegetationFlatten,
          this.graphics.bushSproutNear,
          this.graphics.bushSproutFar,
          palette.bushAlphaTest,
        )
      : null;
    const treeAssets = seasonAssets?.trees ?? null;
    // Recovered `bN = [xr(), xr(true)]`: one material per tree type.
    this.treeHandles = treeAssets
      ? ([0, 1] as const).map((variant) =>
          createTreeMaterial(
            variant,
            {
              map: treeAssets.variants[variant].map,
              detail: treeAssets.variants[variant].detail,
              noise: treeAssets.noise,
            },
            {
              radiance: treeRadiance,
              shadowFactor: wallShadowFactor,
              discolourationFactor: treeDiscolouration,
              hasSnow: palette.hasSnow,
              dissolveNear: this.graphics.treeDissolveNear,
              dissolveFar: this.graphics.treeDissolveFar,
              dissolveInterval: this.graphics.treeDissolveInterval,
            },
          ),
        )
      : [];
    const treeMaterials = this.treeHandles.map((handles) => handles.material);
    this.imposterHandles = treeAssets
      ? createTreeImposterMaterial(
          {
            map: treeAssets.imposters.map,
            mapB: treeAssets.imposters.mapB,
            normal: treeAssets.imposters.normal,
            normalB: treeAssets.imposters.normalB,
            noise: treeAssets.noise,
          },
          {
            radiance: treeRadiance,
            shadowFactor: wallShadowFactor,
            discolourationFactor: treeDiscolouration,
            hasSnow: palette.hasSnow,
            dissolveNear: this.graphics.imposterDissolveNear,
            dissolveFar: this.graphics.imposterDissolveFar,
            dissolveInterval: this.graphics.imposterDissolveInterval,
            alphaTest: palette.imposterAlphaTest,
          },
        )
      : null;
    const grassMaterial = this.grassHandles?.material ?? hiddenMaterial;
    const bushMaterial = this.bushHandles?.material ?? hiddenMaterial;
    const imposterMaterial = this.imposterHandles?.material ?? hiddenMaterial;
    this.vegetationMaterials.push(grassMaterial, bushMaterial, imposterMaterial, ...treeMaterials);
    if (this.grassHandles) this.vegetationCameraUniforms.push(this.grassHandles.cameraPos);
    if (this.bushHandles) this.vegetationCameraUniforms.push(this.bushHandles.cameraPos);
    if (this.imposterHandles) this.vegetationCameraUniforms.push(this.imposterHandles.cameraPos);
    this.trees = new TreeManager();
    this.grass = new GrassManager(this.road, grassMaterial, 3, "grass");
    this.bushes = new BushManager(this.road, bushMaterial, 3, "bush");
    this.container.add(this.trees.container, this.grass.container, this.bushes.container);
    // Recovered `loadGraphicsSettings` (`SettingsManager.a31845d6.js:15468-
    // 15490`): `b5` = `detail.trees.has3D`, `az` = `detail.trees.typeCount`,
    // `bO` = `treeInstanceSize`, `b0` = the grass sprite budget and `b3` = its
    // fifth for the bushes.
    const trees3D = (this.trees3D = this.graphics.trees3D && treeAssets !== null);
    if (trees3D) {
      if (this.graphics.treeTypeCount === 1) {
        this.trees.init([treeAssets.models[0]], [treeMaterials[0]!], this.graphics.treeInstanceSize);
      } else {
        this.trees.init(treeAssets.models, treeMaterials, this.graphics.treeInstanceSize);
      }
    } else {
      this.trees.reset();
    }
    this.grass.reset();
    this.grass.init(this.graphics.grassInstances);
    this.grass.container.visible = this.graphics.grassDensity > 0;
    this.bushes.reset();
    this.bushes.init(this.graphics.grassInstancesReserve);
    this.bushes.container.visible = true;
    // The imposter material is needed again by `initTerrain`'s imposter manager.
    this.imposterMaterial = imposterMaterial;

    this.environment = new Environment(scene, environmentPreset, {
      detail: selection.detail,
      viewDistance: this.graphics.fogDistance,
      cloudAltitude: this.graphics.cloudAltitude,
      cloudRange: this.graphics.cloudRange,
      cloudSegments: this.graphics.cloudSegmentSize,
      exp2Fog: this.graphics.highDetailFog,
      cloudMap: common?.clouds ?? null,
      snowNoise: common?.noiseFiner ?? null,
    });
    this.renderer.toneMappingExposure = this.environment.exposure;
    // The style's sign emissive (`bo.emissiveIntensity`) and every other
    // palette-driven value `hf()` sets after the materials exist.
    this.applyPalette();
    // Recovered constructor call to `onSceneSettingsChanged`
    // (`SettingsManager.a31845d6.js:15615`): the first style's audio loops
    // are requested (queued until the audio manager initialises).
    this.applyAudio();
  }

  /**
   * Recovered `Ed`/`Dd.initialiseLoad()` (the Hills `Dd` at
   * `SettingsManager.a31845d6.js:15675-15728`), a blocking job: the tile
   * index, the terrain, the walls, the bridges, the cats-eyes, the roadside
   * objects and signs, the road surface and the `SceneHasLoaded` job.
   */
  private initialiseLoad(): boolean {
    const loadQueue = this.loadQueue;
    this.tileIndex = new RoadTileIndex(this.road, this.graphics.tileSize, loadQueue);
    this.tileIndex.initialise(this.graphics.midlineIndexMargin);
    this.initTerrain();
    this.initWalls();
    this.bridgeController = new BridgeController(this.road, loadQueue, {
      lookahead: this.graphics.bridgeLookahead,
      genArches: this.graphics.bridgeArches,
      segments: this.graphics.bridgeSegments,
      halfWidth: this.roadWidth.roadWidth,
      texture: this.common?.bridge ?? null,
    });
    this.container.add(this.bridgeController.container);

    const vehicle = this.vehicle;
    if (!vehicle) throw new Error("World.initialiseLoad requires an attached vehicle");
    this.catsEyes = new CatsEyesController(this.road, vehicle);
    this.container.add(this.catsEyes.container);
    loadQueue.addJob(() => this.catsEyes.initialise(this.roadWidth.roadWidth * 2), 0, "catsEyes", "Cats eyes", true);
    this.catsEyes.setEnabled(!this.roadWidth.narrow);

    this.roadsideObjects.initialise(vergeMarkerLibrary(url("road/vergemarker.obj")));
    this.container.add(this.roadsideObjects.container);
    const signMaterial = this.signMaterial;
    this.signController = signMaterial
      ? new SignController({
          road: this.road,
          objects: this.roadsideObjects,
          roadWidth: this.roadWidth.roadWidth,
          roadStyle: this.style.sourceIndex,
          material: signMaterial,
          lookahead: this.graphics.signLookahead,
          retireHorizon: this.graphics.signRetireHorizon,
        })
      : null;
    loadQueue.addJob(
      () => (this.signController ? this.signController.initialise() : true),
      0,
      "signController",
      "Signs",
      true,
    );

    this.initRoad();
    loadQueue.addJob(() => ((this.hasLoaded = true), true), 1, "SceneHasLoaded", "Scene", true);
    if (this.terrainUniforms) this.terrainUniforms.vehicleIndex.value = this.road.vehicleIndex;
    this.hasInit = true;
    return true;
  }

  /** Recovered `Dd.initTerrain()`: the streamed terrain and its blocking job. */
  private initTerrain(): void {
    const selection = this.selection;
    const fieldContext: FieldContext = {
      tileSize: this.graphics.tileSize,
      roadWidth: this.roadWidth.roadWidth,
      detail: selection.detail,
      treeTypeCount: TREE_TYPE_COUNT,
      enabled: true,
      coloursEnabled: true,
      treeDistribution: this.treeDistribution,
      tileIndex: this.tileIndex,
      loadQueue: this.loadQueue,
      terrain: {
        getXZ: (x, z) => this.terrain.getXZ(x, z),
        getRoadsideHeight: (x, z, node, fine) => this.surface.roadsideHeight(x, z, node, fine),
      },
      road: this.road,
      materials: this.fieldWallMaterials,
    };
    const dev: DevContext = {
      treeDistribution: this.treeDistribution,
      detail: selection.detail,
      seaMaterial: this.seaMaterial,
      createImposterManager: () =>
        new TreeImposterManager(
          () => new TreeImposterMesh(this.graphics.imposterInstanceSize, this.imposterMaterial),
          "tree",
        ),
      createFieldManager: (setFieldColour, imposters, fieldCol) =>
        new FieldManager(fieldContext, setFieldColour, imposters, fieldCol),
      trees: this.trees,
      grass: this.grass,
      bushes: this.bushes,
      trees3D: this.trees3D,
      grassMargin: this.graphics.grassMargin,
      grassDensity: this.graphics.grassDensity,
      lowestDetail: this.graphics.lowestDetail,
    };
    this.terrain = new DevTileTerrain({
      tileSize: this.graphics.tileSize,
      cellSize: 20,
      cellRes: this.graphics.cellRes,
      seaRes: this.graphics.seaRes,
      lod1Horizon: this.graphics.lod1Horizon,
      levels: 2,
      heightmap: this.heightField,
      material: this.terrainMaterial,
      roadWidth: this.roadWidth.roadWidth,
      getRoadBlendedHeight: (h, m, x, z) => this.corridor.blend(h, m, x, z),
      loadQueue: this.loadQueue,
      path: this.road,
      tileIndex: this.tileIndex,
      dev,
    });
    this.container.add(this.terrain.container);
    this.surface.attachTerrain(this.terrain);
    this.loadQueue.addJob(this.terrain.init.bind(this.terrain), 1, "TileTerrain", "Environment", true);
  }

  /** Recovered `Dd.initWalls()`: the roadside objects and the wall controller with its blocking job. */
  private initWalls(): void {
    this.roadsideObjects = new RoadsideObjectManager(this.road);
    // Recovered `initWalls` (`SettingsManager.a31845d6.js:15781-15808`): the
    // three horizons are derived from the LOD 0 view distance.
    const wallContext: WallContext = {
      road: this.road,
      loadQueue: this.loadQueue,
      detail: this.selection.detail,
      roadWidth: this.roadWidth,
      terrain: {
        getRoadsideHeight: (x, z, node, fine) => this.surface.roadsideHeight(x, z, node, fine),
      },
      // The roadside drystone wall shares the field walls' LOD 1 material;
      // every other wall type has its own map (`hf`, `DevMidlineGenerator`
      // lines 22278-22284).
      materials: createWallMaterials(
        {
          barrier: this.seasonAssets?.wallBarrier ?? null,
          barrierNorm: this.common?.wallBarrierNorm ?? null,
          seaWall: this.seasonAssets?.wallSeaWall ?? null,
          fence: this.seasonAssets?.wallFence ?? null,
          fenceNorm: this.common?.wallFenceNorm ?? null,
        },
        this.fieldWallMaterials.lod1,
      ),
      objects: this.roadsideObjects,
    };
    this.wallMaterials = wallContext.materials;
    const wallHorizon = this.graphics.lod0Horizon;
    this.wallController = new WallController(
      wallContext,
      createWallConfig(),
      wallHorizon + WALL_MAX_LENGTH + WALL_MAX_BACKTRACK + 2,
      wallHorizon,
      wallHorizon * 0.25,
    );
    this.container.add(this.wallController.container);
    this.loadQueue.addJob(() => this.wallController.initialise(), 0, "wallController", "Walls", true);
  }

  /**
   * Recovered `Dd.initRoad()`: the pooled road surface segments, a blocking
   * `SimpleRoad.init` job and `SimpleRoad.load` on the background lane.
   */
  private initRoad(): void {
    this.roadMesh = new RoadMesh(this.road, this.roadMaterial, this.graphics.roadNodes);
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

  /**
   * The scene is attached to the game's vehicle: the autodriver reads the
   * scene's road width and friction and the vehicle is rebound to the new
   * surface and road. The midline is still generating at this point
   * (`Midline.load` is an urgent job); `initialiseLoad` creates the
   * vehicle-bound controllers and the `OnSceneReady` job puts the car on the
   * start node once the road exists, as the original's `vehicleManager.init()`
   * does.
   */
  attachVehicle(vehicle: Vehicle): void {
    this.vehicle = vehicle;
    // Recovered `ze` (road style) as the autodriver reads it: the road's half
    // width, its lane count (`D6 ? 1 : 2`) and the style's road friction.
    // (`Le.roadStyle` is the World store's, which the autodriver reads itself.)
    const autodriver = vehicle.physics.autodriver;
    autodriver.roadWidth = this.roadWidth.roadWidth;
    autodriver.roadLanes = this.roadWidth.narrow ? 1 : 2;
    autodriver.roadFriction = SEASON_FRICTION[this.season].road;
    // `ze.addListener("any", this.onDriveLaneChangedBound, !0)`
    // (`DevMidlineGenerator.7013ef99.js:5687`): setting the width, the lane
    // count or the friction re-derives the lane offset and the caution.
    autodriver.onDriveLaneChanged();
    vehicle.rebind(this.surface, this.road);
    // Recovered `hf()` (`SettingsManager.a31845d6.js:15543-15545`): the style
    // switches the headlights on and sets their intensity.
    this.applyHeadlights();
  }

  /** Lanes the road is driven as: one on a narrow road, two otherwise (`D6 ? 1 : 2`). */
  get roadLanes(): number {
    return this.roadWidth.narrow ? 1 : 2;
  }

  /** The camera the sky, clouds, snowfall and fog follow (the original's global `Y`). */
  attachCamera(camera: PerspectiveCamera): void {
    this.camera = camera;
    this.environment.attachCamera(camera);
  }

  /** Recovered `lookupTreeDensity`, for the vehicle shadow. */
  lookupTreeDensity(x: number, z: number): number {
    return this.terrain.lookupTreeDensity(x, z);
  }

  /**
   * Recovered `onSceneSettingsChanged` → `updateSky()` + `hf()`: a live style
   * change. Nothing is rebuilt; the palette and the preset are applied at once
   * and another season's maps are swapped in when they have loaded.
   */
  applyStyle(): void {
    if (this.destroyed) return;
    const season = styleSettings.get("season");
    this.season = season;
    this.conditions = { time: styleSettings.get("time"), weather: styleSettings.get("weather") };
    this.palette = SEASONS[season];
    this.preset = getEnvironmentPreset(season, this.conditions.time, this.conditions.weather);
    // Recovered `onSceneSettingsChanged`'s audio half runs before the sky
    // update (`SettingsManager.a31845d6.js:15504-15535`).
    this.applyAudio();
    this.environment.applyPreset(this.preset);
    this.renderer.toneMappingExposure = this.environment.exposure;
    this.applyPalette();
    if (this.seasonAssets?.season !== season) void this.loadSeason(season);
  }

  /**
   * Recovered `Dd.onSceneSettingsChanged`'s audio half
   * (`SettingsManager.a31845d6.js:15504-15535`): request every loop of the
   * current style whose sample differs from the one already held.
   */
  private applyAudio(): void {
    const audio = hillsAudio(this.season, this.conditions.time, this.conditions.weather);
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

  /**
   * Recovered `Dd.updateAudio` (`SettingsManager.a31845d6.js:16127-16138`):
   * the wind loop fades in with speed, the ambiance out; both are scaled by
   * the interior-camera attenuation 0.33.
   */
  private updateAudio(vehicle: Vehicle): void {
    const wind = Number(audioSettings.get("wind"));
    let t = Math.min(1, vehicle.speed / HILLS_AUDIO_WIND_SPEED);
    t *= t;
    t *= wind;
    const interiorVol = cameraState.get("isInterior") ? 0.33 : 1;
    this.audioLerp = 0.9 * this.audioLerp + 0.1 * t;
    this.audio.ambiance?.setVolume((1 - this.audioLerp) * interiorVol * Number(audioSettings.get("ambient")));
    this.audio.wind?.setVolume(this.audioLerp * HILLS_AUDIO_WIND_VOL * interiorVol * wind);
  }

  /** The style's headlights: on/off, intensity, and the cats-eyes that follow them. */
  private applyHeadlights(): void {
    const vehicle = this.vehicle;
    if (!vehicle) return;
    vehicle.setHeadlights(this.preset.headlightsOn);
    vehicle.setHeadlightIntensity(this.preset.headlightIntensity);
    // Recovered `onHeadlights`: the cats-eyes listen to the headlight state.
    this.catsEyes?.updateVisibility();
  }

  /**
   * Every value `hf()` writes from the season's palette and the preset's
   * lights, plus the friction table (`Cp`) and the road friction the
   * autodriver reads (`M4.set("friction", z6)`).
   */
  private applyPalette(): void {
    const { palette, preset } = this;
    const radiance = preset.radiance;
    const treeRadiance = radiance ? radiance / 2 : 0;
    const treeDiscolouration = palette.treeDiscolouration ? palette.treeDiscolouration : 1;

    // `Mt`: the shadow factor every wall, grass, tree and ground material shares.
    wallShadowFactor.value = palette.shadowFactor;
    applyGroundFriction(SEASON_FRICTION[this.season]);
    // `M4.set("friction", z6)` (`SettingsManager.a31845d6.js:15546`): the road
    // style store's "any" listener (5687) re-derives the lane offset and the
    // caution from the new friction.
    if (this.vehicle) {
      const autodriver = this.vehicle.physics.autodriver;
      autodriver.roadFriction = SEASON_FRICTION[this.season].road;
      autodriver.onDriveLaneChanged();
    }

    const terrain = this.terrainUniforms;
    if (terrain) {
      terrain.roadCol.value.setHex(palette.roadColour);
      terrain.grassColA.value.setHex(palette.groundGrassA);
      terrain.grassColB.value.setHex(palette.groundGrassB);
      terrain.peakColA.value.setHex(palette.groundPeakA);
      terrain.peakColB.value.setHex(palette.groundPeakB);
      terrain.fieldDiscolouration.value.setHex(palette.fieldDiscolouration);
      terrain.fresnelIntensity.value = preset.fresnelFactor;
      terrain.radiance.value = radiance;
      terrain.shadowFactor.value = palette.shadowFactor;
      terrain.seasonIndex.value = palette.seasonIndex;
    }
    if (this.grassHandles) {
      const { material, uniforms } = this.grassHandles;
      material.alphaTest = palette.grassAlphaTest;
      uniforms.grassColA.value.setHex(palette.groundGrassA);
      uniforms.grassColB.value.setHex(palette.groundGrassB);
      uniforms.peakColA.value.setHex(palette.groundPeakA);
      uniforms.peakColB.value.setHex(palette.groundPeakB);
      uniforms.radiance.value = radiance;
      uniforms.fresnelIntensity.value = preset.fresnelFactor;
      uniforms.seasonIndex.value = palette.seasonIndex;
    }
    if (this.bushHandles) {
      this.bushHandles.material.alphaTest = palette.bushAlphaTest;
      this.bushHandles.uniforms.radiance.value = radiance;
    }
    for (const tree of this.treeHandles) {
      tree.uniforms.radiance.value = treeRadiance;
      tree.uniforms.discolourationFactor.value = treeDiscolouration;
      tree.uniforms.hasSnow.value = palette.hasSnow;
    }
    if (this.imposterHandles) {
      const { material, uniforms } = this.imposterHandles;
      material.alphaTest = palette.imposterAlphaTest;
      uniforms.radiance.value = treeRadiance;
      uniforms.discolourationFactor.value = treeDiscolouration;
      uniforms.hasSnow.value = palette.hasSnow;
    }
    if (this.roadUniforms) {
      this.roadUniforms.radiance.value = radiance;
      this.roadUniforms.fresnelIntensity.value = preset.fresnelFactor;
    }
    // `ve.color.setHex(i.water.base)`, `userData.body`, `userData.highlight`.
    const seaKey = `${preset.waterBase}/${preset.waterBody}/${preset.waterHighlight}`;
    this.seaMaterial.setAnimate(!palette.frozenWater);
    if (seaKey !== this.seaKey) {
      this.seaKey = seaKey;
      this.seaMaterial.configure({
        waves: this.common?.seaWaves ?? null,
        base: preset.waterBase,
        body: preset.waterBody,
        highlight: preset.waterHighlight,
        depth: this.graphics.waterDepth,
        wavesEnabled: this.graphics.waterWaves,
      });
    }
    // `bo.emissiveIntensity = Math.min(i.lights.sun.intensity / 20, 0.5)`.
    if (this.signMaterial) this.signMaterial.emissiveIntensity = Math.min(preset.sunIntensity / 20, 0.5);
    this.applyHeadlights();
  }

  /**
   * Another season's maps. The original's loader caches by path, so a season
   * that has been shown once switches back at once; a season that is still
   * loading is swapped in when it arrives, unless a later change has moved on.
   */
  private async loadSeason(season: SeasonId): Promise<void> {
    try {
      const assets = await loadSeasonAssets(season);
      if (this.destroyed || this.season !== season) return;
      this.seasonAssets = assets;
      this.bindSeasonTextures();
    } catch (error) {
      console.warn("Season assets unavailable; keeping the current textures", error);
    }
  }

  /** Recovered `hf()`'s map binds: every texture the season owns. */
  private bindSeasonTextures(): void {
    const assets = this.seasonAssets;
    if (!assets) return;
    const terrain = this.terrainUniforms;
    if (terrain) {
      terrain.grassMap.value = assets.ground;
      terrain.sandMap.value = assets.groundSand;
      terrain.rockMap.value = assets.groundRock;
      terrain.rockMapBump.value = assets.groundRockBump;
      terrain.gravelMap.value = assets.groundGravel;
      terrain.forestMap.value = assets.groundForest;
      terrain.heatherMap.value = assets.groundHeather;
      terrain.detailFarMap.value = assets.groundDetailFar;
      // `displacementMap = rockMapBump`
      terrain.displacementMap.value = assets.groundRockBump;
    }
    if (this.grassHandles) {
      swapMap(this.grassHandles.material, assets.grassSprite);
      this.grassHandles.uniforms.detailFarMap.value = assets.groundDetailFar;
    }
    if (this.bushHandles) swapMap(this.bushHandles.material, assets.bushSprite);
    const road = assets.road;
    const single = this.roadWidth.narrow;
    if (this.roadUniforms) {
      swapMap(this.roadMaterial, single ? road.singleBase : road.base);
      const uniforms = this.roadUniforms;
      // `hf()`: `e = ms ? i.maps.roadSingle : i.maps.road`, `s = !!e.paintDashed`
      // — the single-track set carries no paint maps, so a narrow road stays
      // unpainted when its season's maps are swapped in.
      const hasPaint = !single && !!road.paintDashed;
      uniforms.hasPaint.value = hasPaint;
      uniforms.dashedMap.value = hasPaint ? road.paintDashed : null;
      uniforms.solidMap.value = hasPaint ? road.paintSolid : null;
      uniforms.solidLeftMap.value = hasPaint ? road.paintSolidLeft : null;
      uniforms.solidRightMap.value = hasPaint ? road.paintSolidRight : null;
      uniforms.mergeLeftMap.value = hasPaint ? road.paintMergeLeft : null;
      uniforms.mergeRightMap.value = hasPaint ? road.paintMergeRight : null;
      const overlay = single ? road.singleOverlay : road.overlay;
      uniforms.overlayMap.value = overlay;
      uniforms.hasOverlay.value = !!overlay;
      uniforms.textureStretch.value = single ? road.singleStretch : 1;
    }
    const trees = assets.trees;
    if (trees) {
      this.treeHandles.forEach((tree, index) => {
        const variant = trees.variants[index === 0 ? 0 : 1];
        swapMap(tree.material, variant.map);
        if (index === 0) tree.material.normalMap = variant.detail;
        else tree.material.alphaMap = variant.detail;
        tree.uniforms.noiseMap.value = trees.noise;
      });
      if (this.imposterHandles) {
        const { material, uniforms } = this.imposterHandles;
        swapMap(material, trees.imposters.map);
        material.normalMap = trees.imposters.normal;
        uniforms.mapB.value = trees.imposters.mapB;
        uniforms.normalMapB.value = trees.imposters.normalB;
        uniforms.noiseMap.value = trees.noise;
      }
    }
    swapMap(this.wallMaterials.barrier, assets.wallBarrier);
    swapMap(this.wallMaterials.parapet, assets.wallSeaWall);
    swapMap(this.wallMaterials.fence, assets.wallFence);
    swapMap(this.fieldWallMaterials.lod1, assets.wallDrystone);
    swapMap(this.fieldWallMaterials.lod0, assets.wallDrystone);
  }

  /**
   * Recovered `this.update`: the scene's load update (`updateLoad`,
   * `SettingsManager.a31845d6.js:15391-15398`) until the job queue has been
   * completely empty, then its live update (`updateLive`, 15988-15991). The
   * game calls this every frame; the queue itself is stepped by the game,
   * after the draw.
   */
  update(dt: number): void {
    if (this.live) this.updateLive(dt);
    else this.updateLoad(dt);
  }

  private updateLoad(dt: number): void {
    if (this.loadQueue.noneQueued) {
      this.loadQueue.distribute = true;
      debugLog.add("HILLS: Load complete in " + (Date.now() - this.initTime));
      this.environment.applyPreset(this.preset);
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

  /** Recovered `updateAlways` (15995-16072). */
  private updateAlways(dt: number): void {
    const vehicle = this.vehicle;
    if (!vehicle) return;
    // Recovered `updateAlways` (`15995-15997`): the audio levels are updated
    // on every frame, before the environment and the load checks.
    this.updateAudio(vehicle);
    if (!this.camera) return;
    this.environment.update(vehicle.position, dt, this.camera, vehicle);
    if (!this.hasLoaded) return;
    // The roadside objects and the bridges only stream when the vehicle's
    // midline index has advanced.
    if (this.checkedMidlineIndex < this.road.vehicleIndex) {
      this.roadsideObjects.update();
      this.bridgeController.update();
      this.signController?.update();
      // `Y.visibilityFactor`: four nodes into tree shadow on both sides, the
      // tiles' LOD 1 radius shrinks to 0.6.
      const node = this.road.vehicleNode;
      if (node.shadowLeft > 0.95 && node.shadowRight > 0.95) {
        const ahead = node.next?.next?.next?.next;
        this.visibilityFactor = ahead && ahead.shadowLeft > 0.95 && ahead.shadowRight > 0.95 ? 0.6 : 1;
      } else {
        this.visibilityFactor = 1;
      }
      this.checkedMidlineIndex = this.road.vehicleIndex;
    }
    // The headlight uniforms follow the vehicle.
    this.catsEyes.updateAlways();
  }

  /** The frame's world-side uniforms and LOD pass, before the scene is drawn. */
  render(camPos: Vector3, frameDt: number, vehicle: Vehicle): void {
    // The grass, bush and imposter shaders need the live camera position; it
    // is not one of the materials three r155 feeds `cameraPosition` to.
    for (const uniform of this.vegetationCameraUniforms) {
      uniform.value.x = camPos.x;
      uniform.value.y = camPos.y;
      uniform.value.z = camPos.z;
    }
    // Recovered `b1.userData.vehiclePos` / `flatten` (`SettingsManager.a31845d6
    // .js:65362-65365`): the vehicle position the sprites flatten around and
    // the interior-camera flag.
    this.vegetationVehiclePos.value.copy(vehicle.position);
    this.vegetationFlatten.value = vehicle.isInterior;
    // The ground shader needs the live camera position (three r155 does not
    // upload `cameraPosition` to Lambert materials) and the vehicle's midline
    // index (`a5.userData.vehicleIndex`).
    this.terrainUniforms?.terrainCameraPos.value.set(camPos.x, camPos.y, camPos.z);
    if (this.terrainUniforms) this.terrainUniforms.vehicleIndex.value = this.road.vehicleIndex;
    // The road shader's fresnel term needs the same live camera position.
    this.roadUniforms?.roadCameraPos.value.set(camPos.x, camPos.y, camPos.z);
    // The original registers `updateLod` as a "very slow" app-loop listener
    // per upgraded tile.
    this.terrain.updateLod(camPos.x, camPos.z, vehicle.onRoad, this.visibilityFactor);
    this.seaMaterial.update(camPos, frameDt);
  }

  /** Recovered scene teardown: the container leaves the scene and everything it owns is released. */
  destroy(): void {
    this.destroyed = true;
    this.container.removeFromParent();
    // Recovered destroy (`SettingsManager.a31845d6.js:15914-15915`): every
    // loop is stopped and the audio table is cleared.
    this.audio.ambiance?.stop();
    this.audio.wind?.stop();
    this.audio.ambiance = null;
    this.audio.wind = null;
    this.trees.reset();
    this.grass.reset();
    this.bushes.reset();
    for (const material of this.vegetationMaterials) material.dispose();
    // `initialiseLoad` may not have run yet when the scene is torn down
    // during the midline load; everything it creates is guarded.
    this.terrain?.destroy();
    this.terrainMaterial.dispose();
    this.seaMaterial.dispose();
    this.roadMesh?.dispose();
    this.roadMaterial.dispose();
    this.bridgeController?.destroy();
    this.wallController?.destroy();
    this.catsEyes?.destroy();
    this.signController?.destroy();
    this.roadsideObjects?.destroy();
    this.environment.dispose();
    // The textures are cached per season and shared with the next world.
    for (const material of new Set<MeshLambertMaterial | null>([
      this.wallMaterials?.barrier ?? null,
      this.wallMaterials?.parapet ?? null,
      this.wallMaterials?.fence ?? null,
      this.fieldWallMaterials.lod1,
      this.fieldWallMaterials.lod0,
      this.signMaterial,
    ])) {
      material?.dispose();
    }
  }
}

/**
 * Swap a material's map for another loaded texture. Only a material that had
 * no map at all needs a new program (`USE_MAP`); three r155 re-uploads the
 * texture every time the material is bound.
 */
function swapMap(material: MeshLambertMaterial, texture: MeshLambertMaterial["map"]): void {
  if (!material.map && texture) material.needsUpdate = true;
  material.map = texture;
}
