import { CanvasTexture, Group, LinearFilter, Mesh, MeshLambertMaterial, SRGBColorSpace } from "three";
import type { CockpitAssets, DashIcons, VehicleAssets } from "../assets/vehicleAssets";
import type { AudioManager } from "../audio/AudioManager";
import { AutodriveMode, Units, gameplaySettings } from "../config/ControlSettings";
import { DIST_CONVERSION, SPEED_CONVERSION, SpeedControlMode, vehicleSettings } from "../config/VehicleSettings";
import type { RoadNode } from "../road/RoadNode";
import type { RoadPath } from "../road/RoadPath";
import type { GroundSurface } from "../terrain/TerrainSurface";
import { BikePhysics } from "./BikePhysics";
import { BIKE_SPEC } from "./specs";
import { VehicleBase, setBikeVisualsFactory } from "./VehicleBase";
import type { BikeVisualContext, BikeVisualsLike } from "./VehicleBase";

/**
 * The bike's dashboard screen, a faithful port of `di.updateDashScreen` and
 * its `init` canvas setup (`DevMidlineGenerator.7013ef99.js:11324-11411,
 * 11479-11655`).
 *
 * It differs from the car dash (`DashScreen`) in shape and contents: the
 * arcs have radius 50 and stroke width 8, the power arc has no minimum-target
 * hold, there is no drive-mode label, and the screen material is a
 * `MeshLambertMaterial` *without* `fog: false` and with
 * `needsCameraPosition = true` (11354-11361). The original also writes the
 * stray `e.globalAlphaa = 1` after drawing the worm (11503); it is kept.
 *
 * The dashboard reads the node's fields (`n.speed`, `n.direction`,
 * `n.tuning`, `this.inputs`, `this.autodriver`) and the input manager's
 * signal/toggles; here the facade passes them in `BikeDashState`.
 */

const TAU = Math.PI * 2;
const HALF_PI = Math.PI / 2;
/** `xc`, `Ks`, `cr`, `ct`, `_t`, `qt`, `Sc`, `qs` (11144-11151). */
const ARC_START = Math.PI * 0.75;
const POWER_START = Math.PI;
const ARC_SWEEP = Math.PI * 1.25;
const CENTRE_Y = 100;
const SPEED_X = 126;
const POWER_X = 386;
const LINE_WIDTH = 10;
const RADIUS = 55 - LINE_WIDTH / 2;
/** `Js`: the odometer's baseline. */
const ODOMETER_Y = 116;
/** `Xi` / `Yi`: the badge row and offset from each arc centre. */
const BADGE_Y = CENTRE_Y + 54;
const BADGE_DX = 56;
const BADGE_ALPHA = 0.65;
const DIM = "#f4f2ed66";
const TEXT = "#f4f2ed";
const GHOST = "#f4f2ed33";
const WORM_HORIZON = 14;
const WORM_SCALE = 0.4;

/** What the bike screen reads from the node, the controller and the inputs. */
export interface BikeDashState {
  x: number;
  z: number;
  speed: number;
  direction: number;
  topSpeed: number;
  tuningAccel: number;
  inputsAccel: number;
  hasCruiseTarget: boolean;
  hasBoost: boolean;
  headlights: boolean;
  autodrive: boolean;
  autodriverAccel: number;
  signalForward: number;
  signalBackward: number;
  toggledHandbrake: boolean;
  toggledStickySteer: boolean;
  odometerKm: number;
}

/** Recovered `ja` (2862-2875): the vehicle's position along `node`'s span, 0..1. */
function spanProgress(x: number, z: number, node: RoadNode): number {
  const next = node.next;
  if (!next) return 0;
  const px = node.p.x;
  const pz = node.p.z;
  const nx = next.p.x;
  const nz = next.p.z;
  const lengthSq = (nx - px) * (nx - px) + (nz - pz) * (nz - pz);
  const t = ((x - px) * (nx - px) + (z - pz) * (nz - pz)) / lengthSq;
  return Number.isNaN(t) ? 0 : Math.max(Math.min(t, 1), 0);
}

export class BikeDashScreen {
  readonly canvas: HTMLCanvasElement;
  readonly texture: CanvasTexture;
  readonly material: MeshLambertMaterial;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly wormGradient: CanvasGradient;
  private readonly speedGradient: CanvasGradient;
  private readonly powerGradient: CanvasGradient;

  private speedConversion = 1;
  private distConversion = 1;
  private speedLabel = "KPH";
  private distLabel = "KM";
  /** `scActive` / `scMode` / `scTargetProp`, refreshed by `handleSpeedControl`. */
  private scActive = true;
  private scMode = "CRUISE";
  private scTargetProp = 0.5;
  /** `autodriveLabel` / `hasAutodrive`. */
  private autodriveLabel = "DRIVE";
  private hasAutodrive = false;
  private seenIndex = -10;
  private readonly wormPoints: Array<[number, number]> = [];
  private readonly wormPointsRight: Array<[number, number]> = [];
  private wormTargetAngle: number | null = null;
  /** `doUpdateScreen`: the screen redraws every other frame. */
  private doUpdateScreen = true;
  private dashPower = 0;
  private seenDist = 0;
  private seenDistZeroes = "";
  private seenDistSpaces = "";

  constructor(
    private readonly icons: DashIcons,
    private readonly topSpeed: number,
  ) {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Dashboard canvas 2D context unavailable");
    canvas.width = 512;
    canvas.height = 512;
    const texture = new CanvasTexture(canvas);
    // `Ea` is the bundle's CanvasTexture (same constructor as three's).
    texture.colorSpace = SRGBColorSpace;
    texture.flipY = false;
    texture.minFilter = LinearFilter;
    texture.magFilter = LinearFilter;
    texture.generateMipmaps = false;
    this.canvas = canvas;
    this.ctx = ctx;
    this.texture = texture;
    (ctx as CanvasRenderingContext2D & { fontVariantNumeric?: string }).fontVariantNumeric = "slashed-zero";
    this.wormGradient = ctx.createLinearGradient(0, 88, 0, 16);
    this.wormGradient.addColorStop(0.2, "#f4f2edff");
    this.wormGradient.addColorStop(1, "#f4f2ed00");
    this.speedGradient = ctx.createConicGradient(ARC_START - 0.01, SPEED_X, CENTRE_Y);
    this.speedGradient.addColorStop(0, "rgb(10, 105, 164)");
    this.speedGradient.addColorStop(0.3, "rgb(55, 192, 255)");
    this.speedGradient.addColorStop(0.5, "rgb(230, 205, 107)");
    this.speedGradient.addColorStop(0.6, "rgb(225, 120, 45)");
    this.powerGradient = ctx.createConicGradient(POWER_START - 0.01, POWER_X, CENTRE_Y);
    this.powerGradient.addColorStop(0, "rgb(23, 161, 60)");
    this.powerGradient.addColorStop(0.25, "rgb(90, 197, 88)");
    this.powerGradient.addColorStop(0.5, "rgb(245, 207, 55)");
    this.powerGradient.addColorStop(0.6, "rgb(225, 51, 45)");
    // `di.init` (11353-11361): `new K({ map, emissiveMap, emissive: 16777215,
    // emissiveIntensity: 1, transparent: true })` — no `fog: false` — and
    // `material.needsCameraPosition = true`.
    this.material = new MeshLambertMaterial({
      map: texture,
      emissiveMap: texture,
      emissive: 0xffffff,
      emissiveIntensity: 1,
      transparent: true,
    });
    (this.material as MeshLambertMaterial & { needsCameraPosition: boolean }).needsCameraPosition = true;

    // The listeners `di` registers in its constructor (11260-11268); the
    // store calls each of them immediately.
    gameplaySettings.addListener("units", this.onUnitsChanged);
    vehicleSettings.addListener("speedControl", this.handleSpeedControl);
    vehicleSettings.addListener("speedControlMode", this.handleSpeedControl);
    vehicleSettings.addListener("speedControlTargetMS", this.handleSpeedControl);
    gameplaySettings.addListener("autodriveMode", this.onAutodriveMode);
  }

  dispose(): void {
    gameplaySettings.removeListener("units", this.onUnitsChanged);
    vehicleSettings.removeListener("speedControl", this.handleSpeedControl);
    vehicleSettings.removeListener("speedControlMode", this.handleSpeedControl);
    vehicleSettings.removeListener("speedControlTargetMS", this.handleSpeedControl);
    gameplaySettings.removeListener("autodriveMode", this.onAutodriveMode);
    this.material.dispose();
    this.texture.dispose();
  }

  /** Recovered `di.onAutodrive` (11233-11235) through the store's listener. */
  setAutodrive(active: boolean): void {
    this.hasAutodrive = active;
  }

  private readonly onUnitsChanged = (): void => {
    const units = gameplaySettings.get("units");
    this.speedConversion = SPEED_CONVERSION[units] ?? 1;
    this.distConversion = DIST_CONVERSION[units] ?? 1;
    this.speedLabel = units === Units.Kilometers ? "KPH" : "MPH";
    this.distLabel = units === Units.Kilometers ? "KM" : "MILES";
    this.handleSpeedControl();
  };

  private readonly handleSpeedControl = (): void => {
    this.scActive = vehicleSettings.get("speedControl");
    if (this.scActive) {
      this.scMode = vehicleSettings.get("speedControlMode") === SpeedControlMode.Cruise ? "CRUISE" : "LIMIT";
      this.scTargetProp = vehicleSettings.get("speedControlTargetMS") / (this.topSpeed * 1.1);
    }
  };

  private readonly onAutodriveMode = (): void => {
    const mode = gameplaySettings.get("autodriveMode");
    if (mode === AutodriveMode.Full) this.autodriveLabel = "AUTODRIVE";
    else if (mode === AutodriveMode.Speed) this.autodriveLabel = "AUTOSPEED";
    else if (mode === AutodriveMode.Steer) this.autodriveLabel = "AUTOSTEER";
  };

  /** Recovered `di.updateWormPoints` (11462-11489). */
  private updateWormPoints(x: number, z: number, road: RoadPath): void {
    const e = spanProgress(x, z, road.vehicleNode);
    const first = road.vehicleNode.next;
    const second = first?.next;
    if (!first || !second) return;
    let s: RoadNode = first;
    const ax = second.p.x - s.p.x;
    const az = second.p.z - s.p.z;
    const rx = s.p.x + ax * e;
    const rz = s.p.z + az * e;
    const cx = 256;
    const cy = 80;
    const end = s.i + WORM_HORIZON;
    this.wormPoints.length = 0;
    this.wormPointsRight.length = 0;
    const f = s.a - s.da * e;
    if (this.wormTargetAngle === null) {
      this.wormTargetAngle = -(f + HALF_PI);
    } else {
      const S = -(s.a + HALF_PI);
      if (S - this.wormTargetAngle < -Math.PI) this.wormTargetAngle -= TAU;
      else if (S - this.wormTargetAngle > Math.PI) this.wormTargetAngle += TAU;
      this.wormTargetAngle = this.wormTargetAngle * 0.9 + 0.1 * -(f + HALF_PI);
    }
    const cos = Math.cos(this.wormTargetAngle);
    const sin = Math.sin(this.wormTargetAngle);
    while (s.i !== end) {
      const next: RoadNode | null = s.next;
      if (!next) break;
      const dx = next.p.x - s.p.x;
      const dz = next.p.z - s.p.z;
      const C = (s.p.x + dx * e - rx) * WORM_SCALE;
      const k = (s.p.z + dz * e - rz) * WORM_SCALE;
      const T = C * cos - k * sin;
      const P = C * sin + k * cos;
      const B = 40 + (-P / 90) * 30;
      if (Math.abs(T) > B || P < -66) break;
      this.wormPoints.push([T + cx, P + cy]);
      s = next;
    }
    this.seenIndex = road.vehicleIndex;
  }

  /** Recovered `di.updateDashScreen` (11490-11655). */
  update(state: BikeDashState, road: RoadPath): void {
    this.doUpdateScreen = !this.doUpdateScreen;
    if (!this.doUpdateScreen) return;
    const e = this.ctx;
    e.clearRect(0, 0, 512, 200);
    this.updateWormPoints(state.x, state.z, road);
    if (this.wormPoints.length) {
      e.strokeStyle = this.wormGradient;
      e.globalAlpha = 1;
      e.lineCap = "round";
      e.lineWidth = 6;
      e.beginPath();
      const first = this.wormPoints[0];
      if (first) e.moveTo(first[0], first[1]);
      for (const point of this.wormPoints) e.lineTo(point[0], point[1]);
      e.stroke();
      // Stray assignment in the original (`e.globalAlphaa = 1`, 11503); kept.
      (e as CanvasRenderingContext2D & { globalAlphaa: number }).globalAlphaa = 1;
      e.lineCap = "butt";
    }
    // Speed arc and readout.
    e.beginPath();
    e.lineWidth = 8;
    const start = Math.PI * 0.75;
    let proportion = Math.max(0, Math.min(1, state.speed / (state.topSpeed * 1.1)));
    if (proportion < 0.01) proportion = 0;
    e.strokeStyle = proportion === 1 ? "rgb(249, 63, 56)" : this.speedGradient;
    e.arc(SPEED_X, CENTRE_Y, RADIUS, start, start + proportion * ARC_SWEEP);
    e.stroke();
    e.font = "36px Sono";
    e.fillStyle = TEXT;
    e.textAlign = "center";
    e.textBaseline = "middle";
    e.fillText(String(Math.round(state.speed * this.speedConversion)), SPEED_X, CENTRE_Y);
    e.font = "12px Sono";
    e.fillStyle = DIM;
    e.textAlign = "center";
    e.textBaseline = "middle";
    e.fillText(this.speedLabel, SPEED_X, CENTRE_Y + 24);
    e.beginPath();
    e.lineWidth = 8;
    // Power arc: the autodriver's throttle, the driver's keys or cruise control.
    const autodrivePower =
      state.autodrive && gameplaySettings.get("autodriveMode") !== AutodriveMode.Steer
        ? state.autodriverAccel / state.tuningAccel
        : 0;
    let keyPower = 0;
    if (state.direction > 0) keyPower = Math.max(0, state.signalForward - state.signalBackward);
    else keyPower = Math.max(0, state.signalBackward - state.signalForward) * 0.33;
    let cruisePower = 0;
    if (state.hasCruiseTarget) cruisePower = state.inputsAccel / state.tuningAccel;
    const target = Math.min(1, Math.max(autodrivePower, keyPower, cruisePower));
    if (state.signalForward > this.dashPower) this.dashPower = this.dashPower * 0.8 + 0.2 * target;
    else this.dashPower = this.dashPower * 0.9 + 0.1 * target;
    if (this.dashPower < 0.01) this.dashPower = 0;
    e.arc(POWER_X, CENTRE_Y, RADIUS, POWER_START, POWER_START + this.dashPower * ARC_SWEEP);
    e.strokeStyle = state.hasBoost ? "rgb(225, 51, 45)" : this.powerGradient;
    e.stroke();
    if (state.hasBoost) e.drawImage(this.icons.boost, POWER_X - 18, CENTRE_Y - 18, 36, 36);
    else e.drawImage(this.icons.boostLine, POWER_X - 18, CENTRE_Y - 18, 36, 36);
    // Speed control: the mode badge, the padlock and the target tick.
    if (this.scActive) {
      e.globalAlpha = BADGE_ALPHA;
      e.font = "12px Sono";
      e.fillStyle = TEXT;
      e.textAlign = "center";
      e.textBaseline = "middle";
      e.fillText(this.scMode, SPEED_X + BADGE_DX, BADGE_Y);
      e.drawImage(this.icons.lock, SPEED_X + BADGE_DX - 13, BADGE_Y - 26, 26, 26);
      e.globalAlpha = 1;
      e.beginPath();
      e.lineWidth = 18;
      const tick = start + this.scTargetProp * Math.PI * 1.25;
      e.arc(SPEED_X, CENTRE_Y, RADIUS, tick - 0.025, tick + 0.025);
      e.strokeStyle = TEXT;
      e.stroke();
    }
    if (this.hasAutodrive) {
      e.globalAlpha = BADGE_ALPHA;
      e.font = "12px Sono";
      e.fillStyle = TEXT;
      e.textAlign = "center";
      e.textBaseline = "middle";
      e.fillText(this.autodriveLabel, POWER_X - BADGE_DX, BADGE_Y);
      e.drawImage(this.icons.autodrive, POWER_X - BADGE_DX - 13, BADGE_Y - 26, 26, 26);
      e.globalAlpha = 1;
    }
    // Odometer: the unread digits stay visible as ghost zeroes.
    const dist = Math.floor(state.odometerKm * this.distConversion) % 1e5;
    if (dist !== this.seenDist) {
      let zeroes = "";
      let spaces = "";
      if (dist < 1e4) {
        zeroes += "0";
        spaces += " ";
        if (dist < 1e3) {
          zeroes += "0";
          spaces += " ";
          if (dist < 100) {
            zeroes += "0";
            spaces += " ";
            if (dist < 10) {
              zeroes += "0";
              spaces += " ";
            }
          }
        }
      }
      zeroes += " ";
      if (dist >= 10) {
        zeroes += " ";
        if (dist >= 100) {
          zeroes += " ";
          if (dist >= 1e3) zeroes += " ";
        }
      }
      this.seenDist = dist;
      this.seenDistZeroes = zeroes;
      this.seenDistSpaces = spaces;
    }
    e.font = "22px Sono";
    e.fillStyle = GHOST;
    e.textAlign = "center";
    e.textBaseline = "middle";
    e.fillText(this.seenDistZeroes, 256, ODOMETER_Y);
    e.fillStyle = TEXT;
    e.fillText(this.seenDistSpaces + this.seenDist, 256, ODOMETER_Y);
    e.font = "12px Sono";
    e.fillStyle = DIM;
    e.textAlign = "center";
    e.textBaseline = "middle";
    e.fillText(this.distLabel, 256, ODOMETER_Y + 18);
    // Clock.
    const now = new Date();
    let hours: string | number = now.getHours();
    if (hours < 10) hours = `0${hours}`;
    let minutes: string | number = now.getMinutes();
    if (minutes < 10) minutes = `0${minutes}`;
    e.font = "12px Sono";
    e.fillStyle = TEXT;
    e.textAlign = "center";
    e.textBaseline = "middle";
    e.fillText(`${hours}:${minutes}`, 256, 173);
    // Status icons.
    e.globalAlpha = BADGE_ALPHA;
    const row = 162;
    const size = 20;
    const half = size / 2;
    const left = SPEED_X - 58 - half;
    const right = POWER_X + 58 - half;
    const gap = size + 18;
    if (state.toggledHandbrake) e.drawImage(this.icons.park, left, row - half, size, size);
    if (state.toggledStickySteer) e.drawImage(this.icons.steerLock, left + gap, row - half, size, size);
    if (state.headlights) e.drawImage(this.icons.lights, right, row - half, size, size);
    e.globalAlpha = 1;
    this.texture.needsUpdate = true;
  }
}

/**
 * The bike's mounted model: a faithful port of `di.init`, `onReady`,
 * `updateVisuals` and `updateInteriorVisibility`
 * (`DevMidlineGenerator.7013ef99.js:11296-11461`).
 *
 * - Body: `bike_main` scene, material per mesh name, `frustumCulled = false`.
 * - Wheels: `bike_wheel`, shifted inboard by 0.084 on z, scaled by
 *   `metrics.wheelRadius`, cloned for the rear; the physics wheel objects are
 *   these two scenes in the original. Here `sync` copies each physics wheel's
 *   `position` and `quaternion` onto them.
 * - Interior: `bike_interior` with `bike-dashboard-screen` replaced by the
 *   canvas material; `interiorObjects.interior`.
 * - Steering: `bike_interior_bars`, rotation order `ZYX`, initial
 *   `rotation.z = -layout.steeringWheelAngle`, at `layout.steeringWheelPos`;
 *   `interiorObjects.steeringWheel`.
 * - `updateVisuals`: dash screen while interior, brake lights, steering-bar
 *   lean `(0.6 * steer) / maxSteer` with the 0.8/0.2 autodrive smoothing.
 * - `updateInteriorVisibility`: interior objects follow `isInterior`,
 *   exterior objects its inverse; the steering bars also respect `showWheel`.
 *   Unlike the cars, the bike has no `setDriverSide` and never calls
 *   `materials.setInterior`.
 */
export class BikeVisuals implements BikeVisualsLike {
  private readonly materials: BikeVisualContext["materials"];
  private readonly physics: () => BikePhysics;
  private readonly road: () => RoadPath;
  private readonly isInterior: () => boolean;
  private readonly headlights: () => boolean;
  private readonly odometerKm: () => number;
  private readonly managedInputs: BikeVisualContext["managedInputs"];

  private body: Group | null = null;
  private frontWheelObj: Group | null = null;
  private rearWheelObj: Group | null = null;
  private interior: Group | null = null;
  private steeringWheel: Group | null = null;
  private screen: BikeDashScreen | null = null;
  private ready = false;

  constructor(context: BikeVisualContext) {
    const { assets, materials, container, spec } = context;
    this.materials = materials;
    this.physics = context.physics;
    this.road = context.road;
    this.isInterior = context.isInterior;
    this.headlights = context.headlights;
    this.odometerKm = context.odometerKm;
    this.managedInputs = context.managedInputs;

    // Body (`di.init`, 11307-11323).
    const body = assets.body;
    materials.setOnObject(body);
    body.frustumCulled = false;
    container.add(body);
    this.body = body;

    // Wheels (11324-11338).
    const front = assets.wheel.clone(true);
    materials.setOnObject(front);
    front.traverse((object) => {
      const mesh = object as Mesh;
      if (!mesh.isMesh) return;
      mesh.position.z -= 0.084;
      mesh.scale.set(spec.metrics.wheelRadius, spec.metrics.wheelRadius, spec.metrics.wheelRadius);
    });
    front.frustumCulled = false;
    const rear = front.clone(true);
    this.frontWheelObj = front;
    this.rearWheelObj = rear;
    container.add(front);
    container.add(rear);

    // Interior and its canvas screen (11339-11376).
    const cockpit: CockpitAssets | null = assets.cockpit;
    if (cockpit) {
      const interior = cockpit.interior;
      materials.setOnObject(interior);
      interior.traverse((object) => {
        if (object.name === spec.model.screenMesh && cockpit.icons) {
          const mesh = object as Mesh;
          if (!mesh.isMesh) return;
          this.screen = new BikeDashScreen(cockpit.icons, spec.tuning.topSpeed);
          mesh.material = this.screen.material;
        }
      });
      interior.frustumCulled = false;
      container.add(interior);
      this.interior = interior;

      // Steering bars (11377-11393).
      const steering = cockpit.steer;
      materials.setOnObject(steering);
      steering.rotation.order = "ZYX";
      steering.rotation.z = -spec.layout.steeringWheelAngle;
      steering.position.set(
        spec.layout.steeringWheelPos.x,
        spec.layout.steeringWheelPos.y,
        spec.layout.steeringWheelPos.z,
      );
      steering.frustumCulled = false;
      container.add(steering);
      this.steeringWheel = steering;
    }
    this.ready = true;
    // `di.onReady` (11414-11430): initial autodrive state and visibility.
    this.screen?.setAutodrive(this.physics().inAutodrive);
    this.updateInteriorVisibility();
  }

  /** Copy the physics wheel transforms onto the two wheel scenes. */
  sync(): void {
    if (!this.ready) return;
    const p = this.physics();
    if (this.frontWheelObj) {
      this.frontWheelObj.position.copy(p.wheelF.position);
      this.frontWheelObj.quaternion.copy(p.wheelF.quaternion);
    }
    if (this.rearWheelObj) {
      this.rearWheelObj.position.copy(p.wheelR.position);
      this.rearWheelObj.quaternion.copy(p.wheelR.quaternion);
    }
  }

  /** Recovered `di.updateVisuals` (11447-11461). */
  updateVisuals(): void {
    if (!this.ready) return;
    const p = this.physics();
    if (this.isInterior() && this.screen) this.screen.update(this.dashState(p), this.road());
    this.materials.setBrakeLights(p.braking, p.softBraking);
    if (this.steeringWheel) {
      const target = (0.6 * p.steer) / p.tuning.maxSteer;
      if (p.inAutodrive) this.steeringWheel.rotation.y = this.steeringWheel.rotation.y * 0.8 + target * 0.2;
      else this.steeringWheel.rotation.y = target;
    }
  }

  setAutodrive(active: boolean): void {
    this.screen?.setAutodrive(active);
  }

  /** Recovered `di.updateInteriorVisibility` (11442-11446). */
  updateInteriorVisibility(): void {
    if (!this.ready) return;
    const interior = this.isInterior();
    if (this.interior) this.interior.visible = interior;
    if (this.steeringWheel) {
      this.steeringWheel.visible = interior;
      this.steeringWheel.visible = this.steeringWheel.visible && gameplaySettings.get("showWheel");
    }
    if (this.body) this.body.visible = !interior;
    if (this.frontWheelObj) this.frontWheelObj.visible = !interior;
    if (this.rearWheelObj) this.rearWheelObj.visible = !interior;
  }

  dispose(): void {
    this.screen?.dispose();
    this.screen = null;
    this.ready = false;
    this.body = null;
    this.frontWheelObj = null;
    this.rearWheelObj = null;
    this.interior = null;
    this.steeringWheel = null;
  }

  private dashState(p: BikePhysics): BikeDashState {
    const inputs = this.managedInputs();
    return {
      x: p.position.x,
      z: p.position.z,
      speed: p.speed,
      direction: p.direction,
      topSpeed: p.tuning.topSpeed,
      tuningAccel: p.tuning.accel,
      inputsAccel: p.inputs.accel,
      hasCruiseTarget: p.hasCruiseTarget,
      hasBoost: p.hasBoost,
      headlights: this.headlights(),
      autodrive: p.autodrive,
      autodriverAccel: p.autodriver.inputs.accel,
      signalForward: inputs?.signal.Forward ?? p.signal.forward,
      signalBackward: inputs?.signal.Backward ?? p.signal.backward,
      toggledHandbrake: !!inputs?.toggled.Handbrake,
      toggledStickySteer: !!inputs?.toggled.StickySteer,
      odometerKm: this.odometerKm(),
    };
  }
}

/** The bike vehicle (`di`, 11154-11661): `VehicleBase` driving `BikePhysics`. */
export class Bike extends VehicleBase {
  constructor(surface: GroundSurface, road: RoadPath, assets: VehicleAssets | null = null, audio: AudioManager | null = null) {
    super(surface, road, assets, BIKE_SPEC, audio);
  }
}

// Register the bike's visual model with the vehicle node (`Bike.ts` is loaded
// before any bike is created: the registry imports it).
setBikeVisualsFactory((context) => new BikeVisuals(context));
