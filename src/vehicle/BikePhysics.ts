import { Euler, Matrix4, Quaternion, Vector3 } from "three";
import type { AudioContainer, AudioManager } from "../audio/AudioManager";
import { BikeAudioController } from "../audio/VehicleAudio";
import type { RoadNode } from "../road/RoadNode";
import type { RoadPath } from "../road/RoadPath";
import { GROUND, createGroundState } from "../terrain/TerrainSurface";
import type { GroundState, GroundSurface } from "../terrain/TerrainSurface";
import { Autodriver } from "./Autodriver";
import type { AutodriveMode } from "./Autodriver";
import { DRIVING, createSignal } from "./ClassicVehicle";
import type { VehicleSignal } from "./ClassicVehicle";
import type { BikeLayoutSpec, BikeMetrics, BikeTuning } from "./specs";

/**
 * The bike's two-wheel physics: a faithful port of `Fi`
 * (`DevMidlineGenerator.7013ef99.js:9553-10668`), the base class of the bike
 * `di` (11156-11656).
 *
 * The original controller reads and writes the singleton vehicle node `n`
 * (`Ec`, 13896-14110): the chassis pose, speed, direction, flags and the
 * `updateVehicleState` bookkeeping live on the node, while the controller owns
 * the two wheels and the solver. This port keeps every node field the bike
 * reads on the physics object itself, like the reconstruction's
 * `ClassicVehicle` does. Where the original has two fields with the same name
 * — the node's `speed` / `speedLerp` and the controller's own `speed` /
 * `speedLerp` — they are `speed` / `speedLerp` (node) and `controllerSpeed` /
 * `controllerSpeedLerp` (controller).
 *
 * The audio controller (`cc`, `9302-9539`) is `BikeAudioController`
 * (`src/audio/VehicleAudio.ts`): `initAudio` is `di`'s `audioController.init()`
 * call from `onReady`, `reset` calls its `reset()`, `destroy` calls its
 * `destroy()`, and `updateAudio` runs it before the collision-strength decay
 * and `didCollide` reset (`10413-10417`).
 *
 * Conventions kept from the original even where they look odd:
 * - `wheelF.velocity` is zeroed by `wheelR.static` (10338-10340), not
 *   `wheelF.static`.
 * - `this.shockExcess < e.travel` in `updateWheelContact` (10300) reads the
 *   controller's never-assigned `shockExcess`, so the bounce scale is skipped.
 * - `setBrake` clears `brakeForce`; braking force is computed in
 *   `updateAccelState`.
 * - `useMouse` is read in `handleInput` (9681, 9691) but never assigned by
 *   `Fi`, so those branches are dead.
 * - `updateStationed` wakes on a drive key without running the physics that
 *   frame; `updateLive` sets `pdT` after the last physics step.
 */

const GRAVITY = -9.81;
/** `gc` (9551). */
const GC = 2;
const TAU = Math.PI * 2;
const ONE = new Vector3(1, 1, 1);

/** Scratch vectors (the original's module-level `M.vecA`, `M.vecB`). */
const scratchA = new Vector3();
const scratchB = new Vector3();

/** One of the bike's two wheels (`Fi.prepWheel` / `resetWheelState`, 9667-9751). */
export class BikeWheel {
  readonly worldPos = new Vector3();
  readonly pWorldPos = new Vector3();
  readonly relPos = new Vector3();
  readonly axlePos = new Vector3();
  readonly contactPoint = new Vector3();
  readonly groundPoint = new Vector3();
  readonly flatRight = new Vector3();
  readonly tPos = new Vector3();
  readonly velocity = new Vector3();
  readonly velocityDir = new Vector3();
  readonly accel = new Vector3();
  readonly groundNorm = new Vector3();
  readonly groundState: GroundState = createGroundState();
  readonly euler = new Euler(0, 0, 0, "YXZ");
  readonly baseRotation = new Euler(0, 0, 0, "YXZ");
  readonly groundOrientation = new Euler(0, 0, 0, "YZX");

  /**
   * The visual object's transform. In the original the loaded wheel scene *is*
   * the physics wheel (`prepWheel` adds its vectors to the Object3D), so its
   * `position` / `rotation` / `quaternion` are what the renderer draws
   * (`updateWheelContact` sets `position`, `updateWheelsPost` spins it).
   */
  readonly position = new Vector3();
  readonly rotation = new Euler(0, 0, 0, "XYZ");
  readonly quaternion = new Quaternion();

  readonly radius: number;
  travel: number;

  i = -1;
  front = false;
  hasDrive = true;

  latGroundAngle = 0;
  lonGroundAngle = 0;
  cosLonGroundAngle = 1;
  sinLatGroundAngle = 0;
  cosLatGroundAngle = 1;
  shockFactor = 0.25;
  shockExcess = 0;
  groundHeight = 0;
  pGroundHeight = 0;
  groundHeightLateral = 0;
  groundHeightLongitudinal = 0;
  height = 0;
  speed = 0;
  lonDirDot = 0;
  latDirDot = 0;
  collisionFactor = 0;
  direction = 1;
  wd = 0;
  friction = 1;
  onRoad = true;
  shockCompression: number;
  pShockCompression: number;
  traction = 1;
  downforce = 0.95;
  dS = 0;
  insideWall: boolean | null = true;

  slip = 0;
  latForce = 0;
  shockForce = 1;
  static = false;
  locked = false;
  lonSlip = 0;
  tDownforce = 0;
  dDownforce = 0;
  gforce = 0;
  shockVel = 0;

  wi: number | null = null;
  wn: { x: number; z: number } = { x: 0, z: 0 };
  ws = 0;
  wcd = 0;
  collidingWallEnd = false;

  constructor(radius: number, travel: number) {
    this.radius = radius;
    this.travel = travel;
    this.shockCompression = this.shockFactor * this.travel;
    this.pShockCompression = this.shockCompression;
    // Object3D keeps `rotation` and `quaternion` in sync in both directions
    // (three r155: rotation._onChange / quaternion._onChange).
    this.rotation._onChange(() => this.quaternion.setFromEuler(this.rotation, false));
    this.quaternion._onChange(() => this.rotation.setFromQuaternion(this.quaternion, undefined, false));
  }

  /** `Object3D.setRotationFromEuler` as used by `updateWheelsPost` (10409). */
  setRotationFromEuler(euler: Euler): void {
    this.quaternion.setFromEuler(euler, true);
  }

  /** Recovered `resetWheelState` (9720-9751). */
  resetState(): void {
    this.velocity.set(0, 0, 0);
    this.velocityDir.set(0, 0, 0);
    this.accel.set(0, 0, 0);
    this.dS = 0;
    this.insideWall = true;
    this.onRoad = true;
    this.collisionFactor = 0;
    this.wd = 0;
    this.rotation.copy(this.baseRotation);
    this.euler.copy(this.baseRotation);
    this.slip = 0;
    this.latForce = 0;
    this.shockFactor = 0.25;
    this.shockExcess = 0;
    this.shockCompression = this.shockFactor * this.travel;
    this.pShockCompression = this.shockCompression;
    this.shockForce = 1;
    this.lonDirDot = 1;
    this.latDirDot = 0;
    this.direction = 1;
    this.speed = 0;
  }
}

export class BikePhysics {
  readonly name = "bike";

  // ------------------------------------------------------------------
  // Parameters (`Fi.metrics` / `tuning` / `layout`, replaced by `di`)

  metrics: BikeMetrics;
  tuning: BikeTuning;
  layout: BikeLayoutSpec;
  road: RoadPath;
  readonly variant = "bike" as const;

  // ------------------------------------------------------------------
  // Controller-owned state (`Fi` fields, constructor 9554-9666)

  readonly forward = new Vector3(1, 0, 0);
  readonly up = new Vector3(0, 1, 0);
  readonly down = new Vector3(0, -1, 0);
  readonly groundUp = new Vector3();
  readonly groundDown = new Vector3();
  readonly contactUp = new Vector3();
  readonly contactDown = new Vector3();
  readonly groundOrientation = new Euler(0, 0, 0, "YZX");
  readonly orientation = new Euler(0, 0, 0, "YZX");
  readonly orientationFlat = new Euler(0, 0, 0, "YZX");
  readonly steerOrientation = new Euler(0, 0, 0, "YZX");
  readonly steerOrientationFlat = new Euler(0, 0, 0, "YZX");
  readonly chassisAccel = new Vector3(0, 0, 0);
  readonly collisionPos = new Vector3();
  readonly inputs = {
    accel: 0,
    steer: 0,
    gamepadSteer: 0,
    brake: 0,
    handbrake: 0 as number | boolean,
    stiffSteer: 0,
    /** `this.inputs.drive` (10426); written but never read by `Fi`. */
    drive: 0,
    stickySteer: 0 as number | boolean,
  };
  /** `I.signal` as copied by the vehicle facade. */
  readonly signal: VehicleSignal = createSignal();
  autodriver: Autodriver;
  autodrive = false;
  autodriveMode: AutodriveMode = "full";
  wheels: BikeWheel[] = [];
  wheelF!: BikeWheel;
  wheelR!: BikeWheel;
  wheelsInside: Record<number, boolean | null> = {};
  fly = { up: 0, right: 0, back: 0 };

  dHeading = 0;
  dSteer = 0;
  pSteer = 0;
  groundAngle = 0;
  collidingWall = false;
  collidingWallSide = 0;
  collidingGround = 0;
  collidingGroundBounce = 1;
  boostFactor = 0;
  drive = 0;
  steer = 0;
  steerDifferential = 1;
  slip = 0;
  /** `Fi.speed`: the controller's own field; the node's is `speed`. */
  controllerSpeed = 0;
  tiltX = 0;
  tiltZ = 0;
  /** `Fi.speedLerp`: the controller's own field; the node's is `speedLerp`. */
  controllerSpeedLerp = 0;
  powerLerp = 1;
  downforce = 0;
  holdHandbrake = false;
  pdT = 0.0167;
  collisionSide = 0;
  collisionsDisabled = false;
  collisionStrength = 0;
  braking = false;
  softBraking = false;
  brakeLerp = 0;
  brakeForce = 0;
  rockLonTarget = 0;
  rockLon = 0;
  prevDriveDir = 1;
  isDriven = false;
  elementsToLoad = 0;
  ready = false;
  poses = 0;
  frameCount = 2;
  live = false;
  wasLive = false;
  autoSteer = 0;
  manualSteer = 0;

  // Fields the original assigns dynamically on `Fi` (strict mode would have
  // rejected them there; here their values are the ones `Fi` first sees).
  allowDrive = true;
  hasManualAccel = false;
  hasManualBrake = false;
  targetLean = 0;
  steerSpeed = 0;
  accelLerp = 0;
  softSteerTimeFactor = 1;
  straddlingWall = false;
  didCollide = false;
  sinTiltX = 0;
  cosTiltX = 1;
  sinTiltZ = 0;
  cosTiltZ = 1;
  /** Never assigned by `Fi`; read once in `updateWheelContact` (10300). */
  shockExcess: number | undefined = undefined;
  /** Never assigned by `Fi`; read in the cruise branch of `handleInput` (9681). */
  useMouse: boolean | undefined = undefined;

  /** `di.updateVisuals` callback (the original calls it from `Fi.updateStationed` / `updateLive`). */
  onVisuals: (() => void) | null = null;
  private readonly audioManager: AudioManager | null = null;
  private readonly audioContainer: AudioContainer | null = null;
  /** Recovered `this.audioController = new cc(this)` (`di` constructor). */
  audioController: BikeAudioController | null = null;

  // ------------------------------------------------------------------
  // Vehicle node `n` (`Ec`) fields the bike reads and writes

  readonly position = new Vector3();
  readonly pPosition = new Vector3();
  readonly com = new Vector3();
  readonly velocity = new Vector3();
  readonly pVelocity = new Vector3();
  readonly accel = new Vector3();
  readonly motionDir = new Vector3();
  readonly forwardDir = new Vector3(1, 0, 0);
  readonly forwardPosition = new Vector3();
  readonly midPosition = new Vector3();
  readonly cockPosition = new Vector3();
  readonly right = new Vector3(0, 0, 1);
  readonly quaternion = new Quaternion();
  readonly matrixWorld = new Matrix4();
  motionHeading = 0;
  heading = 0;
  direction = 0;
  speed = 0;
  dS = 0;
  speedLerp = 0;
  pitch = 0;
  roll = 0;
  isAirborne = false;
  onRoad = true;
  roadSide = 0;
  hasBoost = false;
  hasAccel = false;
  hasHandbrake = false;
  hasSpeedControl = false;
  hasCruiseTarget = false;
  hasSpeedLimit = false;
  speedControlTarget = 0;
  driveLaneOffset = -1.6;
  inAutodrive = false;
  onReset: (() => void) | null = null;

  /** `Fi.update` swaps between these two (9649, 9877, 9950). */
  stationed = true;

  constructor(
    private surface: GroundSurface,
    road: RoadPath,
    metrics: BikeMetrics,
    tuning: BikeTuning,
    layout: BikeLayoutSpec,
    audioManager: AudioManager | null = null,
    audioContainer: AudioContainer | null = null,
  ) {
    this.road = road;
    this.metrics = metrics;
    this.tuning = tuning;
    this.layout = layout;
    this.matrixWorld.compose(this.position, this.quaternion, ONE);
    this.initWheels();
    this.autodriver = new Autodriver(() => this.reset(), this);
    this.ready = true;
    this.audioManager = audioManager;
    this.audioContainer = audioContainer;
    if (this.audioManager && this.audioContainer) {
      this.audioController = new BikeAudioController(this, this.audioManager, this.audioContainer);
    }
  }

  /** `di`'s `onReady`: `this.audioController.init()`. */
  initAudio(): void {
    this.audioController?.init();
  }

  /** Recovered `initWheels` (9641-9666). */
  private initWheels(): void {
    const front = new BikeWheel(this.metrics.wheelRadius, this.tuning.shockTravel);
    front.i = 0;
    front.front = true;
    front.relPos.set(this.metrics.wheelBase, 0, 0);
    front.axlePos.set(this.metrics.wheelBase, this.metrics.wheelRadius, 0);
    front.position.copy(front.axlePos);
    front.hasDrive = false;
    front.travel = this.tuning.shockTravelFront;
    this.wheels.push(front);
    this.updateWheelWorldPos(front);
    this.wheelF = front;

    const rear = new BikeWheel(this.metrics.wheelRadius, this.tuning.shockTravel);
    rear.i = 1;
    rear.front = false;
    rear.relPos.set(0, 0, 0);
    rear.axlePos.set(0, this.metrics.wheelRadius, 0);
    rear.position.copy(rear.axlePos);
    rear.hasDrive = true;
    rear.travel = this.tuning.shockTravelRear;
    this.wheels.push(rear);
    this.updateWheelWorldPos(rear);
    this.wheelR = rear;
  }

  // ------------------------------------------------------------------
  // Controller lifecycle / base-controller no-ops (`Ke` 207-239)

  destroy(): void {
    // `Fi.destroy` (9945-9947): the audio controller and the autodriver.
    this.audioController?.destroy();
    this.audioController = null;
    this.autodriver.destroy();
  }

  /** `Ke.setGripFactor` (223) is a no-op; the facade calls it on profile load. */
  setGripFactor = (): void => {};

  /** `Ke.setDriveMode` / `setSpeedFactor` / `setHeadlightIntensity` are no-ops. */
  setDriveMode(_mode?: unknown): void {}
  setSpeedFactor(): void {}
  setHeadlightIntensity(_intensity?: number): void {}

  /** Point the physics at a rebuilt world (the original's `setScene` keeps the controller). */
  rebind(surface: GroundSurface, road: RoadPath): void {
    this.surface = surface;
    this.road = road;
  }

  // ------------------------------------------------------------------
  // Poses (`setPose` 9752-9821, `reset` 9822-9856, `pose` for placement)

  /** Recovered `setPose(x, s, a, t)` (9752-9821). */
  setPose(x: number, _y: number, z: number, heading: number): void {
    let t = heading;
    if (t < -Math.PI) t += TAU;
    else if (t > Math.PI) t -= TAU;
    this.orientation.x = 0;
    this.orientation.y = -t;
    this.orientation.z = 0;
    const node = this.road.vehicleNode;
    const s = this.surface.roadsideHeight(x, z, node);
    scratchA.set(x + Math.cos(t) * this.metrics.wheelBase, s, z + Math.sin(t) * this.metrics.wheelBase);
    let r = this.surface.roadsideHeight(scratchA.x, scratchA.z, node);
    if (!r) r = s;
    this.orientation.z = Math.tan((r - s) / this.metrics.wheelBase);
    this.up.set(0, 1, 0).applyEuler(this.orientation);
    this.down.copy(this.up).negate();
    this.forward.set(1, 0, 0).applyEuler(this.orientation);
    this.orientationFlat.copy(this.orientation);
    this.steerOrientationFlat.copy(this.orientation);
    this.wheelR.flatRight.set(0, 0, 1).applyEuler(this.orientationFlat);
    this.wheelF.flatRight.set(0, 0, 1).applyEuler(this.steerOrientationFlat);
    this.wheelR.resetState();
    this.wheelR.contactPoint.set(x, s, z);
    this.wheelR.groundPoint.copy(this.wheelR.contactPoint);
    this.wheelR.groundHeight = this.wheelR.groundPoint.y;
    this.wheelR.pGroundHeight = this.wheelR.groundHeight;
    this.wheelR.groundHeightLateral = this.wheelR.groundHeight;
    this.wheelF.resetState();
    this.wheelF.contactPoint.copy(this.forward).multiplyScalar(this.metrics.wheelBase).add(this.wheelR.contactPoint);
    this.wheelF.groundPoint.copy(this.wheelF.contactPoint);
    this.wheelF.groundHeight = this.wheelF.groundPoint.y;
    this.wheelF.pGroundHeight = this.wheelF.groundHeight;
    this.wheelF.groundHeightLateral = this.wheelF.groundHeight;
    this.groundAngle = Math.asin(
      (this.wheelF.groundPoint.y - this.wheelR.groundPoint.y) /
        this.wheelF.groundPoint.distanceTo(this.wheelR.groundPoint),
    );
    this.groundOrientation.x = 0;
    this.groundOrientation.y = this.orientation.y;
    this.groundOrientation.z = this.groundAngle;
    this.groundUp.set(0, 1, 0).applyEuler(this.groundOrientation);
    this.groundDown.copy(this.groundUp).negate();
    this.contactUp.copy(this.groundUp).multiplyScalar(this.metrics.wheelRadius);
    this.contactDown.copy(this.contactUp).negate();
    this.wheelR.worldPos.copy(this.down).multiplyScalar(this.wheelR.shockCompression).add(this.wheelR.contactPoint);
    this.wheelR.pWorldPos.copy(this.wheelR.worldPos);
    this.wheelF.worldPos.copy(this.down).multiplyScalar(this.wheelF.shockCompression).add(this.wheelF.contactPoint);
    this.wheelF.pWorldPos.copy(this.wheelF.worldPos);
    this.orientation.z = Math.tan((this.wheelF.worldPos.y - this.wheelR.worldPos.y) / this.metrics.wheelBase);
    this.tiltZ = this.orientation.z;
    this.pitch = this.tiltZ;
    this.sinTiltZ = Math.sin(this.tiltZ);
    this.cosTiltZ = Math.cos(this.tiltZ);
    this.tiltX = this.orientation.x;
    this.roll = this.tiltX;
    this.sinTiltX = Math.sin(this.tiltX);
    this.cosTiltX = Math.cos(this.tiltX);
    this.wheelR.latGroundAngle = 0;
    this.wheelR.lonGroundAngle = this.tiltZ;
    this.wheelR.cosLonGroundAngle = Math.cos(this.wheelR.lonGroundAngle);
    this.wheelF.latGroundAngle = 0;
    this.wheelF.lonGroundAngle = this.tiltZ;
    this.wheelF.cosLonGroundAngle = Math.cos(this.wheelF.lonGroundAngle);
    this.position.copy(this.wheelR.worldPos);
    this.pPosition.copy(this.position);
    this.heading = this.orientation.y;
    this.motionHeading = this.heading;
    this.quaternion.setFromEuler(this.orientation);
    this.matrixWorld.compose(this.position, this.quaternion, ONE);
    this.updateWheelWorldPos(this.wheelR);
    this.updateWheelWorldPos(this.wheelF);
    this.poses++;
  }

  /** Recovered `reset()` (9822-9856). */
  reset(): void {
    const node = this.road.vehicleNode;
    this.applyPoseReset(node, this.driveLaneOffset, node.next?.a ?? node.a);
  }

  /** `pose(node, lateral, heading?)`: the reconstruction's placement entry (`ClassicVehicle.pose`). */
  pose(node: RoadNode, lateral: number, heading?: number): void {
    const a = heading ?? node.next?.a ?? node.a;
    this.applyPoseReset(node, lateral, a);
  }

  private applyPoseReset(node: RoadNode, lateral: number, heading: number): void {
    this.setPose(node.p.x + node.n.x * lateral, node.p.y, node.p.z + node.n.z * lateral, heading);
    this.chassisAccel.set(0, 0, 0);
    this.steerOrientation.copy(this.orientation);
    this.collisionSide = 0;
    this.collisionsDisabled = false;
    this.inputs.accel = 0;
    this.inputs.steer = 0;
    this.inputs.brake = 0;
    this.inputs.handbrake = 0;
    this.inputs.stickySteer = 0;
    this.softSteerTimeFactor = 1;
    this.steer = 0;
    this.pSteer = 0;
    this.dSteer = 0;
    // `this.speed = 0` (9839) is the controller's own speed field.
    this.controllerSpeed = 0;
    this.drive = 0;
    this.brakeForce = 0;
    this.brakeLerp = 0;
    this.braking = false;
    this.autodriver.reset();
    this.audioController?.reset();
    this.stationed = true;
    this.hasBoost = false;
    this.onReset?.();
  }

  // ------------------------------------------------------------------
  // Frame update (9585-9877)

  /** The original swaps `Fi.update` between `updateStationed` and `updateLive`. */
  update(dt: number): void {
    if (this.stationed) this.updateStationed(dt);
    else this.updateLive(dt);
    // `Ec.update` (`nodes/3.da2ad8c8.js:1090-1093`): the node takes the
    // controller's own `speedLerp`.
    this.speedLerp = this.controllerSpeedLerp;
  }

  /** Recovered `updateStationed` (9857-9877). */
  private updateStationed(e: number): void {
    this.signal.handbrake = 1;
    this.hasHandbrake = true;
    this.handleInput(e);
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
    this.updateVisuals();
    this.pdT = e;
  }

  /** Recovered `updateLive` (9878-9887). */
  private updateLive(e: number): void {
    this.handleInput(e);
    let s = e;
    while (s > 0.012) {
      this.updatePhysics(0.01);
      s -= 0.01;
      this.pdT = 0.01;
    }
    this.updatePhysics(s);
    this.updateAudio(e);
    this.updateVisuals();
    this.pdT = s;
  }

  /** Recovered `updatePhysics` (9888-9892): kinematics, wheels, chassis. */
  private updatePhysics(e: number): void {
    this.updateKinematics(e);
    this.updateWheelsPost(e);
    this.updateChassisState(e);
  }

  /** The original's `Fi.updateVisuals` is overridden by `di.updateVisuals`. */
  private updateVisuals(): void {
    this.onVisuals?.();
  }

  /** Recovered `updateKinematics` (9893-10290). */
  private updateKinematics(e: number): void {
    this.steerOrientation.copy(this.orientation);
    this.steerOrientation.y += this.steer;

    for (const t of this.wheels) {
      t.velocity.subVectors(t.worldPos, t.pWorldPos).divideScalar(this.pdT);
      t.pWorldPos.copy(t.worldPos);
      t.velocityDir.copy(t.velocity).normalize();
      t.speed = t.velocity.length();
      t.dS = t.speed * e * Math.abs(t.lonDirDot);
      t.tDownforce = t.shockFactor < 0.1 ? (t.shockFactor / 0.1) * 0.95 : 0.95 + ((t.shockFactor - 0.1) / 0.9) * 0.05;
      t.dDownforce = t.tDownforce - t.downforce;
      if (t.dDownforce < 0) t.dDownforce = Math.max(t.dDownforce / e, -GC) * e;
      t.downforce += t.dDownforce;
      t.gforce = t.shockForce * Math.cos(t.latGroundAngle - this.tiltX);
      t.accel.set(0, 0, 0);
      if (t.front) {
        scratchA.set(1, 0, 0).applyEuler(this.steerOrientation);
        t.lonDirDot = t.velocityDir.dot(scratchA);
        t.direction = t.lonDirDot < 0 ? -1 : 1;
        t.latDirDot = t.velocityDir.dot(t.flatRight);
      } else {
        scratchA.set(1, 0, 0).applyEuler(this.orientation);
        t.lonDirDot = t.velocityDir.dot(scratchA);
        t.direction = t.lonDirDot < 0 ? -1 : 1;
        t.latDirDot = t.velocityDir.dot(t.flatRight);
      }
      t.traction =
        t.downforce *
        Math.min(1, t.groundState.f * this.tuning.tyreFriction) *
        t.cosLonGroundAngle;
      t.locked = !t.front && this.hasHandbrake;
      if (t.locked) {
        let maxLon =
          this.metrics.wheelMass *
          t.downforce *
          t.groundState.f *
          this.tuning.tyreFriction *
          this.tuning.lonFrictionFactor;
        let lon = (t.lonDirDot * t.speed) / e;
        const lonAbs = Math.abs(lon);
        t.lonSlip = 0;
        if (lonAbs > maxLon) {
          maxLon =
            this.metrics.wheelMass *
            t.downforce *
            (t.groundState.f * this.tuning.tyreFriction) *
            this.tuning.kineticFrictionFactor *
            this.tuning.lonFrictionFactor;
          if (lon < 0) lon = Math.max(lon, -maxLon);
          else lon = Math.min(lon, maxLon);
          t.lonSlip = Math.abs(t.lonDirDot);
        }
        t.static = t.lonSlip == 0;
        t.accel.x -= lon;
      } else {
        t.static = false;
        t.accel.x -=
          Math.min(this.tuning.rollResistance, t.speed / e) * t.traction * t.lonDirDot;
      }
      let lat = ((t.latDirDot * t.speed) / e) * t.downforce;
      let maxLat =
        this.metrics.wheelMass *
        t.downforce *
        t.groundState.f *
        this.tuning.tyreFriction;
      const latAbs = Math.abs(lat);
      if (latAbs > maxLat) {
        maxLat =
          this.metrics.wheelMass *
          t.downforce *
          (t.groundState.f * this.tuning.tyreFriction) *
          this.tuning.kineticFrictionFactor;
        t.slip = Math.abs(t.latDirDot) * t.downforce;
        if (lat < 0) lat = Math.max(lat, -maxLat);
        else lat = Math.min(lat, maxLat);
      } else {
        t.slip = 0;
      }
      t.latForce = -lat;
      t.traction *= 1 - t.slip;
      if (this.braking) t.accel.x = -t.lonDirDot * this.brakeForce * t.traction;
    }

    if (this.inputs.handbrake) this.drive = 0;

    // Rear wheel (10029-10072).
    this.wheelR.accel.x += this.drive * this.wheelR.traction;
    this.wheelR.accel.y -= this.wheelR.shockForce * GRAVITY;
    this.wheelR.shockVel = (this.wheelR.shockCompression - this.wheelR.pShockCompression) / this.pdT;
    this.wheelR.pShockCompression = this.wheelR.shockCompression;
    this.wheelR.accel.y += this.tuning.damping * this.wheelR.shockVel;
    this.wheelR.accel.y -=
      (this.chassisAccel.x / e) *
      (this.chassisAccel.x > 0
        ? this.tuning.rockFactorRear * this.wheelR.traction
        : this.tuning.rockFactorFront * this.wheelF.traction);
    this.wheelR.accel.y -= this.speed ** 2 * this.tuning.aeroFactor * this.cosTiltZ;
    this.wheelR.accel.applyEuler(this.orientation);
    scratchA.copy(this.wheelR.flatRight).multiplyScalar(this.wheelR.latForce);
    this.wheelR.accel.add(scratchA);
    this.wheelR.accel.y += GRAVITY;
    scratchA
      .copy(this.wheelR.velocityDir)
      .negate()
      .multiplyScalar(this.tuning.drag * this.wheelR.speed * this.wheelR.speed);
    if (this.wheelR.contactPoint.y < GROUND.seaLevel - 0.05) scratchA.multiplyScalar(0.5 / this.tuning.drag);
    this.wheelR.accel.add(scratchA);
    this.wheelR.accel.multiplyScalar(e);
    this.wheelR.velocity.add(this.wheelR.accel);
    if (this.wheelR.static) {
      this.wheelR.velocity.x = 0;
      this.wheelR.velocity.z = 0;
    }
    this.wheelR.worldPos.copy(this.wheelR.velocity).multiplyScalar(e).add(this.wheelR.pWorldPos);
    this.wheelR.tPos
      .copy(this.up)
      .multiplyScalar(this.metrics.wheelRadius + this.wheelR.shockCompression)
      .add(this.wheelR.worldPos);

    // Front wheel (10073-10132).
    if (this.drive > 0 || this.direction < 0) this.wheelF.accel.x += this.drive * this.wheelR.traction;
    else this.wheelF.accel.x += this.drive * this.wheelF.traction;
    this.wheelF.accel.y -= this.wheelF.shockForce * GRAVITY;
    this.wheelF.shockVel = (this.wheelF.shockCompression - this.wheelF.pShockCompression) / this.pdT;
    this.wheelF.pShockCompression = this.wheelF.shockCompression;
    this.wheelF.accel.y += this.tuning.damping * this.wheelF.shockVel;
    this.wheelF.accel.y +=
      (this.chassisAccel.x / e) *
      (this.chassisAccel.x > 0
        ? this.tuning.rockFactorFront * this.wheelR.traction
        : this.tuning.rockFactorRear * this.wheelF.traction);
    this.wheelF.accel.y -= this.speed ** 2 * this.tuning.aeroFactor * this.cosTiltZ;
    if (
      this.wheelF.accel.y > 0 &&
      this.wheelF.downforce < 0.2 &&
      this.wheelR.downforce > 0.5 &&
      this.wheelR.direction > 0 &&
      this.drive > 0
    ) {
      this.wheelF.accel.y -=
        GRAVITY *
        this.controllerSpeed *
        Math.abs(this.wheelR.lonDirDot) *
        0.001 *
        this.drive *
        this.wheelR.traction;
    }
    this.wheelF.accel.applyEuler(this.steerOrientation);
    this.wheelF.accel.y += GRAVITY;
    scratchA
      .copy(this.wheelF.velocityDir)
      .negate()
      .multiplyScalar(this.tuning.drag * this.wheelF.speed * this.wheelF.speed);
    if (this.wheelF.contactPoint.y < GROUND.seaLevel - 0.05) scratchA.multiplyScalar(0.5 / this.tuning.drag);
    this.wheelF.accel.add(scratchA);
    scratchA.copy(this.wheelF.flatRight).multiplyScalar(this.wheelF.latForce);
    this.wheelF.accel.add(scratchA);
    this.wheelF.accel.multiplyScalar(e);
    this.wheelF.velocity.add(this.wheelF.accel);
    // Quirk kept from the original: this tests the rear wheel's `static`.
    if (this.wheelR.static) {
      this.wheelF.velocity.x = 0;
      this.wheelF.velocity.z = 0;
    }
    this.wheelF.worldPos.copy(this.wheelF.velocity).multiplyScalar(e).add(this.wheelF.pWorldPos);
    this.wheelF.tPos
      .copy(this.up)
      .multiplyScalar(this.metrics.wheelRadius + this.wheelF.shockCompression)
      .add(this.wheelF.worldPos);

    // Wheelbase constraint and heading (10133-10182).
    const collDenom =
      this.wheelR.traction +
      this.wheelR.collisionFactor +
      this.wheelF.traction +
      this.wheelF.collisionFactor;
    let frontAuthority = 0;
    if (collDenom > 0) frontAuthority = (this.wheelF.traction + this.wheelF.collisionFactor) / collDenom;
    if (this.wheelR.traction + this.wheelF.traction == 0) frontAuthority = 0.5;
    if (this.wheelR.collisionFactor == 0 && this.wheelF.collisionFactor == 0) {
      frontAuthority = 0.4 + 0.2 * frontAuthority;
    }
    if (this.wheelR.static) frontAuthority = 0;
    scratchA.copy(this.wheelF.worldPos).sub(this.wheelR.worldPos);
    const d = scratchA.length();
    const offset = d - this.metrics.wheelBase;
    scratchB.copy(scratchA).normalize().multiplyScalar(offset * frontAuthority);
    this.wheelR.worldPos.add(scratchB);
    scratchA.normalize().multiplyScalar(this.metrics.wheelBase);
    this.wheelF.worldPos.copy(scratchA).add(this.wheelR.worldPos);
    const newHeading = Math.atan2(
      this.wheelR.worldPos.z - this.wheelF.worldPos.z,
      this.wheelF.worldPos.x - this.wheelR.worldPos.x,
    );
    this.dHeading = newHeading - this.orientation.y;
    if (this.dHeading < -Math.PI) {
      this.dHeading += TAU;
      this.orientation.y -= TAU;
    } else if (this.dHeading > Math.PI) {
      this.dHeading -= TAU;
      this.orientation.y += TAU;
    }
    this.orientation.y = this.orientation.y + this.dHeading;
    this.heading = this.orientation.y;
    this.controllerSpeed = this.speed;

    // Lean (10183-10194).
    let leanTarget = 0;
    if (this.dHeading !== 0) {
      const turnRadius = this.metrics.wheelBase / Math.tan(this.steer);
      if (turnRadius !== 0) leanTarget = Math.atan(this.steerSpeed ** 2 / (turnRadius * GRAVITY));
    }
    this.targetLean = leanTarget;
    const leanLerp = 1 - Math.exp(-e / ((1 - Math.max(0.01, this.controllerSpeedLerp)) * 0.15));
    this.tiltX = this.tiltX * (1 - leanLerp) + this.targetLean * leanLerp;
    this.orientation.x = this.tiltX * 0.8;
    this.roll = this.orientation.x;
    this.sinTiltX = Math.sin(this.tiltX);
    this.cosTiltX = Math.cos(this.tiltX);

    // Pitch (10195-10212).
    const wheelTiltZ = Math.asin((this.wheelF.worldPos.y - this.wheelR.worldPos.y) / d);
    let dTiltZ = wheelTiltZ - this.tiltZ;
    if (wheelTiltZ > this.tiltZ && this.tiltZ > 1) dTiltZ *= 1 - (this.tiltZ - 1) / 0.5;
    else if (wheelTiltZ < this.tiltZ && this.tiltZ < -1) dTiltZ *= (1 + this.tiltZ) / -0.5;
    this.tiltZ += dTiltZ;
    this.tiltZ = Math.min(Math.max(-1.5, this.tiltZ), 1.5);
    this.sinTiltZ = Math.sin(this.tiltZ);
    this.cosTiltZ = Math.cos(this.tiltZ);
    this.pitch = this.tiltZ;
    this.orientation.z = this.tiltZ;

    // Body orientation and flat axles (10213-10255).
    this.up.set(0, 1, 0).applyEuler(this.orientation);
    this.down.copy(this.up).negate();
    this.forward.set(1, 0, 0).applyEuler(this.orientation);
    this.orientationFlat.set(this.wheelR.latGroundAngle, this.orientation.y, this.orientation.z);
    this.steerOrientationFlat.set(this.wheelF.latGroundAngle, this.steerOrientation.y, this.steerOrientation.z);
    this.wheelR.flatRight.set(0, 0, 1).applyEuler(this.orientationFlat);
    this.wheelF.flatRight.set(0, 0, 1).applyEuler(this.steerOrientationFlat);
    this.wheelR.worldPos.y += this.fly.up;
    this.fly.up = 0;
    this.wheelR.worldPos.x += this.wheelR.flatRight.x * this.fly.right;
    this.wheelR.worldPos.z += this.wheelR.flatRight.z * this.fly.right;
    this.fly.right = 0;
    this.direction = Math.sign(this.wheelR.velocityDir.dot(this.forward)) || 1;
    this.position.copy(this.wheelR.worldPos);
    this.forwardPosition.copy(this.wheelF.worldPos);
    this.forwardDir.copy(this.forward);
    this.midPosition.set(
      (this.position.x + this.forwardPosition.x) / 2,
      (this.position.y + this.forwardPosition.y) / 2,
      (this.position.z + this.forwardPosition.z) / 2,
    );
    this.cockPosition.copy(this.midPosition).lerp(this.forwardPosition, 0.4);
    this.quaternion.setFromEuler(this.orientation);
    try {
      this.matrixWorld.compose(this.position, this.quaternion, ONE);
    } catch {
      this.reset();
      return;
    }
    this.updateWheelWorldPos(this.wheelR);
    this.updateWheelWorldPos(this.wheelF);
    this.straddlingWall =
      (this.wheelR.insideWall == false && this.wheelF.insideWall == true) ||
      (this.wheelR.insideWall == true && this.wheelF.insideWall == false);
    this.collisionsDisabled = this.collisionsDisabled && (this.collidingWall || this.straddlingWall);
    this.collidingWall = false;
    this.isAirborne = true;
    this.collidingGround = 0;
    this.collidingGroundBounce = 0;
    this.updateWheelContact(this.wheelR, e);
    this.updateWheelContact(this.wheelF, e);
    this.onRoad = this.wheelR.onRoad || this.wheelF.onRoad;
    this.groundAngle = Math.asin(
      (this.wheelF.groundPoint.y - this.wheelR.groundPoint.y) /
        this.wheelF.groundPoint.distanceTo(this.wheelR.groundPoint),
    );
    this.groundOrientation.x = this.orientation.x;
    this.groundOrientation.y = this.orientation.y;
    this.groundOrientation.z = this.groundAngle;
    this.groundUp.set(0, 1, 0).applyEuler(this.groundOrientation);
    this.groundDown.copy(this.groundUp).negate();
    this.contactUp.copy(this.groundUp).multiplyScalar(this.metrics.wheelRadius);
    this.contactDown.copy(this.contactUp).negate();
    if (isNaN(this.position.x) || isNaN(this.orientation.z)) this.reset();
  }

  /** Recovered `updateWheelContact` (10291-10402). */
  private updateWheelContact(e: BikeWheel, _dt: number): void {
    e.contactPoint
      .copy(this.up)
      .multiplyScalar(e.shockCompression + this.metrics.wheelRadius)
      .add(this.contactDown)
      .add(e.worldPos);
    const node = this.road.vehicleNode;
    this.surface.getGroundState(e.contactPoint.x, e.contactPoint.z, node, e.groundState, true);
    const ground = e.groundState;
    e.pGroundHeight = e.groundHeight;
    e.groundHeight = ground.h;
    e.groundPoint.copy(e.contactPoint);
    e.groundPoint.y = ground.h;
    e.onRoad = ground.r;
    e.groundHeightLateral = this.surface.roadsideHeight(
      e.contactPoint.x + this.metrics.wheelContactWidth * e.flatRight.x,
      e.contactPoint.z + this.metrics.wheelContactWidth * e.flatRight.z,
      node,
    );
    if (e.onRoad && node.bridge && e.groundHeightLateral < e.groundHeight - 0.1) {
      e.groundHeightLateral = e.groundHeight;
    }
    e.latGroundAngle = Math.atan(
      (e.groundHeight - e.groundHeightLateral) / this.metrics.wheelContactWidth,
    );
    e.sinLatGroundAngle = Math.sin(e.latGroundAngle);
    e.cosLatGroundAngle = Math.cos(e.latGroundAngle);
    scratchA.copy(this.forward);
    scratchA.y = 0;
    scratchA.normalize();
    e.groundHeightLongitudinal = this.surface.roadsideHeight(
      e.contactPoint.x + this.metrics.wheelContactWidth * scratchA.x,
      e.contactPoint.z + this.metrics.wheelContactWidth * scratchA.z,
      node,
    );
    if (e.onRoad && node.bridge && e.groundHeightLongitudinal < e.groundHeight - 0.1) {
      e.groundHeightLongitudinal = e.groundHeight;
    }
    e.lonGroundAngle = Math.atan(
      (e.groundHeightLongitudinal - e.groundHeight) / this.metrics.wheelContactWidth,
    );
    e.cosLonGroundAngle = Math.cos(e.lonGroundAngle);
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
      e.collisionFactor = 1;
      scratchA.copy(e.groundNorm).multiplyScalar(e.shockExcess * e.groundNorm.dot(this.up));
      // `this.shockExcess < e.travel` (10300): the controller has no
      // `shockExcess` of its own (the wheel does), so this never scales.
      if ((this.shockExcess as number) < e.travel) scratchA.multiplyScalar(e.groundState.b);
      e.worldPos.add(scratchA);
    }
    if (e.contactPoint.y > e.groundHeight + 1) this.collisionsDisabled = true;
    this.isAirborne = this.isAirborne && e.contactPoint.y > e.groundHeight + 0.1;
    e.shockFactor = e.shockCompression / e.travel;
    e.shockForce = e.shockFactor ** 2 * this.tuning.shockForce;
    if (ground.w) {
      e.wd = ground.wd;
      e.wn = ground.wn;
      e.ws = ground.ws;
      if (
        (e.wi == null || e.wi !== ground.wi || e.collidingWallEnd) &&
        (Math.abs(e.wd) < this.metrics.collisionMargin || (e.wd > 0 && e.insideWall))
      ) {
        this.collideWallEnd(e);
      } else if (e.insideWall !== null && !e.collidingWallEnd) {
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
      } else {
        e.collidingWallEnd = false;
      }
      e.wi = ground.wi;
      e.insideWall = e.wd < 0;
    } else {
      e.wi = null;
      e.insideWall = null;
      e.collidingWallEnd = false;
    }
    e.position.y = e.axlePos.y + e.shockCompression;
    if (e.front) e.position.x = e.axlePos.x - e.shockCompression * this.metrics.frontWheelTilt;
    else e.position.x = e.axlePos.x + e.shockCompression * this.metrics.rearWheelTilt;
  }

  /** Fi's `updateVisuals(e)` is empty; `di` overrides it. */
  private updateLoad(): void {}

  /** Recovered `updateWheelsPost` (10403-10415). */
  private updateWheelsPost(_e: number): void {
    const wheelCirc = this.metrics.wheelCircumference;
    let r = (this.wheelF.dS / wheelCirc) * TAU * this.wheelF.direction;
    this.wheelF.euler.z -= r;
    this.wheelF.euler.y = this.steer * Math.cos(this.tiltX);
    this.wheelF.setRotationFromEuler(this.wheelF.euler);
    r = (this.wheelR.dS / wheelCirc) * TAU * this.wheelR.direction;
    if (!this.inputs.handbrake) this.wheelR.rotation.z = this.wheelR.rotation.z - r;
  }

  /** Recovered `updateChassisState` (10416-10418): componentwise multiply by `forward`. */
  private updateChassisState(_e: number): void {
    this.chassisAccel.copy(this.wheelR.accel).multiply(this.forward);
  }

  /** Recovered `updateAudio` (10413-10417): the controller, then the collision decay. */
  private updateAudio(e: number): void {
    this.audioController?.update(e);
    this.collisionStrength *= 0.9;
    this.didCollide = false;
  }

  /** Recovered `updateWheelWorldPos` (10424-10428). */
  private updateWheelWorldPos(e: BikeWheel): void {
    e.position.y = e.axlePos.y + e.shockCompression;
    e.worldPos.copy(e.relPos);
    e.worldPos.applyMatrix4(this.matrixWorld);
  }

  /** Recovered `handleInput` (10429-10554). */
  private handleInput(e: number): void {
    this.hasBoost = this.hasBoost && (this.hasAccel || this.hasCruiseTarget) && !this.autodrive;
    this.inputs.accel = 0;
    this.inputs.drive = 0;
    this.isDriven = this.autodrive && this.autodriveMode !== "steer";
    this.allowDrive = !this.autodrive || this.autodriveMode != "full";
    this.hasManualAccel = false;
    this.hasManualBrake = false;
    this.steer = 0;
    if (this.signal.isCinecam) {
      this.inputs.handbrake = this.signal.handbrake > 0;
      this.hasHandbrake = !!this.inputs.handbrake || this.holdHandbrake;
    } else {
      this.hasBoost = false;
      if (this.signal.forward && this.allowDrive) {
        this.hasBoost = !!this.signal.boost;
        this.isDriven = true;
        this.hasManualAccel = true;
        this.hasAccel = true;
        if (!this.hasBoost && this.direction < 0 && this.speed > 1 && !this.signal.screenAccel) {
          this.setBrake(true, this.signal.forward);
          this.hasManualBrake = true;
          this.inputs.accel = this.signal.forward * this.tuning.brake;
        } else {
          this.inputs.accel = this.signal.forward * this.tuning.accel;
          this.accelLerp = Math.min(1, this.controllerSpeed / this.tuning.accelEaseSpeed);
          this.inputs.accel =
            this.inputs.accel * this.tuning.accelEaseFactor +
            this.inputs.accel * this.accelLerp * (1 - this.tuning.accelEaseFactor);
          this.setBrake(false);
          this.prevDriveDir = 1;
        }
        this.holdHandbrake = false;
      }
      if (this.signal.backward && this.allowDrive) {
        this.hasAccel = false;
        this.isDriven = true;
        if (this.direction > 0 && this.speed > 0.25) {
          this.setBrake(true, this.signal.backward);
          this.hasManualBrake = true;
          this.inputs.accel = -this.signal.backward * this.tuning.brake;
        } else {
          this.setBrake(false);
          this.inputs.accel = this.signal.backward * -this.tuning.reverse;
          this.prevDriveDir = -1;
        }
        this.holdHandbrake = false;
      }
      if (this.isDriven) {
        if (this.softBraking) this.setSoftBrake(false);
      } else {
        this.hasAccel = false;
        this.setBrake(false);
        this.setSoftBrake(this.speed > 0.01);
      }
      this.inputs.stickySteer = this.signal.stickySteer > 0 ? 1 : 0;
      if (this.inputs.stickySteer && this.signal.handbrake && !this.inputs.handbrake) this.holdHandbrake = true;
      this.inputs.handbrake = this.signal.handbrake > 0;
      this.hasHandbrake = !!this.inputs.handbrake || this.holdHandbrake;
      this.controllerSpeedLerp = Math.min(1, this.controllerSpeed / this.tuning.topSpeed);
      this.speedLerp = this.controllerSpeedLerp;
      if (this.hasBoost) {
        this.boostFactor = Math.max(0, 1 - this.controllerSpeedLerp);
        this.inputs.accel += this.tuning.accel * this.tuning.boostFactor * this.boostFactor;
      }
      if (this.inputs.accel > 0) this.inputs.accel *= Math.min(1, DRIVING.speedFactor);
      this.manualSteer = this.signal.steer;
      if (this.signal.directSteer) {
        this.manualSteer = Math.min(Math.max(-1, this.manualSteer * 5), 1);
      }
    }
    if (this.autodrive) {
      this.autodriver.update(e);
      if (this.autodriveMode !== "speed") this.autoSteer = this.autodriver.inputs.steer;
      if (this.autodriveMode !== "steer" && !this.hasManualAccel && !this.hasManualBrake) {
        this.inputs.accel = this.autodriver.inputs.accel;
        this.isDriven = true;
        if (this.hasBoost) {
          this.inputs.accel += this.tuning.accel * Math.max(0, 1 - this.controllerSpeedLerp);
        } else if (this.inputs.accel > 0 && this.speedLerp < 0.5) {
          this.inputs.accel += this.tuning.accel * Math.max(0, (1 - this.controllerSpeedLerp * 2) * 0.5);
        }
        this.prevDriveDir = 1;
        if (this.autodriver.inputs.brake > 0) this.setBrake(true, this.autodriver.inputs.brake);
        else this.setBrake(false);
      }
    }
    if (this.hasCruiseTarget && !this.braking && !this.hasHandbrake && (!this.hasManualAccel || this.useMouse)) {
      this.prevDriveDir = 1;
      this.inputs.accel = Math.min(
        this.tuning.accel,
        Math.max(-this.tuning.reverse, (this.speedControlTarget - this.direction * this.speed) / e),
      );
      if (this.useMouse && this.hasBoost) this.inputs.accel = this.tuning.accel;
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

  /** Recovered `setSoftBrake` (10555-10561). */
  private setSoftBrake(on: boolean): void {
    if (DRIVING.softBrakeForce == 0) {
      this.softBraking = false;
      return;
    }
    this.softBraking = on;
    if (on) this.braking = true;
  }

  /** Recovered `setBrake` (10562-10567). */
  private setBrake(on: boolean, amount = 0): void {
    if (on) {
      if (!this.braking) this.brakeLerp = 0;
      this.braking = true;
    } else {
      this.braking = false;
    }
    this.brakeForce = 0;
    this.inputs.brake = amount;
  }

  /** Recovered `setAutodrive` (10568-10575). */
  setAutodrive(on: boolean): void {
    this.autodrive = on;
    if (on) {
      this.autodriver.initialise();
      this.holdHandbrake = false;
      this.hasHandbrake = false;
    }
  }

  /** Recovered `collideWallEnd` (10576-10586). */
  private collideWallEnd(e: BikeWheel): void {
    if (this.collisionsDisabled) return;
    this.didCollide = true;
    scratchA.copy(e.worldPos);
    e.worldPos.copy(e.pWorldPos);
    e.collidingWallEnd = true;
    this.collisionPos.copy(e.axlePos);
    e.collisionFactor = 1 + this.speed / 2;
    this.collisionStrength = Math.min(1, Math.max(this.collisionStrength, this.speed / 30));
  }

  /** Recovered `collideWallEdge` (10587-10607). */
  private collideWallEdge(e: BikeWheel): void {
    if (this.collisionsDisabled) return;
    this.didCollide = true;
    scratchA.set(e.wn.x, 0.01, e.wn.z);
    e.worldPos.add(scratchA.multiplyScalar(e.wcd * e.ws));
    this.collisionPos.copy(e.axlePos);
    this.collisionPos.z += this.metrics.collisionMargin * (e.insideWall ? -e.ws : e.ws);
    const s = e.velocityDir.x * e.wn.z + e.velocityDir.z * -e.wn.x;
    const collTemp = (e.velocityDir.x * -e.wn.z + e.velocityDir.z * e.wn.x) * Math.abs(e.wcd) * 0.75;
    scratchA.set(-e.wn.z, 0, e.wn.x).multiplyScalar(collTemp);
    e.worldPos.sub(scratchA);
    e.collisionFactor = 1 + this.speed / 4;
    this.collisionStrength = Math.min(
      1,
      Math.max(this.collisionStrength, 0.1 + Math.min(1, (1 - Math.abs(s)) * 5 * (this.speed / 30))),
    );
  }

  /** Recovered `updateSteerState` (10608-10647). */
  private updateSteerState(e: number): void {
    this.inputs.steer = this.manualSteer;
    this.steerSpeed = this.wheelR.speed * Math.abs(this.wheelR.lonDirDot) * 0.8;
    const s = this.steerSpeed ** 2 / (Math.tan(this.metrics.maxLean) * -GRAVITY);
    let a = 0.5;
    if (this.tiltX != 0) a = Math.atan(this.metrics.wheelBase / s);
    if (this.steerSpeed < 16) {
      if (this.steerSpeed < 8) a *= 0.5;
      else a *= this.steerSpeed / 16;
    }
    a *= this.wheelF.downforce;
    a *= 1 - this.wheelR.slip;
    a = Math.min(a, this.tuning.maxSteer);
    let t = this.inputs.steer;
    if (this.wheelF.latGroundAngle < 0) t = Math.max(t, -1 - this.wheelF.latGroundAngle * 2);
    else t = Math.min(t, 1 - this.wheelF.latGroundAngle * 2);
    if (this.wheelR.latDirDot > 0) t = Math.min(1, Math.max(-1 + this.wheelR.latDirDot * 4, t));
    else t = Math.max(-1, Math.min(1 + this.wheelR.latDirDot * 4, t));
    let r = t * a;
    if (this.autodrive && this.autodriveMode !== "speed") r += this.autoSteer;
    if (this.collidingWall) {
      if (this.collidingWallSide < 0) r = Math.max(r, -0.05);
      else r = Math.min(r, 0.05);
    }
    let c = 0.1;
    if (a > 0) c = 0.1 + (Math.abs(this.pSteer - r) / a) * 0.4;
    const g = 1 - Math.exp(-e / c);
    this.steer = this.pSteer * (1 - g) + r * g;
    this.pSteer = this.steer;
    this.steerDifferential =
      this.metrics.wheelBase / Math.sin(this.steer) / (this.metrics.wheelBase / Math.tan(this.steer)) || 1;
  }

  /** Recovered `updateAccelState` (10648-10667). */
  private updateAccelState(e: number): void {
    if (this.inputs.accel > 0) {
      if (this.drive < this.inputs.accel) {
        this.drive += this.tuning.jerk * e;
        if (this.drive > this.inputs.accel) this.drive = this.inputs.accel;
      } else {
        this.drive = this.inputs.accel;
      }
    } else if (this.drive > this.inputs.accel) {
      this.drive -= this.tuning.jerk * e;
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
    this.powerLerp = Math.min(1, this.speed / this.tuning.topSpeed);
  }

  /** Recovered `halfLerp` (10665-10667). */
  halfLerp(e: number): number {
    const s = e / 2 + 0.5;
    return ((3 - s * 2) * s * s - 0.5) * 2;
  }

  /**
   * Recovered `updateVehicleState(e)` (`nodes/3.da2ad8c8.js:1113-1128`), the
   * vehicle node's post-controller pass the facade calls after `update`.
   */
  updateVehicleState(e: number): void {
    const dS = Math.sqrt((this.pPosition.x - this.position.x) ** 2 + (this.pPosition.z - this.position.z) ** 2);
    this.dS = dS;
    this.speed = dS / e;
    // The original: `Math.min(H.speed / H.tuning.topSpeed)` (one argument).
    this.speedLerp = Math.min(this.speed / this.tuning.topSpeed);
    this.velocity.subVectors(this.position, this.pPosition).multiplyScalar(1 / e);
    this.accel.subVectors(this.velocity, this.pVelocity).multiplyScalar(1 / e);
    this.motionDir.copy(this.velocity).normalize();
    this.motionHeading = Math.atan2(this.motionDir.z, this.motionDir.x);
    this.pitch = this.orientation.z;
    this.roll = this.orientation.x;
    this.pPosition.copy(this.position);
    this.pVelocity.copy(this.velocity);
  }
}
