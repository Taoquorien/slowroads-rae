import { MeshLambertMaterial } from "three";
import type { IUniform, Texture } from "three";
import { TERRAIN_LIGHTS } from "../../../terrain/TerrainShader";
import { $e, Je, ji, qe, Vi, Wi, Xi } from "../shaders/terrain";
import {
  driftmasCameraPosition,
  driftmasNoiseFine,
  driftmasPlaceholder,
  driftmasShadowFactor,
  OUTGOING_LAMBERT,
  OUTGOING_LAMBERT_RADIANCE,
  trackCameraPosition,
} from "./shared";
import type { RGBTriple } from "./shared";

/**
 * The Driftmas terrain material — the recovered `l`
 * (`DriftmasMidlineGenerator.13fc1bad.js:4742-4810`).
 *
 * A Lambert material whose vertex and fragment shaders are the recovered
 * chunks. The geometry carries `roadProximity`, `treeMask`, `roadUv` (vec2),
 * `overlap` and `snowDepth`; the fragment shader reads `cameraPosition`.
 */

/** Recovered `l.userData`. The colour triples are empty arrays in the original until `Zr` fills them. */
export interface DriftmasTerrainUniforms {
  grassMap: IUniform<Texture | null>;
  sandMap: IUniform<Texture | null>;
  rockMap: IUniform<Texture | null>;
  rockMapBump: IUniform<Texture | null>;
  gravelMap: IUniform<Texture | null>;
  heatherMap: IUniform<Texture | null>;
  forestMap: IUniform<Texture | null>;
  fadeFine: IUniform<Texture>;
  roadCol: IUniform<RGBTriple>;
  fresnelIntensity: IUniform<number>;
  radiance: IUniform<number>;
  grassColA: IUniform<RGBTriple>;
  grassColB: IUniform<RGBTriple>;
  peakColA: IUniform<RGBTriple>;
  peakColB: IUniform<RGBTriple>;
  fieldDiscolouration: IUniform<RGBTriple>;
  vehicleIndex: IUniform<number>;
  sinkDist: IUniform<number>;
  seasonIndex: IUniform<number>;
}

export interface DriftmasTerrainMaterial {
  material: MeshLambertMaterial;
  uniforms: DriftmasTerrainUniforms;
}

export function createDriftmasTerrainMaterial(): DriftmasTerrainMaterial {
  const material = new MeshLambertMaterial({
    map: driftmasPlaceholder,
    displacementMap: driftmasPlaceholder,
    fog: true,
  });
  const uniforms: DriftmasTerrainUniforms = {
    grassMap: { value: null },
    sandMap: { value: null },
    rockMap: { value: null },
    rockMapBump: { value: null },
    gravelMap: { value: null },
    heatherMap: { value: null },
    forestMap: { value: null },
    fadeFine: { value: driftmasNoiseFine },
    roadCol: { value: [0, 0, 0] },
    fresnelIntensity: { value: 0.5 },
    radiance: { value: 0 },
    grassColA: { value: [0, 0, 0] },
    grassColB: { value: [0, 0, 0] },
    peakColA: { value: [0, 0, 0] },
    peakColB: { value: [0, 0, 0] },
    fieldDiscolouration: { value: [0, 0, 0] },
    vehicleIndex: { value: 0 },
    sinkDist: { value: 400 },
    seasonIndex: { value: 1 },
  };
  material.userData.driftmasUniforms = uniforms;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.uniforms.shadowFactor = driftmasShadowFactor;
    shader.uniforms.cameraPosition = driftmasCameraPosition;
    shader.vertexShader = shader.vertexShader
      .replace("#include <displacementmap_pars_vertex>", Wi + qe)
      .replace("#include <displacementmap_vertex>", ji)
      .replace("#include <project_vertex>", "");
    // The original includes the `lights_fragment_begin_shadow` chunk, which is the text of TERRAIN_LIGHTS.
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <lights_fragment_begin>", TERRAIN_LIGHTS)
      .replace("#include <map_pars_fragment>", Vi + Je)
      .replace("#include <map_fragment>", Xi + $e)
      .replace(OUTGOING_LAMBERT, OUTGOING_LAMBERT_RADIANCE);
  };
  trackCameraPosition(material);
  return { material, uniforms };
}
