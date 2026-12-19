import { DoubleSide, FrontSide, MeshLambertMaterial } from "three";
import type { Texture } from "three";
import { TERRAIN_LIGHTS } from "../TerrainShader";

/**
 * Field wall materials — the recovered `ps` (`N8`, LOD 1) and `wn` (`Ei`,
 * LOD 0) (`DevMidlineGenerator.7013ef99.js:21288-21291`).
 *
 * Both are flat-shaded Lambert materials with the drystone texture. The LOD 1
 * material dims its directional light by the per-vertex `shadow` attribute
 * through the shared `Fs` hook; the LOD 0 material is double sided and has no
 * hook, because at LOD 0 only the wall's outer face is drawn. The hook uses
 * the shared `shadowFactor` uniform (`Mt`), which the season's effects set.
 */

/** Recovered `R1` (`el`): half the wall's top width. */
export const WALL_TOP_HALF = 0.16;
/** Recovered `f4` (`np`): half the wall's base width. */
export const WALL_BASE_HALF = 0.38;
/** Recovered `G4` (`lp`): how far the wall base is sunk below the ground. */
export const WALL_SINK = 0.2;
/** Recovered `E2` (`hp`): wall height. */
export const WALL_HEIGHT = 1.1;
/** Recovered `g2` (`tl`): texture `v` coordinate of the top edge. */
export const WALL_UV_BAND = 0.475;
/** Recovered `n6` (`gp`): metres of wall per texture repeat. */
export const WALL_TEXTURE_LENGTH = 5;

/** Recovered `Mt`: the shadow factor shared by every wall material. */
export const wallShadowFactor = { value: 0.5 };

/** Recovered `Fs()`: the `shadow` attribute hook. */
function wallShadowHook(shader: { uniforms: Record<string, unknown>; vertexShader: string; fragmentShader: string }): void {
  shader.uniforms.shadowFactor = wallShadowFactor;
  shader.vertexShader = shader.vertexShader
    .replace(
      "#include <displacementmap_pars_vertex>",
      "#include <displacementmap_pars_vertex>\nattribute float shadow;\nvarying float vShadow;\nuniform float shadowFactor;",
    )
    .replace("#include <displacementmap_vertex>", "#include <displacementmap_vertex>\nvShadow = shadow * shadowFactor;");
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <map_pars_fragment>", "#include <map_pars_fragment>\nvarying float vShadow;")
    .replace("#include <lights_fragment_begin>", TERRAIN_LIGHTS);
}

/** Recovered `Fs()`: attaches the `shadow` attribute hook to a wall material. */
export function applyWallShadowHook(material: MeshLambertMaterial): void {
  material.onBeforeCompile = wallShadowHook;
}

/** A flat-shaded drystone material; double sided variants are used at LOD 0. */
export function createWallMaterial(texture: Texture | null, doubleSided: boolean): MeshLambertMaterial {
  const material = new MeshLambertMaterial({
    map: texture,
    flatShading: true,
    side: doubleSided ? DoubleSide : FrontSide,
  });
  if (!doubleSided) applyWallShadowHook(material);
  return material;
}

export interface FieldWallMaterials {
  /** Recovered `N8`: every face, shadowed. */
  lod1: MeshLambertMaterial;
  /** Recovered `Ei`: the outer face only, double sided. */
  lod0: MeshLambertMaterial;
}

export function createFieldWallMaterials(texture: Texture | null): FieldWallMaterials {
  return { lod1: createWallMaterial(texture, false), lod0: createWallMaterial(texture, true) };
}
