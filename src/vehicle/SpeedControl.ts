import type { ClassicVehicle } from "./ClassicVehicle";
import { gameplaySettings } from "../config/ControlSettings";
import { DIST_CONVERSION, SPEED_CONVERSION, SpeedControlMode, vehicleSettings } from "../config/VehicleSettings";
import type { SettingsStore } from "../config/SettingsStore";
import type { VehicleSettings } from "../config/VehicleSettings";

/**
 * Speed control (cruise control and speed limiter).
 *
 * Evidence:
 * - `updateSpeedControl` (`nodes/3.da2ad8c8.js:951-963`) turns the settings
 *   into the vehicle node's flags: `hasSpeedControl` (off in the touchscreen
 *   layout), `hasCruiseTarget` (cruise), `hasSpeedLimit` (max) and
 *   `speedControlTarget` in m/s, rounded to a multiple of 5 display units and
 *   written back as `speedControlTargetMS`.
 * - `Qp` / `Xp` (`DevMidlineGenerator.7013ef99.js:2896-2912`) step the target
 *   by 5 display units, clamped to 5 … `topSpeed * 3.6` km/h.
 * - The toggles: `Ye.set("speedControl", !Ye.speedControl)` on the J key
 *   (`nodes/3.da2ad8c8.js:1022`), the mode cycling on L (6561-6563) and on
 *   the label arrows (`Ce`, 20441-20443), I/K and the mouse wheel for the
 *   target (6559-6560, 1023-1027).
 *
 * The physics applies the flags in `handleInput` (7679-7698); the dash widget
 * reads the store (`nodes/3.da2ad8c8.js:20429-20437`).
 */
/**
 * The speed control is built once against the physics instance that exists
 * when the application starts and the application keeps that reference. When
 * the vehicle node swaps class (`Ec.setVehicle`, 13996-14031) the old
 * controller is destroyed and a new one takes over the node's speed-control
 * flags, so the speed control is pointed at the successor here; `resolve`
 * follows the chain to the current physics.
 */
const speedControlSuccessors = new WeakMap<object, object>();

export function retargetSpeedControl(previous: object, next: object): void {
  speedControlSuccessors.set(previous, next);
}

export class SpeedControl {
  constructor(
    private readonly vehicle: ClassicVehicle,
    private readonly settings: SettingsStore<VehicleSettings> = vehicleSettings,
  ) {
    // `ne.addListener("touchscreen" | "units", this.updateSpeedControl)`
    // (nodes/3.da2ad8c8.js:922-923).
    settings.addListener("speedControl", this.update);
    settings.addListener("speedControlTarget", this.update);
    settings.addListener("speedControlMode", this.update);
    gameplaySettings.addListener("units", this.update);
    gameplaySettings.addListener("touchscreen", this.update);
  }

  /** The physics now behind this speed control (follows class swaps). */
  private get activeVehicle(): ClassicVehicle {
    let vehicle: object = this.vehicle;
    for (let guard = 0; guard < 32; guard++) {
      const next = speedControlSuccessors.get(vehicle);
      if (!next || next === vehicle) break;
      vehicle = next;
    }
    return vehicle as ClassicVehicle;
  }

  /** Recovered `updateSpeedControl` (nodes/3.da2ad8c8.js:951-963). */
  readonly update = (): void => {
    const { settings } = this;
    const vehicle = this.activeVehicle;
    // Recovered `H.hasSpeedControl = Ye.speedControl && !ne.touchscreen`.
    vehicle.hasSpeedControl = settings.get("speedControl") && !gameplaySettings.get("touchscreen");
    vehicle.hasCruiseTarget = vehicle.hasSpeedControl && settings.get("speedControlMode") === SpeedControlMode.Cruise;
    vehicle.hasSpeedLimit = vehicle.hasSpeedControl && settings.get("speedControlMode") === SpeedControlMode.Max;
    const units = gameplaySettings.get("units");
    let target = settings.get("speedControlTarget") / 3.6;
    target *= SPEED_CONVERSION[units] ?? 3.6;
    target /= 5;
    target = Math.round(target);
    target *= 5;
    target /= SPEED_CONVERSION[units] ?? 3.6;
    vehicle.speedControlTarget = target;
    settings.set("speedControlTargetMS", target);
  };

  toggle(): void {
    this.settings.set("speedControl", !this.settings.get("speedControl"));
  }

  /** The L key: `speedControlMode = (speedControlMode + 1) % 2`. */
  toggleMode(): void {
    this.cycleMode(1);
  }

  /** The label arrows: `(speedControlMode + delta + 2) % 2`. */
  cycleMode(delta: number): void {
    this.settings.set("speedControlMode", ((this.settings.get("speedControlMode") + delta + 2) % 2) as SpeedControlMode);
  }

  /** Recovered `Qp` (2896-2902). */
  increase = (): void => {
    this.step(1);
  };

  /** Recovered `Xp` (2903-2912). */
  decrease = (): void => {
    this.step(-1);
  };

  /** The widget's readout: `Math.round(Math.round((target * units) / 5) * 5)`. */
  get displayTarget(): number {
    const conversion = DIST_CONVERSION[gameplaySettings.get("units")] ?? 1;
    return Math.round(Math.round((this.settings.get("speedControlTarget") * conversion) / 5) * 5);
  }

  dispose(): void {
    this.settings.removeListener("speedControl", this.update);
    this.settings.removeListener("speedControlTarget", this.update);
    this.settings.removeListener("speedControlMode", this.update);
    gameplaySettings.removeListener("units", this.update);
    gameplaySettings.removeListener("touchscreen", this.update);
  }

  private step(direction: 1 | -1): void {
    const current = this.settings.get("speedControlTarget");
    const step = 5 / (DIST_CONVERSION[gameplaySettings.get("units")] ?? 1);
    const next = Math.max(Math.min(this.activeVehicle.tuning.topSpeed * 3.6, current + direction * step), 5);
    this.settings.set("speedControlTarget", next);
  }
}
