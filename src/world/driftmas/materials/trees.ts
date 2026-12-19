import { ClampToEdgeWrapping, DoubleSide, LinearSRGBColorSpace, MeshLambertMaterial } from "three";
import type { IUniform, Texture } from "three";
import { TREE_FRAGMENT_NORMAL } from "../../../terrain/vegetation/TreeShader";
import { z } from "../assets";
import { _r, Ar, Cr, Dr, Lr, Mr, Sr, wr, xr } from "../shaders/imposter";
import { cr, er, fr, gr, hr, lr, nr, or, pr, qi, rr, sr, tr, ur, vr } from "../shaders/tree";
import {
  driftmasCameraPosition,
  driftmasNoiseFine,
  driftmasPlaceholder,
  driftmasShadowFactor,
  driftmasTexture,
  OUTGOING_LAMBERT,
  OUTGOING_LAMBERT_RADIANCE,
  OUTGOING_LAMBERT_SPECULAR,
  trackCameraPosition,
} from "./shared";

/**
 * The Driftmas tree and imposter materials — the recovered `w`, `Dt` / `Re`
 * and `L` (`DriftmasMidlineGenerator.13fc1bad.js:4954-5150`).
 *
 * `Dt(false)` is the conifer material (normal map, snow); `Dt(true)` is the
 * alpha-mapped broadleaf material. Both are drawn as instanced meshes. The
 * imposters turn one quad per tree towards the camera and pick a tile from a
 * 16 x 4 atlas by angle and variant; their instance attributes are `variant`,
 * `type`, `orientation` and `dissolve`.
 */

/** Recovered `w`: the uniforms the two tree materials and the imposters share. */
export interface DriftmasTreeUniforms {
  dissolveNear: IUniform<number>;
  dissolveFar: IUniform<number>;
  dissolveInterval: IUniform<number>;
  radiance: IUniform<number>;
  discolourationFactor: IUniform<number>;
  hasSnow: IUniform<boolean>;
}

export function createDriftmasTreeUniforms(): DriftmasTreeUniforms {
  return {
    dissolveNear: { value: 175 },
    dissolveFar: { value: 250 },
    dissolveInterval: { value: 75 },
    radiance: { value: 0.5 },
    discolourationFactor: { value: 1 },
    hasSnow: { value: false },
  };
}

/** Recovered `Dt(a)`. The original cache key is "tree"; it is namespaced here. */
export function createDriftmasTreeMaterial(alphaVariant: boolean, uniforms: DriftmasTreeUniforms): MeshLambertMaterial {
  const material = new MeshLambertMaterial({
    map: driftmasPlaceholder,
    alphaTest: alphaVariant ? 0.4 : 0.5,
    side: DoubleSide,
    forceSinglePass: true,
  });
  if (alphaVariant) material.alphaMap = driftmasPlaceholder;
  else material.normalMap = driftmasPlaceholder;
  material.customProgramCacheKey = () => "driftmas-tree";
  material.userData.driftmasUniforms = uniforms;
  if (alphaVariant) {
    material.onBeforeCompile = (shader) => {
      shader.uniforms.noiseMap = { value: driftmasNoiseFine };
      shader.uniforms.dissolveNear = uniforms.dissolveNear;
      shader.uniforms.dissolveFar = uniforms.dissolveFar;
      shader.uniforms.dissolveInterval = uniforms.dissolveInterval;
      shader.uniforms.discolourationFactor = uniforms.discolourationFactor;
      shader.uniforms.shadowFactor = driftmasShadowFactor;
      shader.vertexShader = shader.vertexShader
        .replace("#include <uv_pars_vertex>", `#include <uv_pars_vertex>\n${qi}`)
        .replace("#include <project_vertex>", er);
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <normal_fragment_begin>", nr)
        .replace("#include <uv_pars_fragment>", `#include <uv_pars_fragment>\n${tr}`)
        .replace("#include <map_fragment>", `#include <map_fragment>\n${rr}`)
        .replace("#include <lights_lambert_pars_fragment>", sr)
        .replace("#include <lights_fragment_begin>", or)
        .replace(OUTGOING_LAMBERT, OUTGOING_LAMBERT_RADIANCE);
    };
  } else {
    material.onBeforeCompile = (shader) => {
      shader.uniforms.noiseMap = { value: driftmasNoiseFine };
      shader.uniforms.dissolveNear = uniforms.dissolveNear;
      shader.uniforms.dissolveFar = uniforms.dissolveFar;
      shader.uniforms.dissolveInterval = uniforms.dissolveInterval;
      shader.uniforms.radiance = uniforms.radiance;
      shader.uniforms.discolourationFactor = uniforms.discolourationFactor;
      shader.uniforms.shadowFactor = driftmasShadowFactor;
      shader.uniforms.hasSnow = uniforms.hasSnow;
      shader.vertexShader = shader.vertexShader
        .replace("#include <uv_pars_vertex>", `#include <uv_pars_vertex>\n${lr}`)
        .replace("#include <project_vertex>", cr);
      // The original uses the shared chunk `yt`, which is the text of TREE_FRAGMENT_NORMAL.
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <normal_fragment_begin>", TREE_FRAGMENT_NORMAL)
        .replace("#include <alphatest_fragment>", hr)
        .replace("#include <uv_pars_fragment>", `#include <uv_pars_fragment>\n${fr}`)
        .replace("#include <map_fragment>", `#include <map_fragment>\n${gr}`)
        .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>\n${vr}`)
        .replace("#include <lights_lambert_pars_fragment>", pr)
        .replace("#include <lights_fragment_begin>", ur)
        .replace(OUTGOING_LAMBERT, OUTGOING_LAMBERT_RADIANCE);
    };
  }
  return material;
}

/** Recovered `Re`. */
export function createDriftmasTreeMaterials(uniforms: DriftmasTreeUniforms): [MeshLambertMaterial, MeshLambertMaterial] {
  return [createDriftmasTreeMaterial(false, uniforms), createDriftmasTreeMaterial(true, uniforms)];
}

/** Recovered `L.userData`. */
export interface DriftmasImposterUniforms {
  noiseMap: IUniform<Texture>;
  mapB: IUniform<Texture>;
  normalMapB: IUniform<Texture>;
  dissolveNear: IUniform<number>;
  dissolveFar: IUniform<number>;
  dissolveInterval: IUniform<number>;
}

export interface DriftmasImposterMaterial {
  material: MeshLambertMaterial;
  uniforms: DriftmasImposterUniforms;
}

/** Recovered `L`. */
export function createDriftmasImposterMaterial(treeUniforms: DriftmasTreeUniforms): DriftmasImposterMaterial {
  const material = new MeshLambertMaterial({
    map: driftmasTexture(z, 0, ClampToEdgeWrapping),
    normalMap: driftmasTexture(z, 0, undefined, LinearSRGBColorSpace),
    alphaTest: 0.5,
    forceSinglePass: true,
  });
  const uniforms: DriftmasImposterUniforms = {
    noiseMap: { value: driftmasNoiseFine },
    mapB: { value: driftmasTexture(z) },
    normalMapB: { value: driftmasTexture(z) },
    dissolveNear: { value: 100 },
    dissolveFar: { value: 200 },
    dissolveInterval: { value: 100 },
  };
  material.userData.driftmasUniforms = uniforms;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.uniforms.radiance = treeUniforms.radiance;
    shader.uniforms.discolourationFactor = treeUniforms.discolourationFactor;
    shader.uniforms.hasSnow = treeUniforms.hasSnow;
    shader.uniforms.cameraPosition = driftmasCameraPosition;
    shader.vertexShader = shader.vertexShader
      .replace("#define LAMBERT", `#define LAMBERT\n${Ar}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\n${Sr}`)
      .replace("#include <beginnormal_vertex>", Dr + "\n" + Mr)
      .replace("#include <project_vertex>", _r);
    // The original uses the shared chunk `yt`, which is the text of TREE_FRAGMENT_NORMAL.
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <normal_fragment_begin>", TREE_FRAGMENT_NORMAL)
      .replace("#include <normal_fragment_maps>", xr)
      .replace("#define LAMBERT", `#define LAMBERT\n${Lr}`)
      .replace("#include <map_fragment>", wr)
      .replace("#include <lights_fragment_begin>", Cr)
      .replace(OUTGOING_LAMBERT, OUTGOING_LAMBERT_SPECULAR);
  };
  trackCameraPosition(material);
  return { material, uniforms };
}
