import { LinearSRGBColorSpace, RepeatWrapping } from "three";
import type { MeshBasicMaterial, MeshLambertMaterial, MeshStandardMaterial, Texture } from "three";
import { installAtmosphere } from "../../environment/Atmosphere";
import type { OffWorldStyle } from "./styleTable";
import { createOffWorldDustSprayMaterial } from "./materials/dustSpray";
import type { OffWorldDustSprayMaterial } from "./materials/dustSpray";
import { createOffWorldBarrierMaterial, createOffWorldMarkerMaterials, createOffWorldRoadMaterial, createOffWorldRubbleMaterial } from "./materials/surfaces";
import type { OffWorldMarkerMaterials } from "./materials/surfaces";
import { hexToGamma22Quad, offworldEarthrise, offworldNoiseFine, offworldNoiseFiner, offworldPlaceholder, offworldTexture } from "./materials/shared";
import { createOffWorldCloudMaterial, createOffWorldEarthriseMaterial, createOffWorldSkyMaterial } from "./materials/sky";
import type { OffWorldCloudUniforms } from "./materials/sky";
import { createOffWorldTerrainMaterial } from "./materials/terrain";
import type { OffWorldTerrainUniforms } from "./materials/terrain";

/**
 * Every Off-World material, the uniforms they share and the functions that
 * drive them.
 *
 * Recovered from `SettingsManager.a31845d6.js:16702-16905`: the textures
 * `gt`/`ch`/`mh`/`zh`, the fog-chunk installer `wh`, the style update `Ah`,
 * the graphics update `vh`, and the materials `$` (terrain), `g9` (road),
 * `Q8` (sky plane), `z0` (clouds), `O9` (barrier), `b3` (markers), `C3`
 * (rubble), `yh` (earthrise) and `x2` (dust spray).
 *
 * The original builds these when the module loads; here they are built by
 * `createOffWorldMaterials`, one set per world.
 */

export interface OffWorldMaterials {
  /** Recovered `$`: the terrain. */
  terrain: MeshStandardMaterial;
  /** Recovered `g9`: the road surface. */
  road: MeshLambertMaterial;
  /** Recovered `Q8`: the far back plane (a child of the camera). */
  sky: MeshBasicMaterial;
  /** Recovered `z0`: the cloud shelves. */
  clouds: MeshBasicMaterial;
  /** Recovered `yh`: the earthrise plane. */
  earthrise: MeshBasicMaterial;
  /** Recovered `O9`: the barrier strip. */
  barrier: MeshLambertMaterial;
  /** Recovered `b3`: the roadside marker object's materials. */
  markers: OffWorldMarkerMaterials;
  /** Recovered `C3`: the rubble instances. */
  rubble: MeshLambertMaterial;
  /** Recovered `x2`: the dust spray points. */
  dustSpray: OffWorldDustSprayMaterial;

  terrainUniforms: OffWorldTerrainUniforms;
  cloudUniforms: OffWorldCloudUniforms;

  placeholder: Texture;
  noiseFine: Texture;
  noiseFiner: Texture;
  earthriseTexture: Texture;

  /** Recovered `wh`: installs the fog chunks. Must run before a fog-enabled material compiles. */
  registerFogChunks: () => void;
  /** Recovered `Ah(season, style)`: repoints every map and colour at the style. */
  applyStyle: (style: OffWorldStyle) => void;
  /** Recovered `vh(viewDistancePreset)`: the cloud altitude and the terrain sink distance. */
  applyGraphics: (graphics: { cloudAltitude: number; lod0Horizon: number }) => void;
}

export function createOffWorldMaterials(): OffWorldMaterials {
  const terrain = createOffWorldTerrainMaterial();
  const cloud = createOffWorldCloudMaterial();
  const sky = createOffWorldSkyMaterial();
  const earthrise = createOffWorldEarthriseMaterial();
  const road = createOffWorldRoadMaterial();
  const barrier = createOffWorldBarrierMaterial();
  const markers = createOffWorldMarkerMaterials();
  const rubble = createOffWorldRubbleMaterial();
  const dustSpray = createOffWorldDustSprayMaterial();

  const applyStyle = (style: OffWorldStyle): void => {
    const u = terrain.uniforms;
    u.surfaceMap.value = offworldTexture(style.maps.surface, 8);
    u.surfaceBump.value = offworldTexture(style.maps.surfaceBump, 8, undefined, LinearSRGBColorSpace);
    u.shaleMap.value = offworldTexture(style.maps.shale, 8);
    u.shaleBump.value = offworldTexture(style.maps.shaleBump, 8, undefined, LinearSRGBColorSpace);
    u.rockMap.value = offworldTexture(style.maps.rock, 8);
    u.rockBump.value = offworldTexture(style.maps.rockBump, 8, undefined, LinearSRGBColorSpace);
    u.cliffMap.value = offworldTexture(style.maps.cliff, 8);
    u.cliffBump.value = offworldTexture(style.maps.cliffBump, 8, undefined, LinearSRGBColorSpace);
    u.colA.value = hexToGamma22Quad(style.colours.groundA);
    u.colB.value = hexToGamma22Quad(style.colours.groundB);
    u.colC.value = hexToGamma22Quad(style.colours.groundC);
    u.colRoad.value = hexToGamma22Quad(style.colours.road);
    u.colCliff.value = hexToGamma22Quad(style.colours.cliff);
    u.fresnelIntensity.value = style.lights.fresnelFactor;
    terrain.material.displacementMap = u.rockBump.value ?? undefined;
    u.roadMask.value = offworldTexture(style.maps.road, 16);
    cloud.material.map = offworldTexture(style.maps.clouds);
    // Absent cloud fields stay `undefined` as in the original (the moon and Mars have no clouds).
    cloud.uniforms.highlight.value.setHex(style.clouds.highlight as number);
    cloud.uniforms.lowlight.value.setHex(style.clouds.lowlight as number);
    cloud.uniforms.shelfHeight0.value = style.clouds.shelfHeight0 as number;
    cloud.uniforms.shelfHeight1.value = style.clouds.shelfHeight1 as number;
    cloud.uniforms.skyScale0.value = style.clouds.skyScale0 as number;
    cloud.uniforms.skyScale1.value = style.clouds.skyScale1 as number;
    road.map = offworldTexture(style.maps.road, 16);
    road.color.setHex(style.colours.road);
    barrier.map = offworldTexture(style.maps.walls.barrier, 8, RepeatWrapping);
    rubble.map = offworldTexture(style.maps.objects.rubble, 1);
    rubble.color.setHex(style.colours.rubble);
  };

  return {
    terrain: terrain.material,
    road,
    sky,
    clouds: cloud.material,
    earthrise,
    barrier,
    markers,
    rubble,
    dustSpray,
    terrainUniforms: terrain.uniforms,
    cloudUniforms: cloud.uniforms,
    placeholder: offworldPlaceholder,
    noiseFine: offworldNoiseFine,
    noiseFiner: offworldNoiseFiner,
    earthriseTexture: offworldEarthrise,
    registerFogChunks: installAtmosphere,
    applyStyle,
    applyGraphics: ({ cloudAltitude, lod0Horizon }) => {
      cloud.uniforms.altitude.value = cloudAltitude;
      terrain.uniforms.sinkDist.value = lod0Horizon;
    },
  };
}
