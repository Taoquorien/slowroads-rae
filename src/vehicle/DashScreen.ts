import { CanvasTexture, LinearFilter, MeshLambertMaterial, SRGBColorSpace } from "three";
import type { DashIcons } from "../assets/vehicleAssets";
import { AutodriveMode, Units, gameplaySettings } from "../config/ControlSettings";
import { DIST_CONVERSION, SPEED_CONVERSION, SpeedControlMode, vehicleSettings } from "../config/VehicleSettings";
import type { RoadNode } from "../road/RoadNode";
import type { RoadPath } from "../road/RoadPath";
import type { DriveMode } from "./ClassicVehicle";

/**
 * The dashboard screen both vehicles share: the worm (the road ahead), the
 * speed and power arcs, the speed-control and autodrive badges, the odometer,
 * the clock and the status icons, drawn into a 512 × 512 canvas every other
 * frame.
 *
 * Evidence: `yt.updateWormPoints` / `yt.updateDashScreen`
 * (`DevMidlineGenerator.7013ef99.js:8992-9185`) and the Coach's copies
 * `ut.updateWormPoints` / `ut.updateDashScreen` (8294-8476), which differ from
 * the Coupe's in one place only: the power arc's cut-off (8383 against 9079).
 * The canvas, its gradients and its material (`init`, 8786-8820 / 8151-8210),
 * `ja` (2862-2875) and the icon table `Ne` (`ec`, 8648-8658). `K` is
 * `MeshLambertMaterial` (the bundle's export `f`, `conifers.26f84295.js:22343`).
 *
 * The canvas is cleared over the top 200 rows only; everything the screen
 * draws lies inside them.
 */

const TAU = Math.PI * 2;
/** `tc` / the speed arc's start angle `s`. */
const ARC_START = Math.PI * 0.75;
/** `Qs`: the power arc's start angle. */
const POWER_START = Math.PI;
/** `nr`: the sweep of a full arc. */
const ARC_SWEEP = Math.PI * 1.25;
/** `dt`: the arcs' centre height. */
const CENTRE_Y = 100;
/** `Ft` / `Yt`: the speed and power arc centres. */
const SPEED_X = 126;
const POWER_X = 386;
/** `ic` / `Xs`: the stroke width and the arc radius. */
const LINE_WIDTH = 10;
const RADIUS = 55 - LINE_WIDTH / 2;
/** `Ys`: the odometer's baseline. */
const ODOMETER_Y = 116;
/** `Zi` / `Qi`: the badge row and its offset from each arc centre. */
const BADGE_Y = CENTRE_Y + 54;
const BADGE_DX = 56;
/** `lr`: the badge and icon opacity. */
const BADGE_ALPHA = 0.65;
const DIM = "#f4f2ed66";
const TEXT = "#f4f2ed";
const GHOST = "#f4f2ed33";
/** `wormHorizon` (in road nodes) and `wormScale` (screen pixels per metre). */
const WORM_HORIZON = 14;
const WORM_SCALE = 0.4;
const DEG_TO_RAD = Math.PI / 180;

/** What the screen reads from the vehicle, the input manager and the stores. */
export interface DashState {
  /** `n.position`. */
  x: number;
  z: number;
  /** `n.speed` in m/s. */
  speed: number;
  /** `n.direction`. */
  direction: number;
  /** `n.tuning.topSpeed`. */
  topSpeed: number;
  /** `n.tuning.accel`. */
  tuningAccel: number;
  /** `this.inputs.accel`: the controller's own throttle command. */
  inputsAccel: number;
  /** `n.hasCruiseTarget`. */
  hasCruiseTarget: boolean;
  /** `n.hasBoost`. */
  hasBoost: boolean;
  /** `n.headlights`. */
  headlights: boolean;
  /** `this.autodrive`. */
  autodrive: boolean;
  /** `this.autodriver.inputs.accel`. */
  autodriverAccel: number;
  /** `this.driveMode`. */
  driveMode: DriveMode;
  /** `I.signal.Forward` / `I.signal.Backward`. */
  signalForward: number;
  signalBackward: number;
  /** `to` / `io`: the latched handbrake and the sticky-steer lock. */
  toggledHandbrake: boolean;
  toggledStickySteer: boolean;
  /** `eo`: the odometer in kilometres. */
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

export class DashScreen {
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

  /**
   * @param topSpeed `n.tuning.topSpeed`: the scale of the speed-control target tick (8726 / 8030).
   * @param dashPowerNeedsTarget `true` for the Coupe, whose power arc only
   *   snaps to zero while the target is zero too (9079); the Coach's snaps
   *   whenever the arc is below 0.01 (8383).
   */
  constructor(
    private readonly icons: DashIcons,
    private readonly topSpeed: number,
    private readonly dashPowerNeedsTarget: boolean,
  ) {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Dashboard canvas 2D context unavailable");
    canvas.width = 512;
    canvas.height = 512;
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.flipY = false;
    texture.minFilter = LinearFilter;
    texture.magFilter = LinearFilter;
    texture.generateMipmaps = false;
    // Not in TypeScript's canvas typings yet; Chrome, Safari and Firefox all
    // implement it.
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
    this.material = new MeshLambertMaterial({
      map: texture,
      emissiveMap: texture,
      emissive: 0xffffff,
      emissiveIntensity: 1,
      transparent: true,
      fog: false,
    });
    this.canvas = canvas;
    this.ctx = ctx;
    this.texture = texture;

    // The listeners the original registers in its constructor (8697-8706); the
    // base store calls each of them immediately.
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

  /** Recovered `onAutodrive` (8682-8684): `pi` is the autodrive store. */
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

  /** Recovered `updateWormPoints` (8992-9037). */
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
      this.wormTargetAngle = -(f + Math.PI / 2);
    } else {
      const S = -(s.a + Math.PI / 2);
      if (S - this.wormTargetAngle < -Math.PI) this.wormTargetAngle -= TAU;
      else if (S - this.wormTargetAngle > Math.PI) this.wormTargetAngle += TAU;
      this.wormTargetAngle = this.wormTargetAngle * 0.9 + 0.1 * -(f + Math.PI / 2);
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

  /** Recovered `updateDashScreen` (9038-9185). */
  update(state: DashState, road: RoadPath): void {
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
    // Power arc: the autodriver's throttle, the driver's keys or cruise control.
    e.beginPath();
    e.lineWidth = 8;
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
    if (this.dashPower < 0.01 && (!this.dashPowerNeedsTarget || target < 0.01)) this.dashPower = 0;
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
      const tick = start + this.scTargetProp * ARC_SWEEP;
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
    e.font = "12px Sono";
    e.fillStyle = TEXT;
    e.textAlign = "center";
    e.textBaseline = "middle";
    // `driveModeLabels[this.driveMode]`: the reconstruction's physics keeps the
    // label itself ("AWD" / "FWD" / "RWD") instead of the index.
    e.fillText(state.driveMode, right + half - gap, row);
    if (state.headlights) e.drawImage(this.icons.lights, right, row - half, size, size);
    e.globalAlpha = 1;
    this.texture.needsUpdate = true;
  }
}
