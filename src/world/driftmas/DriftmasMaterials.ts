import {
  ClampToEdgeWrapping,
  LinearSRGBColorSpace,
  MirroredRepeatWrapping,
  RepeatWrapping,
} from "three";
import type { IUniform, MeshBasicMaterial, MeshLambertMaterial, PointsMaterial, Texture, Vector3 } from "three";
import { installAtmosphere } from "../../environment/Atmosphere";
import { Vr } from "./assets";
import type { DriftmasGraphicsSettings, DriftmasMaterialStyle } from "./DriftmasStyle";
import { createDriftmasRoadMaterial } from "./materials/road";
import type { DriftmasRoadUniforms } from "./materials/road";
import {
  driftmasCameraPosition,
  driftmasNoiseFine,
  driftmasNoiseFiner,
  driftmasPlaceholder,
  driftmasShadowFactor,
  driftmasTexture,
  hexToGamma22Triple,
  hexToSrgbTriple,
  requestUniformsUpdate,
} from "./materials/shared";
import { createDriftmasCloudMaterial, createDriftmasSeaMaterial, createDriftmasSkyMaterial } from "./materials/sky";
import type { DriftmasCloudUniforms, DriftmasSeaUniforms } from "./materials/sky";
import { createDriftmasSnowSprayMaterial } from "./materials/snowSpray";
import { createDriftmasTerrainMaterial } from "./materials/terrain";
import type { DriftmasTerrainUniforms } from "./materials/terrain";
import { createDriftmasImposterMaterial, createDriftmasTreeMaterials, createDriftmasTreeUniforms } from "./materials/trees";
import type { DriftmasImposterUniforms, DriftmasTreeUniforms } from "./materials/trees";
import { createDriftmasBushMaterial, createDriftmasGrassMaterial } from "./materials/vegetation";
import type { DriftmasBushUniforms, DriftmasGrassUniforms } from "./materials/vegetation";
import {
  createDriftmasBridgeMaterial,
  createDriftmasBridgeShadowMaterial,
  createDriftmasDriftmasMarkerMaterials,
  createDriftmasMarkerMaterials,
  createDriftmasSignMaterial,
  createDriftmasWallMaterials,
} from "./materials/walls";
import type { DriftmasDriftmasMarkerMaterials, DriftmasMarkerMaterials } from "./materials/walls";

/**
 * Every Driftmas material, the uniforms they share and the three update
 * functions that drive them.
 *
 * Recovered from `DriftmasMidlineGenerator.13fc1bad.js`: `Bn` (`:4630-4635`),
 * `Zr` (`:4636-4720`), `Kr` (`:4721-4723`), `qr` (`:4724-4741`) and the
 * materials at `:4742-5330`. The original builds the materials when the module
 * loads and `Ae` (single-track road) is set by the road generator before `Zr`
 * runs; here the materials are built by `createDriftmasMaterials` and the flag
 * is passed in or set with `setSingleTrack`.
 */

/** Recovered `pt`. */
const DRIFTMAS_SEASONS = ["winter"];

export interface DriftmasMaterials {
  terrain: MeshLambertMaterial;
  road: MeshLambertMaterial;
  sky: MeshBasicMaterial;
  clouds: MeshBasicMaterial;
  sea: MeshBasicMaterial;
  /** `[conifer, broadleaf]` — recovered `Re`. */
  trees: [MeshLambertMaterial, MeshLambertMaterial];
  imposters: MeshLambertMaterial;
  grass: MeshLambertMaterial;
  bushes: MeshLambertMaterial;
  barrier: MeshLambertMaterial;
  seaWall: MeshLambertMaterial;
  fence: MeshLambertMaterial;
  drystone: MeshLambertMaterial;
  drystoneOuter: MeshLambertMaterial;
  markers: DriftmasMarkerMaterials;
  driftmasMarkers: DriftmasDriftmasMarkerMaterials;
  signs: MeshLambertMaterial;
  bridge: MeshLambertMaterial;
  /** Recovered `ao`: the shadow strip under a bridge. */
  bridgeShadow: MeshBasicMaterial;
  /** Recovered `f2` (`SettingsManager.a31845d6.js:33540`). */
  snowSpray: PointsMaterial;

  treeUniforms: DriftmasTreeUniforms;
  terrainUniforms: DriftmasTerrainUniforms;
  roadUniforms: DriftmasRoadUniforms;
  cloudUniforms: DriftmasCloudUniforms;
  seaUniforms: DriftmasSeaUniforms;
  imposterUniforms: DriftmasImposterUniforms;
  grassUniforms: DriftmasGrassUniforms;
  bushUniforms: DriftmasBushUniforms;
  /** Refreshed from the camera before each draw of the terrain, imposters, grass and bushes. */
  cameraPosition: IUniform<Vector3>;
  shadowFactor: IUniform<number>;

  placeholder: Texture;
  noiseFine: Texture;
  noiseFiner: Texture;
  /** Recovered `Gn` (`v(Vr, 1)`): exported by the original, read by no material. */
  unusedNoise: Texture;

  /** Recovered `Bn`: installs the fog chunks. Must run before a fog-enabled material compiles. */
  registerFogChunks: () => void;
  /** Recovered `Zr(season, style)`. */
  applySeason: (season: string, style: DriftmasMaterialStyle) => void;
  /** Recovered `Kr(detail)` followed by `qr(viewDistance)`. */
  applyGraphics: (graphics: DriftmasGraphicsSettings) => void;
  /** Recovered `$r(depth, waves)`. */
  configureSea: (depth?: boolean, waves?: boolean) => void;
  /** Recovered `Ae`. */
  setSingleTrack: (singleTrack: boolean) => void;
}

export interface DriftmasMaterialsOptions {
  /** Recovered `Ae`: the road generator sets it when the road is narrower than 3.2 m. */
  singleTrack?: boolean;
}

export function createDriftmasMaterials(options: DriftmasMaterialsOptions = {}): DriftmasMaterials {
  let singleTrack = options.singleTrack ?? false;

  const terrain = createDriftmasTerrainMaterial();
  const road = createDriftmasRoadMaterial(terrain.uniforms);
  const sky = createDriftmasSkyMaterial();
  const clouds = createDriftmasCloudMaterial();
  const sea = createDriftmasSeaMaterial();
  const treeUniforms = createDriftmasTreeUniforms();
  const trees = createDriftmasTreeMaterials(treeUniforms);
  const imposters = createDriftmasImposterMaterial(treeUniforms);
  const grass = createDriftmasGrassMaterial(terrain.uniforms);
  const bushes = createDriftmasBushMaterial(terrain.uniforms);
  const walls = createDriftmasWallMaterials();
  const markers = createDriftmasMarkerMaterials();
  const driftmasMarkers = createDriftmasDriftmasMarkerMaterials();
  const signs = createDriftmasSignMaterial();
  const bridge = createDriftmasBridgeMaterial();
  const bridgeShadow = createDriftmasBridgeShadowMaterial();
  const snowSpray = createDriftmasSnowSprayMaterial();

  const terrainUniforms = terrain.uniforms;
  const roadUniforms = road.uniforms;
  const cloudUniforms = clouds.uniforms;
  const seaUniforms = sea.uniforms;
  const imposterUniforms = imposters.uniforms;
  const grassUniforms = grass.uniforms;
  const bushUniforms = bushes.uniforms;

  const applySeason = (season: string, style: DriftmasMaterialStyle): void => {
    const { maps, colours, foliage, ground, effects, lights, water } = style;
    const cloudsStyle = style.clouds;

    terrainUniforms.seasonIndex.value =
      DRIFTMAS_SEASONS.length === 2 && season === "winter" ? 3 : DRIFTMAS_SEASONS.indexOf(season);
    terrainUniforms.grassMap.value = driftmasTexture(maps.grass, 4);
    terrainUniforms.forestMap.value = driftmasTexture(maps.forest);
    terrainUniforms.heatherMap.value = driftmasTexture(maps.heather);
    terrainUniforms.gravelMap.value = driftmasTexture(maps.gravel);
    terrainUniforms.sandMap.value = driftmasTexture(maps.sand);
    terrainUniforms.rockMap.value = driftmasTexture(maps.rock);
    terrainUniforms.rockMapBump.value = driftmasTexture(maps.rockBump, 4, RepeatWrapping, LinearSRGBColorSpace);
    terrainUniforms.grassColA.value = hexToGamma22Triple(ground.grassColA);
    terrainUniforms.grassColB.value = hexToGamma22Triple(ground.grassColB);
    terrainUniforms.peakColA.value = hexToGamma22Triple(ground.peakColA);
    terrainUniforms.peakColB.value = hexToGamma22Triple(ground.peakColB);
    terrainUniforms.fieldDiscolouration.value = hexToSrgbTriple(ground.fieldDiscolouration);
    terrainUniforms.radiance.value = lights.radiance ?? 0;
    terrain.material.displacementMap = terrainUniforms.rockMapBump.value;
    terrainUniforms.roadCol.value = hexToGamma22Triple(colours.road);
    terrainUniforms.fresnelIntensity.value = lights.fresnelFactor ?? 1;
    requestUniformsUpdate(terrain.material);

    grass.material.map = driftmasTexture(maps.grassSprites, 4, ClampToEdgeWrapping);
    bushes.material.map = driftmasTexture(maps.bushes, 2, ClampToEdgeWrapping);

    if (singleTrack) {
      road.material.map = driftmasTexture(maps.roadSingle, 8);
      roadUniforms.useShadowBlend.value = !!maps.roadSingleShadow;
      roadUniforms.shadowMap.value = maps.roadSingleShadow ? driftmasTexture(maps.roadSingleShadow, 8) : undefined;
      roadUniforms.useBridgeBlend.value = !!maps.roadSingleBridge;
      roadUniforms.bridgeMap.value = maps.roadSingleBridge ? driftmasTexture(maps.roadSingleBridge, 8) : undefined;
    } else {
      road.material.map = driftmasTexture(maps.road, 16);
      roadUniforms.useShadowBlend.value = !!maps.roadShadow;
      roadUniforms.shadowMap.value = maps.roadShadow ? driftmasTexture(maps.roadShadow, 8) : undefined;
      roadUniforms.useBridgeBlend.value = !!maps.roadBridge;
      roadUniforms.bridgeMap.value = maps.roadBridge ? driftmasTexture(maps.roadBridge, 8) : undefined;
    }

    treeUniforms.radiance.value = lights.radiance ? lights.radiance / 2 : 0;
    treeUniforms.discolourationFactor.value = effects.treeDiscolouration ? effects.treeDiscolouration : 1;
    treeUniforms.hasSnow.value = !!effects.hasSnow;

    imposters.material.map = driftmasTexture(maps.imposterMap, 0, ClampToEdgeWrapping);
    imposterUniforms.mapB.value = driftmasTexture(maps.imposterMapB, 0, ClampToEdgeWrapping);
    imposters.material.normalMap = driftmasTexture(maps.imposterNorm, 0, ClampToEdgeWrapping, LinearSRGBColorSpace);
    imposterUniforms.normalMapB.value = driftmasTexture(maps.imposterNormB, 1, ClampToEdgeWrapping, LinearSRGBColorSpace);
    requestUniformsUpdate(imposters.material);
    imposters.material.alphaTest = foliage.imposterAlphaTest;

    for (let r = 0; r < 2; r++) {
      const index = r === 0 ? 0 : 1;
      const wrap = r === 0 ? ClampToEdgeWrapping : RepeatWrapping;
      const tree = trees[index];
      const entry = maps.trees[index];
      tree.map = driftmasTexture(entry.d, 4, wrap);
      if (r === 0) tree.normalMap = driftmasTexture(entry.n, 4, wrap, LinearSRGBColorSpace);
      else tree.alphaMap = driftmasTexture(entry.n, 4, wrap);
    }

    grass.material.alphaTest = foliage.grassAlphaTest;
    bushes.material.alphaTest = foliage.bushAlphaTest;

    sea.material.color.setHex(water.base);
    seaUniforms.body.value.setHex(water.body);
    seaUniforms.highlight.value.setHex(water.highlight);

    clouds.material.map = driftmasTexture(maps.clouds, 4, RepeatWrapping, LinearSRGBColorSpace);
    cloudUniforms.highlight.value.setHex(cloudsStyle.highlight);
    cloudUniforms.lowlight.value.setHex(cloudsStyle.lowlight);
    cloudUniforms.shelfHeight0.value = cloudsStyle.shelfHeight0;
    cloudUniforms.shelfHeight1.value = cloudsStyle.shelfHeight1;
    cloudUniforms.skyScale0.value = cloudsStyle.skyScale0;
    cloudUniforms.skyScale1.value = cloudsStyle.skyScale1;
    cloudUniforms.mode.value = cloudsStyle.mode;

    walls.barrier.map = driftmasTexture(maps.walls.barrier, 8, RepeatWrapping);
    walls.barrier.normalMap = driftmasTexture(maps.walls.barrierNorm, 8, RepeatWrapping, LinearSRGBColorSpace);
    walls.seaWall.map = driftmasTexture(maps.walls.seaWall, 8, MirroredRepeatWrapping);
    walls.fence.map = driftmasTexture(maps.walls.fence, 8, RepeatWrapping);
    walls.fence.normalMap = driftmasTexture(maps.walls.fenceNorm, 8, RepeatWrapping, LinearSRGBColorSpace);
    walls.drystone.map = driftmasTexture(maps.walls.drystone, 8, RepeatWrapping);
    walls.drystoneOuter.map = walls.drystone.map;
    bridge.map = driftmasTexture(maps.bridge, 0, MirroredRepeatWrapping);

    signs.emissiveIntensity = Math.min(lights.sun.intensity / 20, 0.5);
    driftmasShadowFactor.value = effects?.shadowFactor ?? 1;
  };

  const applyGraphics = (graphics: DriftmasGraphicsSettings): void => {
    const { detail, viewDistance } = graphics;
    // Recovered `Kr`.
    sea.configure(detail.sea.depth, detail.sea.waves);
    // Recovered `qr`.
    treeUniforms.dissolveFar.value = viewDistance.lod1Horizon * 10;
    treeUniforms.dissolveInterval.value = Math.floor(viewDistance.lod1Horizon * 10 * 0.3);
    treeUniforms.dissolveNear.value = treeUniforms.dissolveFar.value - treeUniforms.dissolveInterval.value;
    imposterUniforms.dissolveFar.value = treeUniforms.dissolveNear.value + treeUniforms.dissolveInterval.value * 0.6;
    imposterUniforms.dissolveInterval.value = treeUniforms.dissolveInterval.value;
    imposterUniforms.dissolveNear.value = imposterUniforms.dissolveFar.value - imposterUniforms.dissolveInterval.value;
    grassUniforms.sproutFar.value = (viewDistance.lod1Horizon * 12.5) ** 2;
    grassUniforms.sproutNear.value = (viewDistance.lod1Horizon * 12.5 * 0.5) ** 2;
    bushUniforms.sproutFar.value = grassUniforms.sproutFar.value;
    bushUniforms.sproutNear.value = grassUniforms.sproutNear.value;
    cloudUniforms.altitude.value = viewDistance.cloudAltitude;
    terrainUniforms.sinkDist.value = viewDistance.lod0Horizon;
  };

  return {
    terrain: terrain.material,
    road: road.material,
    sky,
    clouds: clouds.material,
    sea: sea.material,
    trees,
    imposters: imposters.material,
    grass: grass.material,
    bushes: bushes.material,
    barrier: walls.barrier,
    seaWall: walls.seaWall,
    fence: walls.fence,
    drystone: walls.drystone,
    drystoneOuter: walls.drystoneOuter,
    markers,
    driftmasMarkers,
    signs,
    bridge,
    bridgeShadow,
    snowSpray,

    treeUniforms,
    terrainUniforms,
    roadUniforms,
    cloudUniforms,
    seaUniforms,
    imposterUniforms,
    grassUniforms,
    bushUniforms,
    cameraPosition: driftmasCameraPosition,
    shadowFactor: driftmasShadowFactor,

    placeholder: driftmasPlaceholder,
    noiseFine: driftmasNoiseFine,
    noiseFiner: driftmasNoiseFiner,
    unusedNoise: driftmasTexture(Vr, 1),

    registerFogChunks: () => {
      installAtmosphere();
    },
    applySeason,
    applyGraphics,
    configureSea: sea.configure,
    setSingleTrack: (value: boolean) => {
      singleTrack = value;
    },
  };
}
