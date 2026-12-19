import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Points, Vector3 } from "three";
import type { Color, Material } from "three";

/**
 * Driftmas snow spray — the recovered `rd`
 * (`SettingsManager.a31845d6.js:33576-33687`).
 *
 * A ring buffer of 1000 point sprites. Each wheel that has rolled
 * `SPAWN_INTERVAL` metres on the ground writes one puff at its contact point:
 * position, travel direction, intensity and birth time. The material's shader
 * animates each puff from `appTime - time`; the class only advances
 * `material.userData.appTime`.
 *
 * What the original reads from elsewhere, and therefore what the scene passes:
 * - `f2`: the `PointsMaterial` (see `SnowSprayMaterial`);
 * - `P`: the vehicle — its controller's wheels, `speedLerp`, `com` and the
 *   `modelChanged` event;
 * - `X`: the graphics settings, key `snowEffects`;
 * - `_0`: the scene settings, whose `liveConfig` key holds the live style
 *   store;
 * - `_8.style.winter[time][weather].snow.col`: the puff colour, behind
 *   `snowColor`.
 *
 * Original quirks that are kept:
 * - The listener `onLiveConfig` adds to the live style store is anonymous and
 *   is never removed, so the colour keeps following the style after `destroy`.
 * - While disabled, only `appTime` and the `time` attribute are touched.
 * - `reset` clears the positions but not the birth times, the intensities or
 *   the per-wheel distance trackers.
 */

/** Recovered `F4`: particles in the ring buffer. */
const PARTICLE_COUNT = 1000;
/** Recovered `s3`: metres a wheel rolls between two puffs. */
const SPAWN_INTERVAL = 0.15;
/** A puff starts this far above the wheel's contact point. */
const PUFF_HEIGHT = 0.1;
/** Recovered: speed (m/s) at which a rolling wheel's puff is at full strength. */
const FULL_SPEED = 30;
/** Recovered: a puff is never weaker than this share, however thin the snow. */
const MIN_DEPTH_FACTOR = 0.25;
/** Recovered: the snow depth at which a puff reaches full strength. */
const FULL_DEPTH = 0.5;
/** Recovered: a puff is never scaled below this by the wheel's direction. */
const MIN_DIRECTION_FACTOR = 0.5;

/** The wheel fields the spray reads (all present on the reconstruction's `ClassicWheel`). */
export interface SnowSprayWheel {
  /** Wheel index, `0..3`. */
  readonly i: number;
  /** Distance rolled since the last physics step. */
  dS: number;
  /** `0` while the wheel is off the ground. */
  downforce: number;
  readonly worldPos: Vector3;
  readonly accel: Vector3;
  readonly velocityDir: Vector3;
  speed: number;
  slip: number;
  locked: boolean;
  snowDepth: number;
}

/** Recovered `P`, the vehicle. */
export interface SnowSprayVehicle {
  /** Recovered `P.controller`: the physics; its wheels are read every frame. */
  controller: { wheels: SnowSprayWheel[] | null };
  speedLerp: number;
  readonly com: Vector3;
  addEventListener(type: "modelChanged", listener: () => void): void;
  removeEventListener(type: "modelChanged", listener: () => void): void;
}

/**
 * Recovered `f2`: a `PointsMaterial` whose `userData.appTime` is the uniform
 * the shader reads (`x2.userData.appTime = { value: 0 }`,
 * `SettingsManager.a31845d6.js:18565-18567`). The geometry supplies the
 * attributes `position`, `direction`, `intensity`, `time` and `rot`.
 */
export interface SnowSprayMaterial extends Material {
  color: Color;
  userData: { appTime: { value: number } };
}

/** Recovered `X`: the graphics settings. */
export interface SnowSprayGraphicsStore {
  addListener(key: "snowEffects", listener: (value: boolean) => void): void;
  removeListener(key: "snowEffects", listener: (value: boolean) => void): void;
}

/** The live style of the scene, as far as the spray reads it. */
export interface SnowSprayLiveConfig {
  time: string;
  weather: string;
}

/** Recovered `_0.liveConfig` (`this.liveSettings`): the live style store. */
export interface SnowSprayLiveConfigStore {
  addListener(key: "any", listener: (live: SnowSprayLiveConfig) => void): void;
}

/** Recovered `_0`: the scene settings. */
export interface SnowSpraySettingsStore {
  readonly liveConfig: SnowSprayLiveConfigStore;
  addListener(key: "liveConfig", listener: (liveConfig: SnowSprayLiveConfigStore | null) => void): void;
  removeListener(key: "liveConfig", listener: (liveConfig: SnowSprayLiveConfigStore | null) => void): void;
}

export interface SnowSprayContext {
  material: SnowSprayMaterial;
  vehicle: SnowSprayVehicle;
  graphics: SnowSprayGraphicsStore;
  settings: SnowSpraySettingsStore;
  /** Recovered `_8.style.winter[time][weather].snow.col`. */
  snowColor: (live: SnowSprayLiveConfig) => number;
}

/**
 * The intensity of one puff, `0..1`. `toCom` is scratch space for the
 * direction from the wheel to the vehicle's centre of mass.
 */
export function snowSprayIntensity(wheel: SnowSprayWheel, com: Vector3, toCom: Vector3): number {
  const depthFactor = Math.min(1, Math.max(MIN_DEPTH_FACTOR, wheel.snowDepth * 2));
  let intensity = Math.min(1, wheel.speed / FULL_SPEED) * wheel.downforce * depthFactor;
  intensity = Math.min(1, intensity);
  intensity = Math.max(intensity, wheel.slip * depthFactor);
  toCom.copy(com).sub(wheel.worldPos).normalize();
  intensity *= Math.max(MIN_DIRECTION_FACTOR, (toCom.dot(wheel.velocityDir) + 1) / 2);
  if (wheel.locked) intensity = Math.min(intensity + depthFactor, 1);
  return intensity;
}

/** Recovered `rd`. */
export class SnowSpray {
  readonly geo = new BufferGeometry();
  readonly points: Points<BufferGeometry, SnowSprayMaterial>;
  private readonly positionAttribute: BufferAttribute;
  private readonly directionAttribute: BufferAttribute;
  private readonly intensityAttribute: BufferAttribute;
  private readonly timeAttribute: BufferAttribute;
  private readonly positions: Float32Array;
  private readonly directions: Float32Array;
  private readonly intensities: Float32Array;
  private readonly times: Float32Array;
  private nextIndex = 0;
  private wheels: SnowSprayWheel[] | null = null;
  private readonly wheelTrackers: number[] = [0, 0, 0, 0];
  private enabled = true;
  private readonly vec = new Vector3();

  private readonly onLiveConfig = (liveConfig: SnowSprayLiveConfigStore | null): void => {
    if (liveConfig) {
      this.context.settings.liveConfig.addListener("any", (live) => {
        this.context.material.color.setHex(this.context.snowColor(live));
      });
    }
  };

  private readonly onVehicleChanged = (): void => {
    this.init();
  };

  private readonly onGraphicsChanged = (snowEffects: boolean): void => {
    this.points.visible = snowEffects;
  };

  constructor(private readonly context: SnowSprayContext) {
    const geo = this.geo;
    this.positionAttribute = new BufferAttribute(new Float32Array(PARTICLE_COUNT * 3), 3);
    this.positionAttribute.setUsage(DynamicDrawUsage);
    geo.setAttribute("position", this.positionAttribute);
    this.positions = this.positionAttribute.array as Float32Array;
    this.directionAttribute = new BufferAttribute(new Float32Array(PARTICLE_COUNT), 1);
    this.directionAttribute.setUsage(DynamicDrawUsage);
    geo.setAttribute("direction", this.directionAttribute);
    this.directions = this.directionAttribute.array as Float32Array;
    this.intensityAttribute = new BufferAttribute(new Float32Array(PARTICLE_COUNT), 1);
    this.intensityAttribute.setUsage(DynamicDrawUsage);
    geo.setAttribute("intensity", this.intensityAttribute);
    this.intensities = this.intensityAttribute.array as Float32Array;
    this.timeAttribute = new BufferAttribute(new Float32Array(PARTICLE_COUNT), 1);
    this.timeAttribute.setUsage(DynamicDrawUsage);
    geo.setAttribute("time", this.timeAttribute);
    this.times = this.timeAttribute.array as Float32Array;
    // Each puff keeps a random rotation for its whole life.
    const rotations: number[] = [];
    for (let i = 0; i < PARTICLE_COUNT; i++) rotations.push(Math.random() * Math.PI);
    geo.setAttribute("rot", new BufferAttribute(new Float32Array(rotations), 1));
    this.points = new Points(geo, context.material);
    this.points.frustumCulled = false;
    context.vehicle.addEventListener("modelChanged", this.onVehicleChanged);
    context.graphics.addListener("snowEffects", this.onGraphicsChanged);
    context.settings.addListener("liveConfig", this.onLiveConfig);
  }

  setEnabled(enabled: boolean): void {
    this.points.visible = enabled;
    this.enabled = enabled;
  }

  /** Takes the current controller's wheels; the `modelChanged` listener. */
  init(): void {
    this.wheels = this.context.vehicle.controller.wheels;
  }

  update(dt: number): void {
    const appTime = this.context.material.userData.appTime;
    if (!this.enabled) {
      appTime.value += dt;
      this.timeAttribute.needsUpdate = true;
      return;
    }
    const vehicle = this.context.vehicle;
    if (!this.wheels && vehicle.controller.wheels) this.wheels = vehicle.controller.wheels;
    appTime.value += dt;
    if (!this.wheels || vehicle.speedLerp < 0.01) return;
    let spawned = false;
    for (const wheel of this.wheels) {
      // Once a wheel has rolled far enough the tracker keeps only this
      // step's overshoot; a wheel in the air spends its puff.
      this.wheelTrackers[wheel.i]! += wheel.dS;
      if (this.wheelTrackers[wheel.i]! < SPAWN_INTERVAL) continue;
      this.wheelTrackers[wheel.i] = Math.max(wheel.dS - SPAWN_INTERVAL, 0);
      if (wheel.downforce == 0) continue;
      const worldPos = wheel.worldPos;
      this.positions[this.nextIndex * 3] = worldPos.x;
      this.positions[this.nextIndex * 3 + 1] = worldPos.y + PUFF_HEIGHT + wheel.snowDepth / 2;
      this.positions[this.nextIndex * 3 + 2] = worldPos.z;
      const intensity = snowSprayIntensity(wheel, vehicle.com, this.vec);
      this.intensities[this.nextIndex] = intensity;
      this.directions[this.nextIndex] = Math.atan2(wheel.accel.z, wheel.accel.x) + Math.random() * 0.1;
      this.times[this.nextIndex] = appTime.value;
      this.nextIndex = (this.nextIndex + 1) % PARTICLE_COUNT;
      spawned = true;
    }
    if (spawned) {
      this.positionAttribute.needsUpdate = true;
      this.intensityAttribute.needsUpdate = true;
      this.directionAttribute.needsUpdate = true;
      this.timeAttribute.needsUpdate = true;
    }
  }

  reset(): void {
    this.nextIndex = 0;
    for (let i = 0; i < this.positions.length; i++) this.positions[i] = 0;
    this.positionAttribute.needsUpdate = true;
  }

  destroy(): void {
    this.geo.dispose();
    this.points.removeFromParent();
    this.context.vehicle.removeEventListener("modelChanged", this.onVehicleChanged);
    this.context.graphics.removeListener("snowEffects", this.onGraphicsChanged);
    this.context.settings.removeListener("liveConfig", this.onLiveConfig);
  }
}
