import { Color, DoubleSide, MeshBasicMaterial, NoColorSpace, Vector3 } from "three";
import type { IUniform, Texture } from "three";
import { jr } from "../assets";
import { Bi, Fi, Gi, Hi, ki, Pi, zi } from "../shaders/clouds";
import { Ki, Qi, Yi, Zi } from "../shaders/sea";
import { driftmasPlaceholder, driftmasTexture } from "./shared";

/**
 * The Driftmas sky, cloud and sea materials — the recovered `Jr`, `p` and `y`
 * with `$r` (`DriftmasMidlineGenerator.13fc1bad.js:4861-4953`).
 *
 * All three are Basic materials. The clouds and the sea replace chunks with
 * their own; the sky material is left plain (the sky dome's own shader is
 * attached by the scene that uses it).
 */

/** Recovered `Jr`. */
export function createDriftmasSkyMaterial(): MeshBasicMaterial {
  return new MeshBasicMaterial({ depthTest: true, fog: true, wireframe: false, toneMapped: true });
}

/** Recovered `p.userData`. `hasClouds` is bound by the hook but no chunk declares it. */
export interface DriftmasCloudUniforms {
  highlight: IUniform<Color>;
  lowlight: IUniform<Color>;
  hasClouds: IUniform<boolean>;
  camPos: IUniform<Vector3>;
  time: IUniform<number>;
  shelfHeight0: IUniform<number>;
  shelfHeight1: IUniform<number>;
  skyScale0: IUniform<number>;
  skyScale1: IUniform<number>;
  mode: IUniform<number>;
  altitude: IUniform<number>;
}

export interface DriftmasCloudMaterial {
  material: MeshBasicMaterial;
  uniforms: DriftmasCloudUniforms;
}

/** Recovered `p`. The cloud shader reads `fogBlend`, so the scene needs a fog object. */
export function createDriftmasCloudMaterial(): DriftmasCloudMaterial {
  const material = new MeshBasicMaterial({
    depthTest: false,
    fog: true,
    map: driftmasPlaceholder,
    toneMapped: true,
    side: DoubleSide,
  });
  const uniforms: DriftmasCloudUniforms = {
    highlight: { value: new Color(16777215) },
    lowlight: { value: new Color(15658734) },
    hasClouds: { value: true },
    camPos: { value: new Vector3() },
    time: { value: 0 },
    shelfHeight0: { value: 1e3 },
    shelfHeight1: { value: 1200 },
    skyScale0: { value: 6e3 },
    skyScale1: { value: 3e3 },
    mode: { value: 0 },
    altitude: { value: 200 },
  };
  material.userData.driftmasUniforms = uniforms;
  // The original key is "clouds"; it is namespaced so it cannot be shared with another scene's clouds.
  material.customProgramCacheKey = () => "driftmas-clouds";
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <uv_pars_vertex>", `#include <uv_pars_vertex>\n${Pi}`)
      .replace("#include <uv_vertex>", `#include <uv_vertex>\n${Hi}`)
      .replace("#include <fog_pars_vertex>", ki)
      .replace("#include <fog_vertex>", zi)
      .replace("#include <project_vertex>", Fi);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <uv_pars_fragment>", `#include <uv_pars_fragment>\n${Gi}`)
      .replace("#include <fog_fragment>", `#include <fog_fragment>\n${Bi}`);
  };
  return { material, uniforms };
}

/** Recovered `y.userData`. */
export interface DriftmasSeaUniforms {
  camPos: IUniform<Vector3>;
  waves: IUniform<Texture>;
  body: IUniform<Color>;
  highlight: IUniform<Color>;
  time: IUniform<number>;
}

export interface DriftmasSeaMaterial {
  material: MeshBasicMaterial;
  uniforms: DriftmasSeaUniforms;
  /** Recovered `$r`: installs the hook and the `WATER_DEPTH` / `WATER_WAVES` defines. */
  configure: (depth?: boolean, waves?: boolean) => void;
}

/**
 * Recovered `y`. Until `configure` runs the material is a plain Basic
 * material, as in the original (the hook is installed by `Kr`).
 */
export function createDriftmasSeaMaterial(): DriftmasSeaMaterial {
  const material = new MeshBasicMaterial({});
  const uniforms: DriftmasSeaUniforms = {
    camPos: { value: new Vector3() },
    waves: { value: driftmasTexture(jr, 4, undefined, NoColorSpace) },
    body: { value: new Color() },
    highlight: { value: new Color() },
    time: { value: 0 },
  };
  material.userData.driftmasUniforms = uniforms;
  const configure = (depth = false, waves = false): void => {
    const defines: Record<string, string> = {};
    if (depth) defines.WATER_DEPTH = "";
    if (waves) defines.WATER_WAVES = "";
    material.defines = defines;
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace("#include <color_pars_vertex>", `#include <color_pars_vertex>\n${Qi}`)
        .replace("#include <color_vertex>", `#include <color_vertex>\n${Yi}`);
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <map_pars_fragment>", `#include <map_pars_fragment>\n${Zi}`)
        .replace("#include <map_fragment>", `#include <map_fragment>\n${Ki}`);
    };
    // Not in the original: three only picks up changed defines when the material version changes.
    material.needsUpdate = true;
  };
  return { material, uniforms, configure };
}
