import type { DriveMode } from "../vehicle/ClassicVehicle";
import { ConfigType } from "./ConfigMeta";
import type { ConfigMetaEntry } from "./ConfigMeta";
import { SettingsStore } from "./SettingsStore";

/**
 * The original's `Vehicle` settings group.
 *
 * Evidence (`DevMidlineGenerator.7013ef99.js`):
 * - `sd` (2914-2929): the defaults;
 * - `V = new Ve("Vehicle", sd, (l, i) => !(l == "type" && n.isLoading), …)`
 *   (2930-2935): the store; the vehicle type cannot change while the vehicle
 *   node is building a controller;
 * - `qe` (2893), `ad` (2936-2960) and `Bi` (13874-13881): the drive modes and
 *   the rows of the config panel's VEHICLE tab;
 * - `Ye.addListener("mode", H.setDriveMode.bind(H), !0)`
 *   (`nodes/3.da2ad8c8.js:916`): a drive mode change reaches the controller
 *   at once.
 *
 * The rest of `sd` (`seat`, `steerRotation`, `tuningConfig`, …) belongs to the
 * cockpit and the tuning UI, which the reconstruction does not have.
 */

/** Recovered `ys` (2894): cruise control holds a speed, max limits it. */
export enum SpeedControlMode {
  Cruise = 0,
  Max = 1,
}

/** Recovered `qe`: the drive mode. */
export enum DriveModeId {
  AWD = 0,
  FWD = 1,
  RWD = 2,
}

/** `qe` -> the physics' own mode names. */
export const DRIVE_MODES: Record<number, DriveMode> = {
  [DriveModeId.AWD]: "AWD",
  [DriveModeId.FWD]: "FWD",
  [DriveModeId.RWD]: "RWD",
};

/**
 * Recovered `Bi`: the vehicles the TYPE row offers, `{ key, readable, icon }`
 * for each controller, in the order of `rn` (`coupe` 0, `coach` 1, `bike` 2;
 * 13874-13880). The Coupe is `o(yt, "key", "coupe")`, `o(yt, "name", "Coupe")`
 * (9174-9175) with `o(Ke, "icon", "/img/ico_veh_coupe.svg")` (237); the Coach
 * is `o(ut, "key", "coach")`, `o(ut, "name", "Coach")`,
 * `o(ut, "icon", "/img/ico_veh_coach.svg")` (8478-8480); the bike is
 * `o(di, "key", "bike")`, `o(di, "name", "Bike")`,
 * `o(di, "icon", "/img/ico_veh_ebike.svg")` (11658-11661).
 *
 * `ad.type.options = Bi` (13880) is the same array: the unlock pushes the
 * drift vehicle onto the end of it in place (`offerDriftVehicle`), so the row
 * has one list whatever has been unlocked.
 */
export const VEHICLE_OPTIONS: VehicleOption[] = [
  { key: "coupe", readable: "Coupe", icon: "/img/ico_veh_coupe.svg" },
  { key: "coach", readable: "Coach", icon: "/img/ico_veh_coach.svg" },
  { key: "bike", readable: "Bike", icon: "/img/ico_veh_ebike.svg" },
];

/** One tile of the TYPE row. */
export interface VehicleOption {
  key: string;
  readable: string;
  icon: string;
}

/**
 * `Ja.subscribe((l) => { l && ((rn.drift = 3), Bi.push({ key: ui.key, readable: ui.name, icon: ui.icon })) })`
 * (13881-13885): once the Driftmas unlock has been given, the drift vehicle
 * (`o(ft, "key", "drift")`, `o(ft, "name", "DriftCoupe")`,
 * `o(ft, "icon", "/img/ico_veh_drift.svg")`, 13727-13729) is the TYPE row's
 * fourth tile, index 3, in every scene. The flag is only ever set, so the
 * tile is only ever added. Returns whether this call added it.
 */
export function offerDriftVehicle(): boolean {
  if (VEHICLE_OPTIONS.some((option) => option.key === "drift")) return false;
  VEHICLE_OPTIONS.push({ key: "drift", readable: "DriftCoupe", icon: "/img/ico_veh_drift.svg" });
  return true;
}

/** Recovered `ad`: the rows of the config panel's VEHICLE tab, in order. */
export const VEHICLE_CONFIG_META: Record<string, ConfigMetaEntry> = {
  type: {
    readable: "Vehicle type",
    label: "TYPE",
    type: ConfigType.Enum,
    default: 0,
    options: VEHICLE_OPTIONS,
  },
  mode: {
    readable: "Drive mode",
    label: "DRIVE MODE",
    type: ConfigType.Enum,
    default: DriveModeId.AWD,
    options: [
      { readable: "AWD", label: "AWD" },
      { readable: "FWD", label: "FWD" },
      { readable: "RWD", label: "RWD" },
    ],
    disabledForBike: true,
  },
};

/** Recovered `H.isLoading`: the vehicle node is building its controller. */
let vehicleLoading = false;

export function setVehicleLoading(loading: boolean): void {
  vehicleLoading = loading;
}

export interface VehicleSettings {
  /** `V.type`: the index into the vehicle list; the Coupe is 0. */
  type: number;
  /** `V.mode`: which axle is driven. */
  mode: DriveModeId;
  /** `V.speedControl`: the lock in the dash; off by default. */
  speedControl: boolean;
  speedControlMode: SpeedControlMode;
  /** `V.speedControlTarget`: the target in km/h. */
  speedControlTarget: number;
  /** `V.speedControlTargetMS`: the target in m/s, rounded to 5 display units. */
  speedControlTargetMS: number;
}

export const VEHICLE_SETTINGS_DEFAULTS: VehicleSettings = {
  type: 0,
  mode: DriveModeId.AWD,
  speedControl: false,
  speedControlMode: SpeedControlMode.Cruise,
  speedControlTarget: 60,
  speedControlTargetMS: 16.67,
};

/**
 * Recovered `R_` and `Fg` (`conifers.26f84295.js:25399-25400`), indexed by
 * `Ig = { KILOMETERS: 0, MILES: 1 }`: m/s to display speed, and km to display
 * distance. The reconstruction has no units setting and always uses index 0.
 */
export const UNITS = 0;
export const SPEED_CONVERSION = [3.6, 2.23694] as const;
export const DIST_CONVERSION = [1, 0.621371] as const;

/**
 * The original's module-level store `V`; it persists under
 * `localStorage["settings_Vehicle"]` (`settingsChanged("Vehicle")`,
 * `SettingsManager.a31845d6.js:34616-34619`).
 */
export const vehicleSettings = new SettingsStore<VehicleSettings>(VEHICLE_SETTINGS_DEFAULTS, "settings_Vehicle", {
  validate: (key) => !(key === "type" && vehicleLoading),
  sanitise: (_key, value) => value,
});
