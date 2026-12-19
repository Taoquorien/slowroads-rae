import { DoubleSide, MeshLambertMaterial, Texture } from "three";
import {
  TREE_FRAGMENT_ALPHATEST,
  TREE_FRAGMENT_LAMBERT,
  TREE_FRAGMENT_LIGHTS,
  TREE_FRAGMENT_MAP,
  TREE_FRAGMENT_NORMAL,
  TREE_FRAGMENT_PARS,
  TREE_FRAGMENT_SNOW,
  TREE_OUTGOING,
  TREE_VERTEX_PARS,
  TREE_VERTEX_PROJECT,
} from "./TreeShader";
import {
  TREE1_FRAGMENT_LAMBERT,
  TREE1_FRAGMENT_LIGHTS,
  TREE1_FRAGMENT_MAP,
  TREE1_FRAGMENT_NORMAL,
  TREE1_FRAGMENT_PARS,
  TREE1_VERTEX_PARS,
  TREE1_VERTEX_PROJECT,
} from "./TreeShaderType1";

/**
 * Near-tree materials recovered from the original bundle.
 *
 * Evidence: `DevMidlineGenerator.7013ef99.js` — `xr()` builds the two tree
 * materials as `MeshLambertMaterial`s (`K`), variant 0 with
 * `map = trees[0].d, normalMap = trees[0].n, alphaTest = 0.5` and variant 1
 * with `map = trees[1].d, alphaMap = trees[1].n, alphaTest = 0.4`, both
 * `DoubleSide` and `customProgramCacheKey: "tree"`. `hf()` swaps the season
 * maps and `oe`/`Mt` supply the dissolve, radiance, discolouration and shadow
 * uniforms. The shader chunks are recovered verbatim in `TreeShader.ts` and
 * `TreeShaderType1.ts`.
 */

export interface TreeMaterialTextures {
  /** `trees[n].d` atlas. */
  map: Texture;
  /** `trees[0].n` tangent-space normal map, or `trees[1].n` alpha map. */
  detail: Texture;
  /** Recovered `noise_fine` texture used for dissolve/discolouration. */
  noise: Texture;
}

export interface TreeMaterialOptions {
  /** Recovered `oe.radiance` — `lights.radiance / 2` (0 when the preset has no radiance). */
  radiance: number;
  /** Recovered `Mt` — the shared shadow-factor uniform. */
  shadowFactor: { value: number };
  /** Recovered season `effects.treeDiscolouration` (default 1). */
  discolourationFactor: number;
  /** Recovered season `effects.hasSnow`. */
  hasSnow: boolean;
  /**
   * Recovered `cf()` dissolve window (`oe.dissolveNear` / `Far` / `Interval`):
   * `far = lod1Horizon * 10`, `interval = floor(far * 0.3)`,
   * `near = far - interval`.
   */
  dissolveNear: number;
  dissolveFar: number;
  dissolveInterval: number;
}

export interface TreeMaterialHandles {
  material: MeshLambertMaterial;
  uniforms: {
    noiseMap: { value: Texture };
    dissolveNear: { value: number };
    dissolveFar: { value: number };
    dissolveInterval: { value: number };
    radiance: { value: number };
    discolourationFactor: { value: number };
    shadowFactor: { value: number };
    hasSnow: { value: boolean };
  };
}

export function createTreeMaterial(
  variant: 0 | 1,
  textures: TreeMaterialTextures,
  options: TreeMaterialOptions,
): TreeMaterialHandles {
  const withAlphaMap = variant === 1;
  const material = new MeshLambertMaterial({
    map: textures.map,
    // Variant 0 reads the detail map as a normal map, variant 1 as an alpha
    // map; only the one in use is passed, so three logs no undefined
    // parameter warning.
    ...(withAlphaMap ? { alphaMap: textures.detail } : { normalMap: textures.detail }),
    alphaTest: withAlphaMap ? 0.4 : 0.5,
    side: DoubleSide,
    forceSinglePass: true,
  });
  // `normalMapType` stays three's default TangentSpaceNormalMap (recovered `Ss`).
  material.customProgramCacheKey = () => "tree";

  const uniforms = {
    noiseMap: { value: textures.noise },
    dissolveNear: { value: options.dissolveNear },
    dissolveFar: { value: options.dissolveFar },
    dissolveInterval: { value: options.dissolveInterval },
    radiance: { value: options.radiance },
    discolourationFactor: { value: options.discolourationFactor },
    shadowFactor: options.shadowFactor,
    hasSnow: { value: options.hasSnow },
  };
  const outgoing =
    "vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;";

  material.onBeforeCompile = (shader) => {
    shader.uniforms.noiseMap = uniforms.noiseMap;
    shader.uniforms.dissolveNear = uniforms.dissolveNear;
    shader.uniforms.dissolveFar = uniforms.dissolveFar;
    shader.uniforms.dissolveInterval = uniforms.dissolveInterval;
    shader.uniforms.discolourationFactor = uniforms.discolourationFactor;
    shader.uniforms.shadowFactor = uniforms.shadowFactor;

    if (withAlphaMap) {
      shader.vertexShader = shader.vertexShader
        .replace("#include <uv_pars_vertex>", `#include <uv_pars_vertex>\n${TREE1_VERTEX_PARS}`)
        .replace("#include <project_vertex>", TREE1_VERTEX_PROJECT);
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <normal_fragment_begin>", TREE1_FRAGMENT_NORMAL)
        .replace("#include <uv_pars_fragment>", `#include <uv_pars_fragment>\n${TREE1_FRAGMENT_PARS}`)
        .replace("#include <map_fragment>", `#include <map_fragment>\n${TREE1_FRAGMENT_MAP}`)
        .replace("#include <lights_lambert_pars_fragment>", TREE1_FRAGMENT_LAMBERT)
        .replace("#include <lights_fragment_begin>", TREE1_FRAGMENT_LIGHTS)
        .replace(outgoing, TREE_OUTGOING);
    } else {
      shader.uniforms.radiance = uniforms.radiance;
      shader.uniforms.hasSnow = uniforms.hasSnow;
      shader.vertexShader = shader.vertexShader
        .replace("#include <uv_pars_vertex>", `#include <uv_pars_vertex>\n${TREE_VERTEX_PARS}`)
        .replace("#include <project_vertex>", TREE_VERTEX_PROJECT);
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <normal_fragment_begin>", TREE_FRAGMENT_NORMAL)
        .replace("#include <alphatest_fragment>", TREE_FRAGMENT_ALPHATEST)
        .replace("#include <uv_pars_fragment>", `#include <uv_pars_fragment>\n${TREE_FRAGMENT_PARS}`)
        .replace("#include <map_fragment>", `#include <map_fragment>\n${TREE_FRAGMENT_MAP}`)
        .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>\n${TREE_FRAGMENT_SNOW}`)
        .replace("#include <lights_lambert_pars_fragment>", TREE_FRAGMENT_LAMBERT)
        .replace("#include <lights_fragment_begin>", TREE_FRAGMENT_LIGHTS)
        .replace(outgoing, TREE_OUTGOING);
    }
  };

  return { material, uniforms };
}
