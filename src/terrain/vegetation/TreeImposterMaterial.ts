import { MeshLambertMaterial, Texture } from "three";
import { TREE_FRAGMENT_NORMAL } from "./TreeShader";
import {
  IMPOSTER_FRAGMENT_LIGHTS,
  IMPOSTER_FRAGMENT_MAP,
  IMPOSTER_FRAGMENT_NORMAL_MAPS,
  IMPOSTER_FRAGMENT_PARS,
  IMPOSTER_VERTEX_BEGIN,
  IMPOSTER_VERTEX_BEGIN_NORMAL,
  IMPOSTER_VERTEX_NORMAL,
  IMPOSTER_VERTEX_PARS,
  IMPOSTER_VERTEX_PROJECT,
} from "./TreeImposterShader";

/**
 * Far-tree imposter material recovered from the original bundle.
 *
 * Evidence: `DevMidlineGenerator.7013ef99.js` — `ae` is a `MeshLambertMaterial`
 * with `map`/`normalMap`, `alphaTest = foliage.imposterAlphaTest` (0.6) and the
 * recovered billboard shader (`_u`, `ku`, `Pu`, `Eu`, `Nu`, `Ou`, `Bu`, `Uu`,
 * `Hu`; `Pr` is the shared tree normal chunk). `hf()` binds the season
 * imposter atlases, `cf()` derives the dissolve window from `lod1Horizon`.
 *
 * The original three build uploads `cameraPosition` for Lambert materials
 * (`material.needsCameraPosition`); stock r155 only does that for shader,
 * phong, toon, standard and env-mapped materials. The shader's uses of
 * `cameraPosition` are therefore redirected to `treeCameraPos`, which the
 * application copies from the live camera every frame
 * (`GameApplication.vegetationCameraUniforms`).
 */

export interface TreeImposterTextures {
  /** Recovered `maps.imposterMap` (type 0 atlas). */
  map: Texture;
  /** Recovered `maps.imposterMapB` (type 1 atlas). */
  mapB: Texture;
  /** Recovered `maps.imposterNorm` (type 0 normals). */
  normal: Texture;
  /** Recovered `maps.imposterNormB` (type 1 normals). */
  normalB: Texture;
  /** Recovered `noise_fine` texture. */
  noise: Texture;
}

export interface TreeImposterOptions {
  /** `oe.radiance` — recovered `lights.radiance / 2`. */
  radiance: number;
  /** Recovered `Mt` — the shared shadow-factor uniform. */
  shadowFactor: { value: number };
  /** Recovered season `effects.treeDiscolouration` (default 1). */
  discolourationFactor: number;
  /** Recovered season `effects.hasSnow`. */
  hasSnow: boolean;
  /**
   * Recovered `cf()` window: `far = oe.dissolveNear + interval * 0.6`,
   * `interval = oe.dissolveInterval`, `near = far - interval`.
   */
  dissolveNear: number;
  dissolveFar: number;
  dissolveInterval: number;
  /** Recovered `foliage.imposterAlphaTest` (0.6; 0.5 in winter). */
  alphaTest: number;
}

/** The uniform objects the recovered material binds; `hf()` rewrites them in place. */
export interface TreeImposterUniforms {
  noiseMap: { value: Texture };
  mapB: { value: Texture };
  normalMapB: { value: Texture };
  dissolveNear: { value: number };
  dissolveFar: { value: number };
  dissolveInterval: { value: number };
  radiance: { value: number };
  discolourationFactor: { value: number };
  hasSnow: { value: boolean };
  shadowFactor: { value: number };
  treeCameraPos: { value: { x: number; y: number; z: number } };
}

export interface TreeImposterMaterialHandles {
  material: MeshLambertMaterial;
  /** Camera position in world space; assign every frame. */
  cameraPos: { value: { x: number; y: number; z: number } };
  /** Recovered `foliage.imposterAlphaTest`. */
  alphaTest: number;
  uniforms: TreeImposterUniforms;
}

export function createTreeImposterMaterial(
  textures: TreeImposterTextures,
  options: TreeImposterOptions,
): TreeImposterMaterialHandles {
  const material = new MeshLambertMaterial({
    map: textures.map,
    normalMap: textures.normal,
    alphaTest: options.alphaTest,
  });
  // The default program key does not include `onBeforeCompile`; a dedicated key
  // keeps the billboard program from colliding with the near-tree Lambert one.
  material.customProgramCacheKey = () => "treeImposter";

  const uniforms: TreeImposterUniforms = {
    noiseMap: { value: textures.noise },
    mapB: { value: textures.mapB },
    normalMapB: { value: textures.normalB },
    dissolveNear: { value: options.dissolveNear },
    dissolveFar: { value: options.dissolveFar },
    dissolveInterval: { value: options.dissolveInterval },
    radiance: { value: options.radiance },
    discolourationFactor: { value: options.discolourationFactor },
    hasSnow: { value: options.hasSnow },
    shadowFactor: options.shadowFactor,
    treeCameraPos: { value: { x: 0, y: 0, z: 0 } },
  };
  const cameraPos = uniforms.treeCameraPos;

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        "#define LAMBERT",
        `#define LAMBERT
uniform vec3 treeCameraPos;
${IMPOSTER_VERTEX_PARS}`,
      )
      .replace("#include <beginnormal_vertex>", IMPOSTER_VERTEX_BEGIN_NORMAL + "\n" + IMPOSTER_VERTEX_NORMAL)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
${IMPOSTER_VERTEX_BEGIN}`)
      .replace("#include <project_vertex>", IMPOSTER_VERTEX_PROJECT)
      .replace(/cameraPosition/g, "treeCameraPos");

    shader.fragmentShader = shader.fragmentShader
      .replace("#include <normal_fragment_begin>", TREE_FRAGMENT_NORMAL)
      .replace("#include <normal_fragment_maps>", IMPOSTER_FRAGMENT_NORMAL_MAPS)
      .replace(
        "#define LAMBERT",
        `#define LAMBERT
${IMPOSTER_FRAGMENT_PARS}`,
      )
      .replace("#include <map_fragment>", IMPOSTER_FRAGMENT_MAP)
      .replace("#include <lights_fragment_begin>", IMPOSTER_FRAGMENT_LIGHTS)
      .replace(
        "vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;",
        "vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + reflectedLight.directSpecular * totalEmissiveRadiance;",
      );
  };

  return { material, cameraPos, alphaTest: options.alphaTest, uniforms };
}
