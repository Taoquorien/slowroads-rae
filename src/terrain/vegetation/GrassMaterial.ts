import { Color, DoubleSide, MeshLambertMaterial, Texture, Vector3 } from "three";
import type { SeasonPalette } from "../../environment/Seasons";
import {
  GRASS_FRAGMENT_FRESNEL,
  GRASS_FRAGMENT_FRESNEL_PARS,
  GRASS_FRAGMENT_LAMBERT_PARS,
  GRASS_FRAGMENT_LIGHTS,
  GRASS_FRAGMENT_MAP,
  GRASS_FRAGMENT_NORMAL,
  GRASS_FRAGMENT_PARS,
  GRASS_VERTEX_FRESNEL_PARS,
  GRASS_VERTEX_PARS,
  GRASS_VERTEX_PROJECT,
} from "./GrassShader";

/**
 * Grass sprite material — the recovered `b1`
 * (`DevMidlineGenerator.7013ef99.js:22743-22788`).
 *
 * A Lambert material with `alphaTest = foliage.grassAlphaTest` (0.5 in spring,
 * summer and autumn, 0.2 in winter — `hf()` re-applies it on every palette
 * change), double-sided, that:
 *
 * - derives the four-cell atlas variant per vertex from the ground noise map
 *   (variant 0 = short grass near the road, 1 = normal, 2 = tall grass, 3 =
 *   heather), then offsets the sprite UV by `variant * 0.25` and crops the
 *   sprite height by season (`seasonIndex < 3` halves everything but the tall
 *   variant; winter crushes the first two variants to nothing);
 * - takes its colour UVs from the instance origin (`iPos`), so every tuft in a
 *   cell shares the ground colour the terrain shader computes at the same spot;
 * - lights the card with the per-instance ground normal, darkens the
 *   directional light by the recovered tree-shadow attribute
 *   (`directLight.color *= 1.0 - vShadow`) and applies the shared terrain
 *   fresnel term, biased toward the sprite tip;
 * - tints the sprite with the same `grassColA/B`, `peakColA/B` and
 *   grass-variation blend as the terrain shader, multiplies in the far detail
 *   map, and adds `texelColor * radiance` emissive — the outgoing light uses
 *   `directDiffuse * totalEmissiveRadiance`, not the stock additive term;
 * - sinks the tuft between `sproutNear` and `sproutFar` and scales it to zero
 *   beyond `sproutFar`;
 * - flattens tufts under the car while the interior camera is active
 *   (`flatten` follows the recovered `isInterior` flag every frame).
 *
 * The per-instance attributes are `groundNormal`, `shadow` (tree-shadow density
 * at the tuft) and `roadProx` (metres beyond the road edge).
 *
 * `cameraPosition` is only uploaded for shader/Phong/Standard materials in
 * three r155 (the original bundle set `needsCameraPosition`), so the camera
 * position travels in `grassCameraPos`.
 */

export interface GrassDetailTextures {
  noise: Texture | null;
  variation: Texture | null;
  detailFar: Texture | null;
}

export interface GrassMaterialOptions {
  detail: GrassDetailTextures;
  palette: SeasonPalette;
  /** Recovered `ck.userData.radiance` — the ground material's radiance. */
  radiance: number;
  /** Recovered `Mt` — the shared shadow-factor uniform. */
  shadowFactor: { value: number };
  /** Recovered `ck.userData.fresnelIntensity`. */
  fresnelFactor: number;
  /** Recovered `b1.userData.sproutNear` (squared distance). */
  sproutNear: number;
  /** Recovered `b1.userData.sproutFar` (squared distance). */
  sproutFar: number;
  /** Recovered `b1.userData.vehiclePos`, shared with the bush material. */
  vehiclePos: { value: Vector3 };
  /** Recovered `b1.userData.flatten`, shared with the bush material. */
  flatten: { value: boolean };
}

/**
 * The uniform objects the recovered material binds. `hf()` rewrites the
 * colours, the season index, the radiance and the far detail map in place when
 * the style changes.
 */
export interface GrassMaterialUniforms {
  noiseMap: { value: Texture | null };
  grassVariationMap: { value: Texture | null };
  detailFarMap: { value: Texture | null };
  grassCameraPos: { value: Vector3 };
  vehiclePos: { value: Vector3 };
  flatten: { value: boolean };
  grassColA: { value: Color };
  grassColB: { value: Color };
  peakColA: { value: Color };
  peakColB: { value: Color };
  radiance: { value: number };
  shadowFactor: { value: number };
  fresnelIntensity: { value: number };
  seasonIndex: { value: number };
  sproutNear: { value: number };
  sproutFar: { value: number };
}

export interface GrassMaterialHandles {
  material: MeshLambertMaterial;
  /** Camera position in world space; assign every frame. */
  cameraPos: { value: Vector3 };
  uniforms: GrassMaterialUniforms;
}

export function createGrassMaterial(sprite: Texture, options: GrassMaterialOptions): GrassMaterialHandles {
  const { detail, palette } = options;
  const material = new MeshLambertMaterial({
    map: sprite,
    alphaTest: palette.grassAlphaTest,
    side: DoubleSide,
  });

  const uniforms: GrassMaterialUniforms = {
    noiseMap: { value: detail.noise },
    grassVariationMap: { value: detail.variation },
    detailFarMap: { value: detail.detailFar },
    grassCameraPos: { value: new Vector3() },
    vehiclePos: options.vehiclePos,
    flatten: options.flatten,
    grassColA: { value: new Color(palette.groundGrassA) },
    grassColB: { value: new Color(palette.groundGrassB) },
    peakColA: { value: new Color(palette.groundPeakA) },
    peakColB: { value: new Color(palette.groundPeakB) },
    radiance: { value: options.radiance },
    shadowFactor: options.shadowFactor,
    fresnelIntensity: { value: options.fresnelFactor },
    seasonIndex: { value: palette.seasonIndex },
    sproutNear: { value: options.sproutNear },
    sproutFar: { value: options.sproutFar },
  };
  const cameraPos = uniforms.grassCameraPos;

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform vec3 grassCameraPos;\n" + GRASS_VERTEX_PARS + GRASS_VERTEX_FRESNEL_PARS,
      )
      .replace("#include <project_vertex>", GRASS_VERTEX_PROJECT);

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform vec3 grassCameraPos;\n" + GRASS_FRAGMENT_PARS + GRASS_FRAGMENT_FRESNEL_PARS,
      )
      .replace("#include <map_fragment>", GRASS_FRAGMENT_MAP + "\n" + GRASS_FRAGMENT_FRESNEL)
      .replace("#include <normal_fragment_begin>", GRASS_FRAGMENT_NORMAL)
      .replace("#include <lights_lambert_pars_fragment>", GRASS_FRAGMENT_LAMBERT_PARS)
      .replace("#include <lights_fragment_begin>", GRASS_FRAGMENT_LIGHTS)
      .replace(
        "vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;",
        "vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + reflectedLight.directDiffuse * totalEmissiveRadiance;",
      );
  };
  material.customProgramCacheKey = () => "grass";
  return { material, cameraPos, uniforms };
}
