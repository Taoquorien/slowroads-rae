import { Color, MeshBasicMaterial, Vector3 } from "three";
import type { Texture } from "three";

/**
 * Sea surface material — the recovered `ve` (`q5` in the scene bundle).
 *
 * Evidence: `DevMidlineGenerator.7013ef99.js:20915-20954` (the material and its
 * `onBeforeCompile` hook, configured by `uf(depth, waves)` from `df`) and
 * `17459-17685` (the four shader snippets). The base is a `MeshBasicMaterial`
 * (`Te` = three's basic material); the colour is the preset's `water.base`,
 * blended towards `water.body` by the squared view angle and towards
 * `water.highlight` at grazing angles:
 *
 * - `WATER_WAVES` scrolls three wave-map lookups (`waves`) that perturb the
 *   view-angle term, and advances with `time`;
 * - `WATER_DEPTH` reads the per-vertex `depth` attribute (the terrain height
 *   under each sea vertex), discards water that is well under ground, darkens
 *   deep water and reduces the highlights in the shallows.
 *
 * `SettingsManager.a31845d6.js:16006-16010` feeds the camera world position and
 * the frame time into the uniforms every frame.
 */

const VERTEX_PARS = /* glsl */ `
#ifdef WATER_DEPTH
    attribute float depth;
#endif

#ifdef WATER_WAVES
    uniform float time;

    varying vec2 vUw;
    varying vec2 vUUw;
    varying vec2 vUUUw;
#endif

varying vec4 wPos;

#ifdef WATER_DEPTH
    varying float vDepth;
#endif
`;

const VERTEX_BODY = /* glsl */ `
wPos = modelMatrix * vec4( position, 1.0 );

#ifdef WATER_WAVES
    vUw.x = (time + wPos.x) / 200.0;
    vUw.y = (time + wPos.z) / 200.0;

    vUUw.x = (wPos.x - time) / 800.0;
    vUUw.y = (wPos.z - time) / 800.0;

    vUUUw.x = (wPos.x - time) / 300.0;
    vUUUw.y = (wPos.z - time) / 300.0;
#endif

#ifdef WATER_DEPTH
    vDepth = depth;
#endif
`;

const FRAGMENT_PARS = /* glsl */ `
uniform vec3 camPos;
uniform vec3 body;
uniform vec3 highlight;

#ifdef WATER_WAVES
    uniform sampler2D waves;

    varying vec2 vUw;
    varying vec2 vUUw;
    varying vec2 vUUUw;
#endif

varying vec4 wPos;

#ifdef WATER_DEPTH
    varying float vDepth;
#endif

vec3 upvec = vec3(0.0,1.0,0.0);
`;

const FRAGMENT_BODY = /* glsl */ `
#ifdef WATER_DEPTH
    // Abandon water rendering if it's well under ground
    if(vDepth > 10.0) {
        discard;
    }

    float vDepthFactor;
#endif

vec3 camNorm = normalize(vec3(
    camPos.x - wPos.x,
    camPos.y - wPos.y,
    camPos.z - wPos.z
));

float seaDot = dot(camNorm, upvec);

#if defined(WATER_WAVES) || defined(WATER_DEPTH)

    // Add lightness
    float wave1 = texture2D(waves, vUw).r + 0.1;
    float wave2 = texture2D(waves, vUUw).r + 0.1;

    // Add darkness?
    float wave4 = (texture2D(waves, vUUUw).r + 0.1);
    float wave5 = (texture2D(waves, vUUw - vUw).r + 0.1);

    //// WAVE RIPPLES

    float darkReflect = 0.0;

    // Extra dark ripples by sea edge
    seaDot += wave4 * wave5 * (0.5 + darkReflect / 4.0);
    // No ripples by sea edge
    seaDot -= wave1 * wave2 * (1.0 - darkReflect);

    //// CLAMP SEADOT

    seaDot = min(max(0.0, seaDot), 1.0);

    //// BLEND SKY WITH DARK BY SEADOT

    float seaDotMix = 1.0 - seaDot;
    diffuseColor.rgb = mix(diffuseColor.rgb, body, seaDotMix * seaDotMix);

    //// DARKEN DEPTHS

    #ifdef WATER_DEPTH

    if(vDepth < 0.0) {
        diffuseColor *= 1.0 - min(1.0, vDepth / -15.0) * 0.3;
    }

    #endif

    //// HIGHLIGHTS ON SHALLOW ANGLES

    float sunDotMix = 0.0;

    #ifdef WATER_DEPTH

        // Undo the depth factor so it doesn't mess up the highlights
        if(vDepth > -5.0) {
            seaDot *= 0.7 + 0.3 * (vDepth / -5.0);
        }

    #endif

    if(seaDot < 0.125) {
        sunDotMix = 1.0 - seaDot * 8.0;
    }

    diffuseColor.rgb = mix(diffuseColor.rgb, highlight, sunDotMix * sunDotMix);

#else
    float seaDotMix = 1.0 - seaDot;
    diffuseColor.rgb = mix(diffuseColor.rgb, body, seaDotMix * seaDotMix);
#endif
`;

export interface SeaMaterialOptions {
  /** `maps.sea_waves`: a single-channel wave height map, sampled as data. */
  waves: Texture | null;
  /** `water.base` — the lit surface colour. */
  base: number;
  /** `water.body` — the colour the surface turns to at steep view angles. */
  body: number;
  /** `water.highlight` — the colour at grazing angles. */
  highlight: number;
  /** `sea.depth` — define `WATER_DEPTH`. */
  depth: boolean;
  /** `sea.waves` — define `WATER_WAVES`. */
  wavesEnabled: boolean;
}

export class SeaMaterial extends MeshBasicMaterial {
  readonly uniforms = {
    camPos: { value: new Vector3() },
    waves: { value: null as Texture | null },
    body: { value: new Color() },
    highlight: { value: new Color() },
    time: { value: 0 },
  };
  private wavesEnabled = false;
  /** Recovered `ANIMATE_WATER`: false while the season's water is frozen. */
  private animate = true;

  constructor(options: SeaMaterialOptions) {
    super();
    this.configure(options);
  }

  /** Recovered `uf(depth, waves)` plus the palette assignment. */
  configure(options: SeaMaterialOptions): void {
    const defines: Record<string, string> = {};
    if (options.depth) defines.WATER_DEPTH = "";
    if (options.wavesEnabled) defines.WATER_WAVES = "";
    (this as unknown as { defines: Record<string, string> }).defines = defines;
    this.wavesEnabled = options.wavesEnabled;
    this.color.setHex(options.base);
    this.uniforms.body.value.setHex(options.body);
    this.uniforms.highlight.value.setHex(options.highlight);
    this.uniforms.waves.value = options.waves;
    this.onBeforeCompile = (shader) => {
      shader.uniforms.body = this.uniforms.body;
      shader.uniforms.highlight = this.uniforms.highlight;
      shader.uniforms.waves = this.uniforms.waves;
      shader.uniforms.time = this.uniforms.time;
      shader.uniforms.camPos = this.uniforms.camPos;
      shader.vertexShader = shader.vertexShader
        .replace("#include <color_pars_vertex>", `#include <color_pars_vertex>\n${VERTEX_PARS}`)
        .replace("#include <color_vertex>", `#include <color_vertex>\n${VERTEX_BODY}`);
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <map_pars_fragment>", `#include <map_pars_fragment>\n${FRAGMENT_PARS}`)
        .replace("#include <map_fragment>", `#include <map_fragment>\n${FRAGMENT_BODY}`);
      return shader;
    };
    this.needsUpdate = true;
  }

  setWaves(waves: Texture | null): void {
    this.uniforms.waves.value = waves;
  }

  /** Recovered `qn = !(i.effects?.frozenWater)` (`DevMidlineGenerator.7013ef99.js:21904`). */
  setAnimate(animate: boolean): void {
    this.animate = animate;
  }

  /** Recovered per-frame update (`SettingsManager.a31845d6.js:16006-16010`). */
  update(cameraWorldPosition: Vector3, dt: number): void {
    this.uniforms.camPos.value.copy(cameraWorldPosition);
    if (this.wavesEnabled && this.animate) this.uniforms.time.value += dt;
  }
}
