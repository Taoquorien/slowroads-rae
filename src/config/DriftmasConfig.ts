import type { CoarseLookup, FineLookup } from "../road/RoadLookups";
import type { RoadNode } from "../road/RoadNode";
import { vergeEase } from "../road/RoadCorridor";
import type { GraphicsConstants } from "./GraphicsSettings";
import { GradientNoise } from "../terrain/PerlinNoise";
import type { DriftmasHeightmapConfig } from "../terrain/DriftmasHeightmap";
import type { DriftmasAudioConfig, DriftmasStyle } from "./DriftmasStyle";
import type { SnowPreset, StarsPreset } from "../environment/Presets";

/**
 * The Driftmas scene's configuration module — the recovered `Wn`
 * (`DriftmasMidlineGenerator.13fc1bad.js:5314-6100`).
 *
 * The original keeps every scene constant in module-level variables that its
 * four loaders (`loadWorldSettings`, `loadRoadWidth`, `loadAestheticSettings`,
 * `loadGraphicsSettings`) overwrite and the config object reads back through
 * getters. One instance of this class plays that role for one Driftmas world.
 *
 * Two functions belong to it because the scene, the terrain and the road
 * generator all call them:
 * - `getSnowDepth` (`ka`): the snow lying on the road and its verges, from two
 *   noise maps, the height band the road is in, the crossfall and the bank;
 * - `getRoadBlendedHeight` (`dn`): the terrain height blended into the road
 *   height across the corridor, plus the snow on top.
 */

/** `Ho` — wall type ids. */
export const DRIFTMAS_WALL_TYPE = { BridgeWall: 0, SeaWall: 1, Barrier: 2, Fence: 3, Drystone: 4 } as const;

/** `re` — the chunk's road-width table: every setting is 3.9 m. */
export const DRIFTMAS_ROAD_WIDTHS = [3.9, 3.9, 3.9, 3.9] as const;

/** `de` — `ROAD_SIDING`. */
export const DRIFTMAS_ROAD_SIDING = 0.5;

/** `Ko` / `qo` — bridge deck height profiles for 4 and 8 segments. */
const BRIDGE_HEIGHTS_4 = [1, 0.25, 0, 0.25, 1];
const BRIDGE_HEIGHTS_8 = [1, 0.565, 0.25, 0.0625, 0, 0.0625, 0.25, 0.565, 1];

/** `Fa` — the bundled scene config (`STATIC_CONFIG`). */
export const DRIFTMAS_STATIC_CONFIG = {
  midline: {
    isStraight: false,
    smoothWindow: 7,
    maxGrad: 0.12,
    roadSink: 0.4,
    smoothFactor: 1,
    maxTurnDelta: 0.7,
    fineHorizon: 600,
    feelDist: 5,
    feelAng: 0.6,
    minStartElev: 5,
    maxStartElev: 150,
    genRadius: 0,
    genRadiusMargin: 0,
    genMinRadius: -2,
    curvatureHeightFactor: 5,
    squared: true,
    direction: null,
    turnbackLimits: [3, 3.5, 4, 5],
    seed: 62,
    restartmargin: 500,
    restartMargin: 5000,
    spiralise: false,
    smoothingStrength: 1,
    startPos: null,
    startHeading: null,
  },
  heightmap: {
    scale: 120,
    offset: 60,
    layerResolutions: [3, 31],
    squared: false,
    depthHeightFactor: 1.2,
    temper: false,
    temperBase: 0,
    temperBelow: 150,
    temperMin: 0.25,
    tileScaleRandom: 0,
    peakScale: 2,
    peakOffset: 0,
    peakDistortFactor: 1,
    peakDistortRes: 3,
    peakDistortDepth: 4,
    peakDistortUpscale: 3,
    peakCount: 7,
    peakRadiusMin: 1000,
    peakRadiusMargin: 400,
    peakHeightRatioMin: 0.15,
    peakHeightRatioMargin: 0.15,
    peakNegativeChange: 0.1,
    peakNegativeFactor: 0.21,
    peakAdditive: true,
    peakNegativeChance: 0.15,
    peakTileScale: 4000,
    resolution: 6,
    upscale: 2,
    depth: 3,
    blendElev: 250,
    blendMin: 0.75,
    blendSq: false,
    peakSpacingFactor: 0.6,
  },
  treemap: {
    scale: 100,
    offset: 50,
    layerResolutions: [1, 2, 3, 4, 5],
    squared: true,
    depthHeightFactor: 2,
    temper: false,
    tileScaleRandom: 0,
    resolution: 6,
    depth: 3,
    upscale: 2,
    treeElevScale: 50,
  },
  road: { width: 1.8 },
  seed: 26,
  snowOffset: 50,
  snowMargin: 40,
};

/** The midline config the generator is built with (the bundled `Fa.midline`). */
export type DriftmasMidlineConfig = (typeof DRIFTMAS_STATIC_CONFIG)["midline"];

/** A road lookup plus the scratch fields the snow and blend functions write. */
export interface DriftmasLookup extends FineLookup, CoarseLookup {
  /** Interpolated smoothing offset of the segment's nodes (`t.h`). */
  h: number;
  /** Interpolated `|gf|` (`t.gfa`). */
  gfa: number;
  /** Crossfall factor (`t.ga`). */
  ga: number;
  /** Half-width of the flat road zone (`t.w`). */
  w: number;
}

export function createDriftmasLookup(): DriftmasLookup {
  return {
    d: 0,
    y: 0,
    da: 0,
    s: 1,
    g: 0,
    t: 0,
    n: null as unknown as RoadNode,
    nf: null as unknown as RoadNode,
    t1: 0,
    h: 0,
    gfa: 0,
    ga: 0,
    w: 0,
  };
}

/** `St` — the smootherstep used by the snow profile. */
function smootherstep(t: number): number {
  return (t * (t * 6 - 15) + 10) * t * t * t;
}

export class DriftmasConfig {
  // ---- world (`on`) ------------------------------------------------------
  /** `zt` — `HEIGHTMAP`. */
  heightmap: Partial<DriftmasHeightmapConfig> = {
    ...DRIFTMAS_STATIC_CONFIG.heightmap,
    layerResolutions: [...DRIFTMAS_STATIC_CONFIG.heightmap.layerResolutions],
  };
  /** `sa` — `TREEMAP`: the heightmap config with the treemap's keys over it. */
  treemap: Partial<DriftmasHeightmapConfig> = {
    ...DRIFTMAS_STATIC_CONFIG.heightmap,
    ...DRIFTMAS_STATIC_CONFIG.treemap,
  };
  /** `be` — `MIDLINE`. */
  midline: DriftmasMidlineConfig = { ...DRIFTMAS_STATIC_CONFIG.midline, turnbackLimits: [...DRIFTMAS_STATIC_CONFIG.midline.turnbackLimits] };
  /** `dt` — `SNOW_OFFSET`. */
  snowOffset = 100;
  /** `ct` — `SNOW_MARGIN`. */
  snowMargin = 100;
  /** `pe` — `ROAD_WIDTH_AUTO`. */
  roadWidthAuto = 3.9;

  // ---- road width (`nn`) -------------------------------------------------
  /** `x` — `ROAD_WIDTH`. */
  roadWidth = 0;
  /** `it` — `ROAD_WIDTH_HALF`. */
  roadWidthHalf = 0;
  /** `q` — `ROAD_MARGIN` (`24 - roadWidth`). */
  roadMargin = 16;
  /** `Ae` — `ROAD_IS_SINGLE_TRACK`. */
  roadIsSingleTrack = false;
  /** `ma` — `DRYSTONE_DIST`. */
  drystoneDist = 2;
  /** `Oe` — `SHOW_CATS_EYES`. */
  showCatsEyes = true;
  /** `ze` — `BARRIER_GRADIENT_THRESHOLD`. */
  barrierGradientThreshold = 2;
  /** `Ge` — `BARRIER_GRADIENT_MAINT`. */
  barrierGradientMaint = 1.5;
  /** `Be` — `BARRIER_TURN_THRESHOLD`. */
  barrierTurnThreshold = 0.4;
  /** `We` — `BARRIER_TURN_MAINT`. */
  barrierTurnMaint = 0.2;
  /** `je` — `BARRIER_DIST`. */
  barrierDist = 0.8;
  /** `Ve` — `SEAWALL_DIST`. */
  seawallDist = 0.8;

  // ---- style (`sn`) ------------------------------------------------------
  /** `Qt` — `ROAD_FRICTION`. */
  roadFriction = 1;
  /** `Vt` — `GRASS_FRICTION`. */
  grassFriction = 0.25;
  /** `Xt` — `GRAVEL_FRICTION`. */
  gravelFriction = 0.8;
  /** `ho` — `ICE_FRICTION`. */
  iceFriction = 0.5;
  /** `vo` / `mo` / `uo` / `po` — bounce per surface. */
  grassBounce = 0.9;
  gravelBounce = 0.9;
  roadBounce = 1;
  iceBounce = 1;
  /** `Yt` / `Zt` — surface ids. */
  roadSurface = 0;
  offroadSurface = 1;
  /** `Kt` / `qt` / `Jt` — fog colours. */
  fogColA = 0;
  fogColB = 0;
  fogColC = 0;
  /** `J` / `De` — fog near / far factors. */
  fogNearFactor = 0;
  fogFarFactor = 1;
  /** `rt` / `Y` / `ot` — fog near, far and density. */
  fogNear = 0;
  fogFar = 0;
  fogDensity = 0;
  /** `$t` / `ea` — fog haze. */
  fogHazeHeight = 0;
  fogHazeIntensity = 0;
  /** `ta` / `aa` — water colours. */
  underwaterCol = 0;
  waterBodyCol = 0;
  /** `ha` — `ANIMATE_WATER` (false when the water is frozen). */
  animateWater = true;
  /** `ia` — `CLEAR_COL`. */
  clearCol = 0;
  /** `Ca` / `Ia` — stars. */
  hasStars = false;
  starConfig: StarsPreset | null = null;
  /** `Ta` / `Na` — snowfall. */
  hasSnow = false;
  snowConfig: SnowPreset | null = null;
  /** `ra` — `LIGHTS`. */
  lights: DriftmasStyle["lights"] | null = null;
  /** `xa` — `HAS_CLOUDS`. */
  hasClouds = false;
  /** `oa` — `AUDIO`. */
  audio: DriftmasAudioConfig | null = null;

  // ---- graphics (`rn`) ---------------------------------------------------
  /** `W` — `FWD_VIEW_DISTANCE`: `tileSize * 2`. */
  viewDistance = 1000;
  /** `Gt` — `HEIGHTMAP_MAX_CACHED`. */
  heightmapMaxCached = 30;
  /** `Se` — `FOG_EXP2`. */
  fogExp2 = false;
  /** `Bt` — `ROAD_NODES`. */
  roadNodes = 0;
  /** `Ue` — `TILE_SIZE`. */
  tileSize = 0;
  /** `co` — `CELL_SIZE`. */
  cellSize = 20;
  /** `he` — `CELL_RES`. */
  cellRes = 0;
  /** `Wt` — `LOD_0_HORIZON`. */
  lod0Horizon = 0;
  /** `oe` — `LOD_1_HORIZON`. */
  lod1Horizon = 0;
  /** `Da` — `SIGN_LOOKAHEAD`. */
  signLookahead = 25;
  /** `Sa` — `SIGN_RETIRE_HORIZON`. */
  signRetireHorizon = 10;
  /** `na` — `SHADOW_RES`. */
  shadowRes = 256;
  /** `Pe` / `jt` — `SEA_RES` / `SEA_RES_1`. */
  seaRes = 0;
  seaResPlusOne = 0;
  /** `da` — `TREE_HAS_3D`. */
  treeHas3D = true;
  /** `nt` — `TREE_TYPE_COUNT`. */
  treeTypeCount = 2;
  /** `la` — `TREE_SPRITE_INSTANCE_SIZE`. */
  treeSpriteInstanceSize = 5000;
  /** `ca` — `TREE_MODEL_INSTANCE_SIZE`. */
  treeModelInstanceSize = 5000;
  /** `Me` — `MAX_WALL_LENGTH`. */
  maxWallLength = 30;
  /** `va` — `WALL_LENGTH_BACKFILL`. */
  wallLengthBackfill = 11;
  /** `Aa` — `OBJECT_DESPAWN_MARGIN`. */
  objectDespawnMargin = 10;
  /** `Ma` — `BRIDGE_LOOKAHEAD`. */
  bridgeLookahead = 100;
  /** `_a` — `BRIDGE_GEN_ARCHES`. */
  bridgeGenArches = false;
  /** `Xe` — `BRIDGE_SEGMENTS`. */
  bridgeSegments = 4;
  /** `La` — `BRIDGE_HEIGHTS`. */
  bridgeHeights: number[] = [];
  /** `Qe` / `Ye` / `wa` — clouds. */
  cloudAltitude = 200;
  cloudScale = 1600;
  cloudRes = 20;
  /** `No` — `SHOW_GRASS`. */
  showGrass = false;
  /** `Fe` / `ke` — grass sprites. */
  grassSpriteMargin = 20;
  grassSpriteDensity = 1;
  /** `He` — `GRASS_SPRITE_INSTANCE_SIZE`. */
  grassSpriteInstanceSize = 10000;
  /** `ga` — `BUSH_INSTANCE_SIZE`. */
  bushInstanceSize = 4000;
  /** `fa` — `SKIP_FOLIAGE`. */
  skipFoliage = false;
  /** `Ea` — `FIELD_MAP_SCALE`. */
  fieldMapScale = 1000;
  /** `Ra` — `MIDLINE_INDEX_MARGIN`. */
  midlineIndexMargin = 150;
  /** `at` — `MIDLINE_FINE_HORIZON`. */
  midlineFineHorizon = 400;
  /** `ya` / `Oa` / `Ua` / `ba` — fields. */
  fieldHasRender = true;
  fieldHasCol = true;
  fieldHasBoundary = false;
  fieldTreeDensity = 1;

  // ---- fixed scene constants --------------------------------------------
  /** `Ao` / `Do` — wind audio. */
  readonly audioWindSpeed = 30;
  readonly audioWindVol = 0.75;
  /** `So` / `Mo` / `_o` / `Lo` / `wo` / `xo` / `Co` / `Io` — trees. */
  readonly treeSpriteOffset = -0.3;
  readonly treeSpriteScale = 10;
  readonly treeVariantCount = 4;
  readonly treeMinElev = 2;
  readonly treeRoadMargin = 1;
  readonly treeMinFlatness = 0.7;
  readonly treeMinFlatnessFar = 0.7;
  readonly treeSink = 2;
  /** `Eo` / `Ro` / `yo` / `bo` / `Oo` / `Uo` — sprites. */
  readonly grassSpriteScale = 0.8;
  readonly grassSpriteMinElevation = 1.5;
  readonly foliageSpriteMinFlatness = 0.7;
  readonly grassSpriteSinkFactor = 40;
  readonly bushSpriteMinFlatness = 0.65;
  readonly bushSpriteDensity = 0.5;
  /** `Po` / `st` — walls. */
  readonly minWallLength = 3;
  readonly minWallGap = 4;
  /** `lt` / `Fo` / `ua` / `ko` / `zo` / `Go` / `Bo` / `pa` / `Wo` / `jo` — drystone. */
  readonly drystoneMargin = 2;
  readonly drystoneGradientThreshold = 2;
  readonly drystoneWidthTop = 0.16;
  readonly drystoneWidthBottom = 0.38;
  readonly drystoneSink = 0.2;
  readonly drystoneHeight = 1.1;
  readonly drystoneWidth = 0.32;
  readonly drystoneUvHeight = 0.475;
  readonly drystoneUvWidth = 1.05;
  readonly drystoneUvScale = 5;
  /** `Vo` — `SEAWALL_ELEV`. */
  readonly seawallElev = 4;
  /** `Qo` / `Yo` / `Zo` — bridges. */
  readonly bridgeMaxNodes = 35;
  readonly bridgeMinNodes = 3;
  readonly bridgeWallHeight = 0.75;
  /** `Jo` / `Pa` / `$o` / `en` / `tn` / `an` — fields. */
  readonly fieldMinHeight = 15;
  readonly fieldMaxHeight = 250;
  readonly fieldMaxHeightHalf = 125;
  readonly fieldProbabilityThreshold = 0.5;
  readonly fieldMaxTreeDensity = 0.15;
  readonly fieldMaxGrade = 0.7;

  // ---- snow noise (`Ze`, `Ha`) -------------------------------------------
  private snowMapA: GradientNoise | null = null;
  private snowMapB: GradientNoise | null = null;

  /**
   * Recovered `on`: loads the bundled scene config. The original always uses
   * `Fa` (its `console.log` and the localStorage branch are dead), forces the
   * road width to 3.9 and builds the two snow noise maps.
   */
  loadWorldSettings(): void {
    const config = DRIFTMAS_STATIC_CONFIG;
    this.snowOffset = config.snowOffset ?? 100;
    this.snowMargin = config.snowMargin ?? 100;
    this.roadWidthAuto = 3.9;
    this.heightmap = {
      ...config.heightmap,
      layerResolutions: [...config.heightmap.layerResolutions],
    };
    this.treemap = { ...config.heightmap, ...config.treemap };
    this.midline = { ...config.midline, turnbackLimits: [...config.midline.turnbackLimits] };
    this.midline.fineHorizon = this.midlineFineHorizon;
    this.snowMapA = new GradientNoise({
      scale: 0.8,
      offset: 0,
      resolution: 5,
      depth: 3,
      upscale: 3,
      tileSize: 80,
      repeated: true,
    });
    this.snowMapB = new GradientNoise({
      scale: 0.2,
      offset: 0,
      resolution: 5,
      depth: 2,
      upscale: 3,
      tileSize: 800,
      repeated: true,
    });
  }

  /**
   * Recovered `nn`: the road width. `null` is AUTO (3.9 m); the table holds
   * 3.9 m for every setting, so the road is always single-track and always
   * shows cats-eyes.
   */
  loadRoadWidth(setting: number | null): void {
    this.roadWidth = setting === null ? this.roadWidthAuto : (DRIFTMAS_ROAD_WIDTHS[setting] ?? this.roadWidthAuto);
    this.roadIsSingleTrack = this.roadWidth < 3.2;
    this.drystoneDist = this.drystoneMargin + this.roadWidth;
    this.roadWidthHalf = this.roadWidth / 2;
    this.roadMargin = 24 - this.roadWidth;
    if (this.roadIsSingleTrack) {
      this.barrierGradientThreshold = 4;
      this.barrierGradientMaint = 2.5;
      this.barrierTurnThreshold = 1;
      this.barrierTurnMaint = 0.5;
      this.barrierDist = 0.8;
      this.seawallDist = 1.2;
      this.showCatsEyes = false;
    } else {
      this.barrierGradientThreshold = 2;
      this.barrierGradientMaint = 1.5;
      this.barrierTurnThreshold = 0.4;
      this.barrierTurnMaint = 0.2;
      this.barrierDist = 0.8;
      this.seawallDist = 1;
      this.showCatsEyes = true;
    }
  }

  /** Recovered `sn`: every value the style table contributes. */
  loadAestheticSettings(style: DriftmasStyle): void {
    this.roadFriction = style.friction.road;
    this.grassFriction = style.friction.grass;
    this.gravelFriction = style.friction.gravel;
    this.fogColA = style.fog.colA;
    this.fogColB = style.fog.colB;
    this.fogColC = style.fog.colC ?? style.fog.colB;
    this.underwaterCol = style.water.underwater;
    this.waterBodyCol = style.water.body;
    this.animateWater = !style.effects?.frozenWater;
    this.fogNearFactor = style.fog.near;
    this.fogFarFactor = style.fog.far;
    this.fogNear = this.viewDistance * this.fogNearFactor;
    this.fogFar = this.viewDistance * this.fogFarFactor;
    this.fogDensity = Math.sqrt(5 / (this.fogFar * this.fogFar));
    this.fogHazeHeight = style.fog.hazeHeight ?? 0;
    this.fogHazeIntensity = style.fog.hazeIntensity ?? 0;
    this.clearCol = style.colours.clear;
    this.hasStars = !!style.stars;
    this.starConfig = style.stars;
    this.hasSnow = !!style.snow;
    this.snowConfig = style.snow;
    this.lights = style.lights;
    this.roadSurface = style.surfaces.road;
    this.offroadSurface = style.surfaces.offroad;
    this.hasClouds = style.clouds.hasClouds !== false;
    this.audio = style.audio;
  }

  /** Recovered `rn`: the constants the view-distance and detail presets derive. */
  loadGraphicsSettings(g: GraphicsConstants): void {
    this.heightmapMaxCached = g.heightmapMaxCached;
    this.viewDistance = g.fogDistance;
    this.fogExp2 = g.highDetailFog;
    this.fogNear = this.viewDistance * this.fogNearFactor;
    this.fogFar = this.viewDistance * this.fogFarFactor;
    this.fogDensity = Math.sqrt(5 / (this.fogFar * this.fogFar));
    this.roadNodes = g.roadNodes;
    this.tileSize = g.tileSize;
    this.cellRes = g.cellRes;
    this.lod0Horizon = g.lod0Horizon;
    this.lod1Horizon = g.lod1Horizon;
    this.signLookahead = this.lod1Horizon * 2;
    this.signRetireHorizon = this.lod1Horizon / 2;
    this.shadowRes = g.shadowRes;
    this.seaRes = g.seaRes;
    this.seaResPlusOne = g.seaResPlusOne;
    this.treeHas3D = g.trees3D;
    this.treeTypeCount = g.treeTypeCount;
    this.treeSpriteInstanceSize = g.imposterInstanceSize;
    this.treeModelInstanceSize = g.treeInstanceSize;
    this.maxWallLength = g.maxWallLength;
    this.wallLengthBackfill = this.maxWallLength / 2 - this.minWallGap;
    this.objectDespawnMargin = g.objectDespawnHorizon;
    this.bridgeLookahead = g.bridgeLookahead;
    this.bridgeGenArches = g.bridgeArches;
    this.bridgeSegments = g.bridgeSegments;
    this.bridgeHeights = this.bridgeSegments === 4 ? BRIDGE_HEIGHTS_4 : BRIDGE_HEIGHTS_8;
    this.cloudAltitude = g.cloudAltitude;
    this.cloudScale = Math.max(this.viewDistance * 2, this.cloudAltitude * 12);
    this.cloudRes = Math.max(20, this.cloudScale / 400);
    this.grassSpriteMargin = g.grassMargin;
    this.grassSpriteDensity = g.grassDensity;
    this.grassSpriteInstanceSize = g.grassInstances;
    this.bushInstanceSize = g.grassInstancesReserve;
    this.skipFoliage = g.lowestDetail;
    this.fieldMapScale = g.fieldMapScale;
    this.midlineIndexMargin = g.midlineIndexMargin;
    this.midlineFineHorizon = g.midlineFineHorizon;
    this.fieldHasRender = g.fieldsRender;
    this.fieldHasCol = g.fieldsColour;
    this.fieldHasBoundary = g.fieldsBoundary;
    this.fieldTreeDensity = g.fieldTreeDensity;
  }

  /** Recovered `za` (`roadLerp`), the same curve as the Hills corridor's `Sl`. */
  roadLerp(t: number): number {
    return vergeEase(t);
  }

  /**
   * Recovered `ka` (`getSnowDepth`): the snow depth at a point near the road.
   *
   * `height` is the natural terrain height, `m` the road lookup at the point.
   * `skipWidth` is set by `getRoadBlendedHeight`, which has already written
   * `m.ga` and `m.w`.
   */
  getSnowDepth(height: number, m: DriftmasLookup, x: number, z: number, skipWidth = false): number {
    if (!skipWidth) {
      m.ga = m.s === Math.sign(m.g) ? 0.5 + Math.abs(m.g / 2) : 0.5;
      m.w = this.roadWidth + DRIFTMAS_ROAD_SIDING * (1 + Math.min(3, m.ga / 2));
    }
    const margin = this.roadMargin * 0.75;
    let falloff = Math.max(0, Math.min(1, 1 - (m.d - m.w) / margin));
    if (falloff === 0) return 0;

    let snow = 0;
    let across = 1;
    let crown = 1;
    if (m.d < m.w) {
      across = m.d / m.w;
      crown = (Math.cos((m.d / m.w) * Math.PI * 2) + 1) / 2;
      if (across < 0.5) crown *= 0.3;
      snow -= (1 - crown) * 0.2;
    }
    across *= m.s;
    if (height === undefined) return 0;

    snow += this.snowMapA!.getXZ(x, z);
    let base = this.snowMapA!.getXZ(x, z);
    let drift = 0.5;
    let deep = this.snowMapB!.getXZ(x, z) + base * 0.2;
    let band = (height - this.snowOffset) / this.snowMargin;
    base += 0.4 * (1 - Math.min(Math.max(0, band * 2), 1));
    band = Math.min(Math.max(-0.5, band), 0.25);
    if (band < 0) falloff *= 1 + band;
    deep += band;

    let profile = 1;
    const edge = 0;
    let ridge = this.roadWidth * 0.5;
    const zero = 0;
    let crossfall = Math.max(-1, Math.min(1, m.g * m.s));
    const bank = Math.max(0, m.s * (m.n.bank * (1 - m.t) + m.n.next!.bank * m.t)) * 0.25;
    crossfall = Math.max(crossfall, bank);
    if (crossfall > 0) ridge += crossfall * 2;
    drift += crossfall * 0.8;
    if (m.d < m.w) {
      drift *= m.d / m.w;
      if (m.d < m.w - ridge) {
        const t = 1 - m.d / (m.w - ridge);
        profile = smootherstep(t) * zero;
      } else {
        const t = 1 - (m.w - m.d) / ridge;
        profile = Math.sqrt(smootherstep(t));
      }
      profile = edge + (1 - edge) * profile;
    }
    profile *= falloff;
    snow = (base + drift) * profile + deep * falloff;
    if (profile > 0.25) snow = Math.max(snow, profile - 0.25);
    return Math.max(0, snow);
  }

  /**
   * Recovered `dn` (`getRoadBlendedHeight`): the terrain height blended into
   * the road across the corridor, plus the snow. `snowFactor` scales the snow
   * depth (the vehicle's height above the ground scales it down). The
   * original's sixth parameter is declared and never read.
   */
  getRoadBlendedHeight(
    height: number,
    m: DriftmasLookup,
    x: number,
    z: number,
    snowFactor = 1,
    _unused = false,
  ): number {
    m.h = m.n.h + m.t * (m.n.next!.h - m.n.h);
    m.gfa = m.n.gfa + m.t * (m.n.next!.gfa - m.n.gfa);
    m.ga = m.s === Math.sign(m.g) ? 0.5 + Math.abs(m.g / 2) : 0.5;
    m.w = this.roadWidth + DRIFTMAS_ROAD_SIDING * (1 + Math.min(3, m.ga / 2));
    m.ga = 1 - m.ga * m.ga;

    const snow = this.getSnowDepth(height, m, x, z, true) * snowFactor;
    if (m.d >= m.w + this.roadMargin) return height;
    if (m.d < this.roadWidthHalf && !m.n.bridge) return m.y + Math.max(0, snow);

    let blend = Math.max(0, Math.min(1, (2 * (m.d - m.w)) / this.roadMargin));
    blend = this.roadLerp(blend);
    let natural = height;
    const next = m.n.next;
    if (m.n.bridge && next != null && next.bridge) {
      if (next.next!.bridge) {
        const prev = m.n.prev;
        blend = prev != null && prev.bridge ? 1 : Math.max(m.t, blend);
      } else {
        blend = Math.max(1 - m.t, blend);
      }
      if (m.d < this.roadWidth + DRIFTMAS_ROAD_SIDING + 1 && natural > m.y) natural = m.y;
    }
    return natural * blend + m.y * (1 - blend) + snow;
  }
}
