import { Color, MeshBasicMaterial, Vector3 } from "three";
import type { IUniform } from "three";
import {
  cloudFragmentMain,
  cloudFragmentPars,
  cloudFogParsVertex,
  cloudFogVertex,
  cloudProject,
  cloudVertexMain,
  cloudVertexPars,
} from "../shaders/clouds";
import { offworldEarthrise, offworldPlaceholder } from "./shared";

/**
 * The Off-World sky, cloud and earthrise materials — the recovered `Q8`,
 * `z0` and `yh` (`SettingsManager.a31845d6.js:16873-16905`).
 */

/** Recovered `Q8`: the flat back plane at the far distance — a plain fogged Basic material. */
export function createOffWorldSkyMaterial(): MeshBasicMaterial {
  return new MeshBasicMaterial({ depthTest: true, fog: true, wireframe: false });
}

/** Recovered `z0.userData`. `hasClouds` is bound by the hook but no chunk declares it. */
export interface OffWorldCloudUniforms {
  highlight: IUniform<Color>;
  lowlight: IUniform<Color>;
  hasClouds: IUniform<boolean>;
  camPos: IUniform<Vector3>;
  time: IUniform<number>;
  shelfHeight0: IUniform<number>;
  shelfHeight1: IUniform<number>;
  skyScale0: IUniform<number>;
  skyScale1: IUniform<number>;
  altitude: IUniform<number>;
}

export interface OffWorldCloudMaterial {
  material: MeshBasicMaterial;
  uniforms: OffWorldCloudUniforms;
}

/** Recovered `z0`. Unlike the Driftmas cloud material it is single-sided. */
export function createOffWorldCloudMaterial(): OffWorldCloudMaterial {
  const material = new MeshBasicMaterial({ depthTest: false, fog: true, map: offworldPlaceholder });
  const uniforms: OffWorldCloudUniforms = {
    highlight: { value: new Color(16777215) },
    lowlight: { value: new Color(15658734) },
    hasClouds: { value: true },
    camPos: { value: new Vector3() },
    time: { value: 0 },
    shelfHeight0: { value: 1e3 },
    shelfHeight1: { value: 1200 },
    skyScale0: { value: 6e3 },
    skyScale1: { value: 3e3 },
    altitude: { value: 200 },
  };
  material.userData.offworldUniforms = uniforms;
  // The original key is "clouds"; it is namespaced so it cannot be shared with another scene's clouds.
  material.customProgramCacheKey = () => "offworld-clouds";
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <uv_pars_vertex>", `#include <uv_pars_vertex>\n${cloudVertexPars}`)
      .replace("#include <uv_vertex>", `#include <uv_vertex>\n${cloudVertexMain}`)
      .replace("#include <fog_pars_vertex>", cloudFogParsVertex)
      .replace("#include <fog_vertex>", cloudFogVertex)
      .replace("#include <project_vertex>", cloudProject);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <uv_pars_fragment>", `#include <uv_pars_fragment>\n${cloudFragmentPars}`)
      .replace("#include <fog_fragment>", `#include <fog_fragment>\n${cloudFragmentMain}`);
  };
  return { material, uniforms };
}

/** Recovered `yh`: the earthrise plane behind the lunar sky. */
export function createOffWorldEarthriseMaterial(): MeshBasicMaterial {
  return new MeshBasicMaterial({
    map: offworldEarthrise,
    depthTest: false,
    fog: false,
    alphaTest: 0.5,
  });
}
