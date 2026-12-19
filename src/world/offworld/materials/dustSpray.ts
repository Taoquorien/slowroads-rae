import { PointsMaterial } from "three";
import type { Color } from "three";
import {
  dustFragmentMain,
  dustFragmentPars,
  dustPointSize,
  dustProject,
  dustVertexPars,
} from "../shaders/dustSpray";
import { offworldTexture } from "./shared";

/**
 * The Off-World dust spray material — the recovered `x2`
 * (`SettingsManager.a31845d6.js:18530-18585`).
 *
 * A `PointsMaterial` whose vertex shader grows each puff with its age
 * (`appTime - time`), carries it along its travel direction and lifts it in an
 * arc; the fragment shader rotates the sprite and fades it out. The puff's
 * `intensity`, `direction`, `time` and `rot` are geometry attributes written
 * by `OffWorldDustSpray`; `appTime` lives in `userData` and is advanced there.
 *
 * The original sets `needsCameraPosition = true`; its shader never reads the
 * camera position, so the flag has no visible effect.
 */

/** `xi` (`SettingsManager.a31845d6.js:18466`): `assets/snow_spray.03bb4bca.webp`. */
const SNOW_SPRAY_TEXTURE = "snow_spray.03bb4bca.webp";

/** Recovered `x2`, typed as the spray reads it. */
export interface OffWorldDustSprayMaterial extends PointsMaterial {
  color: Color;
  userData: { appTime: { value: number } };
}

export function createOffWorldDustSprayMaterial(): OffWorldDustSprayMaterial {
  const material = new PointsMaterial({
    size: 5,
    map: offworldTexture(SNOW_SPRAY_TEXTURE),
    transparent: true,
    depthWrite: false,
    color: 11383491,
  }) as OffWorldDustSprayMaterial;
  material.userData.appTime = { value: 0 };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.appTime = material.userData.appTime;
    shader.vertexShader = shader.vertexShader
      .replace("#include <fog_pars_vertex>", `#include <fog_pars_vertex>\n${dustVertexPars}`)
      .replace("#include <project_vertex>", dustProject)
      .replace("#include <logdepthbuf_vertex>", dustPointSize + "\n#include <logdepthbuf_vertex>");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <clipping_planes_pars_fragment>", `#include <clipping_planes_pars_fragment>\n${dustFragmentPars}`)
      .replace("#include <map_particle_fragment>", dustFragmentMain);
  };
  return material;
}
