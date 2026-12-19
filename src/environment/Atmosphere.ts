import { Color, ShaderChunk, SRGBColorSpace, UniformsUtils } from "three";
import type { IUniform, Scene } from "three";

/**
 * The recovered atmosphere: custom fog chunks, fog object and fog uniforms.
 *
 * Evidence: `DevMidlineGenerator.7013ef99.js:16295-16490` exports the four
 * replacement chunks (`iu`/`su`/`au`/`ou`) that the original installs into
 * `THREE.ShaderChunk` (`fog_pars_vertex`, `fog_vertex`, `fog_pars_fragment`,
 * `fog_fragment`). They implement:
 *
 *  - cylindrical distance instead of view-space depth;
 *  - a linear or exponential-squared (`FOG_EXP2`, graphics detail above 2)
 *    near/far ramp;
 *  - a vertical value-noise height haze (`hazeHeight` / `hazeIntensity`);
 *  - `vHaze = distance / fogFar` aerial desaturation toward `fogColorC`;
 *  - a final angular blend from `fogColorA` to `fogColorB` based on height
 *    above the camera (`vFogBlend`), which paints the sky-plane gradient.
 *
 * Every fog value is a uniform, because the scene manager rewrites them as the
 * camera moves (`SettingsManager.a31845d6.js:16032-16067`, `16097-16124`):
 * inside a height-haze layer the ramp closes in toward `0.1 * far`, and below
 * the water line the fog becomes the water colours over a 25-50 m ramp.
 *
 * Two adaptations are needed to run the recovered GLSL on stock three r155:
 *
 *  1. The original extends its own three build: `UniformsLib.fog` carries
 *     `fogColorA/B/C`, `hazeHeight` and `hazeIntensity`, and its patched
 *     `refreshFogUniforms` (`conifers.26f84295.js:18753-18763`) uploads all
 *     eight from the scene's fog object. Stock three knows only `fogColor`,
 *     `fogNear`, `fogFar` and `fogDensity`, so `installFogUniforms` wraps
 *     `UniformsUtils.clone` — the one function three uses to build a built-in
 *     material's uniform set (`WebGLPrograms.getUniforms`) — and adds the
 *     shared uniform objects below to every set that has fog uniforms. They
 *     are shared by reference, so `AtmosphereFog.update` writes each value
 *     once per frame for every material. A `ShaderMaterial` would have to
 *     spread `fogUniforms` into its own `uniforms` instead.
 *  2. The original marks the sky/cloud materials `needsCameraPosition = true`,
 *     because its renderer only uploads `cameraPosition` for materials that ask
 *     for it. Stock three uploads it only for standard/phong/toon/shader
 *     materials, so the fog chunks derive the camera position from
 *     `viewMatrix` instead, which is exact for every material.
 *
 * The fog chunk runs after tone mapping and the colour-space conversion, and
 * the renderer uploads fog colours in its output colour space (sRGB for the
 * canvas), so `fogColorA/B/C` hold sRGB components.
 */

/** The eight fog uniforms the recovered chunks declare. */
export const fogUniforms: {
  fogColorA: IUniform<Color>;
  fogColorB: IUniform<Color>;
  fogColorC: IUniform<Color>;
  fogNear: IUniform<number>;
  fogFar: IUniform<number>;
  fogDensity: IUniform<number>;
  hazeHeight: IUniform<number>;
  hazeIntensity: IUniform<number>;
} = {
  fogColorA: { value: new Color() },
  fogColorB: { value: new Color() },
  fogColorC: { value: new Color() },
  fogNear: { value: 0 },
  fogFar: { value: 1 },
  fogDensity: { value: 0 },
  hazeHeight: { value: 0 },
  hazeIntensity: { value: 0 },
};

let uniformsInstalled = false;

function installFogUniforms(): void {
  if (uniformsInstalled) return;
  uniformsInstalled = true;
  const utils = UniformsUtils as { clone: <T>(src: T) => T };
  const clone = utils.clone;
  utils.clone = <T>(src: T): T => {
    const dst = clone(src) as Record<string, unknown>;
    if ("fogColor" in dst) Object.assign(dst, fogUniforms);
    return dst as T;
  };
}

export interface AtmosphereParams {
  colorA: number;
  colorB: number;
  colorC: number;
  /** `b$` — fog.near as a fraction of the view distance. */
  nearFactor: number;
  /** `FOG_FAR_FACTOR` — fog.far as a fraction of the view distance. */
  farFactor: number;
  hazeHeight: number;
  hazeIntensity: number;
  /** `FWD_VIEW_DISTANCE = graphics.viewDistance tileSize * 2`. */
  viewDistance: number;
  /** `FOG_EXP2 = graphics detail > 2`; false for the reference settings. */
  exp2: boolean;
  /** `i.water.underwater` (`Cs`): fog colour A below the water line. */
  underwater: number;
  /** `i.water.body` (`Ns`): fog colour B below the water line. */
  waterBody: number;
}

const BLACK = new Color(0);

/**
 * The recovered fog object (`oe`/`he` in the original, with the extra colours
 * and haze fields its patched three reads). Three reads `color`, `near`, `far`,
 * `density` and the `isFog`/`isFogExp2` flags; `update` keeps those in step
 * with the shared uniforms.
 */
export class AtmosphereFog {
  readonly isFog = true;
  readonly isFogExp2: boolean;
  name = "";
  /** three's `fog.color`; the same object as `colorA`. */
  readonly color: Color;
  readonly colorA: Color;
  readonly colorB: Color;
  readonly colorC: Color;
  near: number;
  far: number;
  density: number;
  hazeHeight: number;
  hazeIntensity: number;
  /** The camera is below the water line. */
  underwater = false;
  /** The camera is inside the height-haze layer. */
  inHaze = false;
  /** Recovered `n = min(1, depth / 5)` of `updateFog(true)`. */
  depthFactor = 0;

  private readonly baseColorA: number;
  private readonly baseColorB: number;
  private readonly baseNear: number;
  private readonly baseFar: number;
  private readonly baseDensity: number;
  private readonly baseHazeHeight: number;
  private readonly baseHazeIntensity: number;
  private readonly underwaterColor: number;
  private readonly waterBodyColor: number;

  constructor(params: AtmosphereParams) {
    installAtmosphere();
    this.isFogExp2 = params.exp2;
    this.baseColorA = params.colorA;
    this.baseColorB = params.colorB;
    this.baseNear = params.viewDistance * params.nearFactor;
    this.baseFar = params.viewDistance * params.farFactor;
    this.baseDensity = Math.sqrt(5 / (this.baseFar * this.baseFar));
    this.baseHazeHeight = params.hazeHeight;
    this.baseHazeIntensity = params.hazeIntensity;
    this.underwaterColor = params.underwater;
    this.waterBodyColor = params.waterBody;
    this.colorA = new Color(params.colorA);
    this.colorB = new Color(params.colorB);
    this.colorC = new Color(params.colorC);
    this.color = this.colorA;
    this.near = this.baseNear;
    this.far = this.baseFar;
    this.density = this.baseDensity;
    this.hazeHeight = this.baseHazeHeight;
    this.hazeIntensity = this.baseHazeIntensity;
    this.upload();
  }

  /**
   * Recovered per-frame fog update: `SettingsManager.a31845d6.js:16032-16067`
   * for the height haze and `updateFog` at `16097-16124` for the water line.
   * `cameraY` is the camera's world height (`Y.worldPos.y`).
   *
   * A positive `hazeHeight` is a mist layer of that thickness above the
   * terrain: below it the ramp closes in by the layer's intensity. A negative
   * `hazeHeight` is a layer of that thickness in the sky: above it the ramp
   * closes in to a tenth of the far distance.
   */
  update(cameraY: number): void {
    if (cameraY < 0) {
      this.updateUnderwater(-cameraY);
      this.underwater = true;
    } else if (this.underwater) {
      this.underwater = false;
      this.updateSurface();
    }
    if (!this.underwater) {
      if (this.baseHazeHeight > 0 && cameraY < this.baseHazeHeight) {
        let e = 1 - cameraY / this.baseHazeHeight;
        e *= e;
        this.hazeHeight = this.baseHazeHeight * (1 + 3 * e);
        this.near = this.baseNear * (1 - e * this.baseHazeIntensity);
        this.far = this.baseFar * (1 - e * Math.min(0.9, this.baseHazeIntensity));
        this.density = Math.sqrt(5 / (this.far * this.far));
        this.inHaze = true;
      } else if (this.baseHazeHeight < 0 && cameraY > -this.baseHazeHeight) {
        let e = cameraY / -this.baseHazeHeight - 1;
        if (e > 1) e = 1;
        e *= e;
        this.hazeHeight = this.baseHazeHeight * (1 - e * this.baseHazeIntensity);
        if (this.hazeHeight >= 0) this.hazeHeight = -1;
        this.near = this.baseNear * (1 - e);
        this.far = this.baseFar * (1 - e * 0.9);
        this.density = Math.sqrt(5 / (this.far * this.far));
        this.inHaze = true;
      } else if (this.inHaze) {
        this.inHaze = false;
        this.hazeHeight = this.baseHazeHeight;
        this.near = this.baseNear;
        this.far = this.baseFar;
        this.density = this.baseDensity;
      }
    }
    this.upload();
  }

  /** Recovered `updateFog(true, depth)`: the water colours over a 25-50 m ramp. */
  private updateUnderwater(depth: number): void {
    const n = Math.min(1, depth / 5);
    this.depthFactor = n;
    this.colorA.setHex(this.underwaterColor).lerp(BLACK, n);
    this.colorB.setHex(this.waterBodyColor).lerp(this.colorA, n);
    this.near = -50;
    this.far = 25 + 25 * (1 - n);
    this.density = Math.sqrt(5 / (this.far * this.far));
  }

  /** Recovered `updateFog(false)`: back to the preset's surface fog. */
  private updateSurface(): void {
    this.depthFactor = 0;
    this.near = this.baseNear;
    this.far = this.baseFar;
    this.density = this.baseDensity;
    this.colorA.setHex(this.baseColorA);
    this.colorB.setHex(this.baseColorB);
  }

  /** Write the current values to the uniforms every fog-enabled material shares. */
  private upload(): void {
    fogUniforms.fogNear.value = this.near;
    fogUniforms.fogFar.value = this.far;
    fogUniforms.fogDensity.value = this.density;
    fogUniforms.hazeHeight.value = this.hazeHeight;
    fogUniforms.hazeIntensity.value = this.hazeIntensity;
    this.colorA.getRGB(fogUniforms.fogColorA.value, SRGBColorSpace);
    this.colorB.getRGB(fogUniforms.fogColorB.value, SRGBColorSpace);
    this.colorC.getRGB(fogUniforms.fogColorC.value, SRGBColorSpace);
  }
}

/** Camera world position from the view matrix (see note 2 above). */
const CAMERA_FROM_VIEW = /* glsl */ `
vec3 srCameraPos() {
	mat3 srV = mat3(viewMatrix);
	vec3 srT = viewMatrix[3].xyz;
	return -vec3(dot(srV[0], srT), dot(srV[1], srT), dot(srV[2], srT));
}
`;

/** Recovered `iu`. */
const FOG_VERTEX_PARS = /* glsl */ `
#ifdef USE_FOG

	varying float vFogDepth;
    varying vec3 vFogPos;
	varying float vFogBlend;
	varying float vHaze;

    #ifdef FOG_EXP2
		uniform float fogDensity;
    #endif

	uniform float fogNear;
	uniform float fogFar;

    uniform float hazeHeight;
    uniform float hazeIntensity;

${CAMERA_FROM_VIEW}

float noise(vec2 p, float freq ){
	float unit = 1024./freq;
	vec2 ij = floor(p/unit);
	vec2 xy = mod(p,unit)/unit;
	//xy = 3.*xy*xy-2.*xy*xy*xy;
	xy = .5*(1.-cos(PI*xy));
	float a = rand((ij+vec2(0.,0.)));
	float b = rand((ij+vec2(1.,0.)));
	float c = rand((ij+vec2(0.,1.)));
	float d = rand((ij+vec2(1.,1.)));
	float x1 = mix(a, b, xy.x);
	float x2 = mix(c, d, xy.x);
	return mix(x1, x2, xy.y);
}

float pNoise(vec2 p, int res){
	float persistance = .5;
	float n = 0.;
	float normK = 0.;
	float f = 4.;
	float amp = 1.;
	int iCount = 0;
	for (int i = 0; i<50; i++){
		n+=amp*noise(p, f);
		f*=2.;
		normK+=amp;
		amp*=persistance;
		if (iCount == res) break;
		iCount++;
	}
	float nf = n/normK;
	return nf*nf*nf*nf;
}


#endif
`;

/** Recovered `su`. */
const FOG_VERTEX = /* glsl */ `
#ifdef USE_FOG

    vFogPos = (modelMatrix * vec4(position, 1.0)).xyz;
    #ifdef USE_INSTANCING
        vFogPos = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;
    #endif


	//// FOG DEPTH

	// FLAT - can I do this if cheap?
	// float fogDepth = -mvPosition.z;

	// CYLINDRICAL
	vec3 srCam = srCameraPos();
	float fogDepth = distance(vFogPos, srCam);

	vHaze = fogDepth / fogFar;// * 0.5;
	// vHaze *= vHaze;
	vHaze *= 1.0 + min(0.0, hazeIntensity);

	#ifdef FOG_EXP2
		vFogDepth = max(0.0, (fogDepth - fogNear) * (fogFar / (fogFar - fogNear)));
		vFogDepth = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
	#else

		vFogDepth = smoothstep( fogNear, fogFar, fogDepth );
	#endif

	//// NOISE VARIATION
	float fogHeight = vFogPos.y;
	#ifdef FOG_EXP2
	    if(fogDepth < 1000.0) {
			fogHeight += pNoise(vFogPos.xz*2.0, 3) * hazeHeight * (fogDepth / 1000.0);
		} else {
			fogHeight += pNoise(vFogPos.xz*2.0, 3) * hazeHeight;
		}
	#endif

    //// HAZE
    if(hazeHeight > 0.0 && fogHeight < hazeHeight) {

		float haze = (1.0 - (fogHeight / hazeHeight)) * hazeIntensity;

		if(fogDepth < 50.0) {
			float fff = 1.0 - (fogDepth / 50.0);
			haze *= 1.0 - fff*fff;
		}

		if(haze < 0.0) {
			haze = 0.0;
		}

		vFogDepth += haze;

    } else if(hazeHeight < 0.0 && fogHeight > -hazeHeight) {

		float haze = min(1.0, (fogHeight / -hazeHeight) - 1.0) * hazeIntensity;

		if(fogDepth < 50.0) {
			float fff = 1.0 - (fogDepth / 50.0);
			haze *= 1.0 - fff*fff;
		}

		vFogDepth += haze;
    }


	float fogAvg = (fogFar + fogNear) / 2.0;
	vFogBlend = 1.0;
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

	//// LIMIT
	vFogDepth = min(1.0, vFogDepth);

#endif
`;

/** Recovered `au`. */
const FOG_FRAGMENT_PARS = /* glsl */ `
#ifdef USE_FOG

	uniform vec3 fogColorA;
    uniform vec3 fogColorB;
	uniform vec3 fogColorC;
	varying float vFogDepth;
    varying vec3 vFogPos;
	varying float vFogBlend;
	varying float vHaze;

	#ifdef FOG_EXP2

		uniform float fogDensity;

	#else


	#endif

	uniform float fogNear;
	uniform float fogFar;

    uniform float hazeHeight;
    uniform float hazeIntensity;

${CAMERA_FROM_VIEW}

#endif
`;

/** Recovered `ou`. */
const FOG_FRAGMENT = /* glsl */ `
#ifdef USE_FOG

	// Cylindrical
	vec3 srCam = srCameraPos();

	float fogBlend = max(((vFogPos.y - srCam.y) * 2.0) / distance(vFogPos, srCam), 0.0) * vFogBlend;

	//// DESATURATION EFFECT
	gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColorC, vHaze);

	gl_FragColor.rgb = mix( gl_FragColor.rgb, mix(fogColorA, fogColorB, fogBlend), vFogDepth );

#endif
`;

let chunksInstalled = false;

/**
 * Install the recovered fog chunks and uniforms. Must run before any
 * fog-enabled material compiles (three resolves `#include <fog_*>` on first
 * render); the `AtmosphereFog` constructor does this.
 */
export function installAtmosphere(): void {
  installFogUniforms();
  if (chunksInstalled) return;
  chunksInstalled = true;
  const chunks = ShaderChunk as unknown as Record<string, string>;
  chunks.fog_pars_vertex = FOG_VERTEX_PARS;
  chunks.fog_vertex = FOG_VERTEX;
  chunks.fog_pars_fragment = FOG_FRAGMENT_PARS;
  chunks.fog_fragment = FOG_FRAGMENT;
}

/** Convenience wrapper so callers do not need the three type cast. */
export function assignSceneFog(scene: Scene, fog: AtmosphereFog): void {
  scene.fog = fog as unknown as Scene["fog"];
}
