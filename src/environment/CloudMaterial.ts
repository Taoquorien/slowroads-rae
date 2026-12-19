import { Color, DoubleSide, MeshBasicMaterial, Vector3 } from "three";
import type { Texture } from "three";
import type { CloudPreset } from "./Presets";
import { fogUniforms } from "./Atmosphere";

/**
 * Cloud layer material — the recovered `c9`
 * (`DevMidlineGenerator.7013ef99.js:22479-22550`, chunks `ru`/`nu`/`lu`/`hu`/
 * `du`/`cu`/`gu` at 18187-18500).
 *
 * The layer is one horizontal plane above the camera whose edges are bent
 * downwards by `altitude`, so it reads as a shallow dome. Two "shelves" of the
 * cloud map are projected from the camera position at two heights
 * (`shelfHeight0`, `shelfHeight1`) and two scales (`skyScale0`, `skyScale1`);
 * the lower shelf slides with `time`. The vertex stage reports the plane as
 * fully fogged, so the fragment starts from the sky gradient the fog chunk
 * paints and blends the cloud colour over it, fading out toward the horizon
 * (`dist`) and toward the horizon haze (`fogBlend`).
 *
 * The material is a `MeshBasicMaterial` with `depthTest: false`, fog enabled,
 * the cloud map and `DoubleSide`. The season function assigns the map and the
 * preset's colours and shelf values; the graphics settings assign `altitude`.
 */

export interface CloudUniforms {
  highlight: { value: Color };
  lowlight: { value: Color };
  /** Passed by the original but never declared in the shader. */
  hasClouds: { value: boolean };
  camPos: { value: Vector3 };
  time: { value: number };
  shelfHeight0: { value: number };
  shelfHeight1: { value: number };
  skyScale0: { value: number };
  skyScale1: { value: number };
  mode: { value: number };
  altitude: { value: number };
}

export interface CloudMaterialHandles {
  material: MeshBasicMaterial;
  uniforms: CloudUniforms;
}

/** Recovered `ru`. */
const CLOUD_VERTEX_PARS = /* glsl */ `
    uniform float time;
    uniform vec3 camPos;
    uniform float shelfHeight0;
    uniform float shelfHeight1;
    uniform float skyScale0;
    uniform float skyScale1;
    uniform float altitude;

    varying vec4 wPos;
    varying vec2 vUv;
    varying vec2 vUUv;
    varying vec2 vUUUv;
    varying vec2 vUUUUv;

    varying float dist;

`;

/** Recovered `nu`. */
const CLOUD_VERTEX_UV = /* glsl */ `
    wPos = modelMatrix * vec4( position, 1.0 );

    // Distance (height) from camera to virtual plane
    // Big hmm here, these values may intersect with road on rare occasions, could min them
    float h0 = shelfHeight0 - camPos.y;

    // Distance from camera to image plane
    float h1 = shelfHeight1 - camPos.y;

    vUv = uv;

    // First shelf...
    vUUv.x = wPos.x + time;
    vUUv.y = wPos.z + time;
    vUUv /= skyScale0 * altitude;

    float scale1 = skyScale1 * altitude;
    float lowerScale = scale1 * h1 / h0;
    float motionScale = (h1 - h0) / h0;

    // Second shelf
    vUUUv.x = ((wPos.x + camPos.x * motionScale ) / lowerScale) + time / scale1;
    vUUUv.y = ((wPos.z + camPos.z * motionScale ) / lowerScale) + time / scale1;


    // Offset copy of second shelf used for shading?
    vUUUUv.x = vUUUv.x + 0.001;
    vUUUUv.y = vUUUv.y - 0.001;

    // Use UVs to  look up  distance from camera...
    float vX = (uv.x - 0.5) * 2.0;
    float vY = (uv.y - 0.5) * 2.0;
    dist = max(0.0, 1.0 - sqrt((vX * vX) + (vY * vY)));
`;

/** Recovered `lu`: the plane's rim drops by `altitude` so the layer domes down to the horizon. */
const CLOUD_PROJECT = /* glsl */ `

    transformed.z += (1.0 - dist)*(1.0 - dist) * altitude;

    vec4 mvPosition = vec4( transformed, 1.0 );

    #ifdef USE_BATCHING

        mvPosition = batchingMatrix * mvPosition;

    #endif

    #ifdef USE_INSTANCING

        mvPosition = instanceMatrix * mvPosition;

    #endif

    mvPosition = modelViewMatrix * mvPosition;

    gl_Position = projectionMatrix * mvPosition;
`;

/** Recovered `hu`. */
const CLOUD_FOG_PARS = /* glsl */ `
#ifdef USE_FOG

	varying float vFogDepth;
    varying float vFogBlend;
    varying vec3 vFogPos;
    uniform float fogFar;
    varying float vHaze;

    #ifdef FOG_EXP2
        uniform float fogDensity;
    #endif

    uniform float fogNear;
    uniform float hazeHeight;
    uniform float hazeIntensity;

#endif
`;

/** Recovered `du`: the layer is always at the far end of the fog ramp. */
const CLOUD_FOG_VERTEX = /* glsl */ `
    #ifdef USE_FOG

        vFogDepth = fogFar;

        vFogPos = (modelMatrix * vec4(transformed, 1.0)).xyz;

        vHaze = 0.0;

        vFogBlend = 1.0;
        float fogAvg = (fogFar + fogNear) / 2.0;
        if(fogAvg < 500.0) {
            if(fogAvg <  50.0) {
                vFogBlend = 0.0;
            } else {
                vFogBlend = (fogAvg-50.0) / 450.0;
            }
        }
        if(hazeHeight < 0.0) {
            vFogBlend *= (1.0 - hazeIntensity);
        }

        #ifdef FOG_EXP2
            vFogDepth = max(0.0, (vFogDepth - fogNear) * (fogFar / (fogFar - fogNear)));
        #endif

        #ifdef FOG_EXP2

            vFogDepth = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );

        #else

            vFogDepth = smoothstep( fogNear, fogFar, vFogDepth );

        #endif

    #endif
`;

/** Recovered `cu`. */
const CLOUD_FRAGMENT_PARS = /* glsl */ `
    uniform vec3 highlight;
    uniform vec3 lowlight;
    uniform float mode;

    varying vec2 vUv;
    varying vec2 vUUv;
    varying vec2 vUUUv;
    varying vec2 vUUUUv;
    varying float dist;

    highp float random(vec2 coords) {
        return (fract(sin(dot(coords.xy, vec2(12.9898,78.233))) * 43758.5453) * 0.2) - 0.1;
    }

    float remap(float value, float min1, float max1, float min2, float max2) {
        return min2 + (value - min1) * (max2 - min2) / (max1 - min1);
    }
`;

/**
 * Recovered `gu`. The blend modes the author left commented out are omitted;
 * every active statement is verbatim.
 */
const CLOUD_FRAGMENT = /* glsl */ `

    vec4 c1 = texture2D(map, vUUv);
    vec4 c2 = texture2D(map, vUUUv);

    vec4 cloudCol = c1;

    ///////////////////// ITERATIONS /////////////////////////

    if(mode == 0.0) {

        vec4 c3 = texture2D(map, vUUUUv);

        float ic1 = 1.0 - c1.a;
        float ic2 = 1.0 - c2.a;
        float ic = 1.0 - ic1 * ic2;

        // ic *= c1.a * c3.a;// * c2.a;
        ic *= c3.a;

        cloudCol = vec4(lowlight, ic);

        cloudCol.rgb = mix(cloudCol.rgb, highlight, c3.a * ic);

        gl_FragColor.rgb = mix(gl_FragColor.rgb, cloudCol.rgb, cloudCol.a * min(1.0,fogBlend)*dist);

    } else if(mode == 1.0)  {

        vec4 c3 = texture2D(map, vUUUUv);

        cloudCol.rgb = lowlight;

        // Screen alpha
        cloudCol.a = 1.0 - (1.0 - c1.a) * (1.0 - c2.a);

        cloudCol.rgb = mix(lowlight, highlight,  c1.a * cloudCol.a * c3.a);

        gl_FragColor.rgb = mix(gl_FragColor.rgb, cloudCol.rgb, cloudCol.a * dist * dist);

    } else if(mode == 2.0) {
        vec4 c3 = texture2D(map, vUUUUv);

        // Two-tone

        c1.a = remap(c1.a, 0.0, 1.0, 0.0, 1.0);
        c2.a = remap(c2.a, 0.0, 1.0, 0.25, 1.0);
        c3.a = remap(c3.a, 0.0, 1.0, 0.0, 0.5);

        c2.a *= c1.a;
        c3.a *= c1.a;

        cloudCol.rgb = lowlight;

        // Screen blend the initial alpha
        float ic1 = 1.0 - c1.a;
        float ic2 = 1.0 - c2.a;
        cloudCol.a = 1.0 - (ic1 * ic2);

        cloudCol.rgb = mix(cloudCol.rgb, highlight*1.5, c3.a * (dist * 2.0)); // More pink above


        gl_FragColor.rgb = mix(gl_FragColor.rgb, cloudCol.rgb, cloudCol.a * min(1.0,fogBlend)*dist);

    } else if(mode == 3.0) {

        vec4 c3 = texture2D(map, vUUUUv);

        float c23 = 1.0 - (1.0 - c3.a) * (1.0 - c2.a);

        cloudCol.rgb = mix(lowlight, highlight, min(c2.a, c3.a));

        cloudCol.a = max(c2.a, c1.a * c3.a);


        gl_FragColor.rgb = mix(gl_FragColor.rgb, cloudCol.rgb, cloudCol.a * dist * dist);
    } else if(mode == 4.0) {


    }
`;

export function createCloudMaterial(
  map: Texture,
  clouds: CloudPreset,
  altitude: number,
): CloudMaterialHandles {
  const material = new MeshBasicMaterial({
    depthTest: false,
    fog: true,
    map,
    toneMapped: true,
    side: DoubleSide,
  });
  material.customProgramCacheKey = () => "clouds";

  const uniforms: CloudUniforms = {
    highlight: { value: new Color(clouds.highlight) },
    lowlight: { value: new Color(clouds.lowlight) },
    hasClouds: { value: true },
    camPos: { value: new Vector3() },
    time: { value: 0 },
    shelfHeight0: { value: clouds.shelfHeight0 },
    shelfHeight1: { value: clouds.shelfHeight1 },
    skyScale0: { value: clouds.skyScale0 },
    skyScale1: { value: clouds.skyScale1 },
    mode: { value: clouds.mode },
    altitude: { value: altitude },
  };

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    // The fog uniforms the recovered `hu` declares; they follow the scene's
    // fog object (`AtmosphereFog.update`).
    Object.assign(shader.uniforms, fogUniforms);

    shader.vertexShader = shader.vertexShader
      .replace("#include <uv_pars_vertex>", `#include <uv_pars_vertex>\n${CLOUD_VERTEX_PARS}`)
      .replace("#include <uv_vertex>", `#include <uv_vertex>\n${CLOUD_VERTEX_UV}`)
      .replace("#include <fog_pars_vertex>", CLOUD_FOG_PARS)
      .replace("#include <fog_vertex>", CLOUD_FOG_VERTEX)
      .replace("#include <project_vertex>", CLOUD_PROJECT);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <uv_pars_fragment>", `#include <uv_pars_fragment>\n${CLOUD_FRAGMENT_PARS}`)
      .replace("#include <fog_fragment>", `#include <fog_fragment>\n${CLOUD_FRAGMENT}`);
  };

  return { material, uniforms };
}
