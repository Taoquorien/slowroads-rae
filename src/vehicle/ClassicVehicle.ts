import { Euler, Matrix4, Quaternion, Vector3 } from "three";
import type { AudioContainer, AudioManager } from "../audio/AudioManager";
import { CarAudioController } from "../audio/VehicleAudio";
import { gameplaySettings, keySettings } from "../config/ControlSettings";
import type { RoadNode } from "../road/RoadNode";
import type { RoadPath } from "../road/RoadPath";
import { GROUND, createGroundState } from "../terrain/TerrainSurface";
import type { GroundState, GroundSurface } from "../terrain/TerrainSurface";
import { Autodriver } from "./Autodriver";
import type { AutodriveMode } from "./Autodriver";

/**
 * Wheel-level vehicle physics recovered from the original.
 *
 * Evidence: class `Oi` (key `classicV3`, name `ClassicV3`) in
 * `DevMidlineGenerator.7013ef99.js`:
 * - 6058-6124  metrics, tuning and layout constants
 * - 6303-6452  wheel set-up, per-wheel state, `setPose`
 * - 6529-6598  `reset`, `updateStationed`, `updateLive`, `updatePhysics`
 * - 6599-6894  `updateNew` — per-wheel velocity, traction, slip, drive, drag
 * - 6895-7080  `resolveChassisTransformNew` — chassis pose from the wheels
 * - 7233-7283  `updateWheelsPost`, `updateChassisState`
 * - 7289-7419  `updateWheelWorldPos`, `updateWheelContact` (ground and walls)
 * - 7420-7548  `resolveCollisions`, `applyChassisUpdate`
 * - 7549-7882  `handleInput`, steer/accel state, wall contact helpers
 * and the Coupe subclass `yt` (8677-8706, 9262) with its tuning config `ji`
 * (8632-8645), plus `updateVehicleState` (`nodes/3.da2ad8c8.js:1113-1128`) and the ground
 * constants (`DevMidlineGenerator.7013ef99.js:21686-21707`).
 *
 * The original drives the singleton vehicle node `n` (`Ec`): `position` is the
 * rear-axle contact point, `com` the centre of mass, `heading` the three.js
 * yaw (`orientation.y`), and the wheels live in the node's local frame. This
 * port keeps that representation; `Vehicle` is the facade the application
 * talks to.
 *
 * Conventions kept from the original even where they look odd:
 * - `insideWall` is true on the road side of a wall face (`wd < 0`).
 * - `setPose` pitches the car with `tan(slope)`, not `atan(slope)`.
 * - `Math.acos` is applied to raw dot products without clamping.
 */

const GRAVITY = -9.81;
const UP = new Vector3(0, 1, 0);
const TAU = Math.PI * 2;
const ONE = new Vector3(1, 1, 1);

/** Scratch vectors (the original's module-level `d.vecA` … `d.vecC`). */
const vecA = new Vector3();
const vecB = new Vector3();
const vecC = new Vector3();

/**
 * `d.maxSteer` (6053): the speed-scaled steering limit, smoothed once per
 * frame in `handleInput` (7634). It is module-level scratch in the original,
 * starts at 0.68 and is never reset, so it also survives a vehicle change.
 */
const steerLimit = { maxSteer: 0.68 };

/**
 * Recovered `Oi.metrics` (lines 6060-6069) with `prepMetrics` (6257-6258).
 * Every vehicle class replaces the object on its own instance (`o(this,
 * "metrics", …)`, 7940-7950 for the Coach), so the physics reads the metrics
 * of the class it was built for.
 */
export interface VehicleMetrics {
  readonly axleWidth: number;
  readonly wheelBase: number;
  readonly wheelWidth: number;
  readonly wheelRadius: number;
  readonly wheelMass: number;
  readonly collisionMargin: number;
  readonly comHeight: number;
  readonly boxWidth: number;
  readonly boxLength: number;
  /** `prepMetrics`: `wheelRadius * 2 * PI`. */
  readonly wheelCircumference: number;
}

/** Recovered `Oi.metrics` for the Coupe. */
export const METRICS: VehicleMetrics = {
  axleWidth: 1.46,
  wheelBase: 2.65,
  wheelWidth: 0.2,
  wheelRadius: 0.342665,
  wheelMass: 20,
  collisionMargin: 0.2,
  comHeight: 0.5,
  boxWidth: 1.42,
  boxLength: 2.75,
  wheelCircumference: 0.342665 * 2 * Math.PI,
};

/**
 * The tuning keys the recovered physics, autodriver and facade read. The
 * Coach's tuning (`ut`, 7951-7992) does not define `lonFrictionFactor`, which
 * nothing in the port reads, so that key is optional.
 */
export interface Tuning {
  accel: number;
  topSpeed: number;
  reverse: number;
  brake: number;
  jerk: number;
  brakeResponse: number;
  boostFactor: number;
  speedFactor: number;
  rearStability: number;
  corneringFactor: number;
  corneringCaution: number;
  targetDistFactor: number;
  cautionFactor: number;
  minCautionFactor: number;
  engineRateFactor: number;
  engineBoostFactor: number;
  engineVolFactor: number;
  peakSlipAngle: number;
  steerInterval: number;
  maxSteer: number;
  shockTravel: number;
  shockForce: number;
  damping: number;
  rockInertia: number;
  wheelMassFactor: number;
  weightFactor: number;
  maxLinearAccel: number;
  maxRotAccel: number;
  rockFactorFront: number;
  rockFactorRear: number;
  aeroFactor: number;
  drag: number;
  rollResistance: number;
  tyreFriction: number;
  kineticFrictionFactor: number;
  lonFrictionFactor?: number;
  tyreStiffness: number;
  lockDiff: boolean;
  lockDiffOnlyRear: boolean;
  steerAssist: number;
  counterSteerAssist: number;
}

/** Recovered `Oi.tuning` (lines 6074-6116): the classicV3 base tuning. */
export const CLASSIC_V3_TUNING = {
  accel: 8,
  topSpeed: 40,
  reverse: 5,
  brake: 14,
  jerk: 200,
  brakeResponse: 0.3,
  boostFactor: 1,
  speedFactor: 1,
  rearStability: 0.5,
  corneringFactor: 0.3,
  corneringCaution: -1.4,
  targetDistFactor: 1.1,
  cautionFactor: 0.9,
  minCautionFactor: 0.15,
  engineRateFactor: 1,
  engineBoostFactor: 1.33,
  engineVolFactor: 1,
  peakSlipAngle: 0.14,
  steerInterval: 1.6,
  maxSteer: 0.68,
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
  aeroFactor: 0.002,
  drag: 0.0018,
  rollResistance: 0.25,
  tyreFriction: 1.6,
  kineticFrictionFactor: 0.8,
  lonFrictionFactor: 0.5,
  tyreStiffness: 0.8,
  lockDiff: true,
  lockDiffOnlyRear: true,
  steerAssist: 1,
  counterSteerAssist: 0,
} as const;

/**
 * Recovered `ji` (`DevMidlineGenerator.7013ef99.js:8632-8645`): the defaults of
 * the Coupe's `tuningConfig` store (`new Ve("Coupe", ji)`, 9262).
 */
export const COUPE_TUNING_CONFIG = {
  steerAssist: 0.8,
  counterSteerAssist: 0,
  rearStability: 0.5,
  tyreFriction: 1.6,
  kineticFrictionFactor: 0.85,
  tyreStiffness: 1,
  lockDiff: false,
  shockTravel: 0.12,
  shockForce: 3,
  damping: 8,
  weightFactor: 0.15,
  wheelMassFactor: 0.2,
} as const;

/**
 * The tuning the default car drives with. The Coupe (`yt extends Oi`, 8677)
 * subscribes to its `tuningConfig` store on construction (8752), and
 * `onTuningConfig` (8703-8706) merges the config over the base tuning —
 * `addListener("any", …)` fires at once with the current values (`nr`,
 * `conifers.26f84295.js:24613-24700`). So `weightFactor`, `shockForce`,
 * `damping`, `wheelMassFactor`, `tyreStiffness`, `lockDiff` and
 * `kineticFrictionFactor` are the config's values, not the classicV3 ones.
 */
export const TUNING: Tuning = { ...CLASSIC_V3_TUNING, ...COUPE_TUNING_CONFIG };

/**
 * Recovered `Oi.layout` (6117-6123) as the physics uses it: `cockpitLerp`.
 * The node's `cockPosition` is `midPosition` lerped towards the front axle by
 * this factor, so a value above 1 (the Coach's 1.25, 7999) overshoots it.
 */
export interface VehicleLayout {
  readonly cockpitLerp: number;
}

/** Recovered `Oi.layout.cockpitLerp`. */
export const LAYOUT: VehicleLayout = { cockpitLerp: 0.4 };

/**
 * The driving settings the physics reads. The original reads the "Gameplay"
 * store `L` (`ji`, defaults `Ze` in `conifers.26f84295.js:25413-25432`) on
 * every use; this object is a live view of that store, so a settings change
 * takes effect on the next frame exactly as it does in the original.
 *
 * `steerAssist` is the setting `L.steerAssist` (0.8), not the tuning entry of
 * the same name: `updateSteerState` and `handleInput` read the store.
 * `accelFactor` is the keyboard setting `ye.accelFactor`
 * (`DevMidlineGenerator.7013ef99.js:2995`); the input manager applies it to
 * the drive signals, and the programmatic `Vehicle.update` path applies it
 * here.
 */
export const DRIVING = {
  get speedFactor(): number {
    return gameplaySettings.get("speedFactor");
  },
  get steerAssist(): number {
    return gameplaySettings.get("steerAssist");
  },
  get gripFactor(): number {
    return gameplaySettings.get("gripFactor");
  },
  get softBrakeForce(): number {
    return gameplaySettings.get("softBrakeForce");
  },
  get accelFactor(): number {
    return keySettings.get("accelFactor");
  },
};

export type DriveMode = "FWD" | "RWD" | "AWD";

/**
 * Which of the original's two physics classes this is: `Oi` (key `classicV3`,
 * the Coupe's and the Coach's, `DevMidlineGenerator.7013ef99.js:6058-7876`)
 * or `ua` (key `driftmas`, the drift vehicle's, 11694-13558). The two have
 * the same 43 methods in the same order; 23 are identical and the rest differ
 * only at the points this file branches on.
 */
export type PhysicsVariant = "classic" | "drift";

/**
 * The ground state of a world that has snow (`Ed.getGroundState`,
 * `SettingsManager.a31845d6.js:34289-34356`): the fields the drift physics
 * reads. A ground that does not write them leaves them undefined.
 */
export interface SnowGroundState extends GroundState {
  /** Snow factor (`sf`): 1 is bare ground, 0.95 the ploughed road. */
  sf?: number;
  /** Snow depth (`sd`) in metres. */
  sd?: number;
  /** Road side (`rs`): 1 left, -1 right, 0 on the road or away from it. */
  rs?: number;
}

/**
 * The ground as the drift physics calls it: `getGroundState(x, z, node, r, h,
 * d, m)` with `d` = skip the walls and `m` = how much of the cleared snow to
 * take off the height (12975-13000). `GroundSurface` declares the first five
 * parameters; a ground with snow answers the two extra ones.
 */
export interface SnowGroundSurface {
  getGroundState(
    x: number,
    z: number,
    node: RoadNode,
    out: SnowGroundState,
    corridor?: boolean,
    skipWalls?: boolean,
    snowScale?: number,
  ): SnowGroundState;
}

/** The input manager's per-frame signals (`I.signal`, `I.filtered.steer`). */
export interface VehicleSignal {
  forward: number;
  backward: number;
  left: number;
  right: number;
  boost: boolean;
  handbrake: number;
  /** `I.filtered.steer`: the smoothed key axis, clamped to ±1. */
  steer: number;
  /** `I.hasScreenAccel`. */
  screenAccel: boolean;
  /** `I.signal.StickySteer`: the wheel stays where it is when the key is released. */
  stickySteer: number;
  /** `I.hasScreenSteer`: the on-screen steering is active; the steer angle is halved. */
  hasScreenSteer: boolean;
  /** `te.directSteer && I.hasGamepadInput`: a steering wheel, with no filtering. */
  directSteer: boolean;
  /** `Je.isCinecam`: the free camera drives, the car only holds its handbrake. */
  isCinecam: boolean;
  /** `I.signal.Autodrive`: the autodrive key was pressed this frame. */
  autodrive: boolean;
}

export function createSignal(): VehicleSignal {
  return {
    forward: 0,
    backward: 0,
    left: 0,
    right: 0,
    boost: false,
    handbrake: 0,
    steer: 0,
    screenAccel: false,
    stickySteer: 0,
    hasScreenSteer: false,
    directSteer: false,
    isCinecam: false,
    autodrive: false,
  };
}

/** One wheel (`prepWheel` / `resetWheelState`, lines 6381-6452). */
export class ClassicWheel {
  readonly worldPos = new Vector3();
  readonly pWorldPos = new Vector3();
  readonly relPos = new Vector3();
  readonly comPos = new Vector3();
  readonly comFactor = new Vector3();
  readonly axlePos = new Vector3();
  readonly collisionVector = new Vector3();
  readonly contactPoint = new Vector3();
  readonly groundPoint = new Vector3();
  readonly euler = new Euler(0, 0, 0, "YXZ");
  readonly baseRotation = new Euler(0, 0, 0, "YXZ");
  readonly groundOrientation = new Euler(0, 0, 0, "YXZ");
  readonly steerOrientation = new Euler(0, 0, 0, "YZX");
  readonly accel = new Vector3();
  readonly velocity = new Vector3();
  readonly velocityDir = new Vector3();
  /** `ua.prepWheel` (12034): the direction of the wheel's acceleration (12475). */
  readonly accelDir = new Vector3();
  readonly groundNorm = new Vector3(0, 1, 0);
  readonly groundState: GroundState = createGroundState();
  /** `e.radius = this.metrics.wheelRadius` (6402). */
  readonly radius: number;
  /** `e.travel = this.tuning.shockTravel` (6403); `onTuningConfig` rewrites it. */
  readonly travel: number;
  /** Index: 0 front-left, 1 front-right, 2 rear-left, 3 rear-right. */
  i = -1;
  front = false;
  hasDrive = true;

  speed = 0;
  lonDirDot = 1;
  latDirDot = 0;
  direction = 1;
  traction = 1;
  downforce = 0.95;
  dS = 0;
  onRoad = true;
  latForce = 0;
  pLat = 0;
  maxLat = 0;
  slip = 0;
  drive = 0;
  kineticBlend = 0;
  rollVelocity = 0;
  collisionFactor = 0;
  insideWall: boolean | null = true;
  wd = 0;
  shockFactor = 0.25;
  shockForce = 1;
  shockExcess = 0;
  shockVel = 0;
  pShockVel = 0;
  shockAcc = 0;
  shockCompression = 0;
  pShockCompresion = 0;
  height = 0;
  groundHeight = 0;
  pGroundHeight = 0;
  groundHeightLateral = 0;
  groundHeightLongitudinal = 0;
  lonGroundAngle = 0;
  latGroundAngle = 0;
  cosLonGroundAngle = 1;
  cosLatGroundAngle = 1;
  sinLonGroundAngle = 0;
  sinLatGroundAngle = 0;
  locked = false;
  static = false;
  lonSlip = 0;
  slipAngle = 0;
  slipAngleFactor = 0;
  groundTraction = 0;
  groundImpact = 0;
  groundImpactFactor = 1;
  wheelImpact = 0;

  /** Wall contact state written by `updateWheelContact`. */
  wi: number | null = null;
  wn: { x: number; z: number } = { x: 0, z: 0 };
  ws = 0;
  wcd = 0;
  mayCollide = false;
  collidingWallEnd = false;
  wasInsideWall: boolean | null = true;

  /** Visual state: local axle height and spin angle (`euler.z`). */
  localY = 0;
  spin = 0;

  /**
   * The drift class's per-wheel state (`ua.resetWheelState`, 12060-12065):
   * the share of the drive this wheel takes, the snow the wheel stands in and
   * the side of the road it is on. The classic physics does not read them.
   */
  driveModeFactor = 0.5;
  snowFactor = 1;
  snowDrag = 1;
  snowDepth = 0;
  roadSide = 0;

  constructor(radius: number, travel: number) {
    this.radius = radius;
    this.travel = travel;
  }

  resetState(): void {
    this.speed = 0;
    this.lonDirDot = 1;
    this.latDirDot = 0;
    this.direction = 1;
    this.traction = 1;
    this.downforce = 0.95;
    this.dS = 0;
    this.onRoad = true;
    this.latForce = 0;
    this.pLat = 0;
    this.maxLat = 0;
    this.slip = 0;
    this.drive = 0;
    this.kineticBlend = 0;
    this.rollVelocity = 0;
    this.driveModeFactor = 0.5;
    this.snowFactor = 1;
    this.snowDrag = 1;
    this.snowDepth = 0;
    this.collisionFactor = 0;
    this.insideWall = true;
    this.wd = 0;
    this.shockFactor = 0.25;
    this.shockForce = 1;
    this.shockExcess = 0;
    this.shockVel = 0;
    this.pShockVel = 0;
    this.shockAcc = 0;
    this.shockCompression = this.shockFactor * this.travel;
    this.pShockCompresion = this.shockCompression;
    this.height = 0;
    this.groundHeight = 0;
    this.pGroundHeight = 0;
    this.groundHeightLateral = 0;
    this.lonGroundAngle = 0;
    this.latGroundAngle = 0;
    this.cosLonGroundAngle = 1;
    this.cosLatGroundAngle = 1;
    this.sinLonGroundAngle = 0;
    this.sinLatGroundAngle = 0;
    this.velocity.set(0, 0, 0);
    this.velocityDir.set(0, 0, 0);
    this.accel.set(0, 0, 0);
    this.euler.copy(this.baseRotation);
    this.spin = 0;
  }
}

function smoothLerp(e: number): number {
  return (3 - e * 2) * e * e;
}

export class ClassicVehicle {
  // ------------------------------------------------------------------
  // The vehicle node `n` the original writes through.
  readonly position = new Vector3();
  readonly pPosition = new Vector3();
  readonly com = new Vector3();
  readonly velocity = new Vector3();
  readonly pVelocity = new Vector3();
  readonly accel = new Vector3();
  readonly motionDir = new Vector3();
  motionHeading = 0;
  /** `orientation.y`: the three.js yaw. */
  heading = 0;
  /** `min(RL.direction, RR.direction)`: 1 forward, -1 reversing. */
  direction = 1;
  /** `|Δposition| / dt` from the last `updateVehicleState`. */
  speed = 0;
  /** The node's `speedLerp` (`n.speedLerp`): unclamped, set by `updateVehicleState` (1118). */
  speedLerp = 0;
  /**
   * The controller's own `speedLerp` (7276-7282): `speed / topSpeed` clamped
   * to 1. `handleInput` and the wall code read this one; the camera, the
   * autodriver and the spray read the node's.
   */
  controllerSpeedLerp = 0;
  pitch = 0;
  roll = 0;
  readonly forwardDir = new Vector3(1, 0, 0);
  readonly right = new Vector3(0, 0, 1);
  readonly up = new Vector3(0, 1, 0);
  readonly forwardPosition = new Vector3();
  readonly midPosition = new Vector3();
  readonly cockPosition = new Vector3();
  readonly quaternion = new Quaternion();
  readonly matrixWorld = new Matrix4();
  isAirborne = true;
  onRoad = false;
  /**
   * `n.roadSide`: the side of the road the wheels are on, 0 when they do not
   * agree. Only the drift physics writes it (12497, 12502); the node's
   * `onReset` clears it (14080).
   */
  roadSide = 0;
  hasBoost = false;
  hasAccel = false;
  hasHandbrake = false;
  /** `n.hasSpeedControl`: the dash lock is closed (`SpeedControl.update`). */
  hasSpeedControl = false;
  /** `n.hasCruiseTarget`: speed control in cruise mode. */
  hasCruiseTarget = false;
  /** `n.hasSpeedLimit`: speed control in max mode. */
  hasSpeedLimit = false;
  /** `n.speedControlTarget` in m/s, rounded to 5 display units. */
  speedControlTarget = 0;
  /** `nominalDriveLaneOffset` (13933); `applyDriveLaneOffset` sets it for the lane. */
  driveLaneOffset = 0;
  inAutodrive = false;
  /** `n.onReset()`: called whenever the car is put back on the road. */
  onReset: (() => void) | null = null;

  // ------------------------------------------------------------------
  // Solver state.
  readonly forward = new Vector3(1, 0, 0);
  readonly down = new Vector3(0, -1, 0);
  readonly wheels: ClassicWheel[] = [];
  wheelFL!: ClassicWheel;
  wheelFR!: ClassicWheel;
  wheelRL!: ClassicWheel;
  wheelRR!: ClassicWheel;
  collidingWheels: ClassicWheel[] = [];
  wheelsInside: Record<number, boolean | null> = {};

  readonly orientation = new Euler(0, 0, 0, "YZX");
  readonly steerOrientation = new Euler(0, 0, 0, "YZX");
  readonly chassisPComPos = new Vector3();
  readonly chassisPRot = new Euler(0, 0, 0, "YZX");
  readonly chassisVel = new Vector3();
  readonly chassisRotVel = new Vector3();
  readonly chassisCandidatePos = new Vector3();
  readonly chassisCandidateComPos = new Vector3();
  readonly chassisCandidateRot = new Euler(0, 0, 0, "YZX");
  readonly chassisAccel = new Vector3();
  readonly collisionPos = new Vector3();
  readonly reboundVec = new Vector3();
  readonly reboundDir = new Vector3();
  readonly comVec = new Vector3();
  readonly posVec = new Vector3();
  readonly comDir = new Vector3();
  readonly velDirOrth = new Vector3();
  readonly posDir = new Vector3();
  readonly rotVec = new Vector3();
  readonly comOrth = new Vector3();
  readonly preColA = new Vector3();
  readonly preColB = new Vector3();
  readonly preVec = new Vector3();
  readonly postVec = new Vector3();
  readonly preVecDir = new Vector3();
  readonly postVecDir = new Vector3();
  private readonly vecs = {
    p: new Vector3(),
    pw: new Vector3(),
    pl: new Vector3(),
    wUp: new Vector3(),
    wLat: new Vector3(),
    wLon: new Vector3(),
    wLatNorm: new Vector3(),
    wLonNorm: new Vector3(),
    cumPos: new Vector3(),
    cumRot: new Vector3(),
    cPos: new Vector3(),
    cRot: new Vector3(),
  };

  readonly inputs = { accel: 0, steer: 0, brake: 0, handbrake: 0, stickySteer: 0 };
  readonly signal: VehicleSignal = createSignal();
  /** `this.autodriver = new $a(() => this.reset(), this)` (6255); rebuilt by `reconfigure`. */
  autodriver: Autodriver;
  autodrive = false;
  autodriveMode: AutodriveMode = "full";
  driveMode: DriveMode = "AWD";
  driveModeFactor = 0.5;
  /** `o(this, "peakSlipAngle", 0.1)` (6153); `onReady` runs `updatePeakSlipAngle` (6296). */
  peakSlipAngle = 0.1;
  boostFactor = 0;
  collisionStrength = 0;
  collidingGround = 0;
  collidingGroundBounce = 1;
  drive = 0;
  steer = 0;
  effectiveSteer = 0;
  effectiveSteerL = 0;
  effectiveSteerR = 0;
  steerL = 0;
  steerR = 0;
  steerDifferential = 1;
  rearSteerDifferential = 1;
  slip = 0;
  frontSlip = 0;
  spin = 0;
  powerLerp = 0;
  holdHandbrake = false;
  pdT = 0.0167;
  tiltX = 0;
  tiltZ = 0;
  sinTiltX = 0;
  cosTiltX = 1;
  sinTiltZ = 0;
  cosTiltZ = 1;
  didCollide = false;
  didCollidePoint = false;
  didCollidePointIndex: number | null = null;
  fCollision = false;
  collisionSide = 0;
  collisionsDisabled = false;
  collidingWall = false;
  collidingWallSide = 0;
  braking = false;
  brakeLerp = 0;
  brakeForce = 0;
  softBraking = false;
  prevDriveDir = 1;
  isDriven = false;
  allowDrive = true;
  hasManualAccel = false;
  hasManualBrake = false;
  hasForwardDrive = false;
  hasRearDrive = false;
  autoSteer = 0;
  /** `updateStationed` runs until the player first drives. */
  stationed = true;

  /** `Oi.metrics` of the class this controller was built for; the autodriver reads them through the vehicle. */
  metrics: VehicleMetrics;
  /** `Oi.tuning` after the class's `onTuningConfig` merge. */
  tuning: Tuning;
  /** `Oi.layout`; `cockpitLerp` is what the physics reads. */
  layout: VehicleLayout;
  /** `Oi` or `ua`: which of the two physics classes this controller is. */
  variant: PhysicsVariant;
  /** `vc.name` for the audio controller (`Coupe`, `Coach`, `DriftCoupe`; base `classicV3`). */
  name: string;
  /** The road the car drives on; `rebind` points it at a rebuilt world. */
  road: RoadPath;

  private audioManager: AudioManager | null = null;
  private audioContainer: AudioContainer | null = null;
  /** Recovered `this.audioController = new Xa(this)` (6254). */
  audioController: CarAudioController | null = null;

  constructor(
    private surface: GroundSurface,
    road: RoadPath,
    metrics: VehicleMetrics = METRICS,
    tuning: Tuning = TUNING,
    layout: VehicleLayout = LAYOUT,
    variant: PhysicsVariant = "classic",
    audioManager: AudioManager | null = null,
    audioContainer: AudioContainer | null = null,
    name = "classicV3",
  ) {
    this.road = road;
    this.metrics = metrics;
    this.tuning = tuning;
    this.layout = layout;
    this.variant = variant;
    this.name = name;
    this.matrixWorld.compose(this.position, this.quaternion, ONE);
    this.initWheels();
    this.autodriver = new Autodriver(() => this.reset(), this);
    // `this.autodriver.hasSnow = !0` (11891): the drift's autodriver never
    // puts the car back on the road for leaving it.
    if (variant === "drift") this.autodriver.hasSnow = true;
    // `onReady` (6296): the stored peak slip angle is replaced by the tuned one.
    this.updatePeakSlipAngle();
    // `ne.addListener("gripFactor", this.updateGripFactor.bind(this))` ->
    // `H.setGripFactor(e)` -> `controller.setGripFactor(e)` (7721-7723).
    gameplaySettings.addListener("gripFactor", this.setGripFactor);
    this.audioManager = audioManager;
    this.audioContainer = audioContainer;
    if (this.audioManager && this.audioContainer) {
      this.audioController = new CarAudioController(this, this.audioManager, this.audioContainer);
    }
  }

  /** `Oi.onReady` (6299): `this.audioController.init()`. */
  initAudio(): void {
    this.audioController?.init();
  }

  /**
   * The vehicle type changed. The original keeps its node and builds a new
   * controller (`Ec.setVehicle`, 13996-14031), whose constructor starts from
   * the state listed at 6138-6252 and 6209-6211 (`Ke`), then runs `onReady`
   * (6290-6302). This does the same in place, so the object the rest of the
   * application holds on to keeps its identity: the node's vectors live on,
   * every scalar of the controller starts again, the wheels are built for the
   * new metrics and the autodriver is new.
   *
   * The caller finishes `onReady`: `setDriveMode`, `reset`, `setAutodrive`.
   */
  reconfigure(
    metrics: VehicleMetrics,
    tuning: Tuning,
    layout: VehicleLayout,
    variant: PhysicsVariant = this.variant,
    name: string = this.name,
  ): void {
    const previous = this.autodriver;
    const previousVariant = this.variant;
    this.metrics = metrics;
    this.tuning = tuning;
    this.layout = layout;
    this.variant = variant;
    this.name = name;

    this.boostFactor = 0;
    this.collisionStrength = 0;
    this.collidingGround = 0;
    this.collidingGroundBounce = 1;
    this.inputs.accel = 0;
    this.inputs.steer = 0;
    this.inputs.brake = 0;
    this.inputs.handbrake = 0;
    this.inputs.stickySteer = 0;
    this.drive = 0;
    this.steer = 0;
    this.effectiveSteer = 0;
    this.effectiveSteerL = 0;
    this.effectiveSteerR = 0;
    this.steerL = 0;
    this.steerR = 0;
    this.steerDifferential = 1;
    this.rearSteerDifferential = 1;
    this.slip = 0;
    this.frontSlip = 0;
    this.spin = 0;
    this.powerLerp = 0;
    this.holdHandbrake = false;
    this.pdT = 0.0167;
    this.didCollide = false;
    this.didCollidePoint = false;
    this.fCollision = false;
    this.collisionSide = 0;
    this.collisionsDisabled = false;
    this.wheelsInside = {};
    this.collidingWheels = [];
    this.braking = false;
    this.brakeLerp = 0;
    this.brakeForce = 0;
    this.softBraking = false;
    this.prevDriveDir = 1;
    this.driveMode = "AWD";
    this.driveModeFactor = 0.5;
    this.isDriven = false;
    this.autoSteer = 0;
    this.autodrive = false;
    // Not in the original's constructor list but written every frame from the
    // controller's own state: start them from the class's initial values.
    this.collidingWall = false;
    this.collidingWallSide = 0;
    this.allowDrive = true;
    this.hasManualAccel = false;
    this.hasManualBrake = false;
    this.hasForwardDrive = false;
    this.hasRearDrive = false;
    this.hasHandbrake = false;
    this.isAirborne = true;

    this.wheels.length = 0;
    this.initWheels();
    this.autodriver = new Autodriver(() => this.reset(), this);
    // The road and the settings the autodriver was given by the world and the
    // application (`World.attachVehicle`, the `driveLane` listener) are not
    // part of the controller's state.
    this.autodriver.driveLane = previous.driveLane;
    this.autodriver.autodriveSpeedFactor = previous.autodriveSpeedFactor;
    this.autodriver.roadWidth = previous.roadWidth;
    this.autodriver.roadLanes = previous.roadLanes;
    this.autodriver.roadFriction = previous.roadFriction;
    this.autodriver.onLog = previous.onLog;
    // `ua` builds its autodriver with `hasSnow = true` (11891) and `Oi` does
    // not, so a controller that follows a drift one starts again without it.
    this.autodriver.hasSnow = variant === "drift" || (previous.hasSnow && previousVariant !== "drift");
    // The autodriver that is replaced leaves its stores (`destroy`, 5692-5700).
    previous.destroy();
    this.updatePeakSlipAngle();
    // A new class means a new audio controller (`new Xa(this)` in the class
    // constructor): the old one leaves the container and the new one loads
    // its sounds from `initAudio()` once the model has been rebuilt.
    if (this.audioController) {
      this.audioController.destroy();
      this.audioController = null;
    }
    if (this.audioManager && this.audioContainer) {
      this.audioController = new CarAudioController(this, this.audioManager, this.audioContainer);
    }
  }

  /** Recovered `setGripFactor` (7721-7723). */
  readonly setGripFactor = (): void => {
    this.updatePeakSlipAngle();
  };

  /** Recovered `updatePeakSlipAngle` (7724-7728). */
  updatePeakSlipAngle(): void {
    this.peakSlipAngle =
      DRIVING.gripFactor < 0
        ? this.tuning.peakSlipAngle / DRIVING.gripFactor ** 2
        : this.tuning.peakSlipAngle / DRIVING.gripFactor;
  }

  destroy(): void {
    // `Oi.destroy` (6560-6562): the audio controller and the autodriver.
    this.audioController?.destroy();
    this.audioController = null;
    this.autodriver.destroy();
    gameplaySettings.removeListener("gripFactor", this.setGripFactor);
  }

  /**
   * The world was rebuilt in place (the original's `setScene` keeps the
   * vehicle and its controller): the physics reads the new surface and road
   * from here on. The caller re-poses the car on the new road.
   */
  rebind(surface: GroundSurface, road: RoadPath): void {
    this.surface = surface;
    this.road = road;
  }

  // ------------------------------------------------------------------
  // Set-up

  /** Recovered `prepWheel` (6381-6408). */
  private prepWheel(): ClassicWheel {
    const wheel = new ClassicWheel(this.metrics.wheelRadius, this.tuning.shockTravel);
    wheel.resetState();
    return wheel;
  }

  /** Recovered `initWheels` (6303-6380). */
  private initWheels(): void {
    const left = Math.PI;
    const right = 0;
    const a = this.metrics.comHeight / (this.metrics.wheelBase / 2);
    const t = (this.metrics.comHeight / (this.metrics.axleWidth / 2)) * 0.75;
    const wb = this.metrics.wheelBase;
    const half = this.metrics.axleWidth / 2;
    const r = this.metrics.wheelRadius;

    const fl = this.prepWheel();
    fl.i = 0;
    fl.front = true;
    fl.relPos.set(wb, 0, -half);
    fl.comPos.set(wb / 2, 0, -half);
    fl.comFactor.set(a, 0, -t);
    fl.axlePos.set(wb, r, -half);
    fl.euler.y = left;
    fl.baseRotation.y = left;
    this.wheelFL = fl;

    const fr = this.prepWheel();
    fr.i = 1;
    fr.front = true;
    fr.relPos.set(wb, 0, half);
    fr.comPos.set(wb / 2, 0, half);
    fr.comFactor.set(a, 0, t);
    fr.axlePos.set(wb, r, half);
    fr.baseRotation.y = right;
    fr.euler.y = right;
    this.wheelFR = fr;

    const rl = this.prepWheel();
    rl.i = 2;
    rl.relPos.set(0, 0, -half);
    rl.comPos.set(-wb / 2, 0, -half);
    rl.comFactor.set(-a, 0, -t);
    rl.axlePos.set(0, r, -half);
    rl.euler.y = left;
    rl.baseRotation.y = left;
    this.wheelRL = rl;

    const rr = this.prepWheel();
    rr.i = 3;
    rr.relPos.set(0, 0, half);
    rr.comPos.set(-wb / 2, 0, half);
    rr.comFactor.set(-a, 0, t);
    rr.axlePos.set(0, r, half);
    rr.euler.y = right;
    rr.baseRotation.y = right;
    this.wheelRR = rr;

    for (const wheel of [fl, fr, rl, rr]) {
      this.wheels.push(wheel);
      this.updateWheelWorldPos(wheel);
      wheel.pWorldPos.copy(wheel.worldPos);
    }
  }

  /** Recovered `setDriveMode` (7729-7750); the per-wheel factors are `ua`'s (13388-13415). */
  setDriveMode(mode: DriveMode): void {
    const drift = this.variant === "drift";
    this.driveModeFactor = 0.5;
    for (const wheel of this.wheels) {
      wheel.hasDrive = true;
      if (drift) wheel.driveModeFactor = 0.5;
    }
    this.driveMode = mode;
    if (mode === "FWD") {
      this.driveModeFactor = 1;
      this.wheelRL.hasDrive = false;
      this.wheelRR.hasDrive = false;
      // `ua` (13402-13407) zeroes the rear pair only: the front pair keeps the
      // 0.5 every wheel was given above.
      if (drift) {
        this.wheelRL.driveModeFactor = 0;
        this.wheelRR.driveModeFactor = 0;
      }
    } else if (mode === "RWD") {
      this.driveModeFactor = 1;
      this.wheelFL.hasDrive = false;
      this.wheelFR.hasDrive = false;
      // `ua` (13409-13414): the rear pair keeps its 0.5.
      if (drift) {
        this.wheelFL.driveModeFactor = 0;
        this.wheelFR.driveModeFactor = 0;
      }
    }
  }

  /** Recovered `setAutodrive` (7752-7758). */
  setAutodrive(on: boolean): void {
    this.autodrive = on;
    if (on) {
      this.autodriver.initialise();
      this.holdHandbrake = false;
      this.hasHandbrake = false;
    }
  }

  // ------------------------------------------------------------------
  // Pose

  /** Recovered `setPose(x, y, z, heading)` (6454-6528). */
  setPose(x: number, y: number, z: number, heading: number): void {
    if (heading < -Math.PI) heading += TAU;
    else if (heading > Math.PI) heading -= TAU;
    this.orientation.x = 0;
    this.orientation.y = -heading;
    this.orientation.z = 0;
    const node = this.road.vehicleNode;
    const s = this.surface.roadsideHeight(x, z, node);
    vecA.set(x + Math.cos(heading) * this.metrics.wheelBase, s, z + Math.sin(heading) * this.metrics.wheelBase);
    let r = this.surface.roadsideHeight(vecA.x, vecA.z, node);
    if (!r) r = s;
    this.orientation.z = Math.tan((r - s) / this.metrics.wheelBase);
    this.tiltZ = this.orientation.z;
    this.pitch = this.tiltZ;
    this.sinTiltZ = Math.sin(this.tiltZ);
    this.cosTiltZ = Math.cos(this.tiltZ);
    this.tiltX = this.orientation.x;
    this.roll = this.tiltX;
    this.sinTiltX = Math.sin(this.tiltX);
    this.cosTiltX = Math.cos(this.tiltX);
    this.up.set(0, 1, 0).applyEuler(this.orientation);
    this.down.copy(this.up).negate();
    this.forward.set(1, 0, 0).applyEuler(this.orientation);
    this.forwardDir.copy(this.forward);
    vecA.set(x, s, z);
    for (const c of this.wheels) {
      c.resetState();
      c.contactPoint.copy(c.relPos).add(vecA);
      c.groundPoint.copy(c.contactPoint);
      c.groundHeight = c.groundPoint.y;
      c.pGroundHeight = c.groundHeight;
      c.latGroundAngle = 0;
      c.lonGroundAngle = this.tiltZ;
      c.cosLonGroundAngle = Math.cos(this.tiltZ);
    }
    this.position.set(x, s, z);
    this.pPosition.copy(this.position);
    this.heading = this.orientation.y;
    this.motionHeading = this.heading;
    this.quaternion.setFromEuler(this.orientation);
    this.matrixWorld.compose(this.position, this.quaternion, ONE);
    this.com.copy(this.forwardDir).multiplyScalar(this.metrics.wheelBase / 2).add(this.position);
    vecA.copy(this.up).multiplyScalar(this.metrics.comHeight);
    this.com.add(vecA);
    for (const c of this.wheels) {
      this.updateWheelWorldPos(c);
      c.pWorldPos.copy(c.worldPos);
    }
    this.chassisPComPos.copy(this.com);
    this.chassisPRot.copy(this.orientation);
  }

  /**
   * Recovered `reset()` (6529-6559): the car goes back to `vehicleNode`, in the
   * drive lane, facing along `vehicleNode.next.a`, at rest.
   */
  reset(): void {
    this.pose(this.road.vehicleNode, this.driveLaneOffset);
  }

  /** `reset()` on an explicit node (the share code's start node at load). */
  pose(node: RoadNode, lateral: number, heading?: number): void {
    const a = heading ?? node.next?.a ?? node.a;
    this.setPose(node.p.x + node.n.x * lateral, node.p.y, node.p.z + node.n.z * lateral, a);
    this.chassisAccel.set(0, 0, 0);
    this.chassisVel.set(0, 0, 0);
    this.chassisRotVel.set(0, 0, 0);
    this.steerOrientation.copy(this.orientation);
    this.didCollide = false;
    this.didCollidePoint = false;
    this.fCollision = false;
    this.collisionSide = 0;
    this.collisionsDisabled = false;
    this.inputs.accel = 0;
    this.inputs.steer = 0;
    this.inputs.brake = 0;
    this.inputs.handbrake = 0;
    this.inputs.stickySteer = 0;
    this.stationed = true;
    this.hasBoost = false;
    this.autodriver.reset();
    // Recovered `Oi.reset()` (6553): `this.audioController.reset()` before `n.onReset()`.
    this.audioController?.reset();
    this.onReset?.();
  }

  // ------------------------------------------------------------------
  // Frame update

  /** The original swaps `this.update` between `updateStationed` and `updateLive`. */
  update(dt: number): void {
    if (this.stationed) this.updateStationed(dt);
    else this.updateLive(dt);
  }

  /** Recovered `updateStationed` (6563-6583). */
  private updateStationed(e: number): void {
    this.signal.handbrake = 1;
    this.hasHandbrake = true;
    this.handleInput(e);
    // The car also leaves the stationed state on the autodrive key and when
    // cruise control is holding a target (`I.signal.Autodrive`,
    // `n.hasCruiseTarget`); not while the cinecam is flying.
    if (
      (!this.signal.isCinecam && this.signal.backward + this.signal.forward > 0) ||
      this.autodrive ||
      this.signal.autodrive ||
      this.hasCruiseTarget
    ) {
      this.hasHandbrake = false;
      this.holdHandbrake = !this.hasCruiseTarget && !this.autodrive;
      this.stationed = false;
      return;
    }
    this.updatePhysics(e);
    this.updateAudio(e);
    this.pdT = e;
  }

  /** Recovered `updateLive` (6584-6593): 10 ms steps plus the remainder; `ua` steps 40 ms (12225-12233). */
  private updateLive(e: number): void {
    this.handleInput(e);
    const drift = this.variant === "drift";
    const step = drift ? 0.04 : 0.01;
    let s = e;
    while (s > (drift ? 0.042 : 0.012)) {
      this.updatePhysics(step);
      this.pdT = step;
      s -= step;
    }
    this.updatePhysics(s);
    this.updateAudio(e);
    this.pdT = s;
  }

  /** Recovered `Oi.updateAudio(e)` (7284-7288): the controller, then the collision decay. */
  private updateAudio(e: number): void {
    this.audioController?.update(e);
    this.collisionStrength *= 0.9;
    this.didCollide = false;
  }

  private updatePhysics(e: number): void {
    this.updateNew(e);
    this.updateChassisState(e);
    this.updateWheelsPost(e);
  }

  /** Recovered `updateVehicleState` (`nodes/3.da2ad8c8.js:1113-1128`). */
  updateVehicleState(e: number): void {
    const dS = Math.sqrt((this.pPosition.x - this.position.x) ** 2 + (this.pPosition.z - this.position.z) ** 2);
    this.speed = dS / e;
    this.speedLerp = this.speed / this.tuning.topSpeed;
    this.velocity.subVectors(this.position, this.pPosition).multiplyScalar(1 / e);
    this.accel.subVectors(this.velocity, this.pVelocity).multiplyScalar(1 / e);
    this.motionDir.copy(this.velocity).normalize();
    this.motionHeading = Math.atan2(this.motionDir.z, this.motionDir.x);
    this.pitch = this.orientation.z;
    this.roll = this.orientation.x;
    this.pPosition.copy(this.position);
    this.pVelocity.copy(this.velocity);
  }

  /** Recovered `updateNew` (6599-6894); the `ua` differences are marked. */
  private updateNew(e: number): void {
    const drift = this.variant === "drift";
    this.steerOrientation.copy(this.orientation);
    this.steerOrientation.y += this.effectiveSteer;
    const frontSlip = (this.wheelFL.slip + this.wheelFR.slip) / 2;
    const rearSlip = (this.wheelRL.slip + this.wheelRR.slip) / 2;
    let stabilityFactor = 1;
    if (frontSlip > 0 && rearSlip > frontSlip) {
      const frontRearSlipRatio = Math.min(rearSlip, Math.min(2, rearSlip / frontSlip) - 1);
      stabilityFactor = 1 + frontRearSlipRatio * this.tuning.rearStability;
    }
    // `ua` (12240-12260) has no brake term here.
    if (!drift) stabilityFactor *= 1 - this.inputs.brake * 0.25;

    for (const t of this.wheels) {
      t.velocity.subVectors(t.worldPos, t.pWorldPos).divideScalar(this.pdT);
      t.velocityDir.copy(t.velocity).normalize();
      const r = t.velocity.length();
      if (r > t.speed && (r - t.speed) / e > 25) {
        t.velocity.copy(t.velocityDir).multiplyScalar(25 * e + t.speed);
      }
      t.pWorldPos.copy(t.worldPos);
      t.speed = t.velocity.length();
      t.dS = t.speed * e * Math.abs(t.lonDirDot);
      t.accel.set(0, 0, 0);
      t.downforce =
        t.shockForce <= 1
          ? t.shockForce * 0.9
          : 0.9 + 0.1 * Math.sqrt((t.shockForce - 1) / (this.tuning.shockForce - 1));
      t.groundTraction = (Math.max(0, t.groundNorm.dot(UP) - 0.5) * 2) ** 2;
      t.groundTraction *= t.groundNorm.dot(this.up) ** 2;
      t.groundImpact = -t.groundNorm.dot(this.motionDir) * t.downforce;
      if (t.groundImpact < 0 || t.velocityDir.y < 0) t.groundImpact = 0;
      t.groundImpactFactor = 1 + t.groundImpact;
      t.traction = t.downforce * Math.min(1, t.groundState.f * this.tuning.tyreFriction * t.groundTraction);
      if (t.front) {
        t.steerOrientation.copy(this.orientation);
        if (t.i == 0) t.steerOrientation.y += this.effectiveSteerL;
        else t.steerOrientation.y += this.effectiveSteerR;
        vecA.set(1, 0, 0).applyEuler(t.steerOrientation);
        t.lonDirDot = t.velocityDir.dot(vecA);
        t.direction = t.lonDirDot < 0 ? -1 : 1;
        vecA.set(0, 0, 1).applyEuler(t.steerOrientation);
        t.latDirDot = t.velocityDir.dot(vecA);
      } else {
        vecA.set(1, 0, 0).applyEuler(this.orientation);
        t.lonDirDot = t.velocityDir.dot(vecA);
        t.direction = t.lonDirDot < 0 ? -1 : 1;
        vecA.set(0, 0, 1).applyEuler(this.orientation);
        t.latDirDot = t.velocityDir.dot(vecA);
      }
      t.locked = !t.front && this.hasHandbrake;
      if (t.locked) {
        let maxLon =
          this.metrics.wheelMass * t.downforce * t.groundState.f * this.tuning.tyreFriction * t.cosLonGroundAngle;
        let lon = (t.lonDirDot * t.speed) / e;
        const lonAbs = Math.abs(lon);
        t.lonSlip = 0;
        if (lonAbs > maxLon) {
          maxLon =
            this.metrics.wheelMass *
            t.downforce *
            (t.groundState.f * this.tuning.tyreFriction) *
            this.tuning.kineticFrictionFactor *
            t.cosLonGroundAngle *
            // `ua`: 0.75 (12318).
            (drift ? 0.75 : 0.7);
          if (lon < 0) lon = Math.max(lon, -maxLon);
          else lon = Math.min(lon, maxLon);
          t.lonSlip = Math.abs(t.lonDirDot);
        }
        t.static = t.speed < 0.2;
        t.accel.x -= lon;
      } else if (this.hasHandbrake && t.speed < 0.1) {
        t.static = true;
      } else {
        t.static = false;
        t.accel.x -= Math.min(this.tuning.rollResistance, t.speed / e) * t.shockForce * t.lonDirDot;
      }
      let lat = (t.latDirDot * t.speed) / e;
      t.pLat = lat;
      t.slipAngle = Math.acos(t.lonDirDot);
      t.slipAngleFactor = 0;
      // `ua` scales the peak slip angle by the ground friction (12338-12339).
      const slipAngleLerp = Math.max(0, t.slipAngle / (drift ? this.peakSlipAngle / t.groundState.f : this.peakSlipAngle));
      if (slipAngleLerp <= 1) t.slipAngleFactor = -((slipAngleLerp - 1) ** 2) + 1;
      else if (slipAngleLerp > 10) t.slipAngleFactor = 0.75;
      else t.slipAngleFactor = 1 + (1 - slipAngleLerp) * 0.025;
      let wl = 1;
      if (t.groundImpact <= 0) wl = t.cosLatGroundAngle ** 3;
      else wl = t.groundImpactFactor;
      if (DRIVING.gripFactor < 1) wl *= 0.8 + DRIVING.gripFactor * 0.2;
      else wl *= DRIVING.gripFactor;
      let maxLat =
        this.metrics.wheelMass * t.downforce * t.groundState.f * this.tuning.tyreFriction * t.slipAngleFactor * wl;
      if (!t.front) maxLat *= stabilityFactor;
      const latAbs = Math.abs(lat);
      t.kineticBlend = 0;
      if (latAbs > maxLat) {
        t.kineticBlend = 1;
        const kineticForceLimit = t.groundState.f * 50;
        if (latAbs < kineticForceLimit) t.kineticBlend = smoothLerp(latAbs / kineticForceLimit);
        const frictionFactor = 1 - t.kineticBlend + t.kineticBlend * this.tuning.kineticFrictionFactor;
        maxLat =
          this.metrics.wheelMass *
          t.downforce *
          (t.groundState.f * this.tuning.tyreFriction) *
          frictionFactor *
          t.slipAngleFactor *
          wl;
        if (!t.front) maxLat *= stabilityFactor;
        if (t.drive > 0) {
          if (this.driveMode == "RWD") maxLat *= 1 - t.drive * 0.08 * t.kineticBlend;
          else maxLat *= 1 - t.drive * 0.04 * t.kineticBlend;
        }
        if (t.locked) maxLat *= 0.7;
        // `ua` normalises the slip against half the range (12387, 12390).
        const slipRange = maxLat * (drift ? 50 : 100);
        if (lat < -maxLat) {
          t.slip = Math.min(1, -(lat - maxLat) / slipRange);
          lat = Math.max(lat, -maxLat);
        } else if (lat > maxLat) {
          t.slip = Math.min(1, (lat - maxLat) / slipRange);
          lat = maxLat;
        }
      } else {
        t.slip = 0;
      }
      t.maxLat = maxLat;
      t.latForce = lat;
      t.accel.z -= t.latForce;
      if (this.braking && !t.locked) t.accel.x = -t.lonDirDot * this.brakeForce * t.traction;
      t.drive = 0;
      if (t.hasDrive && !t.locked) {
        // `ua` takes the share of the drive from the wheel (12402-12403).
        const driveModeFactor = drift ? t.driveModeFactor : this.driveModeFactor;
        let drive = this.drive * driveModeFactor * t.traction;
        t.drive = (this.drive / this.tuning.accel) * driveModeFactor;
        if (t.i == 0) {
          drive *= this.steerDifferential;
          t.drive *= this.steerDifferential;
        } else if (t.i == 1) {
          drive /= this.steerDifferential;
          t.drive /= this.steerDifferential;
        } else if (t.i == 2) {
          drive *= this.rearSteerDifferential;
          t.drive *= this.rearSteerDifferential;
        } else {
          drive /= this.rearSteerDifferential;
          t.drive /= this.rearSteerDifferential;
        }
        t.accel.x += drive;
      }
      t.accel.y -= t.shockForce * GRAVITY;
      t.shockVel = (t.shockCompression - t.pShockCompresion) / e;
      t.pShockCompresion = t.shockCompression;
      t.accel.y += this.tuning.damping * t.shockVel;
      t.accel.y +=
        t.downforce * (this.sinTiltZ * -t.comFactor.x * GRAVITY + this.sinTiltX * t.comFactor.z * GRAVITY);
      t.accel.y += t.downforce * (this.chassisAccel.x * t.comFactor.x + this.chassisAccel.z * t.comFactor.z);
      if (DRIVING.gripFactor > 1) t.accel.y -= this.speed ** 2 * this.tuning.aeroFactor * this.cosTiltZ;
      else t.accel.y -= this.speed ** 2 * this.tuning.aeroFactor * this.cosTiltZ * DRIVING.gripFactor;
      if (t.front) t.accel.applyEuler(t.steerOrientation);
      else t.accel.applyEuler(this.orientation);
      t.accel.y += GRAVITY;
      // `ua` (12439-12447): a collision ploughs the snow, and the snow in
      // which the wheel stands multiplies the drag.
      if (drift && this.collisionStrength > 0.01) {
        t.snowDrag += 2e3 * this.collisionStrength ** 2 * (Math.min(28, this.speed) / 28) ** 2;
      }
      vecA
        .copy(t.velocityDir)
        .negate()
        .multiplyScalar(this.tuning.drag * t.speed * t.speed * (drift ? t.snowDrag : 1));
      if (t.contactPoint.y < GROUND.seaLevel) {
        const s = GROUND.seaLevel - this.metrics.wheelRadius;
        if (t.contactPoint.y < s) vecA.multiplyScalar(100);
        else vecA.multiplyScalar((1 - (t.contactPoint.y - s) / this.metrics.wheelRadius) * 100);
      }
      t.accel.add(vecA);
      t.wheelImpact = -t.groundNorm.dot(t.velocityDir) * t.downforce;
      if (t.wheelImpact < 0 || t.velocityDir.y < 0) t.wheelImpact = 0;
      if (t.wheelImpact > 0.01) {
        vecA
          .normalize()
          .multiplyScalar(
            t.wheelImpact * (t.speed / e) * 0.05 * Math.max(Math.abs(t.lonDirDot / 4), Math.abs(t.latDirDot)),
          );
        t.accel.add(vecA);
        vecA.copy(t.groundNorm);
        vecA.y *= 0;
        vecA.multiplyScalar((t.speed / e) * t.wheelImpact * 0.003);
        vecA.divideScalar(e);
        t.accel.add(vecA);
      }
      t.accel.multiplyScalar(e);
      t.velocity.add(t.accel);
      if (drift) t.accelDir.copy(t.accel).normalize();
      if (t.static) {
        t.velocity.x = 0;
        t.velocity.z = 0;
      }
      t.worldPos.copy(t.velocity).multiplyScalar(e).add(t.pWorldPos);
    }

    this.resolveChassisTransformNew(e);
    this.applyChassisUpdate();
    const s = (this.wheelFR.slip + this.wheelFL.slip) / 2;
    const a = (this.wheelRR.slip + this.wheelRL.slip) / 2;
    this.slip = a;
    this.frontSlip = s;
    this.spin = Math.abs(a - s);
    this.collisionsDisabled = this.collisionsDisabled && this.collidingWall;
    this.collidingWall = false;
    this.isAirborne = true;
    this.wheelsInside = {};
    this.onRoad = false;
    this.fCollision = false;
    this.didCollidePoint = false;
    this.collidingGround = 0;
    this.collidingGroundBounce = 0;
    this.collidingWheels = [];
    // `ua` (12497): the node's road side is the first wheel's, 0 as soon as
    // the wheels disagree (12502).
    if (drift) this.roadSide = this.wheels[0]?.roadSide ?? 0;
    for (const t of this.wheels) {
      this.updateWheelWorldPos(t);
      this.updateWheelContact(t);
      this.onRoad = this.onRoad || t.onRoad;
      if (drift && this.roadSide !== t.roadSide) this.roadSide = 0;
    }
    if (this.fCollision) {
      if (this.resolveCollisions(e)) {
        this.chassisVel.copy(this.com).sub(this.chassisPComPos).divideScalar(e);
        this.chassisVel.multiplyScalar(0.98);
        vecA.set(
          this.orientation.x - this.chassisPRot.x,
          this.orientation.y - this.chassisPRot.y,
          this.orientation.z - this.chassisPRot.z,
        );
        if (vecA.y > Math.PI) vecA.y -= TAU;
        else if (vecA.y < -Math.PI) vecA.y += TAU;
        vecA.divideScalar(e);
        if (Math.abs(vecA.x) > this.tuning.maxRotAccel) vecA.x = Math.sign(vecA.x) * this.tuning.maxRotAccel;
        if (Math.abs(vecA.z) > this.tuning.maxRotAccel) vecA.z = Math.sign(vecA.z) * this.tuning.maxRotAccel;
        if (Math.abs(vecA.y) > this.tuning.maxRotAccel) vecA.y = Math.sign(vecA.y) * this.tuning.maxRotAccel;
        this.chassisRotVel.lerp(vecA, 1 - this.tuning.weightFactor);
      }
    } else if (this.collidingGround > 0) {
      vecA.copy(this.com).sub(this.chassisPComPos).divideScalar(e);
      vecB.copy(vecA).normalize();
      vecC.copy(this.chassisVel).normalize();
      const t = vecB.dot(vecC);
      const r = this.collidingGroundBounce / this.collidingGround;
      vecA.multiplyScalar(this.chassisVel.length() / vecA.length());
      this.chassisVel.lerp(vecA, (this.collidingGround / 4) * r);
      this.chassisVel.multiplyScalar(Math.max(0, t));
      vecA.set(
        this.orientation.x - this.chassisPRot.x,
        this.orientation.y - this.chassisPRot.y,
        this.orientation.z - this.chassisPRot.z,
      );
      if (vecA.y > Math.PI) vecA.y -= TAU;
      else if (vecA.y < -Math.PI) vecA.y += TAU;
      vecA.divideScalar(this.pdT);
      if (Math.abs(vecA.x) > this.tuning.maxRotAccel) vecA.x = Math.sign(vecA.x) * this.tuning.maxRotAccel;
      if (Math.abs(vecA.z) > this.tuning.maxRotAccel) vecA.z = Math.sign(vecA.z) * this.tuning.maxRotAccel;
      if (Math.abs(vecA.y) > this.tuning.maxRotAccel) vecA.y = Math.sign(vecA.y) * this.tuning.maxRotAccel;
      this.chassisRotVel.lerp(vecA, (1 - this.tuning.weightFactor) * (this.collidingGround / 4) * r);
    }
    if (Number.isNaN(this.position.x) || Number.isNaN(this.orientation.z)) this.reset();
  }

  /** Recovered `resolveChassisTransformNew` (6895-7080). */
  private resolveChassisTransformNew(e: number): void {
    const { p, pw, pl, wUp, wLat, wLon, wLatNorm, wLonNorm, cumPos: B, cumRot: O, cPos: j, cRot: G } = this.vecs;
    let P = 0;
    let W = 0;
    let N = 0;
    B.set(0, 0, 0);
    O.set(0, 0, 0);
    j.set(0, 0, 0);
    G.set(0, 0, 0);
    let Be: number | null = null;
    for (let Ue = 0; Ue < 4; Ue++) {
      const s = this.wheels[Ue];
      if (!s) continue;
      p.copy(s.worldPos);
      if (Ue == 0) {
        pw.copy(this.wheelFR.worldPos);
        pl.copy(this.wheelRL.worldPos);
        wLat.subVectors(pw, p);
        wLon.subVectors(p, pl);
      } else if (Ue == 1) {
        pw.copy(this.wheelFL.worldPos);
        pl.copy(this.wheelRR.worldPos);
        wLat.subVectors(p, pw);
        wLon.subVectors(p, pl);
      } else if (Ue == 2) {
        pw.copy(this.wheelRR.worldPos);
        pl.copy(this.wheelFL.worldPos);
        wLat.subVectors(pw, p);
        wLon.subVectors(pl, p);
      } else {
        pw.copy(this.wheelRL.worldPos);
        pl.copy(this.wheelFR.worldPos);
        wLat.subVectors(p, pw);
        wLon.subVectors(pl, p);
      }
      wUp.crossVectors(wLat, wLon).normalize();
      wLatNorm.copy(wLat).normalize();
      wLonNorm.copy(wLon).normalize();
      const S = wLatNorm.dot(wLonNorm);
      const D = Math.acos(S) - Math.PI / 2;
      const C = wLat.length();
      const k = wLon.length();
      const T = C / (k + C);
      wLon.applyAxisAngle(wUp, -D * T);
      wLat.applyAxisAngle(wUp, D * (1 - T));
      wLon.normalize();
      wLat.normalize();
      G.y = -Math.atan2(wLon.z, wLon.x);
      if (s.i == 0) Be = G.y;
      else if (Be !== null && G.y - Be < -Math.PI) G.y += TAU;
      else if (Be !== null && G.y - Be > Math.PI) G.y -= TAU;
      G.z = Math.asin(wLon.y);
      G.x = -Math.asin(wLat.y / Math.cos(G.z));
      wLon.multiplyScalar(-s.relPos.x);
      wLat.multiplyScalar(-s.relPos.z);
      j.copy(p).add(wLon).add(wLat);
      W = this.tuning.wheelMassFactor + s.downforce;
      N += s.shockFactor;
      j.multiplyScalar(W);
      G.multiplyScalar(W);
      B.add(j);
      O.add(G);
      P += W;
    }
    B.divideScalar(P);
    O.divideScalar(P);
    O.x = Math.min(Math.max(-1.4, O.x), 1.4);
    O.z = Math.min(Math.max(-1.4, O.z), 1.4);
    if (O.y > Math.PI) O.y -= TAU;
    else if (O.y < -Math.PI) O.y += TAU;

    vecA.copy(this.com).sub(this.chassisPComPos).divideScalar(this.pdT);
    vecB.copy(vecA).sub(this.chassisVel).divideScalar(e);
    if (N > 0 && vecB.length() > this.tuning.maxLinearAccel) {
      vecB.normalize().multiplyScalar(this.tuning.maxLinearAccel);
    }
    vecB.multiplyScalar(e);
    this.chassisVel.add(vecB);
    vecA.set(
      this.orientation.x - this.chassisPRot.x,
      this.orientation.y - this.chassisPRot.y,
      this.orientation.z - this.chassisPRot.z,
    );
    if (vecA.y > Math.PI) vecA.y -= TAU;
    else if (vecA.y < -Math.PI) vecA.y += TAU;
    vecA.divideScalar(this.pdT);
    if (N > 0) {
      if (Math.abs(vecA.x) > this.tuning.maxRotAccel) vecA.x = Math.sign(vecA.x) * this.tuning.maxRotAccel;
      if (Math.abs(vecA.z) > this.tuning.maxRotAccel) vecA.z = Math.sign(vecA.z) * this.tuning.maxRotAccel;
      if (Math.abs(vecA.y) > this.tuning.maxRotAccel) vecA.y = Math.sign(vecA.y) * this.tuning.maxRotAccel;
    }
    vecB.copy(vecA).sub(this.chassisRotVel);
    this.chassisRotVel.add(vecB);
    if (this.chassisRotVel.y < -Math.PI) this.chassisRotVel.y += TAU;
    else if (this.chassisRotVel.y > Math.PI) this.chassisRotVel.y -= TAU;
    this.chassisPComPos.copy(this.com);
    this.chassisPRot.copy(this.orientation);

    const ue = (N / 4) * this.tuning.shockForce;
    const Vt = 1 - Math.min(1, ue);
    let decay = 0.25 * e;
    if (this.chassisRotVel.x > decay) this.chassisRotVel.x -= decay;
    else if (this.chassisRotVel.x < -decay) this.chassisRotVel.x += decay;
    if (this.chassisRotVel.z > decay) this.chassisRotVel.z -= decay;
    else if (this.chassisRotVel.z < -decay) this.chassisRotVel.z += decay;
    decay = 0.2 * e;
    if (this.chassisRotVel.y > decay) this.chassisRotVel.y -= decay;
    else if (this.chassisRotVel.y < -decay) this.chassisRotVel.y += decay;

    this.chassisCandidateRot.copy(this.orientation);
    this.chassisCandidateRot.x += this.chassisRotVel.x * e;
    this.chassisCandidateRot.y += this.chassisRotVel.y * e;
    this.chassisCandidateRot.z += this.chassisRotVel.z * e;
    const wi = this.chassisCandidateRot.y - O.y;
    if (wi < -Math.PI) this.chassisCandidateRot.y += TAU;
    else if (wi > Math.PI) this.chassisCandidateRot.y -= TAU;
    this.chassisCandidateComPos.copy(this.chassisVel).multiplyScalar(e).add(this.com);
    vecA.set(-this.metrics.wheelBase / 2, -this.metrics.comHeight, 0).applyEuler(this.chassisCandidateRot);
    this.chassisCandidatePos.copy(this.chassisCandidateComPos).add(vecA);
    this.chassisCandidatePos.y += GRAVITY * e * e * Vt;

    let ne: number = this.tuning.weightFactor;
    if (ue > 1) {
      ne *= Math.max(1 - this.tuning.weightFactor, 2 - ue);
    } else if (ue == 0) {
      ne = 1;
    } else {
      ne = this.tuning.weightFactor + (1 - ue) * (1 - this.tuning.weightFactor);
    }
    this.orientation.x = O.x * (1 - ne) + ne * this.chassisCandidateRot.x;
    this.orientation.y = O.y * (1 - ne) + ne * this.chassisCandidateRot.y;
    this.orientation.z = O.z * (1 - ne) + ne * this.chassisCandidateRot.z;
    this.orientation.x = Math.min(Math.max(-1.2, this.orientation.x), 1.2);
    this.orientation.z = Math.min(Math.max(-1.2, this.orientation.z), 1.2);
    B.lerp(this.chassisCandidatePos, ne);
    this.tiltZ = this.orientation.z;
    this.cosTiltZ = Math.cos(this.tiltZ);
    this.sinTiltZ = Math.sin(this.tiltZ);
    this.pitch = this.tiltZ;
    this.tiltX = this.orientation.x;
    this.cosTiltX = Math.cos(this.tiltX);
    this.sinTiltX = Math.sin(this.tiltX);
    this.roll = this.tiltX;
    this.heading = this.orientation.y;
    this.position.copy(B);
    this.direction = Math.min(this.wheelRL.direction, this.wheelRR.direction);
    this.forwardDir.set(1, 0, 0).applyEuler(this.orientation);
    this.right.set(0, 0, 1).applyEuler(this.orientation);
    this.up.set(0, 1, 0).applyEuler(this.orientation);
    this.forwardPosition.copy(this.forwardDir).multiplyScalar(this.metrics.wheelBase).add(this.position);
    this.midPosition.set(
      (this.position.x + this.forwardPosition.x) / 2,
      (this.position.y + this.forwardPosition.y) / 2,
      (this.position.z + this.forwardPosition.z) / 2,
    );
    this.cockPosition.copy(this.midPosition).lerp(this.forwardPosition, this.layout.cockpitLerp);
  }

  /** Recovered `applyChassisUpdate` (7528-7548). */
  private applyChassisUpdate(): void {
    this.quaternion.setFromEuler(this.orientation);
    this.matrixWorld.compose(this.position, this.quaternion, ONE);
    this.up.set(0, 1, 0).applyEuler(this.orientation);
    this.forward.set(1, 0, 0).applyEuler(this.orientation);
    this.right.set(0, 0, 1).applyEuler(this.orientation);
    this.forwardDir.copy(this.forward);
    this.com.copy(this.forwardDir).multiplyScalar(this.metrics.wheelBase / 2).add(this.position);
    vecA.copy(this.up).multiplyScalar(this.metrics.comHeight);
    this.com.add(vecA);
  }

  /** Recovered `updateWheelWorldPos` (7289-7294). */
  updateWheelWorldPos(e: ClassicWheel): void {
    e.localY = e.axlePos.y + e.shockCompression;
    e.worldPos.copy(e.relPos).applyMatrix4(this.matrixWorld);
    e.height = e.worldPos.y;
  }

  /** Recovered `updateWheelContact` (7295-7419); the `ua` differences are marked. */
  updateWheelContact(e: ClassicWheel): void {
    // `up * (shockCompression + wheelRadius) + contactDown`, with
    // `contactDown = -up * wheelRadius`.
    e.contactPoint.copy(this.up).multiplyScalar(e.shockCompression).add(e.worldPos);
    const node = this.road.vehicleNode;
    this.surface.getGroundState(e.contactPoint.x, e.contactPoint.z, node, e.groundState, true);
    const ground = e.groundState;
    const drift = this.variant === "drift";
    e.pGroundHeight = e.groundHeight;
    e.groundHeight = ground.h;
    e.groundPoint.copy(e.contactPoint);
    e.groundPoint.y = ground.h;
    e.onRoad = ground.r;
    if (drift) {
      // `ua` (12957-12968): the snow the wheel stands in and the drag it adds.
      const snow = ground as SnowGroundState;
      e.snowFactor = snow.sf ?? 1;
      e.snowDrag = (1 - e.snowFactor) ** 2 * 220;
      e.snowDepth = snow.sd ?? 0;
      if (snow.sd !== undefined && snow.sd < 1) e.snowDrag *= snow.sd ** 2;
      e.snowDrag += 1;
      e.roadSide = snow.rs ?? 0;
    }
    if (drift) this.groundAnglesDrift(e, node);
    else this.groundAnglesClassic(e, node);
    e.groundOrientation.x = e.latGroundAngle;
    e.groundOrientation.y = this.orientation.y;
    e.groundOrientation.z = e.lonGroundAngle;
    e.groundNorm.set(0, 1, 0).applyEuler(e.groundOrientation);
    const deltaCompression = e.groundPoint.y - e.contactPoint.y;
    e.shockCompression += deltaCompression;
    e.shockExcess = 0;
    e.collisionFactor = 0;
    if (e.shockCompression < 0) {
      e.shockCompression = 0;
    } else if (e.shockCompression > e.travel) {
      e.shockExcess = e.shockCompression - e.travel;
      e.shockCompression = e.travel;
      this.collidingGround++;
      this.collidingGroundBounce += e.groundState.b;
      vecA.copy(e.groundNorm).multiplyScalar(e.shockExcess * e.groundNorm.dot(this.up));
      if (e.shockExcess < e.travel) vecA.multiplyScalar(e.groundState.b);
      e.worldPos.add(vecA);
    }
    // `ua` (13031): the snow the wheel stands in counts towards the height.
    if (e.contactPoint.y + (drift ? e.snowDepth : 0) > e.groundHeight + 1) this.collisionsDisabled = true;
    this.isAirborne = this.isAirborne && e.contactPoint.y > e.groundHeight + 0.1;
    e.shockFactor = e.shockCompression / e.travel;
    e.shockForce = e.shockFactor * this.tuning.shockForce;

    if (ground.w) {
      e.wd = ground.wd;
      e.wn = ground.wn;
      e.ws = ground.ws;
      e.wasInsideWall = e.insideWall;
      e.insideWall = e.wd < 0;
      if (this.collisionsDisabled) e.wasInsideWall = e.insideWall;
      if (e.wi == null || e.wi !== ground.wi || e.collidingWallEnd) {
        e.wi = ground.wi;
        e.mayCollide = true;
        if (this.wheelsInside[ground.wi] == null) this.wheelsInside[ground.wi] = e.insideWall;
        if (
          this.wheelsInside[e.wi] !== e.insideWall ||
          (e.wd > -this.metrics.collisionMargin && e.wd < this.metrics.collisionMargin)
        ) {
          this.collideWallEnd(e);
        } else {
          e.collidingWallEnd = false;
        }
      } else {
        if (this.wheelsInside[ground.wi] == null) this.wheelsInside[ground.wi] = e.insideWall;
        e.collidingWallEnd = false;
        if (this.wheelsInside[e.wi] !== e.insideWall) {
          this.collidingWall = true;
          this.collideWallEnd(e);
        }
        if (!e.collidingWallEnd) {
          e.insideWall = e.wasInsideWall === false ? e.wd - this.metrics.collisionMargin < 0 : e.wd + this.metrics.collisionMargin < 0;
          if (e.insideWall !== e.wasInsideWall) {
            if (!this.collisionsDisabled) e.insideWall = e.wasInsideWall;
            if (e.insideWall) {
              e.wcd = e.wd + this.metrics.collisionMargin;
              if (e.wcd > 0) {
                this.collidingWall = true;
                this.collidingWallSide = e.ws;
                this.collideWallEdge(e);
              }
            } else {
              e.wcd = e.wd - this.metrics.collisionMargin;
              if (e.wcd < 0) {
                this.collidingWall = true;
                this.collidingWallSide = -e.ws;
                this.collideWallEdge(e);
              }
            }
          }
        }
        e.collidingWallEnd = false;
        e.insideWall = e.wasInsideWall;
      }
      e.wi = ground.wi;
    } else {
      e.wi = null;
      e.insideWall = null;
      e.collidingWallEnd = false;
    }
  }

  /** The ground angles from the roadside height, as `Oi` computes them (7312-7350). */
  private groundAnglesClassic(e: ClassicWheel, node: RoadNode): void {
    vecA.copy(this.right);
    vecA.y = 0;
    vecA.normalize();
    let sideFactor = 1;
    if (e.i % 2 == 0) {
      vecA.negate();
      sideFactor = -1;
    }
    e.groundHeightLateral = this.surface.roadsideHeight(
      e.contactPoint.x + this.metrics.wheelWidth * vecA.x,
      e.contactPoint.z + this.metrics.wheelWidth * vecA.z,
      node,
    );
    if (e.onRoad && node.bridge && e.groundHeightLateral < e.groundHeight - 0.1) {
      e.groundHeightLateral = e.groundHeight;
    }
    e.latGroundAngle = Math.atan((e.groundHeight - e.groundHeightLateral) / this.metrics.wheelWidth);
    e.latGroundAngle *= sideFactor;
    e.sinLatGroundAngle = Math.sin(e.latGroundAngle);
    e.cosLatGroundAngle = Math.cos(e.latGroundAngle);
    vecA.copy(this.forward);
    vecA.y = 0;
    vecA.normalize();
    e.groundHeightLongitudinal = this.surface.roadsideHeight(
      e.contactPoint.x + this.metrics.wheelWidth * vecA.x,
      e.contactPoint.z + this.metrics.wheelWidth * vecA.z,
      node,
    );
    if (e.onRoad && node.bridge && e.groundHeightLongitudinal < e.groundHeight - 0.1) {
      e.groundHeightLongitudinal = e.groundHeight;
    }
    e.lonGroundAngle = Math.atan((e.groundHeightLongitudinal - e.groundHeight) / this.metrics.wheelWidth);
    e.cosLonGroundAngle = Math.cos(e.lonGroundAngle);
    e.sinLonGroundAngle = Math.sin(e.lonGroundAngle);
  }

  /**
   * `ua.updateWheelContact`'s own ground angles (12969-13011): the two side
   * samples are ground-state queries that skip the walls, the lateral one
   * takes more of the cleared snow off the height the faster the wheel moves
   * that way, and a steep rise ahead adds snow drag. A fresh state object is
   * passed to each query, as the original does.
   */
  private groundAnglesDrift(e: ClassicWheel, node: RoadNode): void {
    const surface: SnowGroundSurface = this.surface;
    vecA.copy(this.right);
    let sideFactor = 1;
    if (e.i % 2 == 0) {
      vecA.negate();
      sideFactor = -1;
    }
    const s = Math.max(0, vecA.dot(e.velocityDir));
    vecA.y = 0;
    vecA.normalize();
    e.groundHeightLateral = surface.getGroundState(
      e.contactPoint.x + this.metrics.wheelWidth * vecA.x,
      e.contactPoint.z + this.metrics.wheelWidth * vecA.z,
      node,
      { ...createGroundState() },
      false,
      true,
      1 + s,
    ).h;
    e.latGroundAngle = Math.atan((e.groundHeight - e.groundHeightLateral) / this.metrics.wheelWidth);
    e.latGroundAngle *= sideFactor;
    e.sinLatGroundAngle = Math.sin(e.latGroundAngle);
    e.cosLatGroundAngle = Math.cos(e.latGroundAngle);
    vecA.copy(this.forward);
    const a = Math.max(0, vecA.dot(e.velocityDir));
    vecA.y = 0;
    vecA.normalize();
    e.groundHeightLongitudinal = surface.getGroundState(
      e.contactPoint.x + this.metrics.wheelWidth * vecA.x,
      e.contactPoint.z + this.metrics.wheelWidth * vecA.z,
      node,
      { ...createGroundState() },
      false,
      true,
    ).h;
    e.lonGroundAngle = Math.atan((e.groundHeightLongitudinal - e.groundHeight) / this.metrics.wheelWidth);
    if (e.lonGroundAngle > 0.5 && a > 0) e.snowDrag += (e.lonGroundAngle - 0.5) * 500;
    e.cosLonGroundAngle = Math.cos(e.lonGroundAngle);
    e.sinLonGroundAngle = Math.sin(e.lonGroundAngle);
  }

  /** Recovered `collideWallEnd` (7759-7768). */
  private collideWallEnd(e: ClassicWheel): void {
    if (this.collisionsDisabled) return;
    this.didCollide = true;
    this.fCollision = true;
    e.collidingWallEnd = true;
    e.collisionFactor = 1 + this.speed / 2;
    this.collisionStrength = Math.max(this.collisionStrength, this.speed / 10);
    this.didCollidePoint = true;
    this.didCollidePointIndex = e.wi;
  }

  /** Recovered `collideWallEdge` (7769-7792). */
  private collideWallEdge(e: ClassicWheel): void {
    if (this.collisionsDisabled) return;
    this.didCollide = true;
    this.fCollision = true;
    e.collisionVector.copy(e.worldPos);
    vecA.set(e.wn.x, 0, e.wn.z);
    e.worldPos.add(vecA.multiplyScalar(e.wcd * e.ws));
    const collDot = e.velocityDir.x * e.wn.z + e.velocityDir.z * -e.wn.x;
    const s = Math.acos(collDot);
    let a = e.wcd / Math.tan(s);
    a *= 0.02 * this.controllerSpeedLerp;
    vecA.set(e.wn.z, 0, -e.wn.x).multiplyScalar(a);
    e.worldPos.sub(vecA);
    e.collisionFactor = 5 + this.speed * 5;
    this.collisionStrength = Math.min(
      1,
      Math.max(this.collisionStrength, (Math.min(1, (1 - Math.abs(collDot)) * 5) * e.collisionFactor) / 50),
    );
    this.collidingWheels.push(e);
    e.collisionVector.sub(e.worldPos).negate();
  }

  /** Recovered `resolveCollisions` (7420-7527). */
  private resolveCollisions(e: number): boolean {
    if (this.didCollidePoint) {
      let s: ClassicWheel | undefined;
      let a: ClassicWheel | undefined;
      for (const f of this.wheels) {
        if (f.wi && f.wi == this.didCollidePointIndex) {
          if (s) {
            if (f.insideWall !== s.insideWall) {
              a = f;
              break;
            }
            continue;
          }
          s = f;
        }
      }
      if (!a || !s) return false;
      const t = Math.abs(s.wd / (Math.abs(s.wd) + Math.abs(a.wd)));
      this.collisionPos.copy(s.pWorldPos).lerp(a.pWorldPos, t);
      vecA.copy(s.worldPos).lerp(a.worldPos, t);
      this.reboundVec.copy(this.collisionPos).sub(vecA);
      this.reboundDir.copy(this.reboundVec).normalize();
      if (this.reboundDir.dot(this.motionDir) > 0) return false;
      this.comVec.copy(this.midPosition).sub(this.collisionPos);
      this.posVec.copy(this.position).sub(this.collisionPos);
      this.comDir.copy(this.comVec).normalize();
      this.posDir.copy(this.posVec).normalize();
      this.velDirOrth.copy(this.motionDir);
      this.velDirOrth.x = -this.motionDir.z;
      this.velDirOrth.z = this.motionDir.x;
      const r = Math.sign(this.comDir.dot(this.velDirOrth)) * -1;
      const c = this.comDir.dot(this.motionDir);
      const g = Math.acos(c) * r * e * this.controllerSpeedLerp;
      this.posDir.applyAxisAngle(UP, -g);
      this.reboundVec.multiplyScalar(1.5 - this.controllerSpeedLerp * 0.5);
      if (this.reboundVec.length() < e) this.reboundVec.copy(this.reboundDir).multiplyScalar(e);
      this.position
        .copy(this.posDir)
        .multiplyScalar(this.posVec.length())
        .add(this.collisionPos)
        .add(this.reboundVec);
      this.orientation.y -= g;
      this.collisionPos.copy(s.relPos).lerp(a.relPos, t);
      this.applyChassisUpdate();
      for (const f of this.wheels) this.updateWheelWorldPos(f);
      return true;
    }
    if (this.collidingWheels.length == 1) {
      const s = this.collidingWheels[0];
      if (!s) return false;
      this.comVec.copy(s.worldPos).sub(s.collisionVector).sub(this.com).normalize();
      this.rotVec.copy(s.worldPos).sub(this.com).normalize();
      this.collisionPos.copy(s.relPos);
      let a = Math.acos(this.comVec.dot(this.rotVec));
      a *= 0.5;
      this.comOrth.set(-this.comVec.z, this.comVec.y, this.comVec.x);
      const t = Math.sign(this.comOrth.dot(s.collisionVector));
      this.orientation.y -= t * a;
      this.position.copy(s.relPos).negate().applyEuler(this.orientation).add(s.worldPos);
      this.applyChassisUpdate();
      for (const r of this.wheels) this.updateWheelWorldPos(r);
      return true;
    } else if (this.collidingWheels.length == 2) {
      const s = this.collidingWheels[0];
      const a = this.collidingWheels[1];
      if (!s || !a) return false;
      this.preColA.copy(s.worldPos).sub(s.collisionVector);
      this.preColB.copy(a.worldPos).sub(a.collisionVector);
      this.preVec.copy(this.preColA).sub(this.preColB);
      this.postVec.copy(s.worldPos).sub(a.worldPos);
      this.preVecDir.copy(this.preVec).normalize();
      this.postVecDir.copy(this.postVec).normalize();
      const t = this.preVecDir.dot(this.postVecDir);
      const r = Math.acos(t);
      let c = 1;
      if (s.comPos.z < 0 && a.comPos.z < 0) c *= -1;
      else if (!(s.comPos.z > 0 && a.comPos.z > 0) && s.comPos.x < 0 && a.comPos.x < 0) c *= -1;
      const g = (0.5 + s.downforce) / (1 + s.downforce + a.downforce);
      const f = (this.preVec.length() - this.postVec.length()) * g;
      this.postVecDir.multiplyScalar(f);
      s.worldPos.sub(this.postVecDir);
      this.orientation.y -= c * r;
      this.position.copy(s.relPos).negate().applyEuler(this.orientation).add(s.worldPos);
      this.collisionPos.copy(s.relPos);
      this.applyChassisUpdate();
      for (const x of this.wheels) this.updateWheelWorldPos(x);
      return true;
    } else {
      console.warn(this.collidingWheels.length + " colliding wheels");
      this.reset();
      return false;
    }
  }

  /** Recovered `updateChassisState` (7270-7283). */
  private updateChassisState(e: number): void {
    vecA.copy(this.accel);
    vecA.applyAxisAngle(UP, -this.orientation.y);
    const s = e * 2e3;
    vecA.x = Math.min(Math.max(-s, vecA.x), s);
    vecA.z = Math.min(Math.max(-s, vecA.z), s);
    this.chassisAccel.copy(vecA);
    if (DRIVING.speedFactor > 1) {
      this.controllerSpeedLerp = Math.min(1, this.speed / (this.tuning.topSpeed * Math.sqrt(DRIVING.speedFactor)));
    } else {
      this.controllerSpeedLerp = Math.min(1, this.speed / this.tuning.topSpeed);
    }
    // `n.speedLerp = this.speedLerp` (7282): the node's copy, which
    // `updateVehicleState` overwrites with the unclamped value at the end of
    // the frame.
    this.speedLerp = this.controllerSpeedLerp;
  }

  /** Recovered `updateWheelsPost` (7233-7269): the visual wheel spin. */
  private updateWheelsPost(e: number): void {
    const wheelCirc = this.metrics.wheelCircumference;
    let r = 0;
    if (this.wheelFL.shockFactor == 0) {
      this.wheelFL.rollVelocity *= 0.995;
      r = this.wheelFL.rollVelocity * e;
    } else {
      r = (this.wheelFL.dS / wheelCirc) * TAU * this.wheelFL.direction;
      this.wheelFL.rollVelocity = r / e;
    }
    this.wheelFL.spin += r;
    this.wheelFL.euler.y = this.steerL + Math.PI;
    if (this.wheelFR.shockFactor == 0) {
      this.wheelFR.rollVelocity *= 0.995;
      r = this.wheelFR.rollVelocity * e;
    } else {
      r = (this.wheelFR.dS / wheelCirc) * TAU * this.wheelFR.direction;
      this.wheelFR.rollVelocity = r / e;
    }
    this.wheelFR.spin -= r;
    this.wheelFR.euler.y = this.steerR;
    if (!this.hasHandbrake) {
      if (this.wheelRL.shockFactor == 0) {
        this.wheelRL.rollVelocity *= 0.995;
        r = this.wheelRL.rollVelocity * e;
      } else {
        r = (this.wheelRL.dS / wheelCirc) * TAU * this.wheelRL.direction;
        this.wheelRL.rollVelocity = r / e;
      }
      this.wheelRL.spin += r;
      if (this.wheelRR.shockFactor == 0) {
        this.wheelRR.rollVelocity *= 0.995;
        r = this.wheelRR.rollVelocity * e;
      } else {
        r = (this.wheelRR.dS / wheelCirc) * TAU * this.wheelRR.direction;
        this.wheelRR.rollVelocity = r / e;
      }
      this.wheelRR.spin -= r;
    }
  }

  // ------------------------------------------------------------------
  // Input

  /** Recovered `handleInput` (7549-7707); the `ua` differences are marked. */
  private handleInput(e: number): void {
    // `ua` (13209-13365) has no `allowDrive`: the drive keys always count.
    const drift = this.variant === "drift";
    this.hasBoost = this.hasBoost && (this.hasAccel || this.hasCruiseTarget) && !this.autodrive;
    this.inputs.accel = 0;
    this.isDriven = (this.autodrive && this.autodriveMode !== "steer") || this.hasCruiseTarget;
    this.allowDrive = !this.autodrive || this.autodriveMode != "full";
    this.hasManualAccel = false;
    this.hasManualBrake = false;
    this.steer = 0;
    if (this.signal.isCinecam) {
      // The free camera flies; the car only holds its handbrake (7561-7564).
      this.inputs.handbrake = this.signal.handbrake > 0 ? 1 : 0;
      this.hasHandbrake = this.inputs.handbrake > 0 || this.holdHandbrake;
    } else {
      this.hasBoost = false;
      if (this.signal.forward && (drift || this.allowDrive)) {
        this.hasBoost = !!this.signal.boost;
        this.isDriven = true;
        this.hasManualAccel = true;
        if (this.direction >= 0) this.hasForwardDrive = true;
        this.hasAccel = true;
        if (!this.hasBoost && this.direction < 0 && !this.hasForwardDrive && !this.signal.screenAccel) {
          this.setBrake(true, this.signal.forward);
          this.hasManualBrake = true;
        } else {
          this.inputs.accel = this.signal.forward * this.tuning.accel;
          this.setBrake(false);
          this.prevDriveDir = 1;
        }
        this.holdHandbrake = false;
      } else {
        this.hasForwardDrive = false;
      }
      if (this.signal.backward && (drift || this.allowDrive)) {
        this.hasAccel = false;
        if (this.direction <= 0 && !this.braking) this.hasRearDrive = true;
        this.isDriven = true;
        if ((this.direction > 0 || (this.braking && this.speed > 1)) && !this.hasRearDrive) {
          this.setBrake(true, this.signal.backward);
          this.hasManualBrake = true;
        } else {
          this.setBrake(false);
          this.inputs.accel = this.signal.backward * -this.tuning.accel;
          this.prevDriveDir = -1;
        }
        this.holdHandbrake = false;
      } else {
        this.hasRearDrive = false;
      }
      if (this.isDriven) {
        if (this.softBraking) this.setSoftBrake(false);
      } else {
        this.hasAccel = false;
        this.setBrake(false);
        this.setSoftBrake(true);
      }
      // Sticky steer (7601-7605): with the wheel held in place the handbrake
      // key latches the handbrake on instead of releasing the wheel.
      this.inputs.stickySteer = this.signal.stickySteer > 0 ? 1 : 0;
      if (this.inputs.stickySteer && this.signal.handbrake && !this.inputs.handbrake) this.holdHandbrake = true;
      this.inputs.handbrake = this.signal.handbrake > 0 ? 1 : 0;
      this.hasHandbrake = this.inputs.handbrake > 0 || this.holdHandbrake;
      if (this.hasBoost) {
        this.boostFactor = Math.max(0, 1 - this.controllerSpeedLerp) * 2;
        this.inputs.accel += this.tuning.accel * this.tuning.boostFactor * this.boostFactor;
      } else if (this.inputs.accel > 0 && this.controllerSpeedLerp < 0.5) {
        this.inputs.accel += this.tuning.accel * Math.max(0, 1 - this.controllerSpeedLerp * 2);
      }
      vecA.set(this.direction, 0, 0).applyEuler(this.orientation);
      let motionDot = this.motionDir.dot(vecA);
      if (motionDot > 1) motionDot = 1;
      let slipAngle = Math.acos(motionDot);
      if (this.speed < 1) slipAngle *= 0;
      else if (this.speed < 2) slipAngle *= this.speed - 1;
      if (!this.signal.directSteer) {
        const sl = this.controllerSpeedLerp * Math.sqrt(DRIVING.steerAssist);
        // `ua` squares the slip (13286).
        const s = (drift ? this.slip ** 2 : this.slip) * Math.abs(this.signal.left - this.signal.right) * DRIVING.steerAssist;
        const a = Math.max(this.tuning.peakSlipAngle, this.tuning.maxSteer * (1 - sl) * (1 + s));
        steerLimit.maxSteer = steerLimit.maxSteer * 0.5 + 0.5 * a;
        let counterSteerFactor = 0;
        if (DRIVING.steerAssist > 0.8) {
          counterSteerFactor =
            Math.min(1, Math.abs(slipAngle) / this.peakSlipAngle) *
            ((DRIVING.steerAssist - 0.8) / 0.2) *
            (0.5 + this.spin * 0.5);
        }
        const steerFactor = 1;
        vecB.set(0, 0, 1).applyEuler(this.orientation);
        let steer =
          steerFactor * this.signal.steer * steerLimit.maxSteer -
          slipAngle * Math.sign(this.motionDir.dot(vecB)) * counterSteerFactor;
        // The on-screen steering is half as sensitive.
        if (this.signal.hasScreenSteer) steer *= 0.5;
        this.inputs.steer = Math.min(Math.max(-this.tuning.maxSteer, steer), this.tuning.maxSteer);
      } else {
        // A steering wheel (7653): the raw axis, at full lock.
        this.inputs.steer = this.signal.steer * this.tuning.maxSteer;
      }
      if (this.inputs.accel > 0) this.inputs.accel *= DRIVING.speedFactor;
    }

    this.autoSteer = 0;
    if (this.autodrive) {
      this.autodriver.update(e);
      if (this.autodriveMode != "speed") this.autoSteer = this.autodriver.inputs.steer;
      if (this.autodriveMode != "steer" && !this.hasManualAccel && !this.hasManualBrake) {
        this.inputs.accel = this.autodriver.inputs.accel;
        this.isDriven = true;
        // `n.hasBoost = !!this.autodriver.hasBoost`: the autodriver has no
        // `hasBoost` field, so it never boosts. `inputs.boost` is written and
        // never read.
        this.hasBoost = false;
        // `n.speedLerp < 0.5 && (accel += … (1 - this.speedLerp * 2) * 2)`
        // (7672-7674): the test reads the node's copy, the term the controller's.
        if (this.inputs.accel > 0 && this.speedLerp < 0.5) {
          this.inputs.accel += this.tuning.accel * Math.max(0, (1 - this.controllerSpeedLerp * 2) * 2);
        }
        this.prevDriveDir = 1;
        if (this.autodriver.inputs.brake > 0) this.setBrake(true, this.autodriver.inputs.brake);
        else this.setBrake(false);
      }
    }
    // Recovered cruise control (7679-7691) and speed limit (7693-7698). The
    // original's `this.useMouse` terms are dead: nothing ever sets the flag.
    if (
      this.hasCruiseTarget &&
      this.signal.backward == 0 &&
      this.direction > 0 &&
      !this.hasHandbrake &&
      !this.hasManualAccel
    ) {
      this.prevDriveDir = 1;
      this.inputs.accel = Math.min(
        this.tuning.accel,
        Math.max(-this.tuning.reverse, (this.speedControlTarget - this.speed) / e),
      );
      this.holdHandbrake = false;
    }
    if (this.hasSpeedLimit) {
      this.hasAccel = this.inputs.accel > 0;
      this.inputs.accel = Math.max(
        -this.tuning.reverse,
        Math.min(this.inputs.accel, (this.speedControlTarget - this.speed) / e),
      );
    }
    if (
      !this.hasCruiseTarget &&
      (!this.autodrive || this.autodriveMode == "steer") &&
      !this.isDriven &&
      this.direction != this.prevDriveDir &&
      this.speed < 0.1
    ) {
      this.holdHandbrake = true;
    }
    this.updateSteerState(e);
    this.updateAccelState(e);
  }

  /** Recovered `setSoftBrake` (7708-7714). */
  private setSoftBrake(e: boolean): void {
    if (DRIVING.softBrakeForce == 0) {
      this.softBraking = false;
      return;
    }
    this.softBraking = e;
    if (e) this.braking = true;
  }

  /** Recovered `setBrake` (7715-7720). */
  private setBrake(e: boolean, s = 0): void {
    if (e) {
      if (!this.braking) this.brakeLerp = 0;
      this.braking = true;
    } else {
      this.braking = false;
    }
    this.inputs.brake = s;
  }

  /** Recovered `updateSteerState` (7793-7845). */
  private updateSteerState(e: number): void {
    this.steer = this.inputs.steer + this.autoSteer;
    this.steer = Math.min(Math.max(-this.tuning.maxSteer, this.steer), this.tuning.maxSteer);
    const ts = Math.exp(-e / 0.1) * (1 - this.tuning.tyreStiffness);
    this.effectiveSteer = this.effectiveSteer * ts + this.steer * (1 - ts);
    let sa = Math.sin(this.steer);
    let ca = Math.cos(this.steer) * this.metrics.wheelBase * 2;
    let tl = (this.metrics.wheelBase * 2 * sa) / (ca - this.metrics.axleWidth * sa);
    let tr = (this.metrics.wheelBase * 2 * sa) / (ca + this.metrics.axleWidth * sa);
    this.steerL = Math.atan(tl);
    this.steerR = Math.atan(tr);
    sa = Math.sin(this.effectiveSteer);
    ca = Math.cos(this.effectiveSteer) * this.metrics.wheelBase * 2;
    tl = (this.metrics.wheelBase * 2 * sa) / (ca - this.metrics.axleWidth * sa);
    tr = (this.metrics.wheelBase * 2 * sa) / (ca + this.metrics.axleWidth * sa);
    const steerL = Math.atan(tl);
    const steerR = Math.atan(tr);
    this.effectiveSteerL = this.effectiveSteerL * ts + steerL * (1 - ts);
    this.effectiveSteerR = this.effectiveSteerR * ts + steerR * (1 - ts);
    this.steerDifferential =
      this.metrics.wheelBase / Math.sin(this.effectiveSteerL) / (this.metrics.wheelBase / Math.sin(this.effectiveSteerR)) || 1;
    this.rearSteerDifferential = this.metrics.wheelBase / tl / (this.metrics.wheelBase / tr) || 1;
    if (this.tuning.lockDiff && this.slip > 0) {
      if (this.slip > 0.2) {
        if (!this.tuning.lockDiffOnlyRear) this.steerDifferential = 1;
        this.rearSteerDifferential = 1;
      } else {
        const s = smoothLerp(this.slip / 0.2);
        if (!this.tuning.lockDiffOnlyRear) this.steerDifferential = this.steerDifferential * (1 - s) + s;
        this.rearSteerDifferential = this.rearSteerDifferential * (1 - s) + s;
      }
    }
  }

  /** Recovered `updateAccelState` (7846-7868). */
  private updateAccelState(e: number): void {
    if (this.inputs.accel > 0) {
      if (this.drive < this.inputs.accel) {
        this.drive += this.tuning.jerk * e;
        if (this.drive > this.inputs.accel) this.drive = this.inputs.accel;
      } else {
        this.drive = this.inputs.accel;
      }
    } else if (this.drive > this.inputs.accel) {
      this.drive -= this.tuning.jerk * e * 2;
      if (this.drive < this.inputs.accel) this.drive = this.inputs.accel;
    } else {
      this.drive = this.inputs.accel;
    }
    if (this.braking) {
      this.brakeLerp += e / this.tuning.brakeResponse;
      if (this.brakeLerp > 1) this.brakeLerp = 1;
      if (this.inputs.brake == 0 && this.softBraking) this.inputs.brake = DRIVING.softBrakeForce;
      this.brakeForce = this.inputs.brake * this.tuning.brake * this.brakeLerp;
    }
    this.powerLerp = Math.min(1, this.speed / (this.tuning.topSpeed * DRIVING.speedFactor));
  }
}
