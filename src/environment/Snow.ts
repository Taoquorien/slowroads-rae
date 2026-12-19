import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Group,
  Points,
  PointsMaterial,
  TextureLoader,
  Vector3,
} from "three";
import type { Camera, Texture } from "three";
import type { SnowPreset } from "./PresetData";

/**
 * Snowfall — the recovered `$8` and its material `p0`
 * (`SettingsManager.a31845d6.js:15036-15300`).
 *
 * A 30 m cube of points centred fifteen metres ahead of the camera. The
 * vertex shader keeps every flake at a fixed world position while the box
 * travels with the camera (the horizontal coordinates wrap modulo `boxWidth`
 * against the box position) and makes it fall at `speed` m/s, wrapping
 * vertically inside `boxHeight`; the fine noise map adds a sideways drift.
 * Flakes closer than `minDist` are discarded, and flakes inside the
 * headlight cone are brightened.
 *
 * `setConfig` picks the sparse (`density <= 0.5`) or full point set, sets the
 * fall speed and the flake colour, and hides the fall at `density` 0. The
 * starting heights use `Math.random()`, exactly like the original, so the
 * fall is not reproducible flake for flake.
 */

/** Recovered `rf`: the flake sprite, embedded in the original bundle as a data URI. */
const SNOW_SPRITE = "data:image/webp;base64,UklGRlgBAABXRUJQVlA4WAoAAAAQAAAADwAADwAAQUxQSMQAAAANgGPb2rHnPO/7f7/tKlZnlU6mmiH8bezKSWnbH97fGUNETAD1IiCmTGN/vqcn9X57fXHn1MUnZnK/tj8Vu1o8tkFPzv2Vwe9P9vct7/2SnrfLgDL4Z/pKJ1JMGk+EsnLN64J/u6yEMmBEBbWEH3mRuAYoG239eAHeLnpFKc8nLr6HR833fmcsiMZWnn85DM6mmfNALPPFsQWcb420aLzf8M9SVAB7bXu2zTJvKycRP/VvpSUrgolZQuPvs5M3pfh3uUxTVlA4IBgAAAAwAQCdASoQABAAAUAmJaQAA3AA/vz0AABQU0FJTgAAADhCSU0D7QAAAAAAEABIAAAAAQACAEgAAAABAAI4QklNBCgAAAAAAAwAAAACP/AAAAAAAAA4QklNBEMAAAAAAA5QYmVXARAABgBQAAAAAA==";

const SNOW_VERTEX_PARS = /* glsl */ `
    uniform float time;
    uniform sampler2D noiseMap;
    uniform vec3 offset;
    uniform float boxWidth;
    uniform float boxHeight;
    uniform float minDist;
    uniform float speed;

    uniform bool headlightOn;
    uniform vec3 headlightPos;
    uniform vec3 headlightDir;

    varying float vBrightness;
    varying float skip;

    float SPEED = 1.0;
`;

const SNOW_VERTEX_PROJECT = /* glsl */ `
vec4 wPos = modelMatrix * vec4( position, 1.0 );

vec2 wuv = vec2(
  transformed.x/50. + time/200.,
  transformed.z/50. + time/200.
);

float noise = texture2D(noiseMap, wuv).r;

// fall speed
transformed.y = mod(mod(transformed.y - offset.y, boxWidth) - time * speed, boxHeight);
transformed.x = mod(transformed.x - offset.x, boxWidth);
transformed.z = mod(transformed.z - offset.z, boxWidth);

transformed.x += noise * 2.;
transformed.z += cos(noise);

//// PROJECT VERTEX

vec4 mvPosition = vec4( transformed, 1.0 );

#ifdef USE_INSTANCING

  mvPosition = instanceMatrix * mvPosition;

#endif

mvPosition = modelViewMatrix * mvPosition;

gl_Position = projectionMatrix * mvPosition;

//// EXCLUSION BY CAM DIST

skip = 0.0;
if(-mvPosition.z < minDist) {
    skip = 1.0;
}

//// BRIGHTNESS

vBrightness = 0.0;

if(headlightOn) {
    wPos = modelMatrix * vec4( transformed, 1.0 );

    vec3 carDir = headlightPos - wPos.xyz;

    // Distance to catseyes,
    float carDist = length(carDir);

    if(carDist < 100.0) {
      // View distance of 150m
      float distBrightnessFactor = 1.0 - (carDist - 25.0) / 75.0;

      // Check
      carDir.y *= 2.75;
      float coneBrightnessFactor = dot(headlightDir, normalize(carDir));
      coneBrightnessFactor = (coneBrightnessFactor - 0.8) / 0.2;

      // NOTE: Could set the road colour here to save on transparency rendering
      vBrightness = distBrightnessFactor * coneBrightnessFactor * 0.7;
    }
}

vBrightness = max(0., vBrightness);
`;

const SNOW_VERTEX_SIZE = /* glsl */ `
    gl_PointSize =  0.045 * scale / -mvPosition.z;
`;

const SNOW_FRAGMENT_PARS = /* glsl */ `
uniform vec3 snowCol;
varying float vBrightness;
varying float skip;
`;

const SNOW_FRAGMENT_COLOR = /* glsl */ `
    if(skip > 0.5) {
        discard;
    }

    diffuseColor.rgb = snowCol + vec3(vBrightness);
`;

/** What the fall needs from the vehicle (`P` in the original). */
export interface SnowVehicle {
  headlights: boolean;
  forwardDir: Vector3;
  forwardPosition: Vector3;
}

export function loadSnowSprite(): Texture {
  return new TextureLoader().load(SNOW_SPRITE);
}

export class Snow {
  readonly container = new Group();
  private readonly points: Points<BufferGeometry, PointsMaterial>;
  private readonly halfGeo: BufferGeometry;
  private readonly fullGeo: BufferGeometry;
  private readonly material: PointsMaterial;
  private readonly time = { value: 0 };
  private readonly speed = { value: 1.25 };
  private readonly offset = { value: new Vector3() };
  private readonly headlightOn = { value: true };
  private readonly headlightPos = { value: new Vector3() };
  private readonly headlightDir = { value: new Vector3() };
  private readonly snowCol = { value: new Color(0xffffff) };
  private readonly minDist = { value: 0 };
  private readonly tVec = new Vector3();
  private readonly camFwd = new Vector3();
  private readonly density = 220;
  private readonly boxWidth = 30;
  private readonly boxHeight = 30;
  private readonly boxWidthHalf = 15;

  constructor(sprite: Texture, noise: Texture) {
    const material = new PointsMaterial({
      size: 1,
      map: sprite,
      alphaTest: 0.1,
      forceSinglePass: true,
      fog: false,
    });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.time = this.time;
      shader.uniforms.speed = this.speed;
      shader.uniforms.noiseMap = { value: noise };
      shader.uniforms.offset = this.offset;
      shader.uniforms.boxWidth = { value: this.boxWidth };
      shader.uniforms.boxHeight = { value: this.boxHeight };
      shader.uniforms.headlightOn = this.headlightOn;
      shader.uniforms.headlightPos = this.headlightPos;
      shader.uniforms.headlightDir = this.headlightDir;
      shader.uniforms.snowCol = this.snowCol;
      shader.uniforms.minDist = this.minDist;
      shader.vertexShader = shader.vertexShader
        .replace("#include <fog_pars_vertex>", `#include <fog_pars_vertex>\n${SNOW_VERTEX_PARS}`)
        .replace("#include <project_vertex>", SNOW_VERTEX_PROJECT)
        .replace("#include <logdepthbuf_vertex>", `${SNOW_VERTEX_SIZE}\n#include <logdepthbuf_vertex>`);
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <clipping_planes_pars_fragment>",
          `#include <clipping_planes_pars_fragment>\n${SNOW_FRAGMENT_PARS}`,
        )
        .replace("#include <alphatest_fragment>", `#include <alphatest_fragment>\n${SNOW_FRAGMENT_COLOR}`);
    };
    this.material = material;

    const full: number[] = [];
    const half: number[] = [];
    for (let x = 0; x <= this.density; x++) {
      for (let z = 0; z <= this.density; z++) {
        const px = (x / this.density) * this.boxWidth;
        const pz = (z / this.density) * this.boxWidth;
        const py = Math.random() * this.boxHeight;
        full.push(px, py, pz);
        if (x % 3 === 0 && z % 3 === 0) half.push(px, py, pz);
      }
    }
    this.halfGeo = new BufferGeometry();
    this.halfGeo.setAttribute("position", new Float32BufferAttribute(half, 3));
    this.fullGeo = new BufferGeometry();
    this.fullGeo.setAttribute("position", new Float32BufferAttribute(full, 3));
    this.points = new Points(this.halfGeo, material);
    this.points.position.x -= this.boxWidthHalf;
    this.points.position.y -= this.boxHeight / 2;
    this.points.position.z -= this.boxWidthHalf;
    this.container.add(this.points);
  }

  /** Recovered `setConfig`. */
  setConfig(config: SnowPreset): void {
    if (config.density === 0) {
      this.points.visible = false;
      return;
    }
    this.points.visible = true;
    this.points.geometry = config.density <= 0.5 ? this.halfGeo : this.fullGeo;
    this.speed.value = config.speed || 1.25;
    this.snowCol.value.setHex(config.col);
  }

  /** Recovered `onFirstPerson`: flakes closer than this are discarded. */
  setInterior(interior: boolean): void {
    this.minDist.value = interior ? 1 : 0.3;
  }

  /**
   * Recovered `update`: centre the box ahead of the camera and feed the
   * shader the app time, the box position and the headlight state.
   */
  update(camera: Camera, appTime: number, vehicle: SnowVehicle): void {
    if (!this.points.visible) return;
    camera.getWorldPosition(this.tVec);
    camera.getWorldDirection(this.camFwd);
    this.camFwd.y = 0;
    this.camFwd.normalize();
    this.tVec.addScaledVector(this.camFwd, this.boxWidthHalf);
    this.container.position.copy(this.tVec);
    this.time.value = appTime;
    this.offset.value.copy(this.container.position);
    this.headlightOn.value = vehicle.headlights;
    this.headlightDir.value.copy(vehicle.forwardDir).negate();
    this.headlightPos.value.copy(vehicle.forwardPosition);
  }

  dispose(): void {
    this.points.geometry.dispose();
    this.halfGeo.dispose();
    this.fullGeo.dispose();
    this.material.dispose();
  }
}
