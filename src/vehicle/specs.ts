import type { CameraMode } from "../camera/CameraModes";
import { BASE_CAMERA_MODES, COUPE_CAMERA_MODES } from "../camera/CameraModes";
import { ConfigType } from "../config/ConfigMeta";
import type { ConfigMetaEntry } from "../config/ConfigMeta";
import type { Tuning, VehicleLayout, VehicleMetrics } from "./ClassicVehicle";
import type { PhysicsVariant } from "./ClassicVehicle";
import { COUPE_TUNING_CONFIG, METRICS, TUNING } from "./ClassicVehicle";

/**
 * The vehicle classes of the original, as data.
 *
 * The original has one controller class per vehicle. Each extends the physics
 * class `Oi` and puts its own `metrics`, `tuning`, `layout`, `geometry` and
 * `maps` on the instance; its statics carry `key`, `name`, `icon`, the
 * `tuningConfig` store, `tuningConfigMeta` and the `cameras` table. The node
 * (`Ec`) reads them when it builds the controller
 * (`DevMidlineGenerator.7013ef99.js:13996-14031`).
 *
 * Evidence, all in `DevMidlineGenerator.7013ef99.js`:
 * - Coupe `yt`: constructor 8677-8760 (layout 8689-8696, `maps` 8688),
 *   `init` 8771-8902 (body lift 8793, wheel inset 8807, screen mesh 8847),
 *   `setDriverSide` 8951-8962, `updateVisuals` 8974-8989 (wheel lerp 8981),
 *   `updateDashScreen` 9027-9185 (dash power 9079), statics 9174-9271
 *   (`ji` 8632-8645, cameras 9263-9271).
 * - Coach `ut`: constructor 7928-8064 (metrics 7940-7950, tuning 7951-7992,
 *   layout 7993-8000, `maps` 7939), `init` 8075-8242 (wheel inset 8110, screen
 *   mesh 8150), `onReady` 8243-8248, `setDriverSide` 8255-8266,
 *   `updateVisuals` 8278-8293 (wheel lerp 8283), `updateDashScreen` 8331-8476
 *   (dash power 8383), statics 8478-8612 (`It` 7915-7927, cameras 8561-8612).
 * - The class list `fa` and the type enum `rn` (13866-13880): `coupe` 0,
 *   `coach` 1, `bike` 2. The bike (`di`, 11152-11661) is a different physics
 *   class family (`Fi`, 9553-10668), so its specs live in `BikeSpec` below.
 *   Its `init` 11296-11417, `updateVisuals` 11447-11461 and statics
 *   11658-11661; cameras 10672-10714.
 * - Drift `ft` (13559-13725): constructor 13560-13593 (layout 13571-13576,
 *   `maps` 13570), `init` 13599-13690, `setDriverSide` 13712-13722,
 *   `updateVisuals` 13710-13724, statics 13727-13862 (`Ki` 13545-13558,
 *   cameras 13853-13862). Its physics is `ua` (11694-13558), not `Oi`; the
 *   TYPE row does not offer it (`rn` has no `drift`), the Driftmas scene
 *   forces it (14002).
 *
 * `tuningConfig` is a store (`Ve` = `nr`, `conifers.26f84295.js:24613-24687`)
 * whose "any" listener fires as soon as it is added (24673-24678), so
 * `onTuningConfig` merges the config's values over the class's `tuning` while
 * the controller is still being constructed. The merged object is what the
 * physics drives with; the store itself (a settings menu the reconstruction
 * does not have) is not ported, so the config keeps its defaults.
 */

/** The car keys of the original's class list `fa` that are reconstructed. */
export type ClassicVehicleKey = "coupe" | "coach" | "drift";

/** Every reconstructed vehicle key: the cars and the bike. */
export type VehicleKey = ClassicVehicleKey | "bike";

export interface Vec3Spec {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** `Oi.layout` as a vehicle class defines it: the cockpit's place in the car. */
export interface VehicleLayoutSpec extends VehicleLayout {
  /** `layout.headlightPos` (6267-6271): the left spot light; the right one is mirrored in z. */
  readonly headlightPos: Vec3Spec;
  readonly headlightTarget: Vec3Spec;
  readonly steeringWheelPos: Vec3Spec;
  readonly steeringWheelAngle: number;
  readonly dashPos: Vec3Spec;
}

export interface VehicleCameraMode extends CameraMode {
  /**
   * `ut.cameras.FirstPerson.seatOffsets` (8604-8608). The Coach is the only
   * class that defines it and nothing in the v2.4.0 bundles reads it.
   */
  seatOffsets?: Array<[number, number, number]>;
}

/**
 * `ut.tuningConfigMeta` / `yt.tuningConfigMeta`: the rows of the tuning menu.
 * The Coupe's `steerAssist` row (9177-9186) has no `readable`.
 */
export interface TuningConfigMetaEntry extends Omit<ConfigMetaEntry, "readable"> {
  readonly key: string;
  readonly readable?: string;
}

/** What the loader and the per-frame code do differently for each class. */
export interface VehicleModelSpec {
  /** `a.position.y += 0.02` on the body (8793); the Coach does not lift it. */
  readonly bodyLift: number;
  /** `t.position.z -= this.metrics.wheelWidth * …` on every wheel mesh (8807 / 8110). */
  readonly wheelInset: number;
  /** The dashboard mesh that takes the canvas (8847 / 8150); null when the class has no dash screen. */
  readonly screenMesh: string | null;
  /** The class's `init` builds a dash screen; the drift's does not (13599-13690). */
  readonly hasDashScreen: boolean;
  /** `maps.map` (8688): the paint map; the Coach's `maps` (7939) has none. */
  readonly hasPaintMap: boolean;
  /** `maps.tiremap` (13570): the tyre map; only the drift has it. */
  readonly hasTireMap: boolean;
  /** `maps.interior` (8688 / 7939): the interior map; the drift's `maps` (13570) has none. */
  readonly hasInteriorMap: boolean;
  /** The steering wheel's own smoothing while autodriving (8981 / 8283). */
  readonly autodriveWheelLerp: number;
  /**
   * `this.dashPower < 0.01 && g < 0.01` (9079) against the Coach's
   * `this.dashPower < 0.01` (8383).
   */
  readonly dashPowerNeedsTarget: boolean;
  /**
   * The colours the class's `init` writes into the shared material table:
   * `z.windscreen.color`, `z.metal.color`, `z.metal.specular` (8777-8779 /
   * 8081-8083) and `z.map.specular` (13598).
   */
  readonly materials: {
    readonly windscreen: number;
    readonly metal: number;
    readonly metalSpecular: number;
    readonly mapSpecular: number;
  };
}

/**
 * The procedural stand-in used when a vehicle's GLBs fail to load. The
 * original has none (a failed load leaves its controller waiting for ever);
 * this is the reconstruction's, and it is kept as data so that the classes
 * themselves stay free of vehicle-specific code. Positions are metres in the
 * chassis frame (x forward from the rear axle, y up, z to the right).
 */
export interface FallbackSpec {
  readonly boxes: ReadonlyArray<{
    readonly size: [number, number, number];
    readonly position: [number, number, number];
    readonly part: "paint" | "glass" | "trim";
    readonly castShadow: boolean;
    readonly receiveShadow: boolean;
  }>;
  readonly wheel: { readonly radius: number; readonly width: number; readonly hubRadius: number; readonly hubWidth: number };
  /** The lamp pair; the second is mirrored in z. */
  readonly lamp: { readonly position: [number, number, number]; readonly size: [number, number, number] };
  readonly tail: { readonly position: [number, number, number]; readonly size: [number, number, number] };
  readonly headlightPos: Vec3Spec;
  readonly headlightTarget: Vec3Spec;
}

export interface VehicleSpec {
  /** `o(ut, "key", …)` (8478). */
  readonly key: ClassicVehicleKey;
  /** `o(ut, "name", …)` (8479). */
  readonly name: string;
  /** `o(ut, "icon", …)` (8480). */
  readonly icon: string;
  readonly metrics: VehicleMetrics;
  /** The class's `tuning` with its `tuningConfig` merged over it. */
  readonly tuning: Tuning;
  /** Which physics class the controller is: `Oi` (`classic`) or `ua` (`drift`). */
  readonly physics: PhysicsVariant;
  readonly layout: VehicleLayoutSpec;
  readonly model: VehicleModelSpec;
  /** The class's `cameras` table. */
  readonly cameras: Record<string, VehicleCameraMode>;
  /** The defaults of the class's `tuningConfig` store. */
  readonly tuningConfig: Readonly<Record<string, number | boolean>>;
  readonly tuningConfigMeta: Record<string, TuningConfigMetaEntry>;
  readonly fallback: FallbackSpec;
}

// ----------------------------------------------------------------------
// Coupe (`yt`)

/** `yt.layout` (8689-8696). */
const COUPE_LAYOUT: VehicleLayoutSpec = {
  headlightPos: { x: 3.1, y: 0.7, z: 0.64 },
  headlightTarget: { x: 4.1, y: 0.55, z: 0.74 },
  steeringWheelPos: { x: 1.75, y: 0.82, z: 0.321 },
  steeringWheelAngle: 0.3,
  dashPos: { x: 0, y: 0, z: 0.32 },
  cockpitLerp: 0.4,
};

/** The coupe-shaped stand-in of `Vehicle.buildMesh`, with its dimensions. */
const COUPE_FALLBACK: FallbackSpec = {
  boxes: [
    { size: [3.9, 0.52, 1.56], position: [METRICS.wheelBase / 2, 0.62, 0], part: "paint", castShadow: true, receiveShadow: true },
    { size: [1.75, 0.55, 1.38], position: [METRICS.wheelBase / 2 - 0.28, 1.06, 0], part: "glass", castShadow: true, receiveShadow: false },
    { size: [1.5, 0.08, 1.32], position: [METRICS.wheelBase / 2 - 0.3, 1.36, 0], part: "paint", castShadow: true, receiveShadow: false },
    { size: [0.3, 0.28, 1.48], position: [METRICS.wheelBase / 2 + 1.92, 0.5, 0], part: "trim", castShadow: false, receiveShadow: false },
  ],
  wheel: { radius: 0.34, width: 0.24, hubRadius: 0.16, hubWidth: 0.26 },
  lamp: { position: [METRICS.wheelBase / 2 + 1.95, 0.72, 0.48], size: [0.06, 0.16, 0.42] },
  tail: { position: [METRICS.wheelBase / 2 - 1.95, 0.72, 0.48], size: [0.06, 0.14, 0.36] },
  headlightPos: { x: METRICS.wheelBase / 2 + 1.95, y: 0.7, z: 0.48 },
  headlightTarget: { x: 24, y: -2.6, z: 0.43 },
};

/** `yt.tuningConfigMeta` (9176-9261). Shown by the original's tuning menu only. */
const COUPE_TUNING_CONFIG_META: Record<string, TuningConfigMetaEntry> = {
  steerAssist: {
    key: "steerAssist",
    label: "Steer assist",
    desc: "Narrows steering range as speed increases",
    type: ConfigType.Range,
    default: 0.5,
    min: 0,
    max: 1,
    precision: 1,
  },
  counterSteerAssist: {
    key: "counterSteerAssist",
    readable: "Counter-steer assist",
    label: "Counter-steer assist",
    desc: "Attempts to correct for spins",
    type: ConfigType.Range,
    default: COUPE_TUNING_CONFIG.counterSteerAssist,
    min: 0,
    max: 1,
    precision: 1,
  },
  weightFactor: {
    key: "weightFactor",
    readable: "Inertia factor",
    label: "Inertia factor",
    desc: "Inertia of chassis",
    type: ConfigType.Range,
    default: COUPE_TUNING_CONFIG.weightFactor,
    min: 0,
    max: 0.9,
    precision: 2,
  },
  rearStability: {
    key: "rearStability",
    readable: "Rear stability",
    label: "Rear stability",
    desc: "Reduces tendency for rear to slip out",
    type: ConfigType.Range,
    default: COUPE_TUNING_CONFIG.rearStability,
    min: 0,
    max: 1,
    precision: 1,
  },
  tyreFriction: {
    key: "tyreFriction",
    readable: "Tyre Grip",
    label: "Tyre Grip",
    desc: "Tyre grip",
    type: ConfigType.Range,
    default: 1.1,
    min: 0.2,
    max: 4,
    precision: 1,
  },
  kineticFrictionFactor: {
    key: "kineticFrictionFactor",
    readable: "Slip Factor",
    label: "Tyre Slip Factor",
    desc: "Multiplier which reduces tyre grip when slipping",
    type: ConfigType.Range,
    default: 0.8,
    min: 0.1,
    max: 1,
    precision: 1,
  },
  tyreStiffness: {
    key: "tyreStiffness",
    readable: "Tyre Stiffness",
    label: "Tyre Stiffness",
    desc: "Responsiveness of tyres to steering input",
    type: ConfigType.Range,
    default: 0.5,
    min: 0.1,
    max: 1,
    precision: 1,
  },
  lockDiff: {
    key: "lockDiff",
    readable: "Locked diff",
    label: "Locked diff",
    desc: "Locks rear differential when slipping",
    type: ConfigType.Boolean,
    default: true,
  },
};

export const COUPE_SPEC: VehicleSpec = {
  key: "coupe",
  name: "Coupe",
  icon: "/img/ico_veh_coupe.svg",
  metrics: METRICS,
  tuning: TUNING,
  physics: "classic",
  layout: COUPE_LAYOUT,
  model: {
    bodyLift: 0.02,
    wheelInset: 0.5,
    screenMesh: "coupe_dashboard_screen",
    hasDashScreen: true,
    hasPaintMap: true,
    hasTireMap: false,
    hasInteriorMap: true,
    autodriveWheelLerp: 0.2,
    dashPowerNeedsTarget: true,
    // `z.windscreen.color.setHex(5596791)`, `z.metal.color.setHex(16777215)`,
    // `z.metal.specular.setHex(16777215)` (8777-8779); `map.specular` stays the table's.
    materials: { windscreen: 0x556677, metal: 0xffffff, metalSpecular: 0xffffff, mapSpecular: 0x444444 },
  },
  // The registry writes the selected class's table into the exported
  // `COUPE_CAMERA_MODES` record (the camera controller reads that record), so
  // the Coupe's own table is a separate copy: otherwise a trip through the
  // Coach's table would leave the Coach's numbers on the Coupe.
  cameras: { ...COUPE_CAMERA_MODES },
  tuningConfig: COUPE_TUNING_CONFIG,
  tuningConfigMeta: COUPE_TUNING_CONFIG_META,
  fallback: COUPE_FALLBACK,
};

// ----------------------------------------------------------------------
// Coach (`ut`)

/** `ut.metrics` (7940-7950), with `prepMetrics` (6257-6258) applied. */
export const COACH_METRICS: VehicleMetrics = {
  axleWidth: 2.2,
  wheelBase: 5.47,
  wheelWidth: 0.2,
  wheelRadius: 0.42,
  wheelMass: 50,
  collisionMargin: 0.1,
  comHeight: 1,
  boxWidth: 2.24,
  boxLength: 5.47,
  wheelCircumference: 0.42 * 2 * Math.PI,
};

/**
 * `ut.tuning` (7951-7992). Unlike `Oi.tuning` (6110) it has no
 * `lonFrictionFactor`, which only the locked wheels of the handbrake read.
 */
export const COACH_TUNING: Tuning = {
  accel: 8,
  topSpeed: 32,
  reverse: 5,
  brake: 12,
  jerk: 100,
  brakeResponse: 0.5,
  boostFactor: 1,
  speedFactor: 1,
  rearStability: 0.5,
  corneringFactor: 0.16,
  corneringCaution: -1.1,
  targetDistFactor: 1.4,
  engineRateFactor: 0.8,
  engineBoostFactor: 0.5,
  engineVolFactor: 1.8,
  peakSlipAngle: 0.1,
  steerInterval: 3.5,
  maxSteer: 0.65,
  shockTravel: 0.2,
  shockForce: 4,
  damping: 8,
  rockInertia: 0.1,
  rockFactorFront: 0.5,
  rockFactorRear: 0.5,
  aeroFactor: 0.001,
  drag: 0.0025,
  rollResistance: 0.4,
  wheelMassFactor: 10,
  weightFactor: 0.5,
  maxLinearAccel: 20,
  maxRotAccel: 1,
  tyreFriction: 1,
  kineticFrictionFactor: 0.4,
  tyreStiffness: 0.3,
  lockDiff: true,
  lockDiffOnlyRear: false,
  cautionFactor: 1,
  minCautionFactor: 0.25,
  steerAssist: 0.8,
  counterSteerAssist: 0.5,
};

/**
 * Recovered `It` (7915-7927): the defaults of the Coach's `tuningConfig`
 * store (`new Ve("Coach", It)`, 8560).
 */
export const COACH_TUNING_CONFIG = {
  steerAssist: 0.6,
  counterSteerAssist: 0,
  rearStability: 0.4,
  tyreFriction: 1.2,
  kineticFrictionFactor: 0.6,
  tyreStiffness: 0.7,
  lockDiff: false,
  shockTravel: 0.2,
  shockForce: 3,
  damping: 5,
  weightFactor: 0.5,
} as const;

/**
 * What the Coach drives with: `onTuningConfig` (8007-8010) merges the config
 * over `ut.tuning` as the controller is constructed (8056), so `rearStability`,
 * `tyreFriction`, `kineticFrictionFactor`, `tyreStiffness`, `lockDiff`,
 * `shockForce`, `damping`, `steerAssist` and `counterSteerAssist` are the
 * config's values.
 */
export const COACH_MERGED_TUNING: Tuning = { ...COACH_TUNING, ...COACH_TUNING_CONFIG };

/** `ut.layout` (7993-8000). */
const COACH_LAYOUT: VehicleLayoutSpec = {
  headlightPos: { x: 7, y: 0.7, z: 0.84 },
  headlightTarget: { x: 8, y: 0.6, z: 0.84 },
  steeringWheelPos: { x: 6.58, y: 1.28, z: 0.683 },
  steeringWheelAngle: 0.8,
  dashPos: { x: 0, y: 0, z: 0.683 },
  cockpitLerp: 1.25,
};

/** `ut.cameras` (8561-8612): the five base modes with the Coach's own numbers. */
const COACH_CAMERA_MODES: Record<string, VehicleCameraMode> = {
  ...BASE_CAMERA_MODES,
  Chase: {
    ...BASE_CAMERA_MODES.Chase,
    pitch: { near: 0.45, far: 0.35 },
    range: { min: -2, near: 8, far: 10, max: 40 },
    farSpeed: 32,
  },
  ChaseFar: {
    ...BASE_CAMERA_MODES.ChaseFar,
    pitch: { near: 0.5, far: 0.4 },
    range: { min: -10, near: 16, far: 19, max: 31 },
  },
  Bonnet: {
    ...BASE_CAMERA_MODES.Bonnet,
    pitch: { near: 0.1, far: 0.1 },
    yOffset: { near: 1.5, far: 1.5 },
    posOffset: [7.2, 0.45, 0],
    range: { min: 0, near: 0, far: 0, max: 0 },
    farSpeed: 32,
    smoothFactor: 0.3,
    hideVehicle: true,
    yawLimit: 1.2,
    minPitch: -0.5,
    maxPitch: 0.5,
    static: false,
    invertDrag: true,
    firstPerson: true,
  },
  Bumper: {
    ...BASE_CAMERA_MODES.Bumper,
    pitch: { near: -0, far: -0 },
    yOffset: { near: 0.3, far: 0.3 },
    posOffset: [7.2, 0.4, 0],
    range: { min: 0, near: 0, far: 0, max: 0 },
    farSpeed: 32,
    smoothFactor: 0.3,
    hideVehicle: true,
  },
  FirstPerson: {
    ...BASE_CAMERA_MODES.FirstPerson,
    yOffset: { near: 0.7, far: 0.7 },
    posOffset: [6.25, 1.52, 0.683],
    seatOffsets: [
      [1.9, 2.1, 0.85],
      [-1.4, 2.1, 0],
      [5.5, 2.1, -0.85],
    ],
    pitch: { near: 0.02, far: 0.02 },
    firstPerson: true,
  },
};

/** `ut.tuningConfigMeta` (8481-8559). Shown by the original's tuning menu only. */
const COACH_TUNING_CONFIG_META: Record<string, TuningConfigMetaEntry> = {
  steerAssist: {
    key: "steerAssist",
    readable: "Steer assist",
    label: "Steer assist",
    type: ConfigType.Range,
    default: COACH_TUNING_CONFIG.steerAssist,
    min: 0,
    max: 1,
    precision: 1,
  },
  counterSteerAssist: {
    key: "counterSteerAssist",
    readable: "Counter-steer assist",
    label: "Counter-steer assist",
    type: ConfigType.Range,
    default: COACH_TUNING_CONFIG.counterSteerAssist,
    min: 0,
    max: 1,
    precision: 1,
  },
  weightFactor: {
    key: "weightFactor",
    readable: "Weight factor",
    label: "Inertia factor",
    type: ConfigType.Range,
    default: 0.5,
    min: 0,
    max: 1,
    precision: 2,
  },
  rearStability: {
    key: "rearStability",
    readable: "Rear stability",
    label: "Rear stability",
    type: ConfigType.Range,
    default: COACH_TUNING_CONFIG.rearStability,
    min: 0,
    max: 1,
    precision: 1,
  },
  tyreFriction: {
    key: "tyreFriction",
    readable: "Tyre Grip",
    label: "Tyre Grip",
    type: ConfigType.Range,
    default: COACH_TUNING_CONFIG.tyreFriction,
    min: 0.2,
    max: 4,
    precision: 1,
  },
  kineticFrictionFactor: {
    key: "kineticFrictionFactor",
    readable: "Tyre Slip Factor",
    label: "Tyre Slip Factor",
    type: ConfigType.Range,
    default: COACH_TUNING_CONFIG.kineticFrictionFactor,
    min: 0.1,
    max: 1,
    precision: 1,
  },
  tyreStiffness: {
    key: "tyreStiffness",
    readable: "Tyre Stiffness",
    label: "Tyre Stiffness",
    type: ConfigType.Range,
    default: COACH_TUNING_CONFIG.tyreStiffness,
    min: 0.1,
    max: 1,
    precision: 1,
  },
  lockDiff: {
    key: "lockDiff",
    readable: "Locked diff",
    label: "Locked diff",
    type: ConfigType.Boolean,
    default: COACH_TUNING_CONFIG.lockDiff,
  },
};

/**
 * A bus-shaped stand-in. The body of `coach_main.94c02efa.glb` spans
 * x -2.108 … 7.199, y 0.323 … 2.874, z ±1.134; the boxes follow that envelope
 * and the lamps the layout's headlight position.
 */
const COACH_FALLBACK: FallbackSpec = {
  boxes: [
    { size: [9.3, 2.55, 2.27], position: [2.545, 1.6, 0], part: "paint", castShadow: true, receiveShadow: true },
    { size: [8.7, 0.9, 2.29], position: [2.6, 2.05, 0], part: "glass", castShadow: false, receiveShadow: false },
    { size: [0.3, 0.3, 2.2], position: [7.1, 0.55, 0], part: "trim", castShadow: false, receiveShadow: false },
  ],
  wheel: { radius: 0.42, width: 0.2, hubRadius: 0.2, hubWidth: 0.22 },
  lamp: { position: [7.2, 0.7, 0.84], size: [0.06, 0.16, 0.42] },
  tail: { position: [-2.1, 0.9, 0.84], size: [0.06, 0.2, 0.3] },
  headlightPos: COACH_LAYOUT.headlightPos,
  headlightTarget: COACH_LAYOUT.headlightTarget,
};

export const COACH_SPEC: VehicleSpec = {
  key: "coach",
  name: "Coach",
  icon: "/img/ico_veh_coach.svg",
  metrics: COACH_METRICS,
  tuning: COACH_MERGED_TUNING,
  physics: "classic",
  layout: COACH_LAYOUT,
  model: {
    bodyLift: 0,
    wheelInset: 1,
    screenMesh: "coach_dashboard_screen",
    hasDashScreen: true,
    hasPaintMap: false,
    hasTireMap: false,
    hasInteriorMap: true,
    autodriveWheelLerp: 0.1,
    dashPowerNeedsTarget: false,
    // The same three writes as the Coupe (8081-8083).
    materials: { windscreen: 0x556677, metal: 0xffffff, metalSpecular: 0xffffff, mapSpecular: 0x444444 },
  },
  cameras: COACH_CAMERA_MODES,
  tuningConfig: COACH_TUNING_CONFIG,
  tuningConfigMeta: COACH_TUNING_CONFIG_META,
  fallback: COACH_FALLBACK,
};

// ----------------------------------------------------------------------
// Drift (`ft`, on the physics `ua`)

/** `ua.metrics` (11698-11708), with `prepMetrics` (6257-6258) applied. */
export const DRIFT_METRICS: VehicleMetrics = {
  axleWidth: 1.54,
  wheelBase: 2.75,
  wheelWidth: 0.16,
  wheelRadius: 0.342665,
  wheelMass: 20,
  collisionMargin: 0.16,
  comHeight: 0.5,
  boxWidth: 1.42,
  boxLength: 2.75,
  wheelCircumference: 0.342665 * 2 * Math.PI,
};

/** `ua.tuning` (11710-11753). */
export const DRIFT_TUNING: Tuning = {
  accel: 8,
  topSpeed: 40,
  reverse: 5,
  brake: 7,
  jerk: 200,
  brakeResponse: 0.3,
  boostFactor: 1,
  speedFactor: 1,
  rearStability: 0.5,
  corneringFactor: 0.35,
  corneringCaution: 0,
  targetDistFactor: 1.1,
  peakSlipAngle: 0.1,
  steerInterval: 1.1,
  maxSteer: 0.72,
  engineRateFactor: 1.2,
  engineBoostFactor: 1.4,
  engineVolFactor: 1,
  shockTravel: 0.12,
  shockForce: 10,
  damping: 10,
  rockInertia: 0.05,
  wheelMassFactor: 0.1,
  weightFactor: 0.2,
  maxLinearAccel: 50,
  maxRotAccel: 3,
  rockFactorFront: 0.5,
  rockFactorRear: 1,
  aeroFactor: 0.003,
  drag: 0.0018,
  rollResistance: 0.25,
  tyreFriction: 1.6,
  kineticFrictionFactor: 0.8,
  lonFrictionFactor: 0.5,
  tyreStiffness: 0.8,
  lockDiff: true,
  lockDiffOnlyRear: true,
  cautionFactor: 1,
  minCautionFactor: 0.2,
  steerAssist: 1,
  counterSteerAssist: 0,
};

/**
 * Recovered `Ki` (13545-13558): the defaults of the drift's `tuningConfig`
 * store (`new Ve("DriftCoupe", Ki)`, 13851).
 */
export const DRIFT_TUNING_CONFIG = {
  steerAssist: 0.8,
  counterSteerAssist: 0,
  rearStability: 0.5,
  tyreFriction: 1.4,
  kineticFrictionFactor: 0.9,
  tyreStiffness: 1,
  lockDiff: false,
  shockTravel: 0.16,
  shockForce: 3.2,
  damping: 10,
  weightFactor: 0.1,
  wheelMassFactor: 0.2,
} as const;

/**
 * What the drift drives with: `onTuningConfig` (13585-13588) merges the config
 * over `ua.tuning` as the controller is constructed (13592).
 */
export const DRIFT_MERGED_TUNING: Tuning = { ...DRIFT_TUNING, ...DRIFT_TUNING_CONFIG };

/**
 * `ft.layout` (13571-13576). The class calls it `steeringPos` and has no
 * `dashPos` or `cockpitLerp`: its `init` puts the dash at the steering
 * position (13647) and `ua.resolveChassisTransformNew` lerps the cockpit by a
 * fixed 0.4 (12728). `ft` calls `prepMetrics` again after setting the layout
 * (13592), so the headlights take these values and not `ua`'s (11754-11755).
 */
const DRIFT_LAYOUT: VehicleLayoutSpec = {
  headlightPos: { x: 3.1, y: 0.75, z: 0.64 },
  headlightTarget: { x: 4.1, y: 0.6, z: 0.74 },
  steeringWheelPos: { x: 1.75, y: 0.92, z: 0.32 },
  steeringWheelAngle: 0.3,
  dashPos: { x: 1.75, y: 0.92, z: 0.32 },
  cockpitLerp: 0.4,
};

/** `ft.cameras` (13853-13862): the five base modes with the drift's own offsets. */
const DRIFT_CAMERA_MODES: Record<string, VehicleCameraMode> = {
  ...BASE_CAMERA_MODES,
  Chase: { ...BASE_CAMERA_MODES.Chase, posOffset: [1.4, 0, 0] },
  ChaseFar: { ...BASE_CAMERA_MODES.ChaseFar, posOffset: [1.4, 0, 0] },
  FirstPerson: { ...BASE_CAMERA_MODES.FirstPerson, posOffset: [1.38, 1.16, 0.32] },
  Bonnet: { ...BASE_CAMERA_MODES.Bonnet, posOffset: [3.2, 0.6, 0] },
  Bumper: { ...BASE_CAMERA_MODES.Bumper, posOffset: [3.4, 0.25, 0] },
};

/** `ft.tuningConfigMeta` (13730-13850). Shown by the original's tuning menu only. */
const DRIFT_TUNING_CONFIG_META: Record<string, TuningConfigMetaEntry> = {
  steerAssist: {
    key: "steerAssist",
    label: "Steer assist",
    desc: "Narrows steering range as speed increases",
    type: ConfigType.Range,
    default: 0.5,
    min: 0,
    max: 1,
    precision: 1,
  },
  counterSteerAssist: {
    key: "counterSteerAssist",
    readable: "Counter-steer assist",
    label: "Counter-steer assist",
    desc: "Attempts to correct for spins",
    type: ConfigType.Range,
    default: DRIFT_TUNING_CONFIG.counterSteerAssist,
    min: 0,
    max: 1,
    precision: 1,
  },
  weightFactor: {
    key: "weightFactor",
    readable: "Inertia factor",
    label: "Inertia factor",
    desc: "Inertia of chassis",
    type: ConfigType.Range,
    default: DRIFT_TUNING_CONFIG.weightFactor,
    min: 0,
    max: 0.9,
    precision: 2,
  },
  wheelMassFactor: {
    key: "wheelMassFactor",
    readable: "Wheel mass factor",
    label: "Wheel mass factor",
    type: ConfigType.Range,
    default: 1,
    min: 0.1,
    max: 10,
    precision: 1,
  },
  rearStability: {
    key: "rearStability",
    readable: "Rear stability",
    label: "Rear stability",
    desc: "Reduces tendency for rear to slip out",
    type: ConfigType.Range,
    default: DRIFT_TUNING_CONFIG.rearStability,
    min: 0,
    max: 1,
    precision: 2,
  },
  tyreFriction: {
    key: "tyreFriction",
    readable: "Tyre Grip",
    label: "Tyre Grip",
    desc: "Tyre grip",
    type: ConfigType.Range,
    default: 1.1,
    min: 0.2,
    max: 4,
    precision: 2,
  },
  kineticFrictionFactor: {
    key: "kineticFrictionFactor",
    readable: "Slip Factor",
    label: "Tyre Slip Factor",
    desc: "Multiplier which reduces tyre grip when slipping",
    type: ConfigType.Range,
    default: 0.8,
    min: 0.1,
    max: 1,
    precision: 2,
  },
  tyreStiffness: {
    key: "tyreStiffness",
    readable: "Tyre Stiffness",
    label: "Tyre Stiffness",
    desc: "Responsiveness of tyres to steering input",
    type: ConfigType.Range,
    default: 0.5,
    min: 0.1,
    max: 1,
    precision: 1,
  },
  damping: {
    key: "damping",
    readable: "Shock damping",
    label: "Shock damping",
    type: ConfigType.Range,
    default: 8,
    min: 2,
    max: 24,
    precision: 0,
  },
  shockTravel: {
    key: "shockTravel",
    readable: "Shock travel",
    label: "Shock travel",
    type: ConfigType.Range,
    default: 0.12,
    min: 0.05,
    max: 0.4,
    precision: 2,
  },
  shockForce: {
    key: "shockForce",
    readable: "Shock force",
    label: "Shock force",
    type: ConfigType.Range,
    default: 4,
    min: 2,
    max: 20,
    precision: 0,
  },
  lockDiff: {
    key: "lockDiff",
    readable: "Locked diff",
    label: "Locked diff",
    desc: "Locks rear differential when slipping",
    type: ConfigType.Boolean,
    default: true,
  },
};

/**
 * A coupe-shaped stand-in with the drift's dimensions. The body of
 * `drift_coupe_main.e5ad1282.obj` spans x -0.609 … 3.630, y 0.138 … 1.390,
 * z ±0.912; the boxes follow that envelope and the lamps the layout's
 * headlight position.
 */
const DRIFT_FALLBACK: FallbackSpec = {
  boxes: [
    { size: [4.2, 0.56, 1.7], position: [1.51, 0.66, 0], part: "paint", castShadow: true, receiveShadow: true },
    { size: [1.9, 0.56, 1.5], position: [1.2, 1.1, 0], part: "glass", castShadow: true, receiveShadow: false },
    { size: [1.6, 0.08, 1.44], position: [1.18, 1.38, 0], part: "paint", castShadow: true, receiveShadow: false },
    { size: [0.3, 0.3, 1.6], position: [3.48, 0.5, 0], part: "trim", castShadow: false, receiveShadow: false },
  ],
  wheel: { radius: 0.342665, width: 0.16, hubRadius: 0.16, hubWidth: 0.18 },
  lamp: { position: [3.5, 0.75, 0.52], size: [0.06, 0.16, 0.42] },
  tail: { position: [-0.5, 0.9, 0.5], size: [0.06, 0.14, 0.36] },
  headlightPos: DRIFT_LAYOUT.headlightPos,
  headlightTarget: DRIFT_LAYOUT.headlightTarget,
};

export const DRIFT_SPEC: VehicleSpec = {
  key: "drift",
  name: "DriftCoupe",
  icon: "/img/ico_veh_drift.svg",
  metrics: DRIFT_METRICS,
  tuning: DRIFT_MERGED_TUNING,
  physics: "drift",
  layout: DRIFT_LAYOUT,
  model: {
    bodyLift: 0.02,
    wheelInset: 0.5,
    screenMesh: null,
    hasDashScreen: false,
    hasPaintMap: true,
    hasTireMap: true,
    hasInteriorMap: false,
    autodriveWheelLerp: 0.2,
    dashPowerNeedsTarget: false,
    // `z.windscreen.color.setHex(15658734)`, `z.metal.color.setHex(3881787)`,
    // `z.metal.specular.setHex(5592405)`, `z.map.specular.setHex(4473924)` (13596-13598).
    materials: { windscreen: 0xeeeeee, metal: 0x3b3b3b, metalSpecular: 0x555555, mapSpecular: 0x444444 },
  },
  cameras: DRIFT_CAMERA_MODES,
  tuningConfig: DRIFT_TUNING_CONFIG,
  tuningConfigMeta: DRIFT_TUNING_CONFIG_META,
  fallback: DRIFT_FALLBACK,
};

// ----------------------------------------------------------------------
// Bike (`di extends Fi`)

/** `Fi.metrics` / `di.metrics` (9558-9569 / 11157-11168), with `prepMetrics` (9577-9584) applied. */
export interface BikeMetrics {
  readonly wheelBase: number;
  readonly frontWheelWidth: number;
  readonly rearWheelWidth: number;
  readonly wheelRadius: number;
  readonly maxLean: number;
  readonly frontWheelTilt: number;
  readonly rearWheelTilt: number;
  readonly wheelMass: number;
  readonly wheelContactWidth: number;
  readonly collisionMargin: number;
  readonly boxWidth: number;
  readonly boxLength: number;
  readonly wheelCircumference: number;
  /** `prepMetrics`: `wheelBase * 1.5` (9583). */
  readonly shadowMapSize: number;
}

/** `di.tuning` (11170-11208): `Fi.tuning` with the bike's numbers. */
export interface BikeTuning {
  accel: number;
  accelEaseSpeed: number;
  accelEaseFactor: number;
  boostFactor: number;
  topSpeed: number;
  reverse: number;
  brake: number;
  jerk: number;
  brakeResponse: number;
  speedFactor: number;
  corneringFactor: number;
  corneringCaution: number;
  targetDistFactor: number;
  steerAccel: number;
  steerSpeed: number;
  steerInterval: number;
  maxSteer: number;
  shockTravel: number;
  shockTravelFront: number;
  shockTravelRear: number;
  shockForce: number;
  /** Written by the original (`dampening`), never read; kept for the shape. */
  dampening: number;
  damping: number;
  rockFactorFront: number;
  rockFactorRear: number;
  frontWeightFactor: number;
  rearWeightFactor: number;
  shockExponent: number;
  aeroFactor: number;
  drag: number;
  rollResistance: number;
  slipBase: number;
  slipMod: number;
  tyreFriction: number;
  kineticFrictionFactor: number;
  lonFrictionFactor: number;
  cautionFactor: number;
  minCautionFactor: number;
}

/** `di.layout` (11209-11214) with the wheel layout `prepMetrics` adds (9578-9581). */
export interface BikeLayoutSpec {
  readonly headlightPos: Vec3Spec;
  readonly headlightTarget: Vec3Spec;
  readonly steeringWheelPos: Vec3Spec;
  readonly steeringWheelAngle: number;
  readonly wheels: ReadonlyArray<{ readonly x: number; readonly z: number }>;
}

export interface BikeSpec {
  readonly key: "bike";
  readonly name: string;
  readonly icon: string;
  readonly metrics: BikeMetrics;
  readonly tuning: BikeTuning;
  readonly physics: "bike";
  readonly layout: BikeLayoutSpec;
  readonly model: VehicleModelSpec;
  readonly cameras: Record<string, VehicleCameraMode>;
  /** `di.tuningConfig = null` (11659). */
  readonly tuningConfig: null;
  readonly tuningConfigMeta: Record<string, TuningConfigMetaEntry>;
  readonly fallback: FallbackSpec;
}

/** Anything the registry can resolve: a car class or the bike. */
export type AnyVehicleSpec = VehicleSpec | BikeSpec;

export function isBikeSpec(spec: AnyVehicleSpec): spec is BikeSpec {
  return spec.key === "bike";
}

export const BIKE_METRICS: BikeMetrics = {
  wheelBase: 1.9,
  frontWheelWidth: 0.1,
  rearWheelWidth: 0.14,
  wheelRadius: 0.32,
  maxLean: 1.05,
  frontWheelTilt: 0.35,
  rearWheelTilt: 0.2,
  wheelMass: 40,
  wheelContactWidth: 0.05,
  collisionMargin: 0.3,
  boxWidth: 1,
  boxLength: 2,
  wheelCircumference: 0.32 * 2 * Math.PI,
  shadowMapSize: 1.9 * 1.5,
};

/** `di.tuning` (11170-11208). */
export const BIKE_TUNING: BikeTuning = {
  accel: 10,
  accelEaseSpeed: 240 / 3.6,
  accelEaseFactor: 0.75,
  boostFactor: 0.5,
  topSpeed: 240 / 3.6,
  reverse: 2,
  brake: 8,
  jerk: 64,
  brakeResponse: 0.5,
  speedFactor: 1,
  corneringFactor: 0.6,
  corneringCaution: 0,
  targetDistFactor: 1.3,
  steerAccel: 12,
  steerSpeed: 1.57,
  steerInterval: 1,
  maxSteer: 0.68,
  shockTravel: 0.1,
  shockTravelFront: 0.1,
  shockTravelRear: 0.1,
  shockForce: 8,
  dampening: 0.05,
  damping: 16,
  rockFactorFront: 0.5,
  rockFactorRear: 1,
  frontWeightFactor: 14,
  rearWeightFactor: 10,
  shockExponent: 2.2,
  aeroFactor: 0.001,
  drag: 0.002,
  rollResistance: 0.25,
  slipBase: 0.2,
  slipMod: 0.1,
  tyreFriction: 1,
  kineticFrictionFactor: 0.75,
  lonFrictionFactor: 0.5,
  cautionFactor: 0.68,
  minCautionFactor: 0.32,
};

/** `di.layout` (11209-11214) plus `prepMetrics`' two wheels (9578-9581). */
const BIKE_LAYOUT: BikeLayoutSpec = {
  headlightPos: { x: 2.1, y: 0.5, z: 0.1 },
  headlightTarget: { x: 3.1, y: 0.45, z: 0.1 },
  steeringWheelPos: { x: 1.65, y: 0.74, z: 0 },
  steeringWheelAngle: -0.3,
  wheels: [
    { x: BIKE_METRICS.wheelBase, z: 0 },
    { x: 0, z: 0 },
  ],
};

/** `Fi.cameras` (10672-10714). */
export const BIKE_CAMERA_MODES: Record<string, VehicleCameraMode> = {
  ...BASE_CAMERA_MODES,
  FirstPerson: {
    ...BASE_CAMERA_MODES.FirstPerson,
    posOffset: [1.25, 1.12, 0],
    yOffset: { near: 0, far: 0 },
    yawLimit: 0.5,
    minPitch: -0.4,
    maxPitch: 0.2,
    rollFactor: 0.4,
    smoothFactor: 1,
    pitch: { near: 0.065, far: 0.065 },
  },
  Bonnet: {
    ...BASE_CAMERA_MODES.Bonnet,
    posOffset: [2.2, 0.7, 0],
    yOffset: { near: 0.4, far: 0.4 },
    hideVehicle: true,
    rollFactor: 0.4,
    fovFactor: 0,
  },
  Bumper: {
    ...BASE_CAMERA_MODES.Bumper,
    posOffset: [2.2, 0.3, 0],
    yOffset: { near: 0.4, far: 0.4 },
    hideVehicle: true,
    rollFactor: 0.4,
  },
  Chase: {
    ...BASE_CAMERA_MODES.Chase,
    pitch: { near: 0.28, far: 0.15 },
    posOffset: [0.9, 0.4, 0],
    yOffset: { near: 0.6, far: 1 },
    range: { min: -1, near: 3, far: 4, max: 21 },
  },
  ChaseFar: {
    ...BASE_CAMERA_MODES.ChaseFar,
    pitch: { near: 0.3, far: 0.2 },
    posOffset: [0.9, 0.3, 0],
    yOffset: { near: 1, far: 2 },
    range: { min: -3, near: 6, far: 9, max: 16 },
  },
};

/** The procedural stand-in when the bike assets are missing (the original has none). */
const BIKE_FALLBACK: FallbackSpec = {
  boxes: [
    { size: [1.4, 0.34, 0.28], position: [BIKE_METRICS.wheelBase / 2, 0.62, 0], part: "trim", castShadow: true, receiveShadow: false },
    { size: [0.55, 0.3, 0.42], position: [BIKE_METRICS.wheelBase / 2 - 0.12, 0.86, 0], part: "paint", castShadow: true, receiveShadow: false },
    { size: [0.18, 0.5, 0.2], position: [BIKE_METRICS.wheelBase / 2 + 0.5, 0.62, 0], part: "trim", castShadow: true, receiveShadow: false },
  ],
  wheel: { radius: 0.32, width: 0.12, hubRadius: 0.16, hubWidth: 0.14 },
  lamp: { position: [BIKE_METRICS.wheelBase / 2 + 0.62, 0.82, 0.08], size: [0.06, 0.12, 0.16] },
  tail: { position: [BIKE_METRICS.wheelBase / 2 - 0.48, 0.82, 0.08], size: [0.05, 0.08, 0.14] },
  headlightPos: BIKE_LAYOUT.headlightPos,
  headlightTarget: BIKE_LAYOUT.headlightTarget,
};

export const BIKE_SPEC: BikeSpec = {
  key: "bike",
  name: "Bike",
  icon: "/img/ico_veh_ebike.svg",
  metrics: BIKE_METRICS,
  tuning: BIKE_TUNING,
  physics: "bike",
  layout: BIKE_LAYOUT,
  model: {
    bodyLift: 0,
    wheelInset: 0,
    screenMesh: "bike-dashboard-screen",
    hasDashScreen: true,
    hasPaintMap: false,
    hasTireMap: false,
    hasInteriorMap: true,
    autodriveWheelLerp: 0.2,
    dashPowerNeedsTarget: false,
    // `di.init` (11309-11311): windscreen 5596791, metal 16777215,
    // metal.specular 16777215; `map.specular` stays the table's 4473924.
    materials: { windscreen: 0x556677, metal: 0xffffff, metalSpecular: 0xffffff, mapSpecular: 0x444444 },
  },
  cameras: BIKE_CAMERA_MODES,
  tuningConfig: null,
  tuningConfigMeta: {},
  fallback: BIKE_FALLBACK,
};

/** The reconstructed classes, by the original's keys. */
export const VEHICLE_SPECS: Record<VehicleKey, AnyVehicleSpec> = {
  coupe: COUPE_SPEC,
  coach: COACH_SPEC,
  drift: DRIFT_SPEC,
  bike: BIKE_SPEC,
};
