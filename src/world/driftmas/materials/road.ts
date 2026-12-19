import { MeshLambertMaterial } from "three";
import type { IUniform, Texture } from "three";
import { TERRAIN_LIGHTS } from "../../../terrain/TerrainShader";
import { $e, Je, qe } from "../shaders/terrain";
import { Fr, Gr, Hr, kr, zr } from "../shaders/road";
import {
  driftmasCameraPosition,
  driftmasPlaceholder,
  driftmasShadowFactor,
  OUTGOING_LAMBERT,
  OUTGOING_LAMBERT_RADIANCE,
  trackCameraPosition,
} from "./shared";
import type { DriftmasTerrainUniforms } from "./terrain";

/**
 * The Driftmas road material — the recovered `I`
 * (`DriftmasMidlineGenerator.13fc1bad.js:4811-4860`).
 *
 * A Lambert material with an alpha test. Its fresnel and radiance uniforms are
 * the terrain's, so the road and the ground sparkle together. The geometry
 * carries `bridge` and `shadow` attributes.
 */

/** Recovered `I.userData` plus the two terrain uniforms the hook binds. */
export interface DriftmasRoadUniforms {
  shadowMap: IUniform<Texture | undefined>;
  bridgeMap: IUniform<Texture | undefined>;
  useShadowBlend: IUniform<boolean>;
  useBridgeBlend: IUniform<boolean>;
  fresnelIntensity: IUniform<number>;
  radiance: IUniform<number>;
}

export interface DriftmasRoadMaterial {
  material: MeshLambertMaterial;
  uniforms: DriftmasRoadUniforms;
}

// Recovered `Va`, `Xa` and `Qa`, which the Driftmas chunk imports from the Dev
// chunk (`DevMidlineGenerator.7013ef99.js:19233-19243`, `fn`, `pn`, `An`).
const Va = `
    attribute float shadow;
    varying float vShadow;
\tuniform float shadowFactor;
`;
const Xa = `
    vShadow = shadow * shadowFactor;
`;
const Qa = `
    varying float vShadow;
`;

export function createDriftmasRoadMaterial(terrainUniforms: DriftmasTerrainUniforms): DriftmasRoadMaterial {
  const material = new MeshLambertMaterial({ map: driftmasPlaceholder, alphaTest: 0.75 });
  const uniforms: DriftmasRoadUniforms = {
    shadowMap: { value: driftmasPlaceholder },
    bridgeMap: { value: driftmasPlaceholder },
    useShadowBlend: { value: false },
    useBridgeBlend: { value: false },
    fresnelIntensity: terrainUniforms.fresnelIntensity,
    radiance: terrainUniforms.radiance,
  };
  material.userData.driftmasUniforms = uniforms;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.uniforms.shadowFactor = driftmasShadowFactor;
    shader.uniforms.cameraPosition = driftmasCameraPosition;
    shader.vertexShader = shader.vertexShader
      .replace("#include <displacementmap_pars_vertex>", `#include <displacementmap_pars_vertex>\n${Fr}${Va}${qe}`)
      .replace("#include <displacementmap_vertex>", `#include <displacementmap_vertex>\n${kr}${Xa}${Hr}`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <map_pars_fragment>", `#include <map_pars_fragment>\nuniform float radiance;\n${zr}${Qa}${Je}`)
      .replace("#include <map_fragment>", Gr + $e)
      .replace("#include <lights_fragment_begin>", TERRAIN_LIGHTS)
      .replace(OUTGOING_LAMBERT, OUTGOING_LAMBERT_RADIANCE);
  };
  trackCameraPosition(material);
  return { material, uniforms };
}
