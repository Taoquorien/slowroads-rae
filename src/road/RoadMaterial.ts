import { MeshLambertMaterial, Vector3, type Texture } from "three";
import { TERRAIN_LIGHTS } from "../terrain/TerrainShader";
import { ROAD_FRAGMENT_BODY, ROAD_FRAGMENT_PARS, ROAD_VERTEX_BODY, ROAD_VERTEX_PARS } from "./RoadShader";

/**
 * Road surface material.
 *
 * Evidence: `DevMidlineGenerator.7013ef99.js:22411-22471` (material `Y`) and
 * the season wiring `hf()` at 22233-22246. The original is a Lambert material
 * with `alphaTest: 0.75`; its paint, overlay, bridge and shadow uniforms live
 * in `userData` so that a season change can rebind the maps. `radiance`,
 * `fresnelIntensity` and `shadowFactor` are the same uniform objects the
 * terrain material uses, and the lighting is the shadow-aware
 * `lights_fragment_begin_shadow` chunk.
 */

export interface RoadTextureSet {
  /** Recovered `maps.road.base` (or `maps.roadSingle.base` on narrow roads). */
  base: Texture | null;
  dashed: Texture | null;
  solid: Texture | null;
  solidLeft: Texture | null;
  solidRight: Texture | null;
  mergeLeft: Texture | null;
  mergeRight: Texture | null;
  /** Recovered `maps.road.overlay`: leaf litter under trees (spring/autumn). */
  overlay: Texture | null;
  /** Recovered `maps.road*.stretch`; `2` for the single-track maps. */
  stretch: number;
}

export interface RoadMaterialOptions {
  textures: RoadTextureSet;
  /** Recovered `hasPaint`: `!!maps.road.paintDashed`. */
  hasPaint: boolean;
  /** Recovered `lights.radiance`, shared with the terrain material. */
  radiance: number;
  /** Recovered `lights.fresnelFactor`, shared with the terrain material. */
  fresnelIntensity: number;
  /** Recovered `Mt`: the shared shadow factor uniform object. */
  shadowFactor: { value: number };
}

/** The uniform objects the recovered material keeps in `userData`. */
export interface RoadMaterialUniforms {
  hasPaint: { value: boolean };
  dashedMap: { value: Texture | null };
  solidMap: { value: Texture | null };
  solidLeftMap: { value: Texture | null };
  solidRightMap: { value: Texture | null };
  mergeLeftMap: { value: Texture | null };
  mergeRightMap: { value: Texture | null };
  textureStretch: { value: number };
  overlayMap: { value: Texture | null };
  hasOverlay: { value: boolean };
  radiance: { value: number };
  fresnelIntensity: { value: number };
  /** Reconstruction-only: stands in for `cameraPosition` (see `RoadShader`). */
  roadCameraPos: { value: Vector3 };
}

export function createRoadMaterial(options: RoadMaterialOptions): MeshLambertMaterial {
  const { textures } = options;
  const material = new MeshLambertMaterial({ map: textures.base, alphaTest: 0.75 });
  const uniforms: RoadMaterialUniforms = {
    hasPaint: { value: options.hasPaint },
    dashedMap: { value: textures.dashed },
    solidMap: { value: textures.solid },
    solidLeftMap: { value: textures.solidLeft },
    solidRightMap: { value: textures.solidRight },
    mergeLeftMap: { value: textures.mergeLeft },
    mergeRightMap: { value: textures.mergeRight },
    textureStretch: { value: textures.stretch },
    overlayMap: { value: textures.overlay },
    hasOverlay: { value: !!textures.overlay },
    radiance: { value: options.radiance },
    fresnelIntensity: { value: options.fresnelIntensity },
    roadCameraPos: { value: new Vector3() },
  };
  material.userData = uniforms;

  material.onBeforeCompile = (shader) => {
    shader.uniforms.fresnelIntensity = uniforms.fresnelIntensity;
    shader.uniforms.radiance = uniforms.radiance;
    shader.uniforms.overlayMap = uniforms.overlayMap;
    shader.uniforms.hasOverlay = uniforms.hasOverlay;
    shader.uniforms.textureStretch = uniforms.textureStretch;
    shader.uniforms.hasPaint = uniforms.hasPaint;
    shader.uniforms.dashedMap = uniforms.dashedMap;
    shader.uniforms.mergeLeftMap = uniforms.mergeLeftMap;
    shader.uniforms.mergeRightMap = uniforms.mergeRightMap;
    shader.uniforms.solidMap = uniforms.solidMap;
    shader.uniforms.solidLeftMap = uniforms.solidLeftMap;
    shader.uniforms.solidRightMap = uniforms.solidRightMap;
    shader.uniforms.shadowFactor = options.shadowFactor;
    shader.uniforms.roadCameraPos = uniforms.roadCameraPos;

    shader.vertexShader = shader.vertexShader
      .replace("#include <displacementmap_pars_vertex>", `#include <displacementmap_pars_vertex>\n${ROAD_VERTEX_PARS}`)
      .replace("#include <displacementmap_vertex>", `#include <displacementmap_vertex>\n${ROAD_VERTEX_BODY}`);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <map_pars_fragment>",
        `#include <map_pars_fragment>\nuniform vec3 roadCameraPos;\n${ROAD_FRAGMENT_PARS}`,
      )
      .replace("#include <map_fragment>", ROAD_FRAGMENT_BODY)
      .replace("#include <lights_fragment_begin>", TERRAIN_LIGHTS)
      .replace(
        "vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;",
        "vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + reflectedLight.directDiffuse * totalEmissiveRadiance;",
      );
  };
  material.customProgramCacheKey = () => "road";
  return material;
}
