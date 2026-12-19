import { DoubleSide, MeshLambertMaterial, Texture, Vector3 } from "three";
import {
  BUSH_FRAGMENT_MAP,
  BUSH_FRAGMENT_NORMAL,
  BUSH_FRAGMENT_PARS,
  BUSH_VERTEX_PARS,
  BUSH_VERTEX_PROJECT,
} from "./BushShader";
import { GRASS_FRAGMENT_LAMBERT_PARS, GRASS_FRAGMENT_LIGHTS } from "./GrassShader";

/**
 * Bush sprite material — the recovered `b4`
 * (`DevMidlineGenerator.7013ef99.js:22789-22820`).
 *
 * A Lambert material with `alphaTest = foliage.bushAlphaTest` (0.2 in spring,
 * summer and autumn, 0.3 in winter — `hf()` re-applies it on every palette
 * change), double-sided in a single pass. The
 * per-instance attributes are `groundNormal`, `shadow` (tree-shadow density at
 * the bush) and `variant` (0 = let the shader pick from the ground noise, 1..3
 * = forced atlas column; 3 is gorse). The card is lit with the ground normal,
 * the directional light is darkened by the shadow attribute, the sprite colour
 * is multiplied by the ground radiance times a height-based ambient-occlusion
 * term, and the bush sinks between `sproutNear` and `sproutFar` and is
 * discarded beyond `sproutFar`.
 *
 * The shared Lambert chunks (`mn` / `vn`) are the grass material's, and so are
 * the `vehiclePos` / `flatten` uniforms.
 *
 * `cameraPosition` is only uploaded for shader/Phong/Standard materials in
 * three r155 (the original bundle set `needsCameraPosition`), so the camera
 * position travels in `bushCameraPos`.
 */

/** The uniform objects the recovered material binds; `hf()` rewrites `radiance`. */
export interface BushMaterialUniforms {
  noiseMap: { value: Texture | null };
  sproutNear: { value: number };
  sproutFar: { value: number };
  /** Recovered `b4.userData.sproutMargin`. */
  sproutMargin: { value: number };
  radiance: { value: number };
  shadowFactor: { value: number };
  vehiclePos: { value: Vector3 };
  flatten: { value: boolean };
  bushCameraPos: { value: Vector3 };
}

export interface BushMaterialHandles {
  material: MeshLambertMaterial;
  /** Camera position in world space; assign every frame. */
  cameraPos: { value: Vector3 };
  uniforms: BushMaterialUniforms;
}

export function createBushMaterial(
  sprite: Texture,
  noise: Texture,
  radiance: number,
  shadowFactor: { value: number },
  vehiclePos: { value: Vector3 },
  flatten: { value: boolean },
  sproutNear: number,
  sproutFar: number,
  /** Recovered `foliage.bushAlphaTest`. */
  alphaTest: number,
): BushMaterialHandles {
  const material = new MeshLambertMaterial({
    map: sprite,
    alphaTest,
    side: DoubleSide,
    forceSinglePass: true,
  });
  // A dedicated key keeps the bush program from colliding with the grass one.
  material.customProgramCacheKey = () => "bush";

  const uniforms: BushMaterialUniforms = {
    noiseMap: { value: noise },
    sproutNear: { value: sproutNear },
    sproutFar: { value: sproutFar },
    // Recovered `b4.userData.sproutMargin`: derived once from the initial sprout
    // window (200^2 - 100^2) and never updated when `cf()` moves the window.
    sproutMargin: { value: 200 * 200 - 100 * 100 },
    radiance: { value: radiance },
    shadowFactor,
    vehiclePos,
    flatten,
    bushCameraPos: { value: new Vector3() },
  };
  const cameraPos = uniforms.bushCameraPos;

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nuniform vec3 bushCameraPos;\n${BUSH_VERTEX_PARS}`)
      .replace("#include <project_vertex>", BUSH_VERTEX_PROJECT);

    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${BUSH_FRAGMENT_PARS}`)
      .replace("#include <map_fragment>", BUSH_FRAGMENT_MAP)
      .replace("#include <normal_fragment_begin>", BUSH_FRAGMENT_NORMAL)
      .replace("#include <lights_lambert_pars_fragment>", GRASS_FRAGMENT_LAMBERT_PARS)
      .replace("#include <lights_fragment_begin>", GRASS_FRAGMENT_LIGHTS)
      .replace(
        "vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;",
        "vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + reflectedLight.directDiffuse * totalEmissiveRadiance;",
      );
  };

  return { material, cameraPos, uniforms };
}
