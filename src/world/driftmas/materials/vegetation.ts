import { DoubleSide, MeshLambertMaterial } from "three";
import type { IUniform, Texture } from "three";
import { br, Or, Pr, Ur, yr } from "../shaders/bush";
import { Er, Ir, Nr, Pt, Rr, Tr, Ut } from "../shaders/grass";
import { $e, Je, qe } from "../shaders/terrain";
import {
  driftmasCameraPosition,
  driftmasNoiseFine,
  driftmasNoiseFiner,
  driftmasPlaceholder,
  driftmasShadowFactor,
  OUTGOING_LAMBERT,
  OUTGOING_LAMBERT_RADIANCE,
  trackCameraPosition,
} from "./shared";
import type { DriftmasTerrainUniforms } from "./terrain";

/**
 * The Driftmas grass and bush materials — the recovered `H` and `P`
 * (`DriftmasMidlineGenerator.13fc1bad.js:5151-5262`).
 *
 * Both are double-sided Lambert materials on instanced meshes. The grass
 * instance attributes are `groundNormal`, `shadow` and `roadProx`; the bush
 * instance attributes are `variant`, `groundNormal` and `shadow`. Both shaders
 * read `cameraPosition`.
 */

/** Recovered `H.userData`. */
export interface DriftmasGrassUniforms {
  noiseMap: IUniform<Texture>;
  sproutNear: IUniform<number>;
  sproutFar: IUniform<number>;
}

export interface DriftmasGrassMaterial {
  material: MeshLambertMaterial;
  uniforms: DriftmasGrassUniforms;
}

/** Recovered `H`. The original cache key is "grassDM"; it is namespaced here. */
export function createDriftmasGrassMaterial(terrainUniforms: DriftmasTerrainUniforms): DriftmasGrassMaterial {
  const material = new MeshLambertMaterial({
    map: driftmasPlaceholder,
    alphaTest: 0.25,
    side: DoubleSide,
    forceSinglePass: true,
  });
  const uniforms: DriftmasGrassUniforms = {
    noiseMap: { value: driftmasNoiseFine },
    sproutNear: { value: 100 * 100 },
    sproutFar: { value: 200 * 200 },
  };
  material.userData.driftmasUniforms = uniforms;
  material.customProgramCacheKey = () => "driftmas-grassDM";
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.uniforms.grassColA = terrainUniforms.grassColA;
    shader.uniforms.grassColB = terrainUniforms.grassColB;
    shader.uniforms.peakColA = terrainUniforms.peakColA;
    shader.uniforms.peakColB = terrainUniforms.peakColB;
    shader.uniforms.fresnelIntensity = terrainUniforms.fresnelIntensity;
    shader.uniforms.radiance = terrainUniforms.radiance;
    shader.uniforms.shadowFactor = driftmasShadowFactor;
    shader.uniforms.cameraPosition = driftmasCameraPosition;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>" + Ir + qe)
      .replace("#include <project_vertex>", "" + Tr);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>" + Nr + Je)
      .replace("#include <map_fragment>", Rr + "\n" + $e)
      .replace("#include <normal_fragment_begin>", Er)
      .replace("#include <lights_lambert_pars_fragment>", Ut)
      .replace("#include <lights_fragment_begin>", Pt)
      .replace(OUTGOING_LAMBERT, OUTGOING_LAMBERT_RADIANCE);
  };
  trackCameraPosition(material);
  return { material, uniforms };
}

/** Recovered `P.userData`. */
export interface DriftmasBushUniforms {
  noiseMap: IUniform<Texture>;
  sproutNear: IUniform<number>;
  sproutFar: IUniform<number>;
  sproutMargin: IUniform<number>;
}

export interface DriftmasBushMaterial {
  material: MeshLambertMaterial;
  uniforms: DriftmasBushUniforms;
}

/**
 * Recovered `P`. `sproutMargin` is derived once, from the initial sprout
 * distances; `qr` never updates it.
 */
export function createDriftmasBushMaterial(terrainUniforms: DriftmasTerrainUniforms): DriftmasBushMaterial {
  const material = new MeshLambertMaterial({
    map: driftmasPlaceholder,
    alphaTest: 0.5,
    side: DoubleSide,
    forceSinglePass: true,
  });
  const sproutNear = 100 * 100;
  const sproutFar = 200 * 200;
  const uniforms: DriftmasBushUniforms = {
    noiseMap: { value: driftmasNoiseFiner },
    sproutNear: { value: sproutNear },
    sproutFar: { value: sproutFar },
    sproutMargin: { value: sproutFar - sproutNear },
  };
  material.userData.driftmasUniforms = uniforms;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.uniforms.radiance = terrainUniforms.radiance;
    shader.uniforms.shadowFactor = driftmasShadowFactor;
    shader.uniforms.cameraPosition = driftmasCameraPosition;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>" + yr)
      .replace("#include <project_vertex>", "" + br);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>" + Or)
      .replace("#include <map_fragment>", Pr)
      .replace("#include <normal_fragment_begin>", Ur)
      .replace("#include <lights_lambert_pars_fragment>", Ut)
      .replace("#include <lights_fragment_begin>", Pt)
      .replace(OUTGOING_LAMBERT, OUTGOING_LAMBERT_RADIANCE);
  };
  trackCameraPosition(material);
  return { material, uniforms };
}
