import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Points, Vector3 } from "three";
import type { OffWorldDustSprayMaterial } from "../../world/offworld/materials/dustSpray";

/**
 * Off-World dust spray — the recovered `mo`
 * (`SettingsManager.a31845d6.js:18586-18706`).
 *
 * A ring buffer of 1000 point sprites. Each wheel that has rolled
 * `SPAWN_INTERVAL` metres on the ground writes one dust puff at its contact
 * point: position, travel direction, intensity and birth time. The material's
 * shader animates each puff from `appTime - time`; the class only advances
 * `material.userData.appTime`.
 *
 * What the original reads from elsewhere, and therefore what the scene passes:
 * - `x2`: the `PointsMaterial` (see `OffWorldDustSprayMaterial`);
 * - `P`: the vehicle — its controller's wheels, `speedLerp`, `com` and the
 *   `modelChanged` event;
 * - `_0`: the scene settings, whose `liveConfig` key holds the live style
 *   store; the dust colour follows `C4.style[location][time].dust`.
 *
 * Original quirks that are kept:
 * - The listener `onLiveConfig` adds to the live style store is anonymous and
 *   is never removed, so the colour keeps following the style after `destroy`.
 * - While disabled, only `appTime` and the `time` attribute are touched.
 * - `reset` clears the positions but not the birth times, the intensities or
 *   the per-wheel distance trackers.
 */

/** Recovered `j4`: particles in the ring buffer. */
const PARTICLE_COUNT = 1000;
/** Recovered `Je`: metres a wheel rolls between two puffs. */
const SPAWN_INTERVAL = 0.15;
/** The puff is stacked above the wheel's contact point: `y + 0.1 + r / 2`. */
const PUFF_HEIGHT = 0.1;
/** Recovered: speed (m/s) at which a rolling wheel's puff is at full strength. */
const FULL_SPEED = 30;
/** Recovered: a puff is never weaker than this share of its radius factor. */
const MIN_DENSITY_FACTOR = 0.25;
/** Recovered: a puff is never scaled below this by the wheel's direction. */
const MIN_DIRECTION_FACTOR = 0.5;
/** Wheels on the road throw a thin dust trail (`onRoad ? 0.15 : 0.3`). */
const ON_ROAD_RADIUS = 0.15;
const OFF_ROAD_RADIUS = 0.3;

/** The wheel fields the spray reads (all present on the reconstruction's `ClassicWheel`). */
export interface OffWorldDustWheel {
  /** Wheel index, `0..3`. */
  readonly i: number;
  /** Distance rolled since the last physics step. */
  dS: number;
  /** `0` while the wheel is off the ground. */
  downforce: number;
  /** True while the wheel is on the carriageway. */
  onRoad: boolean;
  readonly worldPos: Vector3;
  readonly accel: Vector3;
  readonly velocityDir: Vector3;
  speed: number;
  slip: number;
  locked: boolean;
}

/** Recovered `P`, the vehicle. */
export interface OffWorldDustVehicle {
  /** Recovered `P.controller`: the physics; its wheels are read every frame. */
  controller: { wheels: OffWorldDustWheel[] | null };
  speedLerp: number;
  readonly com: Vector3;
  addEventListener(type: "modelChanged", listener: () => void): void;
  removeEventListener(type: "modelChanged", listener: () => void): void;
}

/** The items of the live style value the dust colour reads. */
export interface OffWorldDustLiveConfig {
  location: string;
  time: string;
}

/** Recovered `_0.liveConfig` (`this.liveSettings`): the live style store. */
export interface OffWorldDustLiveConfigStore {
  addListener(key: "any", listener: (live: OffWorldDustLiveConfig) => void): void;
}

/** Recovered `_0`: the scene settings. */
export interface OffWorldDustSettingsStore {
  readonly liveConfig: OffWorldDustLiveConfigStore;
  addListener(key: "liveConfig", listener: (liveConfig: OffWorldDustLiveConfigStore | null) => void): void;
  removeListener(key: "liveConfig", listener: (liveConfig: OffWorldDustLiveConfigStore | null) => void): void;
}

export interface OffWorldDustSprayContext {
  material: OffWorldDustSprayMaterial;
  vehicle: OffWorldDustVehicle;
  settings: OffWorldDustSettingsStore;
  /** Recovered `C4.style[location][time].dust`. */
  dustColor: (live: OffWorldDustLiveConfig) => number;
}

/** Recovered `mo`. */
export class OffWorldDustSpray {
  readonly geo = new BufferGeometry();
  readonly points: Points<BufferGeometry, OffWorldDustSprayMaterial>;
  private readonly positionAttribute: BufferAttribute;
  private readonly directionAttribute: BufferAttribute;
  private readonly intensityAttribute: BufferAttribute;
  private readonly timeAttribute: BufferAttribute;
  private readonly positions: Float32Array;
  private readonly directions: Float32Array;
  private readonly intensities: Float32Array;
  private readonly times: Float32Array;
  private nextIndex = 0;
  private spawnInterval = SPAWN_INTERVAL;
  private wheels: OffWorldDustWheel[] | null = null;
  private readonly wheelTrackers: number[] = [0, 0, 0, 0];
  private enabled = true;
  private readonly vec = new Vector3();

  private readonly onLiveConfig = (liveConfig: OffWorldDustLiveConfigStore | null): void => {
    if (liveConfig) {
      liveConfig.addListener("any", (live) => {
        this.context.material.color.setHex(this.context.dustColor(live));
      });
    }
  };

  private readonly onVehicleChanged = (): void => {
    this.init();
  };

  constructor(private readonly context: OffWorldDustSprayContext) {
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
    this.points.visible = true;
    context.settings.addListener("liveConfig", this.onLiveConfig);
  }

  setEnabled(enabled: boolean): void {
    this.points.visible = enabled;
    this.enabled = enabled;
  }

  /** Takes the current controller's wheels and clears the wheel trackers; the `modelChanged` listener. */
  init(): void {
    this.wheels = this.context.vehicle.controller.wheels;
    for (const wheel of this.wheels ?? []) this.wheelTrackers[wheel.i] = 0;
    this.reset();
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
      const radius = wheel.onRoad ? ON_ROAD_RADIUS : OFF_ROAD_RADIUS;
      this.positions[this.nextIndex * 3] = worldPos.x;
      this.positions[this.nextIndex * 3 + 1] = worldPos.y + PUFF_HEIGHT + radius / 2;
      this.positions[this.nextIndex * 3 + 2] = worldPos.z;
      const heading = Math.atan2(wheel.accel.z, wheel.accel.x);
      const density = Math.min(1, Math.max(MIN_DENSITY_FACTOR, radius * 2));
      let intensity = Math.min(1, wheel.speed / FULL_SPEED) * wheel.downforce * density;
      intensity = Math.min(1, intensity);
      intensity = Math.max(intensity, wheel.slip * density);
      this.vec.copy(vehicle.com).sub(wheel.worldPos).normalize();
      intensity *= Math.max(MIN_DIRECTION_FACTOR, (this.vec.dot(wheel.velocityDir) + 1) / 2);
      if (wheel.locked) intensity = Math.min(intensity + density, 1);
      this.intensities[this.nextIndex] = intensity;
      this.directions[this.nextIndex] = heading + Math.random() * 0.1;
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
    this.spawnInterval = SPAWN_INTERVAL;
  }

  destroy(): void {
    this.geo.dispose();
    this.points.removeFromParent();
    this.context.vehicle.removeEventListener("modelChanged", this.onVehicleChanged);
    this.context.settings.removeListener("liveConfig", this.onLiveConfig);
    // The original also does `delete this.points`; the reconstruction keeps the disposed reference.
  }
}
