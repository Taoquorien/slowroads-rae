import {
  ClampToEdgeWrapping,
  Group,
  MirroredRepeatWrapping,
  NoColorSpace,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
  TextureLoader,
} from "three";
import type { Wrapping } from "three";
import type { TimeId, WeatherId } from "../environment/Presets";
import type { SeasonId } from "../environment/Seasons";
import { loadVehicleAssets } from "./vehicleAssets";
import type { VehicleAssetSet } from "./vehicleAssets";

/**
 * Original asset wiring, recovered from the v2.4.0 bundles.
 *
 * Evidence: `DevMidlineGenerator.7013ef99.js` lines 2656-2664, 9461-9469,
 * 15276-15295 and 16944-16961 contain the literal `assets/...` URLs below.
 * The tree OBJ/model split is `TREE_OBJECTS` (line 23445) and the two tree
 * materials are built at lines 22705-22774. The assets are the original's files,
 * expected under `public/assets` (not in the repository); no original bundle is
 * imported or executed here.
 */
const BASE = `${import.meta.env.BASE_URL}assets/`;

export const url = (path: string): string => `${BASE}${path}`;

export interface TreeVariantAssets {
  /** Recovered `maps.trees[n].d` atlas. */
  map: Texture;
  /** Recovered `maps.trees[n].n`: normal map for type 0, alpha map for type 1. */
  detail: Texture;
}

export interface TreeImposterAssets {
  /** Recovered `maps.imposterMap` (type 0 diffuse atlas). */
  map: Texture;
  /** Recovered `maps.imposterMapB` (type 1 diffuse atlas). */
  mapB: Texture;
  /** Recovered `maps.imposterNorm` (type 0 normals). */
  normal: Texture;
  /** Recovered `maps.imposterNormB` (type 1 normals). */
  normalB: Texture;
}

export interface TreeAssets {
  variants: [TreeVariantAssets, TreeVariantAssets];
  /**
   * Recovered `bM`: the OBJ model URLs per tree type
   * (`tree_01`..`tree_04` broadleaf, `tree_05`..`tree_08` conifer). The near
   * tree manager loads them itself and reads the first mesh of each.
   */
  models: [string[], string[]];
  /** Recovered `noise_fine` texture sampled by the tree shader. */
  noise: Texture;
  /** Recovered far-tree billboard atlases (`hf()`). */
  imposters: TreeImposterAssets;
}

/**
 * Recovered `maps.road` and `maps.roadSingle`: the two-lane set and the
 * single-track set. The paint maps are shared; winter has none, and only
 * spring and autumn carry the leaf-litter overlays.
 */
export interface RoadAssets {
  base: Texture;
  singleBase: Texture;
  paintDashed: Texture | null;
  paintSolid: Texture | null;
  paintSolidLeft: Texture | null;
  paintSolidRight: Texture | null;
  paintMergeLeft: Texture | null;
  paintMergeRight: Texture | null;
  overlay: Texture | null;
  singleOverlay: Texture | null;
  /** Recovered `maps.roadSingle.stretch`. */
  singleStretch: number;
}

/** Everything that does not depend on the season. */
export interface CommonAssets {
  /** Recovered `noise_finer` (`cb`): the bush shader's ground noise. */
  noiseFiner: Texture;
  /** Recovered `maps.sea_waves`: single-channel wave heights for the sea shader. */
  seaWaves: Texture;
  /** Recovered `maps.walls.barrierNorm` / `maps.walls.fenceNorm`. */
  wallBarrierNorm: Texture;
  wallFenceNorm: Texture;
  bridge: Texture;
  /** Recovered `wr`: the road sign atlas (`be.map` / `be.emissiveMap`). */
  signs: Texture;
  /** Recovered terrain detail layers (`detailNear` / `grassVariation` / noise). */
  groundDetailNear: Texture;
  groundVariation: Texture;
  groundNoise: Texture;
  /** Recovered `maps.clouds` (`c9.map`): the cloud layer's map, loaded linear. */
  clouds: Texture;
  /** The Coupe's and the Coach's models and maps (`./vehicleAssets`). */
  vehicle: VehicleAssetSet;
}

/**
 * Everything the original's `hf()` re-binds when the season changes
 * (`DevMidlineGenerator.7013ef99.js:20621-20715`): the ground, vegetation, road
 * and wall maps.
 */
export interface SeasonAssets {
  season: SeasonId;
  ground: Texture;
  groundDetailFar: Texture;
  /** Recovered season surface maps (`maps.sand/rock/rockBump/gravel/forest/heather`). */
  groundSand: Texture;
  groundRock: Texture;
  groundRockBump: Texture;
  groundGravel: Texture;
  groundForest: Texture;
  groundHeather: Texture;
  /** Recovered `maps.grassSprites`. */
  grassSprite: Texture;
  /** Recovered `maps.bushes`. */
  bushSprite: Texture;
  road: RoadAssets;
  wallDrystone: Texture;
  /** Recovered `maps.walls.*`: one texture per wall type. */
  wallBarrier: Texture;
  wallSeaWall: Texture;
  wallFence: Texture;
  trees: TreeAssets | null;
}

export interface SceneAssets extends CommonAssets, SeasonAssets {}

const SEASON_TEXTURES: Record<SeasonId, {
  trees0: string;
  trees0n: string;
  trees1m: string;
  trees1a: string;
  imposterMap: string;
  imposterMapB: string;
  imposterNorm: string;
  imposterNormB: string;
  ground: string;
  groundDetailFar: string;
  groundSand: string;
  groundRock: string;
  groundRockBump: string;
  groundGravel: string;
  groundForest: string;
  groundHeather: string;
  grassSprite: string;
  /** Recovered `maps.bushes`. */
  bushSprite: string;
  wallBarrier: string;
  wallSeaWall: string;
  wallFence: string;
  wallDrystone: string;
  /** Recovered `maps.road.base` / `maps.roadSingle.base`. */
  roadBase: string;
  roadSingleBase: string;
  /** Recovered `maps.road.paintDashed`; absent in winter. */
  roadPaint: boolean;
  /** Recovered `maps.road.overlay`. */
  roadOverlay: string | null;
  /** Recovered `maps.roadSingle.overlay`. */
  roadSingleOverlay: string | null;
  /** Recovered `maps.roadSingle.stretch`. */
  roadSingleStretch: number;
}> = {
  spring: {
    trees0: "spring_trees_0.aee94219.webp",
    trees0n: "spring_trees_0_n.8e3ce8fa.webp",
    trees1m: "spring_trees_1_m.29ae06f6.webp",
    trees1a: "spring_trees_1_a.e8f53ceb.webp",
    imposterMap: "spring_imposters_0_d.2e67db77.webp",
    imposterMapB: "spring_imposters_1_d.05133c03.webp",
    imposterNorm: "spring_imposters_0_n.1d5afe54.webp",
    imposterNormB: "autumn_imposters_1_n.2a7e8cf6.webp",
    ground: "terrain/grass.15f2422c.webp",
    groundDetailFar: "terrain/ground_detail_far.a63b212a.webp",
    groundSand: "terrain/sand.43e5b6fc.webp",
    groundRock: "terrain/spring_rock.d1f6769c.webp",
    groundRockBump: "terrain/rock_bump.8f8c68ad.webp",
    groundGravel: "terrain/gravel_02.8367ed2c.webp",
    groundForest: "terrain/forest_spring.a81cef17.webp",
    groundHeather: "terrain/summer_heather_05.5f56558d.webp",
    grassSprite: "terrain/summer_grasses.7ddf683f.webp",
    bushSprite: "terrain/spring_bushes.2db1f4bc.webp",
    wallBarrier: "road/wall_barrier.63193046.webp",
    wallSeaWall: "road/wall_concrete.d56426dc.webp",
    wallFence: "road/spring_wall_barrier_wood.29edf0af.webp",
    wallDrystone: "road/spring_wall_drystone.6c714f68.webp",
    roadBase: "road/road_base.40d53c3c.webp",
    roadSingleBase: "road/road_single_base_spring.2a1a3159.webp",
    roadPaint: true,
    roadOverlay: "road/road_overlay_spring.10938687.webp",
    roadSingleOverlay: "road/road_single_overlay_spring.a23e0db5.webp",
    roadSingleStretch: 2,
  },
  summer: {
    trees0: "summer_trees_0.d5cc9742.webp",
    trees0n: "summer_trees_0_n.011e666e.webp",
    trees1m: "summer_trees_1_m.866c5db4.webp",
    trees1a: "summer_trees_1_a.c88ed1f2.webp",
    imposterMap: "summer_imposters_0_d.6a3261f4.webp",
    imposterMapB: "summer_imposters_1_d.a1e60bf5.webp",
    imposterNorm: "summer_imposters_0_n.99abbc99.webp",
    imposterNormB: "autumn_imposters_1_n.2a7e8cf6.webp",
    ground: "terrain/grass.15f2422c.webp",
    groundDetailFar: "terrain/ground_detail_far.a63b212a.webp",
    groundSand: "terrain/sand.43e5b6fc.webp",
    groundRock: "terrain/summer_rock.674f8c5a.webp",
    groundRockBump: "terrain/rock_bump.8f8c68ad.webp",
    groundGravel: "terrain/gravel.0ee4475c.webp",
    groundForest: "terrain/forest_01.b82a9e7e.webp",
    groundHeather: "terrain/summer_heather_05.5f56558d.webp",
    grassSprite: "terrain/summer_grasses.7ddf683f.webp",
    bushSprite: "terrain/summer_bushes.943c4258.webp",
    wallBarrier: "road/wall_barrier.63193046.webp",
    wallSeaWall: "road/wall_concrete.d56426dc.webp",
    wallFence: "road/wall_barrier_wood.a34ab34c.webp",
    wallDrystone: "road/wall_drystone.c5584f29.webp",
    roadBase: "road/road_base.40d53c3c.webp",
    roadSingleBase: "road/road_single_base.d5dbc374.webp",
    roadPaint: true,
    roadOverlay: null,
    roadSingleOverlay: null,
    roadSingleStretch: 2,
  },
  autumn: {
    trees0: "autumn_trees_0.2fe560b0.webp",
    trees0n: "autumn_trees_0_n.a664e3e1.webp",
    trees1m: "autumn_trees_1_m.2cd39e32.webp",
    trees1a: "autumn_trees_1_a.2aa926cb.webp",
    imposterMap: "autumn_imposters_0_d.4c4b38fd.webp",
    imposterMapB: "autumn_imposters_1_d.0160320a.webp",
    imposterNorm: "autumn_imposters_0_n.d10ccd46.webp",
    imposterNormB: "autumn_imposters_1_n.2a7e8cf6.webp",
    ground: "terrain/grass.15f2422c.webp",
    groundDetailFar: "terrain/ground_detail_far.a63b212a.webp",
    groundSand: "terrain/sand.43e5b6fc.webp",
    groundRock: "terrain/summer_rock.674f8c5a.webp",
    groundRockBump: "terrain/rock_bump.8f8c68ad.webp",
    groundGravel: "terrain/gravel.0ee4475c.webp",
    groundForest: "terrain/forest_autumn.55ca08bd.webp",
    groundHeather: "terrain/autumn_heather.d890b430.webp",
    grassSprite: "terrain/summer_grasses.7ddf683f.webp",
    bushSprite: "terrain/autumn_bushes.b82ca395.webp",
    wallBarrier: "road/wall_barrier.63193046.webp",
    wallSeaWall: "road/wall_concrete.d56426dc.webp",
    wallFence: "road/wall_barrier_wood.a34ab34c.webp",
    wallDrystone: "road/wall_drystone.c5584f29.webp",
    roadBase: "road/road_base.40d53c3c.webp",
    roadSingleBase: "road/road_single_base.d5dbc374.webp",
    roadPaint: true,
    roadOverlay: "road/road_overlay_autumn.68f523cb.webp",
    roadSingleOverlay: "road/road_single_overlay_autumn.59ecdb8e.webp",
    roadSingleStretch: 2,
  },
  winter: {
    trees0: "winter_trees_0.99189e5d.webp",
    trees0n: "winter_trees_0_n.24c5f705.webp",
    trees1m: "winter_trees_1_m.7ee3e863.webp",
    trees1a: "winter_trees_1_a.142fe383.webp",
    imposterMap: "winter_imposters_0_d.ce1a9b7d.webp",
    imposterMapB: "winter_imposters_1_d.2882c5c9.webp",
    imposterNorm: "winter_imposters_0_n.8293f6b6.webp",
    imposterNormB: "autumn_imposters_1_n.2a7e8cf6.webp",
    ground: "terrain/winter_grass.2126ead2.webp",
    groundDetailFar: "terrain/ground_detail_far_winter.003963d8.webp",
    groundSand: "terrain/winter_gravel.03b9e4e9.webp",
    groundRock: "terrain/winter_rock.674a5de1.webp",
    groundRockBump: "terrain/rock_bump.8f8c68ad.webp",
    groundGravel: "terrain/winter_gravel.03b9e4e9.webp",
    groundForest: "terrain/forest_winter.0710a850.webp",
    groundHeather: "terrain/winter_heather.b9aeb76f.webp",
    // The Dev chunk's winter sprite (`DevMidlineGenerator.7013ef99.js:16848`).
    grassSprite: "terrain/winter_grasses.fbb53d0d.webp",
    bushSprite: "terrain/winter_bushes.8e9f3165.webp",
    wallBarrier: "road/winter_wall_barrier.2f3faaf6.webp",
    wallSeaWall: "road/winter_wall_concrete.edcd548c.webp",
    wallFence: "road/winter_wall_barrier_wood.058b9fbc.webp",
    wallDrystone: "road/winter_wall_drystone.ef024453.webp",
    roadBase: "road/winter_road.e19b36b8.webp",
    roadSingleBase: "road/winter_road_single.7e3852c1.webp",
    roadPaint: false,
    roadOverlay: null,
    roadSingleOverlay: null,
    roadSingleStretch: 1,
  },
};

const TREE_MODELS: [string[], string[]] = [
  [
    "tree_01.49d91079.obj",
    "tree_02.52e8a31e.obj",
    "tree_03.2a55062c.obj",
    "tree_04.53747223.obj",
  ],
  [
    "tree_05.d68751e5.obj",
    "tree_06.693be0d9.obj",
    "tree_07.1fef5d95.obj",
    "tree_08.b8bd204c.obj",
  ],
];

const textureLoader = new TextureLoader();

function loadTexture(
  path: string,
  options: {
    /** `false` or `linear` loads the map in the linear colour space. */
    srgb?: boolean;
    linear?: boolean;
    repeatS?: boolean;
    repeatT?: boolean;
    /** Mirrored repeat on both axes — the recovered `b2` wrap. */
    mirrored?: boolean;
    flipY?: boolean;
    anisotropy?: number;
  } = {},
): Promise<Texture> {
  return new Promise((resolve, reject) => {
    textureLoader.load(
      url(path),
      (texture) => {
        const linear = options.srgb === false || options.linear === true;
        texture.colorSpace = linear ? NoColorSpace : SRGBColorSpace;
        const wrap = (repeat: boolean | undefined): Wrapping =>
          options.mirrored ? MirroredRepeatWrapping : repeat ? RepeatWrapping : ClampToEdgeWrapping;
        texture.wrapS = wrap(options.repeatS);
        texture.wrapT = wrap(options.repeatT);
        texture.anisotropy = options.anisotropy ?? 4;
        if (options.flipY !== undefined) texture.flipY = options.flipY;
        texture.needsUpdate = true;
        resolve(texture);
      },
      undefined,
      (error) => reject(error),
    );
  });
}

/** A road map a season does not define (`paint*` in winter, overlays in summer/winter). */
function loadOptionalTexture(path: string | null, anisotropy: number): Promise<Texture | null> {
  return path ? loadTexture(path, { repeatS: true, repeatT: true, anisotropy }) : Promise.resolve(null);
}

async function loadTrees(season: SeasonId): Promise<TreeAssets | null> {
  try {
    const paths = SEASON_TEXTURES[season];
    const [map0, normal0, map1, alpha1, noise, imposterMap, imposterMapB, imposterNorm, imposterNormB] = await Promise.all([
      loadTexture(`trees/${paths.trees0}`, { anisotropy: 8 }),
      loadTexture(`trees/${paths.trees0n}`, { srgb: false, anisotropy: 4 }),
      loadTexture(`trees/${paths.trees1m}`, { repeatT: true, anisotropy: 8 }),
      loadTexture(`trees/${paths.trees1a}`, { srgb: false, repeatT: true, anisotropy: 4 }),
      // Recovered `Ui = U(noise_fine)`: the tree shader samples this texture
      // at world / 256 for dissolve and discolouration.
      loadTexture("terrain/noise_fine.592be1a0.webp", { srgb: false, repeatS: true, repeatT: true, anisotropy: 4 }),
      // Recovered `hf()` imposter binds: `U(i.maps.imposterMap, 0, pt)` — 0
      // anisotropy, `pt` = ClampToEdge, sRGB. The normals stay linear
      // (`We` = srgb-linear); only the B normals use anisotropy 1.
      loadTexture(`imposters/${paths.imposterMap}`, { anisotropy: 0 }),
      loadTexture(`imposters/${paths.imposterMapB}`, { anisotropy: 0 }),
      loadTexture(`imposters/${paths.imposterNorm}`, { srgb: false, anisotropy: 0 }),
      loadTexture(`imposters/${paths.imposterNormB}`, { srgb: false, anisotropy: 1 }),
    ]);
    // The models are handed to the near tree manager as URLs; it loads them
    // with its own `OBJLoader` and builds one instanced mesh per model.
    const models = TREE_MODELS.map((type) => type.map((model) => url(`trees/${model}`))) as [string[], string[]];
    // Materials are built by `createTreeMaterial` (recovered Lambert + tree
    // shader); only the season maps travel with the asset bundle.
    return {
      variants: [
        { map: map0, detail: normal0 },
        { map: map1, detail: alpha1 },
      ],
      models,
      noise,
      imposters: {
        map: imposterMap,
        mapB: imposterMapB,
        normal: imposterNorm,
        normalB: imposterNormB,
      },
    };
  } catch (error) {
    console.warn("Tree assets unavailable; using procedural vegetation", error);
    return null;
  }
}

/** One looping environmental sample of the Hills scene's style audio (`audio[key]`). */
export interface HillsAudioLoop {
  src: string;
  loopStart: number;
  loopEnd: number;
}

/** Recovered Hills `audio` object: ambiance and wind (`$2`, `Wn = i.audio`). */
export interface HillsAudio {
  ambiance: HillsAudioLoop;
  wind: HillsAudioLoop;
}

/**
 * Recovered `zf` / `Wf` (`DevMidlineGenerator.7013ef99.js:21724-21725`):
 * `AUDIO_WIND_SPEED` and `AUDIO_WIND_VOL` in the Hills constants namespace.
 */
export const HILLS_AUDIO_WIND_SPEED = 30;
export const HILLS_AUDIO_WIND_VOL = 0.75;

const HILLS_AMBIANCE = {
  spring: "audio/ambiance_spring_01.7b64f1e2.mp3",
  summerLow: "audio/ambiance_summer_low_01.6d623f8c.mp3",
  cloudy: "audio/ambiance_cloudy_01.9c19be76.mp3",
} as const;
const HILLS_WIND = "audio/wind_01.95bb0ace.mp3";

/**
 * Recovered Hills style audio table (`mi.style`, `DevMidlineGenerator
 * .7013ef99.js:14218-14224, 14373-15887`): each season's time × weather
 * preset carries its own `audio` object. The table is:
 * - spring `pg`: clear morning/day → ambiance_spring_01; everything else →
 *   ambiance_cloudy_01 (`fr`/`li`);
 * - summer `gg`: clear morning/day/evening → ambiance_summer_low_01; night
 *   and every overcast preset → ambiance_cloudy_01;
 * - autumn `_g`: only clear day → ambiance_summer_low_01 (`Fg`); every other
 *   preset → ambiance_cloudy_01 (`Jt`);
 * - winter `tu`: every preset → ambiance_cloudy_01 (`Pt`);
 * - wind is always wind_01.
 * Loop points are 0.1 s for the ambience and 0.07 s for the wind.
 */
export function hillsAudio(season: SeasonId, time: TimeId, weather: WeatherId): HillsAudio {
  let ambiance: string;
  if (season === "spring") {
    ambiance =
      weather === "clear" && (time === "morning" || time === "day")
        ? HILLS_AMBIANCE.spring
        : HILLS_AMBIANCE.cloudy;
  } else if (season === "summer") {
    ambiance = weather === "clear" && time !== "night" ? HILLS_AMBIANCE.summerLow : HILLS_AMBIANCE.cloudy;
  } else if (season === "autumn") {
    ambiance = weather === "clear" && time === "day" ? HILLS_AMBIANCE.summerLow : HILLS_AMBIANCE.cloudy;
  } else {
    ambiance = HILLS_AMBIANCE.cloudy;
  }
  return {
    ambiance: { src: ambiance, loopStart: 0.1, loopEnd: 0.1 },
    wind: { src: HILLS_WIND, loopStart: 0.07, loopEnd: 0.07 },
  };
}

/** Load the season-independent assets once. */
let commonPromise: Promise<CommonAssets> | null = null;
export function loadCommonAssets(): Promise<CommonAssets> {
  commonPromise ??= (async () => {
    const [noiseFiner, wallBarrierNorm, wallFenceNorm, bridge, signs, detailNear, variation, noise, seaWaves, vehicle, clouds] =
      await Promise.all([
        // Recovered `cb = l_1(noise_finer, 4, undefined, j)`: linear, repeating,
        // anisotropy 4. The bush shader reads it at world / 512.
        loadTexture("terrain/noise_finer.98c1753c.webp", { srgb: false, repeatS: true, repeatT: true, anisotropy: 4 }),
        loadTexture("road/wall_barrier_norm.webp", { linear: true, repeatS: true, repeatT: true, anisotropy: 8 }),
        loadTexture("road/wall_fence_norm.webp", { linear: true, repeatS: true, repeatT: true, anisotropy: 8 }),
        // Recovered `bz.map = l_1(i.maps.bridge, 0, b2_1)`: anisotropy 0 and
        // mirrored repeat wrapping.
        loadTexture("road/bridge.7eaed52d.webp", { mirrored: true, anisotropy: 0 }),
        // Recovered `be.map = l_1(wr, 4, k_1)`: anisotropy 4, clamp-to-edge
        // wrapping and the sRGB colour space. `be.emissiveMap = l_1(wr, 4)`
        // returns the same cached texture.
        loadTexture("road/signs.c90afd62.webp", { anisotropy: 4 }),
        // Recovered terrain detail layers (`DevMidlineGenerator` lines 15286-15287,
        // 22064): fine noise, near detail and the grass variation map. They are
        // single-channel data, so they stay in NoColorSpace and repeat.
        loadTexture("terrain/ground_detail_near.9099b9d5.webp", { srgb: false, repeatS: true, repeatT: true, anisotropy: 8 }),
        loadTexture("terrain/grass_variation.209068de.webp", { srgb: false, repeatS: true, repeatT: true, anisotropy: 8 }),
        loadTexture("terrain/noise_fine.592be1a0.webp", { srgb: false, repeatS: true, repeatT: true, anisotropy: 4 }),
        // Recovered `sea_waves` (`of`): wave heights sampled as data by the sea shader.
        loadTexture("terrain/sea_waves.63ff8729.webp", { srgb: false, repeatS: true, repeatT: true, anisotropy: 4 }),
        loadVehicleAssets(),
        // Recovered `c9.map = l_1(i.maps.clouds, 4, undefined, j)`: anisotropy 4,
        // the loader's default repeat wrapping and the linear colour space.
        loadTexture("sky/clouds_01.700a3fdb.webp", { linear: true, repeatS: true, repeatT: true, anisotropy: 4 }),
      ]);
    return {
      noiseFiner,
      seaWaves,
      wallBarrierNorm,
      wallFenceNorm,
      bridge,
      signs,
      groundDetailNear: detailNear,
      groundVariation: variation,
      groundNoise: noise,
      clouds,
      vehicle,
    };
  })();
  return commonPromise;
}

/**
 * Load one season's maps. The original's `U(path, …)` is a cache keyed by
 * path, so a season that has been shown once is switched back to instantly;
 * the same promise is kept here for each season.
 */
const seasonPromises = new Map<SeasonId, Promise<SeasonAssets>>();
export function loadSeasonAssets(season: SeasonId): Promise<SeasonAssets> {
  let pending = seasonPromises.get(season);
  if (!pending) {
    pending = (async () => {
      const paths = SEASON_TEXTURES[season];
      // Recovered `hf()` road binds: `Y.map = U(e.base, s ? 4 : 16)` — the base
      // map takes anisotropy 4 when its set has paint and 16 when it does not
      // (always 16 for the single-track set), the paint maps 16 and the
      // overlays 4; every road map repeats on both axes.
      const baseAnisotropy = paths.roadPaint ? 4 : 16;
      const [ground, grassSprite, bushSprite, roadBase, roadSingleBase, roadPaintDashed, roadPaintSolid, roadPaintSolidLeft, roadPaintSolidRight, roadPaintMergeLeft, roadPaintMergeRight, roadOverlay, roadSingleOverlay, wallDrystone, wallBarrier, wallSeaWall, wallFence, detailFar, sand, rock, rockBump, gravel, forest, heather, trees] = await Promise.all([
        loadTexture(paths.ground, { repeatS: true, repeatT: true, anisotropy: 16 }),
        // Recovered `b1.map = l_1(i.maps.grassSprites, 4, k_1)` and
        // `b4.map = l_1(i.maps.bushes, 2, k_1)`: clamp-to-edge, anisotropy 4 and 2.
        loadTexture(paths.grassSprite, { repeatT: false, anisotropy: 4 }),
        loadTexture(paths.bushSprite, { repeatT: false, anisotropy: 2 }),
        loadTexture(paths.roadBase, { repeatS: true, repeatT: true, anisotropy: baseAnisotropy }),
        loadTexture(paths.roadSingleBase, { repeatS: true, repeatT: true, anisotropy: 16 }),
        loadOptionalTexture(paths.roadPaint ? "road/road_paint_dashed.246907ab.webp" : null, 16),
        loadOptionalTexture(paths.roadPaint ? "road/road_paint_solid.5d853556.webp" : null, 16),
        loadOptionalTexture(paths.roadPaint ? "road/road_paint_solid_left.68b665c9.webp" : null, 16),
        loadOptionalTexture(paths.roadPaint ? "road/road_paint_solid_right.3f96bedd.webp" : null, 16),
        loadOptionalTexture(paths.roadPaint ? "road/road_paint_merge_left.27a677e8.webp" : null, 16),
        loadOptionalTexture(paths.roadPaint ? "road/road_paint_merge_right.5c821b1d.webp" : null, 16),
        loadOptionalTexture(paths.roadOverlay, 4),
        loadOptionalTexture(paths.roadSingleOverlay, 4),
        loadTexture(paths.wallDrystone, { repeatS: true, repeatT: true, anisotropy: 8 }),
        // Recovered `hf()` wall binds (`DevMidlineGenerator`): anisotropy 8 and
        // repeat wrapping on every wall map, mirrored wrapping on the concrete
        // sea wall.
        loadTexture(paths.wallBarrier, { repeatS: true, repeatT: true, anisotropy: 8 }),
        loadTexture(paths.wallSeaWall, { repeatS: true, repeatT: true, mirrored: true, anisotropy: 8 }),
        loadTexture(paths.wallFence, { repeatS: true, repeatT: true, anisotropy: 8 }),
        loadTexture(paths.groundDetailFar, { srgb: false, repeatS: true, repeatT: true, anisotropy: 8 }),
        // Recovered season surface maps (`hf()` in DevMidlineGenerator): sand, rock,
        // its bump map, gravel, forest and heather. All tile across the world; the
        // bump map is single-channel data and stays linear.
        loadTexture(paths.groundSand, { repeatS: true, repeatT: true, anisotropy: 8 }),
        loadTexture(paths.groundRock, { repeatS: true, repeatT: true, anisotropy: 8 }),
        loadTexture(paths.groundRockBump, { srgb: false, repeatS: true, repeatT: true, anisotropy: 4 }),
        loadTexture(paths.groundGravel, { repeatS: true, repeatT: true, anisotropy: 8 }),
        loadTexture(paths.groundForest, { repeatS: true, repeatT: true, anisotropy: 8 }),
        loadTexture(paths.groundHeather, { repeatS: true, repeatT: true, anisotropy: 8 }),
        loadTrees(season),
      ]);
      return {
        season,
        ground,
        groundDetailFar: detailFar,
        groundSand: sand,
        groundRock: rock,
        groundRockBump: rockBump,
        groundGravel: gravel,
        groundForest: forest,
        groundHeather: heather,
        grassSprite,
        bushSprite,
        road: {
          base: roadBase,
          singleBase: roadSingleBase,
          paintDashed: roadPaintDashed,
          paintSolid: roadPaintSolid,
          paintSolidLeft: roadPaintSolidLeft,
          paintSolidRight: roadPaintSolidRight,
          paintMergeLeft: roadPaintMergeLeft,
          paintMergeRight: roadPaintMergeRight,
          overlay: roadOverlay,
          singleOverlay: roadSingleOverlay,
          singleStretch: paths.roadSingleStretch,
        },
        wallDrystone,
        wallBarrier,
        wallSeaWall,
        wallFence,
        trees,
      };
    })();
    seasonPromises.set(season, pending);
    // A season that failed to load is not kept, so it can be retried.
    pending.catch(() => {
      if (seasonPromises.get(season) === pending) seasonPromises.delete(season);
    });
  }
  return pending;
}

/** Load every reusable asset for one season. Failures degrade to procedural. */
export async function loadSceneAssets(season: SeasonId): Promise<SceneAssets> {
  const [common, seasonAssets] = await Promise.all([loadCommonAssets(), loadSeasonAssets(season)]);
  return { ...common, ...seasonAssets };
}
