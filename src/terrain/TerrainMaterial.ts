import { Color, MeshLambertMaterial, Texture, Vector3 } from "three";
import type { SeasonPalette } from "../environment/Seasons";
import {
  TERRAIN_FRAGMENT_BODY,
  TERRAIN_FRAGMENT_FRESNEL,
  TERRAIN_FRAGMENT_FRESNEL_PARS,
  TERRAIN_FRAGMENT_PARS,
  TERRAIN_LIGHTS,
  TERRAIN_VERTEX_BODY,
  TERRAIN_VERTEX_FRESNEL_PARS,
  TERRAIN_VERTEX_PARS,
} from "./TerrainShader";

/**
 * Terrain ground material.
 *
 * Evidence: the in-game terrain material `F` in `DevMidlineGenerator.7013ef99.js`
 * (lines 16850-17470, 20600-20790) and its `onBeforeCompile` hook. The original
 * is a Lambert material that replaces the displacement-map vertex chunks and the
 * map fragment chunks with the recovered ground shader:
 *
 * - world-space UVs (`world / 10`, `world / 100`, `world / 500`, `world / 4000`)
 *   sample the grass, detail and variation maps; `fadeFine` (`noise_fine`)
 *   drives the grass/peak colour mix and the field mow lines;
 * - per-vertex `roadProximity` selects the road/gravel/rock transitions, and
 *   `treeMask` (from `getShadowDensityAt`) darkens both the directional light
 *   (`directLight.color *= 1 - vShadow`) and ambient
 *   (`irradiance *= 1.75 - max(0.75, vShadow)`);
 * - sand, forest, heather and cliff (steepness) branches blend with the
 *   recovered `terrainBlend` height-weighted blend;
 * - the sun displacement is applied only within 16 m of the road;
 * - the fresnel term lightens grazing ridges and darkens steep faces;
 * - the outgoing light adds `directDiffuse * texelColor * radiance`.
 *
 * The material is shared by every streamed tile. `terrainCameraPos` feeds the
 * fresnel term because three r155 does not upload `cameraPosition` to Lambert
 * materials (`GameApplication` updates it each frame).
 */

export interface TerrainTextures {
  /** Recovered `maps.grass`, sampled at world / 10. */
  grass: Texture | null;
  sand: Texture | null;
  rock: Texture | null;
  /** Recovered `maps.rockBump`: displacement and rock alpha. */
  rockBump: Texture | null;
  gravel: Texture | null;
  forest: Texture | null;
  heather: Texture | null;
  detailNear: Texture | null;
  detailFar: Texture | null;
  variation: Texture | null;
  /** Recovered `fadeFine` (`noise_fine`). */
  noise: Texture | null;
}

export interface TerrainMaterialOptions {
  palette: SeasonPalette;
  textures: TerrainTextures;
  /** Recovered `lights.radiance` (ground emissive scale). */
  radiance: number;
  /** Recovered `lights.fresnelFactor`. */
  fresnelFactor: number;
  /**
   * Recovered `lod0Horizon`: the overlap sink distance, set from the view
   * distance preset (`$.userData.sinkDist.value = c.lod0Horizon`). There is no
   * default in the original — the caller always supplies it.
   */
  sinkDist: number;
}

/**
 * The uniform objects the recovered material binds. They are created once, so
 * a live style change (`hf()` in the original) rewrites their values in place
 * and the next frame uploads them — three r155 re-uploads a material's
 * uniforms every time the material is bound.
 */
export interface TerrainMaterialUniforms {
  grassMap: { value: Texture | null };
  sandMap: { value: Texture | null };
  rockMap: { value: Texture | null };
  rockMapBump: { value: Texture | null };
  gravelMap: { value: Texture | null };
  forestMap: { value: Texture | null };
  heatherMap: { value: Texture | null };
  detailNearMap: { value: Texture | null };
  detailFarMap: { value: Texture | null };
  grassVariationMap: { value: Texture | null };
  /** Recovered `fadeFine` (`noise_fine`). */
  fadeFine: { value: Texture | null };
  /**
   * The recovered vertex chunk declares its own `displacementMap` uniform (the
   * surface displacement uses the rock bump map, not three's displacement path).
   */
  displacementMap: { value: Texture | null };
  roadCol: { value: Color };
  grassColA: { value: Color };
  grassColB: { value: Color };
  peakColA: { value: Color };
  peakColB: { value: Color };
  fieldDiscolouration: { value: Color };
  fresnelIntensity: { value: number };
  radiance: { value: number };
  sinkDist: { value: number };
  /** Recovered `a5.userData.vehicleIndex`: the vehicle's midline index. */
  vehicleIndex: { value: number };
  shadowFactor: { value: number };
  seasonIndex: { value: number };
  terrainCameraPos: { value: Vector3 };
}

export function createTerrainMaterial(options: TerrainMaterialOptions): MeshLambertMaterial {
  const { palette, textures, radiance, fresnelFactor, sinkDist } = options;
  const material = new MeshLambertMaterial({ fog: true });

  const uniforms: TerrainMaterialUniforms = {
    grassMap: { value: textures.grass },
    sandMap: { value: textures.sand },
    rockMap: { value: textures.rock },
    rockMapBump: { value: textures.rockBump },
    gravelMap: { value: textures.gravel },
    forestMap: { value: textures.forest },
    heatherMap: { value: textures.heather },
    detailNearMap: { value: textures.detailNear },
    detailFarMap: { value: textures.detailFar },
    grassVariationMap: { value: textures.variation },
    fadeFine: { value: textures.noise },
    displacementMap: { value: textures.rockBump },
    roadCol: { value: new Color(palette.roadColour) },
    grassColA: { value: new Color(palette.groundGrassA) },
    grassColB: { value: new Color(palette.groundGrassB) },
    peakColA: { value: new Color(palette.groundPeakA) },
    peakColB: { value: new Color(palette.groundPeakB) },
    fieldDiscolouration: { value: new Color(palette.fieldDiscolouration) },
    fresnelIntensity: { value: fresnelFactor },
    radiance: { value: radiance },
    sinkDist: { value: sinkDist },
    vehicleIndex: { value: 0 },
    shadowFactor: { value: palette.shadowFactor },
    seasonIndex: { value: palette.seasonIndex },
    terrainCameraPos: { value: new Vector3() },
  };
  material.userData.terrainUniforms = uniforms;
  material.userData.terrainCameraPos = uniforms.terrainCameraPos;
  material.userData.vehicleIndex = uniforms.vehicleIndex;

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <displacementmap_pars_vertex>",
        TERRAIN_VERTEX_PARS + TERRAIN_VERTEX_FRESNEL_PARS,
      )
      .replace("#include <displacementmap_vertex>", TERRAIN_VERTEX_BODY)
      // The recovered body computes `gl_Position` itself.
      .replace("#include <project_vertex>", "");

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <map_pars_fragment>",
        // `cameraPosition` in the recovered fresnel term is redirected to this
        // uniform (three r155 does not upload it for Lambert materials).
        "uniform vec3 terrainCameraPos;\n" + TERRAIN_FRAGMENT_PARS + TERRAIN_FRAGMENT_FRESNEL_PARS,
      )
      .replace("#include <map_fragment>", TERRAIN_FRAGMENT_BODY + TERRAIN_FRAGMENT_FRESNEL)
      // The shadow-aware lighting chunk darkens the sun by `treeMask`.
      .replace("#include <lights_fragment_begin>", TERRAIN_LIGHTS)
      .replace(
        "vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;",
        "vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + reflectedLight.directDiffuse * totalEmissiveRadiance;",
      );
  };
  material.customProgramCacheKey = () => "terrain";
  return material;
}
