import { PointsMaterial } from "three";
import { driftmasTexture } from "./shared";

/**
 * The snow spray material — the recovered `f2`
 * (`SettingsManager.a31845d6.js:33451-33574`).
 *
 * A `PointsMaterial` whose vertex shader grows each puff with its age
 * (`appTime - time`), carries it along its travel direction and lifts it in an
 * arc; the fragment shader rotates the sprite and fades it out. The puff's
 * `intensity`, `direction`, `time` and `rot` are geometry attributes written
 * by `SnowSpray`; `appTime` lives in `userData` and is advanced there.
 *
 * `needsCameraPosition` is set on the original material but its shader never
 * reads the camera position, so it is left out here.
 */

/** `xi` (`SettingsManager.a31845d6.js:18466`): `assets/snow_spray.03bb4bca.webp`. */
const SNOW_SPRAY_TEXTURE = "snow_spray.03bb4bca.webp";

/** Recovered `ed`: the vertex declarations. */
const VERTEX_PARS = /* glsl */ `
    uniform float appTime;
    attribute float direction;
    attribute float intensity;
    attribute float time;
    attribute float rot;

    varying float vOpacity;
    varying float vFade;
    varying float vRot;
`;

/** Recovered `id`: replaces `project_vertex`. */
const VERTEX_PROJECT = /* glsl */ `

    vec4 wPos = modelMatrix * vec4( position, 1.0 );

    float vAge = (appTime - time);
    vRot = rot + appTime * (1.0 + intensity - rot);

    // float vSize = min(12.0, (0.1 + min(0.2, intensity)) + (vAge * 1.0 + intensity)) * (1.0 + rot * 0.2);

    float vSize = 0.8 + ((vAge) * 2.5) * (1.0 + intensity * 2.0);

    vFade = (1.0 - (min(1.0, (vAge / (3.0))))) * (0.5 + rot * 0.5) * intensity;


    transformed.x += cos(direction) * vAge * intensity;
    transformed.z += sin(direction) * vAge * intensity;
    // transformed.y += vSize/2.0;


    vAge = min(1.0, vAge);
    transformed.y += (sin(vAge * 3.14 / (1.0 + intensity))) * (0.5 + intensity * 0.5); // + vAge * intensity) * intensity ;
    // transformed.y = max(vSize/2.0, transformed.y);

    vec4 mvPosition = vec4( transformed, 1.0 );

    #ifdef USE_INSTANCING

        mvPosition = instanceMatrix * mvPosition;

    #endif

    mvPosition = modelViewMatrix * mvPosition;

    gl_Position = projectionMatrix * mvPosition;

`;

/** Recovered `sd`: the point size, before `logdepthbuf_vertex`. */
const VERTEX_SIZE = /* glsl */ `

    gl_PointSize = vSize * scale / -mvPosition.z;
    vAge = min(1.0, vAge);

`;

/** Recovered `ad`: the fragment declarations. */
const FRAGMENT_PARS = /* glsl */ `

    uniform float appTime;

    varying float vFade;
    varying float vRot;

    vec2 rotate2D(vec2 v, float a) {
        float s = sin(a);
        float c = cos(a);
        return mat2(c, -s, s, c) * v;
    }

`;

/** Recovered `nd`: replaces `map_particle_fragment`. */
const FRAGMENT_MAP = /* glsl */ `

    if(vFade == 0.0) {
        discard;
    }

    vec2 uv = gl_PointCoord - 0.5;
    float s = sin(-vRot);
    float c = cos(-vRot);
    uv = mat2(c, -s, s, c) * uv;
    uv += 0.5;

    if(uv.x < 0. || uv.y < 0. || uv.x > 1. || uv.y > 1.) {
        discard;
    }

    diffuseColor.a = 0.0;
    vec4 tex = texture2D(map, uv);
    diffuseColor *= tex;
    diffuseColor.a = tex.a * tex.a * vFade;

`;

export function createDriftmasSnowSprayMaterial(): PointsMaterial {
  const material = new PointsMaterial({
    size: 5,
    map: driftmasTexture(SNOW_SPRAY_TEXTURE),
    transparent: true,
    depthWrite: false,
    color: 11383491,
  });
  const appTime = { value: 0 };
  material.userData.appTime = appTime;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.appTime = appTime;
    shader.vertexShader = shader.vertexShader
      .replace("#include <fog_pars_vertex>", `#include <fog_pars_vertex>\n${VERTEX_PARS}`)
      .replace("#include <project_vertex>", VERTEX_PROJECT)
      .replace("#include <logdepthbuf_vertex>", `${VERTEX_SIZE}\n#include <logdepthbuf_vertex>`);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <clipping_planes_pars_fragment>",
        `#include <clipping_planes_pars_fragment>\n${FRAGMENT_PARS}`,
      )
      .replace("#include <map_particle_fragment>", FRAGMENT_MAP);
    return shader;
  };
  return material;
}
