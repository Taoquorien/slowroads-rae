import { ClampToEdgeWrapping, DoubleSide, MeshBasicMaterial, MeshLambertMaterial } from "three";
import { applyWallShadowHook } from "../../../terrain/fields/FieldWallMaterial";
import { At, Xr } from "../assets";
import { Qr } from "../shaders/signs";
import { driftmasPlaceholder, driftmasTexture } from "./shared";

/**
 * The Driftmas wall, marker, sign, bridge and snow-spray materials — the
 * recovered `ve`, `et`, `me`, `ue`, `Ht`, `Ce`, `Ft`, `tt`, `kt` and `ao`
 * (`DriftmasMidlineGenerator.13fc1bad.js:5263-5330`).
 *
 * The four wall materials with a hook use the shared wall hook, which dims
 * the directional light by the per-vertex `shadow` attribute.
 */

export interface DriftmasWallMaterials {
  /** Recovered `ve`. The original cache key is "barrier"; it is namespaced here. */
  barrier: MeshLambertMaterial;
  /** Recovered `et`. */
  seaWall: MeshLambertMaterial;
  /** Recovered `me`. The original cache key is "fence"; it is namespaced here. */
  fence: MeshLambertMaterial;
  /** Recovered `ue`. */
  drystone: MeshLambertMaterial;
  /** Recovered `Ht`: the drystone texture, double sided, without the hook. */
  drystoneOuter: MeshLambertMaterial;
}

export function createDriftmasWallMaterials(): DriftmasWallMaterials {
  const barrier = new MeshLambertMaterial({
    map: driftmasPlaceholder,
    normalMap: driftmasPlaceholder,
    alphaTest: 0.5,
    side: DoubleSide,
    forceSinglePass: true,
  });
  barrier.customProgramCacheKey = () => "driftmas-barrier";
  applyWallShadowHook(barrier);

  const seaWall = new MeshLambertMaterial({ map: driftmasPlaceholder, flatShading: true });
  applyWallShadowHook(seaWall);

  const fence = new MeshLambertMaterial({
    map: driftmasPlaceholder,
    normalMap: driftmasPlaceholder,
    flatShading: true,
    alphaTest: 0.25,
    side: DoubleSide,
    forceSinglePass: true,
  });
  fence.customProgramCacheKey = () => "driftmas-fence";
  applyWallShadowHook(fence);

  const drystone = new MeshLambertMaterial({ map: driftmasPlaceholder, flatShading: true });
  applyWallShadowHook(drystone);

  const drystoneOuter = new MeshLambertMaterial({ map: driftmasPlaceholder, flatShading: true, side: DoubleSide });

  return { barrier, seaWall, fence, drystone, drystoneOuter };
}

/** Recovered `Ce`: the verge marker materials. */
export interface DriftmasMarkerMaterials {
  white: MeshLambertMaterial;
  black: MeshLambertMaterial;
  reflect: MeshLambertMaterial;
}

export function createDriftmasMarkerMaterials(): DriftmasMarkerMaterials {
  return {
    white: new MeshLambertMaterial({ color: 15658734 }),
    black: new MeshLambertMaterial({ color: 3355443, flatShading: true }),
    reflect: new MeshLambertMaterial({ color: 15658734 }),
  };
}

/** Recovered `Ft`: the Driftmas marker material. */
export interface DriftmasDriftmasMarkerMaterials {
  default: MeshLambertMaterial;
}

export function createDriftmasDriftmasMarkerMaterials(): DriftmasDriftmasMarkerMaterials {
  return { default: new MeshLambertMaterial({ map: driftmasTexture(Xr) }) };
}

/** Recovered `tt`: the road signs, whose emissive map is dimmed by the sun's intensity. */
export function createDriftmasSignMaterial(): MeshLambertMaterial {
  const material = new MeshLambertMaterial({
    map: driftmasTexture(At, 4, ClampToEdgeWrapping),
    flatShading: true,
    alphaTest: 0.75,
    emissive: 16777215,
    emissiveMap: driftmasTexture(At, 4),
    emissiveIntensity: 0,
  });
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace("#include <lights_pars_begin>", Qr);
  };
  return material;
}

/** Recovered `kt`. */
export function createDriftmasBridgeMaterial(): MeshLambertMaterial {
  return new MeshLambertMaterial({ map: driftmasPlaceholder, color: 12303291, flatShading: true });
}

/** Recovered `ao`: the flat strip of shadow a bridge casts on the water. */
export function createDriftmasBridgeShadowMaterial(): MeshBasicMaterial {
  return new MeshBasicMaterial({ color: 0, transparent: true, opacity: 0.4 });
}
