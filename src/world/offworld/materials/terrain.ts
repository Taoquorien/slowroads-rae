import { MeshStandardMaterial } from "three";
import type { IUniform, Texture } from "three";
import {
  terrainFragmentMain,
  terrainFragmentPars,
  terrainVertexMain,
  terrainVertexPars,
} from "../shaders/terrain";
import { offworldNoiseFine, offworldNoiseFiner, offworldPlaceholder } from "./shared";
import type { RGBAQuad } from "./shared";

/**
 * The Off-World terrain material — the recovered `$`
 * (`SettingsManager.a31845d6.js:16780-16872`).
 *
 * A `MeshStandardMaterial` whose vertex and fragment shaders are the
 * recovered chunks. The terrain geometry carries `roadProximity`,
 * `curvature`, `overlap`, `wuv` and `roadUv`; the fragment shader reads
 * `cameraPosition` (native to Standard materials). The colour uniforms are
 * `vec4`s; `Ah` fills them with `u0(hex, true)`.
 */

/** Recovered `$.userData` (plus the displacement map kept in step with `rockBump`). */
export interface OffWorldTerrainUniforms {
  surfaceMap: IUniform<Texture | null>;
  surfaceBump: IUniform<Texture | null>;
  shaleMap: IUniform<Texture | null>;
  shaleBump: IUniform<Texture | null>;
  rockMap: IUniform<Texture | null>;
  rockBump: IUniform<Texture | null>;
  cliffMap: IUniform<Texture | null>;
  cliffBump: IUniform<Texture | null>;
  fresnelIntensity: IUniform<number>;
  vehicleIndex: IUniform<number>;
  roadMask: IUniform<Texture | null>;
  colA: IUniform<RGBAQuad>;
  colB: IUniform<RGBAQuad>;
  colC: IUniform<RGBAQuad>;
  colRoad: IUniform<RGBAQuad>;
  colCliff: IUniform<RGBAQuad>;
  fadeRockMap: IUniform<Texture>;
  fadeFiner: IUniform<Texture>;
  sinkDist: IUniform<number>;
}

export interface OffWorldTerrainMaterial {
  material: MeshStandardMaterial;
  uniforms: OffWorldTerrainUniforms;
}

export function createOffWorldTerrainMaterial(): OffWorldTerrainMaterial {
  const material = new MeshStandardMaterial({
    map: offworldPlaceholder,
    displacementMap: offworldPlaceholder,
  });
  const uniforms: OffWorldTerrainUniforms = {
    surfaceMap: { value: null },
    surfaceBump: { value: null },
    shaleMap: { value: null },
    shaleBump: { value: null },
    rockMap: { value: null },
    rockBump: { value: null },
    cliffMap: { value: null },
    cliffBump: { value: null },
    fresnelIntensity: { value: 0.2 },
    vehicleIndex: { value: 0 },
    roadMask: { value: null },
    colA: { value: [0, 0, 0, 1] },
    colB: { value: [0, 0, 0, 1] },
    colC: { value: [0, 0, 0, 1] },
    colRoad: { value: [0, 0, 0, 1] },
    colCliff: { value: [0, 0, 0, 1] },
    fadeRockMap: { value: offworldNoiseFine },
    fadeFiner: { value: offworldNoiseFiner },
    sinkDist: { value: 400 },
  };
  material.userData.offworldUniforms = uniforms;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <displacementmap_pars_vertex>", terrainVertexPars)
      .replace("#include <displacementmap_vertex>", terrainVertexMain)
      .replace("#include <project_vertex>", "");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <map_pars_fragment>", terrainFragmentPars)
      .replace("#include <map_fragment>", terrainFragmentMain);
  };
  return { material, uniforms };
}
