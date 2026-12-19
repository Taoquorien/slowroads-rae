import { BoxGeometry, CylinderGeometry, Group, Mesh, MeshLambertMaterial, MeshStandardMaterial, Object3D, SpotLight, Vector3 } from "three";
import type { Material, Quaternion } from "three";
import type { CockpitAssets, VehicleAssets } from "../assets/vehicleAssets";
import { AudioContainer } from "../audio/AudioManager";
import type { AudioManager } from "../audio/AudioManager";
import { AutodriveMode as AutodriveModeSetting, DriverSide, cameraState, gamepadSettings, gameplaySettings } from "../config/ControlSettings";
import { DRIVE_MODES, setVehicleLoading, vehicleSettings } from "../config/VehicleSettings";
import type { VehicleInputManager } from "../input/VehicleInputManager";
import type { RoadPath } from "../road/RoadPath";
import type { GroundSurface } from "../terrain/TerrainSurface";
import { BikePhysics } from "./BikePhysics";
import { ClassicVehicle, DRIVING } from "./ClassicVehicle";
import { DashScreen } from "./DashScreen";
import type { DashState } from "./DashScreen";
import type { AutodriveMode } from "./Autodriver";
import { retargetSpeedControl } from "./SpeedControl";
import { SteerSmoother } from "./SteerSmoother";
import { isBikeSpec } from "./specs";
import type { AnyVehicleSpec, BikeSpec, Vec3Spec, VehicleSpec } from "./specs";
import { VehicleMaterials } from "./VehicleMaterials";

export interface VehicleInput {
  /** -1 (reverse) .. 1 (full throttle). */
  throttle: number;
  /** -1 (left) .. 1 (right). */
  steer: number;
  /** Screen/autodriver brake; the keyboard has no separate brake key. */
  brake: boolean;
  handbrake: boolean;
  /** Recovered `signal.ToggleHandbrake`: the B key (gamepad button 4). */
  toggleHandbrake?: boolean;
  /** Recovered `signal.Boost`: boost while accelerating (Shift or a double tap). */
  boost: boolean;
  /**
   * `Oi.autodrive`: while on, the physics updates its own autodriver every
   * frame (`Oi.handleInput`, 7657-7678) and the autodriver's outputs replace
   * the player's in the modes that leave them to it.
   */
  autodrive?: boolean;
  /** `L.autodriveMode`: full, speed only, or steering only. */
  autodriveMode?: AutodriveMode;
}

export const IDLE_INPUT: VehicleInput = { throttle: 0, steer: 0, brake: false, handbrake: false, boost: false };

/** Recovered `ye.steerSpeed` / `ye.recenterSpeed` (`DevMidlineGenerator.7013ef99.js:2991-2992`). */
const STEER_SPEED = 1;
const RECENTER_SPEED = 1.2;
/** Recovered `ye.doubleTapBoost` and its window (lines 2990, 3598-3604). */
const DOUBLE_TAP_BOOST = true;
const DOUBLE_TAP_WINDOW = 0.2;

const DEG_TO_RAD = Math.PI / 180;

/** `L.autodriveMode` (the settings enum) -> the physics' own mode names. */
const AUTODRIVE_MODES: Record<number, AutodriveMode> = {
  [AutodriveModeSetting.Full]: "full",
  [AutodriveModeSetting.Speed]: "speed",
  [AutodriveModeSetting.Steer]: "steer",
};

/** Wheel layout in the chassis frame: front-left, front-right, rear-left, rear-right; the bike's front and rear. */
function wheelOffsets(spec: AnyVehicleSpec): Array<[number, number]> {
  if (isBikeSpec(spec)) return spec.layout.wheels.map((wheel) => [wheel.x, wheel.z]);
  const front = spec.metrics.wheelBase;
  const half = spec.metrics.axleWidth / 2;
  return [
    [front, -half],
    [front, half],
    [0, -half],
    [0, half],
  ];
}

/**
 * The bike's mounted visual model (`Bike.ts`, the port of `di.init` /
 * `updateVisuals` / `updateInteriorVisibility`). `Bike.ts` registers the
 * factory when the registry first imports it, so this module never imports
 * `Bike.ts` at runtime.
 */
export interface BikeVisualContext {
  assets: VehicleAssets;
  materials: VehicleMaterials;
  container: Group;
  spec: BikeSpec;
  physics: () => BikePhysics;
  road: () => RoadPath;
  isInterior: () => boolean;
  headlights: () => boolean;
  odometerKm: () => number;
  managedInputs: () => VehicleInputManager | null;
}

export interface BikeVisualsLike {
  updateVisuals(): void;
  sync(): void;
  setAutodrive(active: boolean): void;
  updateInteriorVisibility(): void;
  dispose(): void;
}

export type BikeVisualsFactory = (context: BikeVisualContext) => BikeVisualsLike;

let bikeVisualsFactory: BikeVisualsFactory | null = null;

export function setBikeVisualsFactory(factory: BikeVisualsFactory): void {
  bikeVisualsFactory = factory;
}

function wrapAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * The vehicle the application drives: a vehicle class of the original
 * (`specs.ts`) on top of the recovered wheel-level physics (`ClassicVehicle`).
 *
 * The group origin is the rear axle, exactly like the recovered vehicle node
 * `n`: the coupe GLB is authored with the rear axle at x = 0 (min x -0.66, max
 * x 3.47) and the original chase-camera offset `[1.4, 0, 0]` is measured from
 * it. `position` is `n.position` (the rear-axle contact point), `heading` is
 * `-n.heading` so that forward is `(cos h, sin h)` in XZ, and `speed` is
 * `n.speed`: the distance the car travelled per second, unsigned.
 *
 * The original keeps one node for the whole session and swaps the controller
 * class behind it (`Ec.setVehicle`, `DevMidlineGenerator.7013ef99.js:13996-14031).
 * This class is that node and its controller in one object: `setSpec` changes
 * the class in place, so everything that holds the vehicle keeps working.
 *
 * Evidence: `Oi` (`DevMidlineGenerator.7013ef99.js:6058-7875`), the Coupe `yt`
 * (8677-9271) and the Coach `ut` (7928-8612), the input manager's key mapping
 * and steering smoother (3374-3700, 3880-3935) and `updateVehicleState`
 * (`nodes/3.da2ad8c8.js:1113-1128`). See docs/reference/vehicle.md.
 */
export abstract class VehicleBase {
  readonly group = new Group();
  /** `n.audioObj`: the vehicle node's audio container, a plain child of `n` in the original. */
  private readonly audioRoot = new Group();
  private readonly audioContainer: AudioContainer;
  private readonly audioManager: AudioManager | null;
  /** `n.position`: the rear-axle contact point (the node's vector; the physics swaps on class change). */
  position: Vector3;
  /** Road heading in radians: forward = `(cos h, sin h)` in XZ. */
  heading = 0;
  /** `n.speed`: metres travelled per second, unsigned. */
  speed = 0;
  /** Velocity along the flat right axis, for the tyre audio. */
  lateralSpeed = 0;
  /** Yaw rate in rad/s. */
  yawRate = 0;
  /** `Oi.effectiveSteer` in radians, positive to the left. */
  steer = 0;
  /** `n.onRoad`: at least one wheel is on the carriageway. */
  onRoad = false;
  roadDistance = Number.POSITIVE_INFINITY;
  roadIndex = 0;
  /**
   * The recovered physics: `ClassicVehicle` (`Oi` / `ua`) for the cars,
   * `BikePhysics` (`Fi`) for the bike, held through the node's type.
   */
  physics: ClassicVehicle;
  /** Recovered `n.onReset()`: called whenever the car is put back on the road. */
  onReset: (() => void) | null = null;
  /** Recovered `qi.Headlights`: `setHeadlights` changed the lights. */
  onHeadlightsChange: (() => void) | null = null;
  /** Recovered `Ec.listeners[qi.Reset]`. */
  private readonly resetListeners: Array<() => void> = [];
  /** Recovered `Ec.listeners[qi.ModelChanged]`: the vehicle node changed class. */
  private readonly modelListeners: Array<() => void> = [];
  /** Recovered `Ec.headlightsManual`: the last change came from the player's key. */
  private headlightsManual = false;
  /** Recovered `yt.interiorObjects` / `yt.exteriorObjects`. */
  private readonly interiorObjects: { interior?: Group; dash?: Group; steeringWheel?: Group } = {};
  private readonly exteriorObjects: { body?: Group } = {};
  private dash: DashScreen | null = null;
  /** The cockpit parts are mounted: `updateInteriorVisibility` has something to show. */
  private cockpitMounted = false;
  /** The live input manager, kept for the dash screen's `I.signal` reads. */
  private managedInputs: VehicleInputManager | null = null;
  /** `eo`: the odometer in kilometres, as the HUD's `Rl`. */
  odometerKm: () => number = () => 0;

  private body!: Group;
  private readonly wheels: Group[] = [];
  private readonly spinners: Group[] = [];
  private readonly spotLights: SpotLight[] = [];
  /** The recovered material table (`ed`); null for the procedural fallback. */
  private materials: VehicleMaterials | null = null;
  /** Materials made for one mount (the dash, the fallback model); released with it. */
  private readonly mountMaterials: Material[] = [];
  /** Procedural fallback lamps (used only when the vehicle's assets are missing). */
  private readonly lampMaterials: MeshStandardMaterial[] = [];
  private readonly tailMaterials: MeshStandardMaterial[] = [];
  private lightsOn = false;
  /** Recovered `Ec.headlightsIntensity` / `headlightsIntensityFactor`. */
  private headlightsIntensity = 50;
  private headlightsIntensityFactor = 0;
  /** Recovered `Ec.headlightColour` (default `setHeadlightColour()`). */
  private headlightColour = 16777205;
  /** Recovered `curVehicleShadow`: the last value passed to `setShadow`. */
  private curVehicleShadow = 0;
  private readonly smoother: SteerSmoother;
  private hint = 0;
  private time = 0;
  private lastAccelTime = -1;
  private hadAccel = false;
  private boostFromTap = false;
  /** Recovered `toggled.Handbrake` / `held.ToggleHandbrake`. */
  private handbrakeToggled = false;
  private handbrakeKeyHeld = false;
  private prevYaw = 0;
  private placing = false;
  private assets: VehicleAssets | null;
  private currentSpec: AnyVehicleSpec;
  private bikeVisuals: BikeVisualsLike | null = null;

  constructor(
    private surface: GroundSurface,
    private road: RoadPath,
    assets: VehicleAssets | null,
    spec: AnyVehicleSpec,
    audio: AudioManager | null = null,
  ) {
    this.assets = assets;
    this.currentSpec = spec;
    this.audioManager = audio;
    // `n.audioObj`: the container the vehicle audio controllers attach their
    // positional nodes to; it follows the vehicle node's world matrix.
    this.audioRoot.name = "audio";
    this.group.add(this.audioRoot);
    this.audioContainer = new AudioContainer(this.audioRoot);
    this.smoother = new SteerSmoother(spec.tuning.steerInterval);
    // `H.isLoading`: the vehicle node is building its controller, during which
    // the Vehicle store refuses a change of type.
    setVehicleLoading(true);
    try {
      if (isBikeSpec(spec)) {
        const bike = new BikePhysics(surface, road, spec.metrics, spec.tuning, spec.layout, this.audioManager, this.audioContainer);
        this.physics = bike as unknown as ClassicVehicle;
      } else {
        this.physics = new ClassicVehicle(
          surface,
          road,
          spec.metrics,
          spec.tuning,
          spec.layout,
          spec.physics,
          this.audioManager,
          this.audioContainer,
          spec.name,
        );
      }
      this.build(assets);
      this.physics.initAudio();
    } finally {
      setVehicleLoading(false);
    }
    this.position = this.physics.position;
    this.physics.onReset = () => this.afterReset();
    const bike = this.bikePhysics;
    if (bike) bike.onVisuals = () => this.bikeVisuals?.updateVisuals();
    // Recovered `onReady()` → `this.setDriveMode(V.mode)`
    // (`DevMidlineGenerator.7013ef99.js:6294`) and
    // `Ye.addListener("mode", H.setDriveMode.bind(H), !0)`
    // (`nodes/3.da2ad8c8.js:916`).
    this.physics.setDriveMode(DRIVE_MODES[vehicleSettings.get("mode")] ?? "AWD");
    vehicleSettings.addListener("mode", this.onDriveModeChanged, true);
    // `hi.addListener("isInterior" | "isCinecam", H.onCameraInteriorChangedBound)`,
    // `ne.addListener("showWheel" | "driverSide", …)` (nodes/3.da2ad8c8.js:921-926).
    cameraState.addListener("isInterior", this.onCameraInteriorChanged);
    cameraState.addListener("isCinecam", this.onCameraInteriorChanged);
    gameplaySettings.addListener("showWheel", this.onShowWheel);
    gameplaySettings.addListener("driverSide", this.onDriverSide);
    // `updateKeySteerSmoother` (3487-3495).
    this.smoother.sensitivity = STEER_SPEED ** 2;
    this.smoother.recenterSensitivity = RECENTER_SPEED ** 2;
  }

  /** The vehicle class this node is driving (`n.type`, `n.typeClass`). */
  get spec(): AnyVehicleSpec {
    return this.currentSpec;
  }

  /** The bike physics when the bike class is mounted, else null. */
  private get bikePhysics(): BikePhysics | null {
    return isBikeSpec(this.currentSpec) ? (this.physics as unknown as BikePhysics) : null;
  }

  /** The model, the cockpit and the dash: everything the vehicle node loads. */
  private build(assets: VehicleAssets | null): void {
    this.group.name = "vehicle";
    this.body = new Group();
    this.group.add(this.body);
    this.materials = assets ? new VehicleMaterials(assets, this.currentSpec.model) : null;
    const spec = this.currentSpec;
    if (isBikeSpec(spec)) {
      if (assets && this.materials && bikeVisualsFactory) {
        this.buildBikeOriginalModel(assets, this.materials, spec);
      } else {
        this.buildFallback();
      }
      return;
    }
    if (assets && this.materials) {
      this.buildOriginalModel(assets, this.materials);
    } else {
      this.buildFallback();
    }
  }

  /** The bike's model (`di.init`, 11296-11417): body, two wheels, interior with its canvas screen and the steering bars. */
  private buildBikeOriginalModel(assets: VehicleAssets, materials: VehicleMaterials, spec: BikeSpec): void {
    const factory = bikeVisualsFactory;
    if (!factory) return;
    const physics = this.physics as unknown as BikePhysics;
    this.bikeVisuals = factory({
      assets,
      materials,
      container: this.body,
      spec,
      physics: () => physics,
      road: () => this.road,
      isInterior: () => this.isInterior,
      headlights: () => this.lightsOn,
      odometerKm: () => this.odometerKm(),
      managedInputs: () => this.managedInputs,
    });
    physics.onVisuals = () => this.bikeVisuals?.updateVisuals();
    this.addHeadlights(spec.layout.headlightPos, spec.layout.headlightTarget);
  }

  /**
   * The vehicle type changed. The original destroys the controller, clears
   * the container, builds the new class, lets it load its parts and runs
   * `onReady` (`Ec.setVehicle`, 13996-14031; `Oi.onReady`, 6290-6302;
   * `ut.onReady`, 8243-8248). Everything here is synchronous because the
   * parts were loaded with the assets; the result is the same: the old model
   * is gone, the new one is mounted, the physics is the new class's and the
   * car is put back on the road in the drive lane.
   */
  setSpec(spec: AnyVehicleSpec, assets: VehicleAssets | null): void {
    const previousSpec = this.currentSpec;
    const previousPhysics = this.physics;
    const swapPhysics = isBikeSpec(previousSpec) || isBikeSpec(spec);
    this.currentSpec = spec;
    this.clearModel();
    this.assets = assets;
    this.smoother.baseInterval = spec.tuning.steerInterval;
    if (swapPhysics) this.replacePhysics(previousSpec, previousPhysics, spec);
    else this.physics.reconfigure(spec.metrics, spec.tuning, spec.layout, spec.physics, spec.name);
    this.build(assets);
    this.physics.initAudio();
    this.physics.setDriveMode(DRIVE_MODES[vehicleSettings.get("mode")] ?? "AWD");
    this.setDriverSide(gameplaySettings.get("driverSide"));
    this.physics.reset();
    this.setAutodrive(this.physics.inAutodrive);
    this.setHeadlightIntensity(this.headlightsIntensity);
    // `this.fireEvent(qi.ModelChanged)` (14022): the class was rebuilt.
    this.fireModelChanged();
  }

  /**
   * `Ec.setVehicle` (14008-14022): when the class is the bike the controller
   * is `Fi`, not `Oi`, so the car controller is destroyed and a fresh one is
   * built (and the other way round). The node's fields and the autodriver's
   * settings carry over; the speed control is pointed at the new physics.
   */
  private replacePhysics(previousSpec: AnyVehicleSpec, previous: ClassicVehicle, spec: AnyVehicleSpec): void {
    const next: ClassicVehicle = isBikeSpec(spec)
      ? (new BikePhysics(
          this.surface,
          this.road,
          spec.metrics,
          spec.tuning,
          spec.layout,
          this.audioManager,
          this.audioContainer,
        ) as unknown as ClassicVehicle)
      : new ClassicVehicle(
          this.surface,
          this.road,
          spec.metrics,
          spec.tuning,
          spec.layout,
          spec.physics,
          this.audioManager,
          this.audioContainer,
          spec.name,
        );
    const previousAuto = previous.autodriver;
    const nextAuto = next.autodriver;
    nextAuto.driveLane = previousAuto.driveLane;
    nextAuto.autodriveSpeedFactor = previousAuto.autodriveSpeedFactor;
    nextAuto.roadWidth = previousAuto.roadWidth;
    nextAuto.roadLanes = previousAuto.roadLanes;
    nextAuto.roadFriction = previousAuto.roadFriction;
    nextAuto.onLog = previousAuto.onLog;
    nextAuto.hasSnow =
      !isBikeSpec(spec) &&
      (spec.physics === "drift" || (previousAuto.hasSnow && !isBikeSpec(previousSpec)));
    nextAuto.onDriveLaneChanged();
    next.hasSpeedControl = previous.hasSpeedControl;
    next.hasCruiseTarget = previous.hasCruiseTarget;
    next.hasSpeedLimit = previous.hasSpeedLimit;
    next.speedControlTarget = previous.speedControlTarget;
    next.driveLaneOffset = previous.driveLaneOffset;
    next.inAutodrive = previous.inAutodrive;
    previous.onReset = null;
    if (isBikeSpec(previousSpec)) (previous as unknown as BikePhysics).onVisuals = null;
    previous.destroy();
    retargetSpeedControl(previous, next);
    next.onReset = () => this.afterReset();
    this.physics = next;
    this.position = next.position;
    if (isBikeSpec(spec)) {
      const bike = next as unknown as BikePhysics;
      bike.onVisuals = () => this.bikeVisuals?.updateVisuals();
    }
  }

  /**
   * Recovered `Ec.addEventListener` / `removeEventListener` for
   * `qi.ModelChanged` (`"modelChanged"`, 13888): the Driftmas scene's shadow
   * frustum and the snow spray follow the model class.
   */
  addEventListener(type: "modelChanged", listener: () => void): void {
    if (type !== "modelChanged" || this.modelListeners.includes(listener)) return;
    this.modelListeners.push(listener);
  }

  removeEventListener(type: "modelChanged", listener: () => void): void {
    if (type !== "modelChanged") return;
    const index = this.modelListeners.indexOf(listener);
    if (index >= 0) this.modelListeners.splice(index, 1);
  }

  private fireModelChanged(): void {
    for (const listener of [...this.modelListeners]) listener();
  }

  /** `this.container.clear()` (14008): the mounted model and its materials go. */
  private clearModel(): void {
    this.bikeVisuals?.dispose();
    this.bikeVisuals = null;
    this.dash?.dispose();
    this.dash = null;
    this.cockpitMounted = false;
    for (const material of this.mountMaterials) material.dispose();
    this.mountMaterials.length = 0;
    this.materials?.dispose();
    this.materials = null;
    this.body.clear();
    this.wheels.length = 0;
    this.spinners.length = 0;
    this.spotLights.length = 0;
    this.lampMaterials.length = 0;
    this.tailMaterials.length = 0;
    delete this.interiorObjects.interior;
    delete this.interiorObjects.dash;
    delete this.interiorObjects.steeringWheel;
    delete this.exteriorObjects.body;
  }

  /** `H.setDriveMode(Ye.mode)`: the vehicle manager calls it when a profile is loaded. */
  readonly onDriveModeChanged = (mode: number): void => {
    this.physics.setDriveMode(DRIVE_MODES[mode] ?? "AWD");
  };

  /** True when the recovered GLB is driving the visuals. */
  get hasOriginalModel(): boolean {
    return this.assets !== null;
  }

  get forward(): Vector3 {
    return new Vector3(Math.cos(this.heading), 0, Math.sin(this.heading));
  }

  /** Recovered `n.forwardDir`: the unit forward axis of the tilted body. */
  get forwardDir(): Vector3 {
    return this.physics.forwardDir;
  }

  /** Recovered `n.forwardPosition`: `forwardDir * wheelBase + position` (the front axle). */
  get forwardPosition(): Vector3 {
    return this.physics.forwardPosition;
  }

  /** Recovered `V_2.headlights`. */
  get headlights(): boolean {
    return this.lightsOn;
  }

  get speedKmh(): number {
    return this.physics.speed * 3.6;
  }

  /** Body pitch in radians, nose-up positive (recovered `n.pitch`). */
  get pitchAngle(): number {
    return this.physics.pitch;
  }

  /**
   * Recovered `n.direction`: the sign of the car's longitudinal motion
   * (`wheel.direction = lonDirDot < 0 ? -1 : 1`), so a stopped car is `1`.
   */
  get direction(): number {
    return this.physics.direction;
  }

  /** Recovered `n.heading`: the three.js yaw of the body (the camera's frame). */
  get originalHeading(): number {
    return this.physics.orientation.y;
  }

  /** Recovered `n.roll`. */
  get rollAngle(): number {
    return this.physics.roll;
  }

  /** Recovered `n.motionDir`: the unit direction of travel. */
  get motionDir(): Vector3 {
    return this.physics.motionDir;
  }

  /** Recovered `n.speedLerp`: the speed-scaled factor the camera's FoV reads. */
  get speedLerp(): number {
    return this.physics.speedLerp;
  }

  get quaternion(): Quaternion {
    return this.physics.quaternion;
  }

  /** Recovered `n.isInterior` = `Je.isInterior && !Je.isCinecam` (13983-13987). */
  get isInterior(): boolean {
    return cameraState.get("isInterior") && !cameraState.get("isCinecam");
  }

  /** Recovered `n.inAutodrive`. */
  get inAutodrive(): boolean {
    return this.physics.inAutodrive;
  }

  /** Recovered `n.hasBoost`: boost is being applied this frame. */
  get boosting(): boolean {
    return this.physics.hasBoost;
  }

  /** Recovered `toggled.Handbrake`: the handbrake is latched on (B). */
  get handbrakeLatched(): boolean {
    return this.handbrakeToggled;
  }

  /**
   * The world was rebuilt in place. The original keeps the vehicle node and
   * its controller across a scene change (`setVehicle` returns early when the
   * type is unchanged) and only re-poses it on the new road, so the vehicle
   * and its physics are pointed at the new surface and road here.
   */
  rebind(surface: GroundSurface, road: RoadPath): void {
    this.surface = surface;
    this.road = road;
    this.physics.rebind(surface, road);
  }

  /** Place the car on a road node, facing along the road. */
  placeAt(nodeIndex: number, lateral = 0, heading?: number): void {
    const node = this.road.fineAt(nodeIndex);
    if (!node) return;
    // Recovered `reset()` / `setPose()` put the pose point — the rear axle,
    // `n.position` — on `node.p + n * lateral`, facing `node.next.a`. The
    // first placement happens while the application is still being built, so
    // it does not fire `n.onReset()`.
    this.placing = true;
    try {
      this.physics.pose(node, lateral, heading);
    } finally {
      this.placing = false;
    }
  }

  /**
   * Recovered `Oi.reset()`: the car is put back on `vehicleNode`, in the drive
   * lane, facing along `vehicleNode.next.a`, at rest. The original calls this
   * itself when more than two wheels collide in one step; the R key and the
   * "return to the road" prompt call it through the application.
   */
  reset(): void {
    this.physics.reset();
  }

  update(dt: number, input: VehicleInput): void {
    // The original divides by the step time throughout; a zero-length frame
    // (the first one) is skipped instead.
    if (!(dt > 0)) return;
    const p = this.physics;
    const s = p.signal;
    this.time += dt;

    // Recovered key mapping (`updateKeys`, 3592-3612): both drive keys are
    // scaled by `accelFactor`, and Backward by at least 0.8.
    s.forward = input.throttle > 0 ? input.throttle * DRIVING.accelFactor : 0;
    s.backward = input.throttle < 0 ? -input.throttle * Math.max(0.8, DRIVING.accelFactor) : 0;
    s.left = input.steer < 0 ? -input.steer : 0;
    s.right = input.steer > 0 ? input.steer : 0;
    // Recovered double-tap boost (3598-3609): a second press within 0.2 s of
    // the last held frame boosts for as long as the key stays down.
    const hasAccel = input.throttle > 0;
    if (hasAccel) {
      if (!this.hadAccel && DOUBLE_TAP_BOOST && this.time - this.lastAccelTime < DOUBLE_TAP_WINDOW) {
        this.boostFromTap = true;
      }
      this.lastAccelTime = this.time;
    } else {
      this.boostFromTap = false;
    }
    this.hadAccel = hasAccel;
    s.boost = input.boost || this.boostFromTap;
    // Recovered `ToggleHandbrake` (3573-3580, 3635-3640): B flips a latched
    // handbrake on each press; pressing the momentary key (Space) while it is
    // latched releases it, and the signal is the union of the two.
    const handbrakeKey = input.handbrake ? 1 : 0;
    if (input.toggleHandbrake) {
      if (!this.handbrakeKeyHeld) this.handbrakeToggled = !this.handbrakeToggled;
    } else if (this.handbrakeToggled && handbrakeKey) {
      this.handbrakeToggled = false;
    }
    this.handbrakeKeyHeld = input.toggleHandbrake ?? false;
    s.handbrake = this.handbrakeToggled || handbrakeKey > 0 ? 1 : 0;
    s.screenAccel = false;
    // Recovered screen brake (`updateScreen`, 3691-3700): while moving forward
    // it presses Backward (which brakes), otherwise Forward.
    if (input.brake) {
      const amount = Math.min(1, Math.max(0.5, (p.speed / p.tuning.topSpeed) * 2));
      if (p.direction > 0) {
        s.backward = amount;
        s.forward = 0;
      } else {
        s.forward = amount;
        s.backward = 0;
      }
    }
    // Recovered `I.filtered.steer` (3581-3589): the smoothed key axis.
    s.steer = Math.min(1, Math.max(-1, this.smoother.update(s.left - s.right, dt)));

    this.step(dt, input.autodrive ?? false, input.autodriveMode ?? null, true);
  }

  /**
   * The game's frame path: the vehicle input manager (`fd`) owns the signals
   * and the physics reads them directly (`I.signal`, `I.filtered.steer`,
   * `I.hasScreenAccel`, `I.hasScreenSteer`, `te.directSteer && I.hasGamepadInput`,
   * `Je.isCinecam`; `DevMidlineGenerator.7013ef99.js:7549-7653`). The
   * reconstruction's physics keeps its own signal object, so the values are
   * copied here, in the order `pe.update(e)` -> `H.update(e, t)` runs them.
   */
  updateManaged(dt: number, inputs: VehicleInputManager): void {
    if (!(dt > 0)) return;
    this.managedInputs = inputs;
    const s = this.physics.signal;
    const signal = inputs.signal;
    s.forward = signal.Forward;
    s.backward = signal.Backward;
    s.left = signal.Left;
    s.right = signal.Right;
    s.boost = signal.Boost > 0;
    s.handbrake = signal.Handbrake;
    s.steer = inputs.filtered.steer;
    s.screenAccel = inputs.hasScreenAccel;
    s.stickySteer = signal.StickySteer;
    s.hasScreenSteer = inputs.hasScreenSteer;
    s.directSteer = gamepadSettings.get("directSteer") && inputs.hasGamepadInput;
    s.isCinecam = cameraState.get("isCinecam");
    s.autodrive = signal.Autodrive > 0;
    // Autodrive itself is switched by the application (`Gt` -> `H.setAutodrive`).
    this.step(dt, this.physics.autodrive, null, false);
  }

  private step(dt: number, autodrive: boolean, autodriveMode: AutodriveMode | null, applyAutodrive: boolean): void {
    const p = this.physics;
    p.autodriveMode = autodriveMode ?? AUTODRIVE_MODES[gameplaySettings.get("autodriveMode")] ?? "full";
    // `L.autodriveSpeedFactor` is read live by the autodriver (6037) and has no
    // listener in the original, so the value is handed over every frame.
    p.autodriver.autodriveSpeedFactor = gameplaySettings.get("autodriveSpeedFactor");
    // The original's `H.setAutodrive` runs on the toggle, not every frame:
    // switching on initialises the autodriver.
    if (applyAutodrive && autodrive !== p.autodrive) this.setAutodrive(autodrive);

    p.update(dt);
    p.updateVehicleState(dt);
    this.updateVisuals();
    this.track();
    this.sync(dt);
  }

  /**
   * Recovered `Ec.setAutodrive` (14080-14083): the node's `inAutodrive` flag
   * and the controller's own autodriver.
   */
  setAutodrive(active: boolean): void {
    const p = this.physics;
    p.inAutodrive = active;
    if (active !== p.autodrive) p.setAutodrive(active);
    this.dash?.setAutodrive(active);
    this.bikeVisuals?.setAutodrive(active);
  }

  /** Recovered `updateVisuals` (8974-8989 / 8278-8293); the bike draws its own from `BikeVisuals`. */
  private updateVisuals(): void {
    if (isBikeSpec(this.currentSpec)) return;
    const p = this.physics;
    if (this.isInterior) this.updateDashScreen();
    const wheel = this.interiorObjects.steeringWheel;
    if (wheel) {
      const target = (gameplaySettings.get("wheelRotation") / 2) * DEG_TO_RAD * (-p.steer / p.tuning.maxSteer);
      const lerp = this.currentSpec.model.autodriveWheelLerp;
      wheel.rotation.x = p.inAutodrive ? wheel.rotation.x * (1 - lerp) + target * lerp : target;
    }
    // The brake lights follow the physics' own braking flags every frame.
    this.materials?.setBrakeLights(p.braking, p.softBraking);
  }

  /** Nearest centreline sample, for the road progress and the minimap. */
  private track(): void {
    const nearest = this.road.nearest(this.position, this.hint, 90);
    this.hint = nearest.index;
    this.roadIndex = nearest.index;
    this.roadDistance = nearest.distance;
  }

  /** Copy the physics state into the public fields and the visual model. */
  private sync(dt: number): void {
    const p = this.physics;
    this.heading = -p.orientation.y;
    this.speed = p.speed;
    this.lateralSpeed = p.velocity.x * -Math.sin(this.heading) + p.velocity.z * Math.cos(this.heading);
    this.yawRate = dt > 0 ? wrapAngle(p.orientation.y - this.prevYaw) / dt : 0;
    this.prevYaw = p.orientation.y;
    this.steer = isBikeSpec(this.currentSpec) ? (p as unknown as BikePhysics).steer : p.effectiveSteer;
    this.onRoad = p.onRoad;
    this.group.position.copy(p.position);
    this.group.quaternion.copy(p.quaternion);
    if (isBikeSpec(this.currentSpec)) {
      this.syncBike(p as unknown as BikePhysics);
      return;
    }
    for (let i = 0; i < this.wheels.length; i++) {
      const wheel = p.wheels[i];
      const pivot = this.wheels[i];
      const spinner = this.spinners[i];
      if (!wheel || !pivot || !spinner) continue;
      // `updateWheelWorldPos`: `position.y = axlePos.y + shockCompression`;
      // `updateWheelsPost`: the left wheels are yawed by PI, the front ones
      // additionally by the Ackermann angle, and spin about the axle.
      pivot.position.y = wheel.localY;
      if (i === 0) pivot.rotation.y = p.steerL + Math.PI;
      else if (i === 1) pivot.rotation.y = p.steerR;
      spinner.rotation.z = wheel.spin;
    }
  }

  /** The bike's two wheels are the physics wheels themselves (`Fi.initWheels`). */
  private syncBike(p: BikePhysics): void {
    if (this.bikeVisuals) {
      this.bikeVisuals.sync();
      return;
    }
    for (let i = 0; i < this.wheels.length && i < p.wheels.length; i++) {
      const pivot = this.wheels[i];
      const wheel = p.wheels[i];
      if (!pivot || !wheel) continue;
      pivot.position.copy(wheel.position);
      pivot.quaternion.copy(wheel.quaternion);
    }
  }

  /** Recovered `Ec.addListener` / `removeListener` for the `Reset` event. */
  addResetListener(listener: () => void): void {
    this.resetListeners.push(listener);
  }

  removeResetListener(listener: () => void): void {
    const index = this.resetListeners.indexOf(listener);
    if (index >= 0) this.resetListeners.splice(index, 1);
  }

  /** `Oi.reset()` has posed the car; re-acquire the road and redraw. */
  private afterReset(): void {
    const nearest = this.road.nearest(this.position, this.hint, this.road.fineNodes.length);
    this.hint = nearest.index;
    this.roadIndex = nearest.index;
    this.roadDistance = nearest.distance;
    // Recovered `Ec.onReset()` (14086-14094): the node's road state is cleared
    // before the "reset" event fires.
    const p = this.physics;
    p.onRoad = true;
    p.roadSide = 0;
    p.direction = 0;
    p.speed = 0;
    p.speedLerp = 0;
    // The page's `reset` listener calls `this.updateVehicleState(1)`
    // (`nodes/3.da2ad8c8.js:1154-1157`) for every vehicle type: with `e = 1`
    // the velocity, the previous velocity and the motion direction become 0.
    p.updateVehicleState(1);
    this.sync(0);
    if (!this.placing) {
      this.onReset?.();
      for (const listener of this.resetListeners) listener();
    }
  }

  /**
   * Mount the recovered model: the class's body, the shared wheel cloned four
   * times and its maps (`Coupe.init`, 8771-8818; `Coach.init`, 8075-8121).
   *
   * The loader assigns materials by mesh-name suffix, scales the wheel by
   * `wheelRadius` and shifts every wheel mesh inboard; the Coupe also lifts
   * the body by 0.02. The original model's rear axle is the origin, so the
   * body is shifted back by the CG-to-rear-axle distance.
   *
   * The cockpit-only parts (interior, dashboard, steering wheel) are hidden
   * unless the camera is inside the car (`updateInteriorVisibility`), so they
   * are not mounted here.
   */
  private buildOriginalModel(assets: VehicleAssets, materials: VehicleMaterials): void {
    const spec = this.currentSpec as VehicleSpec;
    const { metrics, model, layout } = spec;
    const body = assets.body;
    body.position.set(0, model.bodyLift, 0);
    body.frustumCulled = false;
    // `z.setOnObject` (2615-2620): the material is chosen by the mesh name and
    // only the `shadow` proxy casts into the shadow map. The body itself neither
    // casts nor receives shadow-map shadows; its shade comes from the
    // `shadow` uniform.
    materials.setOnObject(body);
    this.body.add(body);

    // Wheel geometry is authored at roughly 0.96 units; original scales it by
    // `metrics.wheelRadius`. Centre the asymmetric rim on its own axle.
    for (const [x, z] of wheelOffsets(spec)) {
      const pivot = new Group();
      pivot.position.set(x, metrics.wheelRadius, z);
      // Recovered `Oi`: the left wheels (z < 0) are yawed by PI so the rim faces
      // outboard (lines 6979-6995); without it the asymmetric tire offset pushes
      // the left wheel through the body while the right one tucks inward.
      if (z < 0) pivot.rotation.y = Math.PI;
      const spinner = new Group();
      pivot.add(spinner);
      const wheel = assets.wheel.clone(true);
      wheel.frustumCulled = false;
      materials.setOnObject(wheel);
      wheel.traverse((object) => {
        const mesh = object as Mesh;
        if (!mesh.isMesh) return;
        // Recovered loader shifts every wheel mesh inboard (8807 / 8110)
        // before scaling by the wheel radius.
        mesh.position.z -= metrics.wheelWidth * model.wheelInset;
        mesh.scale.setScalar(metrics.wheelRadius);
      });
      spinner.add(wheel);
      this.body.add(pivot);
      this.wheels.push(pivot);
      this.spinners.push(spinner);
    }

    this.addHeadlights(layout.headlightPos, layout.headlightTarget);

    this.exteriorObjects.body = body;
    if (assets.cockpit) this.mountCockpit(assets.cockpit, materials);
  }

  /**
   * Mount the cockpit (`Coupe.init`, 8819-8858; `Coach.init`, 8122-8239): the
   * interior, the dashboard with its canvas screen, and the steering wheel,
   * all parented to the vehicle node's container. They are shown only while
   * the camera is inside the car (`updateInteriorVisibility`).
   */
  private mountCockpit(cockpit: CockpitAssets, materials: VehicleMaterials): void {
    const { layout, model, tuning } = this.currentSpec as VehicleSpec;
    const interior = cockpit.interior;
    materials.setOnObject(interior);
    this.body.add(interior);
    this.interiorObjects.interior = interior;
    interior.frustumCulled = false;

    const dash = cockpit.dash;
    if (model.hasDashScreen && model.screenMesh && cockpit.icons) {
      const screen = new DashScreen(cockpit.icons, tuning.topSpeed, model.dashPowerNeedsTarget);
      const screenMesh = model.screenMesh;
      dash.traverse((object) => {
        const mesh = object as Mesh;
        if (!mesh.isMesh) return;
        if (mesh.name === screenMesh) {
          mesh.material = screen.material;
        } else {
          const material = new MeshLambertMaterial({ map: cockpit.dashMap, fog: false });
          materials.makeShadowMaterial(material);
          if (material.map) material.map.flipY = false;
          mesh.material = material;
          this.mountMaterials.push(material);
        }
      });
      this.dash = screen;
    } else {
      // `ft.init` (13645-13653): the drift's dash has no screen; like the
      // interior it takes its materials from the table by mesh name.
      materials.setOnObject(dash);
    }
    dash.position.set(layout.dashPos.x, layout.dashPos.y, layout.dashPos.z);
    this.body.add(dash);
    this.interiorObjects.dash = dash;
    dash.frustumCulled = false;

    const steeringWheel = cockpit.steer;
    materials.setOnObject(steeringWheel);
    steeringWheel.rotation.order = "YZX";
    steeringWheel.rotation.z = -layout.steeringWheelAngle;
    steeringWheel.position.set(layout.steeringWheelPos.x, layout.steeringWheelPos.y, layout.steeringWheelPos.z);
    this.interiorObjects.steeringWheel = steeringWheel;
    steeringWheel.frustumCulled = false;
    this.body.add(steeringWheel);

    this.cockpitMounted = true;
    this.setDriverSide(gameplaySettings.get("driverSide"));
    this.updateInteriorVisibility();
  }

  /** Recovered `setDriverSide` (8951-8962 / 8255-8266): the cockpit mirrors in z. */
  setDriverSide(side: DriverSide): void {
    if (isBikeSpec(this.currentSpec)) return;
    const { interior, steeringWheel, dash } = this.interiorObjects;
    if (!interior || !steeringWheel || !dash) return;
    const { steeringWheelPos, dashPos } = (this.currentSpec as VehicleSpec).layout;
    if (side === DriverSide.Left) {
      interior.scale.z = -1;
      steeringWheel.position.z = -steeringWheelPos.z;
      dash.position.z = -dashPos.z;
    } else {
      interior.scale.z = 1;
      steeringWheel.position.z = steeringWheelPos.z;
      dash.position.z = dashPos.z;
    }
  }

  /** Recovered `updateInteriorVisibility` (8963-8973 / 8267-8277). */
  updateInteriorVisibility(): void {
    if (isBikeSpec(this.currentSpec)) {
      this.bikeVisuals?.updateInteriorVisibility();
      return;
    }
    // Without the cockpit assets there is nothing to show from the inside, so
    // the exterior body stays visible.
    if (!this.cockpitMounted) return;
    const interior = this.isInterior;
    for (const object of Object.values(this.interiorObjects)) {
      if (object) object.visible = interior;
    }
    const wheel = this.interiorObjects.steeringWheel;
    if (wheel) wheel.visible = wheel.visible && gameplaySettings.get("showWheel");
    for (const object of Object.values(this.exteriorObjects)) {
      if (object) object.visible = !interior;
    }
    // `ft.updateInteriorVisibility` (13703-13709) only shows and hides the
    // parts; the classes with a dash screen also switch the fog off on the
    // plain body materials (8963-8973 / 8267-8277).
    if (this.dash) this.materials?.setInterior(interior);
  }

  /** Recovered `H.onCameraInteriorChanged`: the vehicle manager calls it when a profile is loaded. */
  readonly onCameraInteriorChanged = (): void => {
    this.updateInteriorVisibility();
  };

  private readonly onShowWheel = (): void => {
    this.updateInteriorVisibility();
  };

  private readonly onDriverSide = (side: DriverSide): void => {
    this.setDriverSide(side);
  };

  private updateDashScreen(): void {
    const p = this.physics;
    const inputs = this.managedInputs;
    if (!this.dash || !inputs) return;
    const state: DashState = {
      x: this.position.x,
      z: this.position.z,
      speed: p.speed,
      direction: p.direction,
      topSpeed: p.tuning.topSpeed,
      tuningAccel: p.tuning.accel,
      inputsAccel: p.inputs.accel,
      hasCruiseTarget: p.hasCruiseTarget,
      hasBoost: p.hasBoost,
      headlights: this.lightsOn,
      autodrive: p.autodrive,
      autodriverAccel: p.autodriver.inputs.accel,
      driveMode: p.driveMode,
      signalForward: inputs.signal.Forward,
      signalBackward: inputs.signal.Backward,
      toggledHandbrake: !!inputs.toggled.Handbrake,
      toggledStickySteer: !!inputs.toggled.StickySteer,
      odometerKm: this.odometerKm(),
    };
    this.dash.update(state, this.road);
  }

  /**
   * The stand-in used when the vehicle's assets are missing: boxes, cylinders
   * and lamps laid out by `spec.fallback`. The original has no such path.
   */
  private buildFallback(): void {
    const { fallback, metrics } = this.currentSpec;
    const parts = {
      paint: new MeshStandardMaterial({ color: 0xb7382e, roughness: 0.35, metalness: 0.35 }),
      glass: new MeshStandardMaterial({ color: 0x1c2733, roughness: 0.12, metalness: 0.6 }),
      trim: new MeshStandardMaterial({ color: 0x21252a, roughness: 0.55 }),
    };
    this.mountMaterials.push(parts.paint, parts.glass, parts.trim);

    for (const box of fallback.boxes) {
      const mesh = new Mesh(new BoxGeometry(box.size[0], box.size[1], box.size[2]), parts[box.part]);
      mesh.position.set(box.position[0], box.position[1], box.position[2]);
      mesh.castShadow = box.castShadow;
      mesh.receiveShadow = box.receiveShadow;
      this.body.add(mesh);
    }

    const wheelGeo = new CylinderGeometry(fallback.wheel.radius, fallback.wheel.radius, fallback.wheel.width, 16);
    wheelGeo.rotateX(Math.PI / 2);
    const wheelMat = new MeshStandardMaterial({ color: 0x15171a, roughness: 0.9 });
    const hubMat = new MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.3, metalness: 0.8 });
    this.mountMaterials.push(wheelMat, hubMat);

    for (const [x, z] of wheelOffsets(this.currentSpec)) {
      const pivot = new Group();
      pivot.position.set(x, metrics.wheelRadius, z);
      // Recovered `Oi`: the left wheels (z < 0) are yawed by PI so the rim faces
      // outboard (lines 6979-6995); without it the asymmetric tire offset pushes
      // the left wheel through the body while the right one tucks inward.
      if (z < 0) pivot.rotation.y = Math.PI;
      const spinner = new Group();
      const wheel = new Mesh(wheelGeo, wheelMat);
      wheel.castShadow = true;
      const hub = new Mesh(
        new CylinderGeometry(fallback.wheel.hubRadius, fallback.wheel.hubRadius, fallback.wheel.hubWidth, 10),
        hubMat,
      );
      hub.geometry.rotateX(Math.PI / 2);
      wheel.add(hub);
      spinner.add(wheel);
      pivot.add(spinner);
      this.body.add(pivot);
      this.wheels.push(pivot);
      this.spinners.push(spinner);
    }

    for (const side of [1, -1]) {
      const lampMaterial = new MeshStandardMaterial({
        color: 0xfff0c0,
        emissive: 0xffe9a8,
        emissiveIntensity: 0.25,
      });
      this.mountMaterials.push(lampMaterial);
      this.lampMaterials.push(lampMaterial);
      const lamp = new Mesh(new BoxGeometry(fallback.lamp.size[0], fallback.lamp.size[1], fallback.lamp.size[2]), lampMaterial);
      lamp.position.set(fallback.lamp.position[0], fallback.lamp.position[1], fallback.lamp.position[2] * side);
      this.body.add(lamp);

      const tailMaterial = new MeshStandardMaterial({
        color: 0x2a0808,
        emissive: 0xff2a1a,
        emissiveIntensity: 0.05,
      });
      this.mountMaterials.push(tailMaterial);
      this.tailMaterials.push(tailMaterial);
      const tail = new Mesh(new BoxGeometry(fallback.tail.size[0], fallback.tail.size[1], fallback.tail.size[2]), tailMaterial);
      tail.position.set(fallback.tail.position[0], fallback.tail.position[1], fallback.tail.position[2] * side);
      this.body.add(tail);
    }
    this.addHeadlights(fallback.headlightPos, fallback.headlightTarget);
  }

  private addHeadlights(position: Vec3Spec, target: Vec3Spec): void {
    // Recovered `Ec` (13961-13975, 6267-6271): two `SpotLight(0xFFFFFF, 10, 80,
    // 0.4, 0.75, 1.1)` under the vehicle node, the right one mirrored in z, at
    // `layout.headlightPos` aiming at `layout.headlightTarget`.
    for (const side of [-1, 1]) {
      const light = new SpotLight(0xffffff, 0, 80, 0.4, 0.75, 1.1);
      light.position.set(position.x, position.y, position.z * side);
      light.castShadow = false;
      const aim = new Object3D();
      aim.position.set(target.x, target.y, target.z * side);
      this.body.add(aim);
      light.target = aim;
      this.body.add(light);
      this.spotLights.push(light);
    }
  }

  /**
   * Recovered `Ec.setHeadlights(on, manual)` (14029-14038): the intensity factor
   * is 1 while the lights are on and 0 otherwise, and the lamp emissives follow
   * it. The style decides when they are on (`lights.headlights.on`).
   */
  setHeadlights(on: boolean, manual = false): void {
    // `(!e && !s && this.headlights && this.headlightsManual) || (…)`: a
    // style change cannot switch off lights the player switched on by hand.
    if (!on && !manual && this.lightsOn && this.headlightsManual) return;
    this.headlightsManual = (this.headlightsManual || manual) && on;
    this.lightsOn = on;
    this.headlightsIntensityFactor = on ? 1 : 0;
    this.setHeadlightIntensity(this.headlightsIntensity);
    this.onHeadlightsChange?.();
  }

  /** Recovered `Ec.setHeadlightColour(e = 16777205)` (14040-14046): both headlamps take the colour. */
  setHeadlightColour(colour = 16777205): void {
    this.headlightColour = colour;
    for (const light of this.spotLights) light.color.setHex(colour);
  }

  /**
   * Recovered `Ec.setHeadlightIntensity(e)` (14047-14055): the style's
   * `lights.headlights.intensity`, scaled by the on/off factor; the headlight
   * and rear-light materials take the factor as their emissive intensity.
   */
  setHeadlightIntensity(intensity: number): void {
    this.headlightsIntensity = intensity;
    for (const light of this.spotLights) light.intensity = intensity * this.headlightsIntensityFactor;
    this.materials?.setHeadlightIntensity(this.headlightsIntensityFactor);
    for (const material of this.lampMaterials) material.emissiveIntensity = this.headlightsIntensityFactor > 0 ? 1.8 : 0.25;
    for (const material of this.tailMaterials) material.emissiveIntensity = this.headlightsIntensityFactor * 0.75;
  }

  /** Recovered `Ec.setShadow(e)` (14066-14068): the shade on the car body. */
  setShadow(shadow: number): void {
    this.materials?.setShadow(shadow);
  }

  /**
   * Recovered `updateVehicleShadow` (`SettingsManager.a31845d6.js:16069-16095`):
   * beside the road the car's shade is the wall / tree shade of the nearest
   * road nodes, weighted by which side of the centreline the car is on; away
   * from the road it is the terrain's tree density. A car below sea level or in
   * the air fades the shade out. `shadowFactor` is the style's
   * `effects.shadowFactor` (`E8`).
   */
  updateShadow(treeDensity: (x: number, z: number) => number, shadowFactor: number): void {
    const p = this.position;
    const m = this.surface.fineLookupAt(p.x, p.z);
    const g0 = this.surface.roadWidth;
    let ms = 0;
    if (m.d < g0 + 10) {
      let md = m.d * 1.1;
      if (md > g0) md = g0;
      const ml = ((md / g0) * m.s) / 2 + 0.5;
      const sl = m.n.shadowLeft * (1 - m.t) + m.n.next!.shadowLeft * m.t;
      const sr = m.n.shadowRight * (1 - m.t) + m.n.next!.shadowRight * m.t;
      ms = sl * ml + sr * (1 - ml);
    } else {
      ms = treeDensity(p.x, p.z);
    }
    if (p.y < 4) {
      if (p.y < 0) ms = Math.min(1, p.y / -2);
      else ms = Math.min(ms, p.y / 4);
    }
    if (ms !== this.curVehicleShadow) {
      this.curVehicleShadow = ms;
      this.setShadow(ms * shadowFactor);
    }
  }

  /** Recovered `unsetVehicleShadow`: the car leaves the world. */
  unsetShadow(): void {
    this.setShadow(0);
  }

  dispose(): void {
    cameraState.removeListener("isInterior", this.onCameraInteriorChanged);
    cameraState.removeListener("isCinecam", this.onCameraInteriorChanged);
    gameplaySettings.removeListener("showWheel", this.onShowWheel);
    gameplaySettings.removeListener("driverSide", this.onDriverSide);
    vehicleSettings.removeListener("mode", this.onDriveModeChanged);
    this.clearModel();
    this.physics.destroy();
  }
}
