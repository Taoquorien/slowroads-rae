import { DoubleSide, MeshBasicMaterial, MeshLambertMaterial } from "three";
import { offworldPlaceholder } from "./shared";

/**
 * The Off-World road, barrier, marker and rubble materials — the recovered
 * `g9`, `O9`, `b3` and `C3` (`SettingsManager.a31845d6.js:16873-16904`).
 *
 * All are plain Lambert/Basic materials without custom shaders. The original
 * sets `needsCameraPosition = true` on each of them, along with the sky,
 * cloud, earthrise and dust materials; none of their shaders reads
 * `cameraPosition`, so the flag has no visible effect (the fog chunks the
 * port installs derive the camera position from `viewMatrix`).
 */

/** Recovered `g9`: the road surface — a Lambert material with an alpha test. */
export function createOffWorldRoadMaterial(): MeshLambertMaterial {
  return new MeshLambertMaterial({ map: offworldPlaceholder, alphaTest: 0.5 });
}

/** Recovered `O9`: the flat-shaded double-sided barrier strip. */
export function createOffWorldBarrierMaterial(): MeshLambertMaterial {
  const material = new MeshLambertMaterial({
    map: offworldPlaceholder,
    flatShading: true,
    alphaTest: 0.25,
    side: DoubleSide,
    forceSinglePass: true,
  });
  // The original key is "barrier"; it is namespaced so it cannot collide with the other scenes' barriers.
  material.customProgramCacheKey = () => "offworld-barrier";
  return material;
}

/** Recovered `b3`: the roadside marker object's two materials. */
export interface OffWorldMarkerMaterials {
  black: MeshLambertMaterial;
  reflect: MeshBasicMaterial;
}

export function createOffWorldMarkerMaterials(): OffWorldMarkerMaterials {
  return {
    black: new MeshLambertMaterial({ color: 1118481, flatShading: true }),
    reflect: new MeshBasicMaterial({ color: 110832 }),
  };
}

/** Recovered `C3`: the rubble instances. */
export function createOffWorldRubbleMaterial(): MeshLambertMaterial {
  return new MeshLambertMaterial({ map: offworldPlaceholder });
}
