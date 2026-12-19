import { DoubleSide, MeshLambertMaterial, TangentSpaceNormalMap } from "three";
import type { Texture } from "three";
import { applyWallShadowHook } from "../../terrain/fields/FieldWallMaterial";

/**
 * Roadside wall materials — the recovered `us`, `So` and `bw`
 * (`DevMidlineGenerator.7013ef99.js:22825-22853`).
 *
 * Every material is created with the 21×21 placeholder `de`; the real maps are
 * assigned by the season configuration (`hf`, lines 22278-22284):
 *
 * - `us.map = l_1(maps.walls.barrier, 8, RepeatWrapping)` and
 *   `us.normalMap = l_1(maps.walls.barrierNorm, 8, undefined, "srgb-linear")`
 * - `So.map = l_1(maps.walls.seaWall, 8, MirroredRepeatWrapping)`
 * - `bw.map = l_1(maps.walls.fence, 8, RepeatWrapping)` and
 *   `bw.normalMap = l_1(maps.walls.fenceNorm, 8, undefined, "srgb-linear")`
 * - `aC.map = l_1(maps.walls.drystone, 8, RepeatWrapping)`; `aD.map = aC.map`
 *
 * The loader options live in `Assets.ts`; the drystone pair (`aC` / `aD`) is
 * the field walls' material pair, which the caller passes in so the road walls
 * and the field walls share the instance exactly as the original does.
 *
 * The original also sets `needsCameraPosition` on each material. That flag is
 * only read for `ShaderMaterial`; the Lambert materials always receive the
 * `cameraPosition` uniform, so it has no effect here.
 */

export interface WallTextures {
  /** `maps.walls.barrier` */
  barrier: Texture | null;
  /** `maps.walls.barrierNorm` — linear colour space. */
  barrierNorm: Texture | null;
  /** `maps.walls.seaWall` — mirrored repeat. */
  seaWall: Texture | null;
  /** `maps.walls.fence` */
  fence: Texture | null;
  /** `maps.walls.fenceNorm` — linear colour space. */
  fenceNorm: Texture | null;
}

export interface WallMaterials {
  /** Recovered `us`: the W-beam barrier, alpha tested and double sided. */
  barrier: MeshLambertMaterial;
  /** Recovered `So`: bridge and sea walls, flat shaded. */
  parapet: MeshLambertMaterial;
  /** Recovered `bw`: the post-and-rail fence, alpha tested and double sided. */
  fence: MeshLambertMaterial;
  /** Recovered `aC`: drystone. */
  drystone: MeshLambertMaterial;
}

export function createWallMaterials(textures: WallTextures, drystone: MeshLambertMaterial): WallMaterials {
  const barrier = new MeshLambertMaterial({
    map: textures.barrier,
    normalMap: textures.barrierNorm ?? undefined,
    alphaTest: 0.5,
    side: DoubleSide,
    forceSinglePass: true,
  });
  barrier.normalMapType = TangentSpaceNormalMap;
  barrier.customProgramCacheKey = () => "barrier";
  applyWallShadowHook(barrier);

  const parapet = new MeshLambertMaterial({ map: textures.seaWall, flatShading: true });
  applyWallShadowHook(parapet);

  const fence = new MeshLambertMaterial({
    map: textures.fence,
    normalMap: textures.fenceNorm ?? undefined,
    flatShading: true,
    alphaTest: 0.25,
    side: DoubleSide,
    forceSinglePass: true,
  });
  fence.normalMapType = TangentSpaceNormalMap;
  fence.customProgramCacheKey = () => "fence";
  applyWallShadowHook(fence);

  return { barrier, parapet, fence, drystone };
}
