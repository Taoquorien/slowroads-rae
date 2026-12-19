import { ConfigType } from "./ConfigMeta";
import { isMobileDevice, isTouchCapable } from "./GraphicsSettings";
import { touchCapable } from "./LiveState";
import { SettingsStore } from "./SettingsStore";
import { GAMEPAD_META, GAMEPLAY_META, KEYBOARD_META, MOUSE_META } from "./settingsMeta";
import { inRange, metaRules, roundTo } from "./settingsRules";

/**
 * The original's control-related settings groups.
 *
 * Evidence (`conifers.26f84295.js` unless noted):
 * - `ji = new nr("Gameplay", Ze, …)` (25410-25452): the "Gameplay" store. The
 *   page controller imports it as `ne` and the vehicle code as `L`.
 * - `Hs = new nr("Mouse", cn, …)` (25041-25165): the "Mouse" store, imported
 *   as `st` by the page controller and as `le` by the vehicle input manager.
 * - `ye = new Ve("Keys", St, …)` and `te = new Ve("Gamepad", tt, …)`
 *   (`DevMidlineGenerator.7013ef99.js:2987-2998, 3077-3090, 3162-3290`).
 * - `Je = new Ve("Camera", gd)` (`DevMidlineGenerator.7013ef99.js:3282-3290`):
 *   the camera's own small state store (`isCinecam`, `isInterior`).
 *
 * Every store persists under `localStorage["settings_" + name]`, exactly like
 * the original's `nr` / `Ve` base class (`SettingsStore`), and validates and
 * sanitises through the row metadata of the settings menu (`settingsRules`).
 */

/** `Ig` (25396). */
export enum Units {
  Kilometers = 0,
  Miles = 1,
}

/** `Bg` (25402): the lane autodrive uses. */
export enum DriveLane {
  Left = 0,
  Right = 1,
  Center = 2,
  Auto = 3,
}

/** `Ng` (25403). */
export enum RoadWidth {
  Auto = 0,
  Narrow = 1,
  Regular = 2,
  Wide = 3,
}

/** `zg` (25404). */
export enum OdometerMode {
  Total = 0,
  Road = 1,
}

/** `Hg` (25405). */
export enum AutodriveMode {
  Full = 0,
  Speed = 1,
  Steer = 2,
}

/** `Vg` (25406). */
export enum DriverSide {
  Left = 0,
  Right = 1,
  Auto = 2,
}

/** `Ug` (25398). */
export enum ShowUpcomingRoad {
  Always = 0,
  Manual = 1,
  Never = 2,
}

export interface GameplaySettings {
  units: Units;
  driveLane: DriveLane;
  roadWidth: RoadWidth;
  odomMode: OdometerMode;
  /** Index into `CAMERA_MODE_NAMES` (`Vr`, `nodes/3.da2ad8c8.js:242`). */
  cameraMode: number;
  fullscreen: boolean;
  pauseOnMenu: boolean;
  pauseOnUnfocus: boolean;
  touchscreen: boolean;
  showDebug: boolean;
  barriersDisabled: boolean;
  showUpcomingRoad: ShowUpcomingRoad;
  hideUI: boolean;
  verticalFov: number;
  steerAssist: number;
  autodriveMode: AutodriveMode;
  autodriveSpeedFactor: number;
  softBrakeForce: number;
  speedFactor: number;
  gripFactor: number;
  showWheel: boolean;
  /** Steering wheel lock-to-lock range in degrees (visual only). */
  wheelRotation: number;
  seatPosition: number;
  seatHeight: number;
  driverSide: DriverSide;
  showInteriorHud: boolean;
  hudPosition: number;
  hidePromo: boolean;
}

/**
 * Recovered `Ze.touchscreen = js && Ks.value` (`conifers.26f84295.js:25421`):
 * `js` is the mobile user-agent test and `Ks.value` is `Dg()` (touch points).
 * A first visit on a mobile touch device starts with the touch layout; a
 * stored choice wins, because the settings manager loads the saved group over
 * the defaults.
 */
const TOUCHSCREEN_DEFAULT = isMobileDevice() && isTouchCapable();

/** Recovered `Ze` (25410-25437). */
export const GAMEPLAY_DEFAULTS: GameplaySettings = {
  units: Units.Kilometers,
  driveLane: DriveLane.Left,
  roadWidth: RoadWidth.Auto,
  odomMode: OdometerMode.Total,
  cameraMode: 0,
  fullscreen: false,
  pauseOnMenu: true,
  pauseOnUnfocus: false,
  touchscreen: TOUCHSCREEN_DEFAULT,
  showDebug: false,
  barriersDisabled: false,
  showUpcomingRoad: ShowUpcomingRoad.Always,
  hideUI: false,
  verticalFov: 68,
  steerAssist: 0.8,
  autodriveMode: AutodriveMode.Full,
  autodriveSpeedFactor: 0.8,
  softBrakeForce: 0,
  speedFactor: 1,
  gripFactor: 1,
  showWheel: true,
  wheelRotation: 900,
  seatPosition: 0.5,
  seatHeight: 0.5,
  driverSide: DriverSide.Right,
  showInteriorHud: false,
  hudPosition: 0,
  hidePromo: false,
};

/**
 * The original's module-level `ji`; it persists under
 * `localStorage["settings_Gameplay"]`.
 *
 * Validation (`conifers.26f84295.js:25442-25449`): the range rows of the
 * `vehicle` and `interior` sections must be in range — `speedFactor` only has
 * to be at least its minimum; everything else is accepted. Sanitising
 * (25450-25458): `verticalFov` becomes an integer clamped to 40..80, the
 * `interior` range rows are rounded to their precision (`wheelRotation` to a
 * multiple of 90 first), `touchscreen` becomes a boolean and is copied into
 * the touch-capability store, the rest is kept.
 */
export const gameplaySettings = new SettingsStore<GameplaySettings>(GAMEPLAY_DEFAULTS, "settings_Gameplay", {
  validate: (key, value) => {
    const vehicle = GAMEPLAY_META.vehicle?.[key as string];
    if (vehicle && typeof vehicle === "object" && vehicle.type === ConfigType.Range) {
      return inRange(value, vehicle.min ?? 0, key === "speedFactor" ? 1e6 : (vehicle.max ?? 0));
    }
    const interior = GAMEPLAY_META.interior?.[key as string];
    if (interior && typeof interior === "object" && interior.type === ConfigType.Range) {
      return inRange(value, interior.min ?? 0, interior.max ?? 0);
    }
    return true;
  },
  sanitise: (key, value) => {
    if (key === "verticalFov") return Math.max(Math.min(80, Number.parseInt(value as unknown as string)), 40) as never;
    const interior = GAMEPLAY_META.interior?.[key as string];
    if (interior && typeof interior === "object" && interior.type === ConfigType.Range) {
      const rounded = key === "wheelRotation" ? Math.round((value as number) / 90) * 90 : value;
      return roundTo(rounded, interior.precision) as never;
    }
    if (key === "touchscreen") {
      touchCapable.set(!!value);
      return !!value as never;
    }
    return value;
  },
});


/** The mouse buttons the "Mouse" store can bind (`lc`, 25041-25055). */
export type MouseAction =
  | "Forward"
  | "Backward"
  | "Left"
  | "Right"
  | "Boost"
  | "Reset"
  | "CameraMode"
  | "NextScene"
  | "PrevScene"
  | "Handbrake"
  | "Headlights"
  | "Mute"
  | "Pause";

/** Recovered `lc` (25041-25055): mouse button index per action, `null` = unbound. */
export const MOUSE_MAPPING_DEFAULTS: Record<MouseAction, number | null> = {
  Forward: 0,
  Backward: 2,
  Left: null,
  Right: null,
  Boost: null,
  Reset: null,
  CameraMode: null,
  NextScene: null,
  PrevScene: null,
  Handbrake: null,
  Headlights: null,
  Mute: null,
  Pause: null,
};

export interface MouseSettings {
  /** "Enable mouse control": the mouse position steers. */
  useMouse: boolean;
  /** Width of the steer bar as a fraction of the screen width. */
  steerBarWidth: number;
  /** 0 hold, 1 toggle (`clickInputMode`). */
  clickInputMode: number;
  accelFactor: number;
  showSteerIndicator: boolean;
  smoothing: number;
  linearity: number;
  doubleClickBoost: boolean;
  doubleClickInterval: number;
  /** The smoothed mouse steer, written by the input manager for the steer bar. */
  currentSteer: number;
  mapping: Record<MouseAction, number | null>;
}

/** Recovered `cn` (25056-25069). */
export const MOUSE_DEFAULTS: MouseSettings = {
  useMouse: false,
  steerBarWidth: 0.5,
  clickInputMode: 0,
  accelFactor: 0.8,
  showSteerIndicator: true,
  smoothing: 0.2,
  linearity: 0.5,
  doubleClickBoost: true,
  doubleClickInterval: 0.15,
  currentSteer: 0,
  mapping: { ...MOUSE_MAPPING_DEFAULTS },
};

/**
 * The original's `Hs` (`st` / `le`); it persists under
 * `localStorage["settings_Mouse"]`. `mapping` passes as given, `currentSteer`
 * is clamped to -1..1, the rows of the Mouse tab are range-checked and the
 * range rows rounded to their precision (`conifers.26f84295.js:25152-25177`).
 */
export const mouseSettings = new SettingsStore<MouseSettings>(MOUSE_DEFAULTS, "settings_Mouse", {
  ...metaRules<MouseSettings>(MOUSE_META.settings ?? {}, {
    alwaysValid: ["mapping"],
    fallback: (key, value) =>
      key === "currentSteer"
        ? { valid: true, sanitised: Math.max(Math.min(1, value as number), -1) }
        : { valid: false },
  }),
});

/** Recovered `Hs.updateMapping` (25178-25180): fills in the actions a saved mapping lacks, silently. */
export function updateMouseMapping(): void {
  mouseSettings.set("mapping", { ...MOUSE_MAPPING_DEFAULTS, ...mouseSettings.get("mapping") }, true);
}

/** The keys the "Keys" store can bind (`Za`, `DevMidlineGenerator.7013ef99.js:2957-2985`). */
export type KeyAction =
  | "Forward"
  | "Backward"
  | "Left"
  | "Right"
  | "Boost"
  | "Reset"
  | "CameraMode"
  | "NextScene"
  | "PrevScene"
  | "Autodrive"
  | "AutodriveMode"
  | "Handbrake"
  | "ToggleHandbrake"
  | "Headlights"
  | "StickySteer"
  | "Mute"
  | "Pause"
  | "ToggleUI"
  | "ToggleSpeedControl"
  | "IncSpeedControl"
  | "DecSpeedControl"
  | "ToggleSpeedControlMode"
  | "ToggleCinecam"
  | "ToggleDebug"
  | "CameraLeft"
  | "CameraRight"
  | "CameraUp"
  | "CameraDown";

/** Recovered `Za` (2957-2985): `KeyboardEvent.code` per action. */
export const KEY_MAPPING_DEFAULTS: Record<KeyAction, string> = {
  Forward: "KeyW",
  Backward: "KeyS",
  Left: "KeyA",
  Right: "KeyD",
  Boost: "ShiftLeft",
  Reset: "KeyR",
  CameraMode: "KeyC",
  NextScene: "KeyE",
  PrevScene: "KeyQ",
  Autodrive: "KeyF",
  AutodriveMode: "KeyG",
  Handbrake: "Space",
  ToggleHandbrake: "KeyB",
  Headlights: "KeyH",
  StickySteer: "KeyV",
  Mute: "KeyM",
  Pause: "KeyP",
  ToggleUI: "KeyU",
  ToggleSpeedControl: "KeyJ",
  IncSpeedControl: "KeyI",
  DecSpeedControl: "KeyK",
  ToggleSpeedControlMode: "KeyL",
  ToggleCinecam: "KeyT",
  ToggleDebug: "F4",
  CameraLeft: "Numpad4",
  CameraRight: "Numpad6",
  CameraUp: "Numpad8",
  CameraDown: "Numpad2",
};

export interface KeySettings {
  /** 0 hold, 1 toggle (`toggleBoost`). */
  toggleBoost: number;
  doubleTapBoost: boolean;
  /** 1 soft, 0 quick (`softSteer`); the label order is ["Quick", "Soft"]. */
  softSteer: number;
  steerSpeed: number;
  recenterSpeed: number;
  /** 0 hold, 1 toggle (`lockedSteerMode`). */
  lockedSteerMode: number;
  lockedSteerSpeed: number;
  accelFactor: number;
  mapping: Record<KeyAction, string>;
}

/** Recovered `St` (2987-2998). */
export const KEY_DEFAULTS: KeySettings = {
  toggleBoost: 0,
  doubleTapBoost: true,
  softSteer: 1,
  steerSpeed: 1,
  recenterSpeed: 1.2,
  lockedSteerMode: 0,
  lockedSteerSpeed: 0.6,
  accelFactor: 0.8,
  mapping: { ...KEY_MAPPING_DEFAULTS },
};

/**
 * The original's `ye`; it persists under `localStorage["settings_Keys"]`.
 * `mapping` passes as given; a key that is not a row of the Keyboard tab is
 * rejected (`DevMidlineGenerator.7013ef99.js:3064-3087`).
 */
export const keySettings = new SettingsStore<KeySettings>(
  KEY_DEFAULTS,
  "settings_Keys",
  metaRules<KeySettings>(KEYBOARD_META.settings ?? {}, { alwaysValid: ["mapping"] }),
);

/** Recovered `ye.updateMapping` (3088-3090). */
export function updateKeyMapping(): void {
  keySettings.set("mapping", { ...KEY_MAPPING_DEFAULTS, ...keySettings.get("mapping") }, true);
}

/** `ke` (3144): the two gamepad binding kinds. */
export enum GamepadBindingType {
  Button = 0,
  Axis = 1,
}

export interface GamepadBinding {
  type: GamepadBindingType;
  index: number;
  sign?: number;
  max?: number;
  mode?: number;
}

/** The gamepad actions (`Qa`, 3146-3161). */
export type GamepadAction =
  | "Forward"
  | "Backward"
  | "Left"
  | "Right"
  | "Boost"
  | "Reset"
  | "CameraMode"
  | "NextScene"
  | "PrevScene"
  | "Autodrive"
  | "AutodriveMode"
  | "Handbrake"
  | "ToggleHandbrake"
  | "Headlights"
  | "ToggleSpeedControl"
  | "ToggleSpeedControlMode"
  | "IncSpeedControl"
  | "DecSpeedControl"
  | "Mute"
  | "Pause"
  | "ToggleUI"
  | "CameraLeft"
  | "CameraRight"
  | "CameraUp"
  | "CameraDown";

const button = (index: number): GamepadBinding => ({ type: GamepadBindingType.Button, index });
const axis = (index: number, sign: number): GamepadBinding => ({ type: GamepadBindingType.Axis, index, sign, max: 1 });

/** Recovered `Qa` (3146-3161): standard-mapping buttons and axes. */
export const GAMEPAD_MAPPING_DEFAULTS: Record<GamepadAction, GamepadBinding | null> = {
  Forward: button(7),
  Backward: button(6),
  Left: axis(0, -1),
  Right: axis(0, 1),
  Boost: button(1),
  Reset: button(3),
  CameraMode: button(12),
  NextScene: button(15),
  PrevScene: button(14),
  Autodrive: button(0),
  AutodriveMode: null,
  Handbrake: button(5),
  ToggleHandbrake: button(4),
  Headlights: button(13),
  ToggleSpeedControl: null,
  ToggleSpeedControlMode: null,
  IncSpeedControl: null,
  DecSpeedControl: null,
  Mute: null,
  Pause: null,
  ToggleUI: null,
  CameraLeft: null,
  CameraRight: null,
  CameraUp: null,
  CameraDown: null,
};

export interface GamepadSettings {
  steerSmoothing: number;
  linearity: number;
  /** Axis deadzone in percent. */
  deadzone: number;
  /** "Auto-boost at max throttle". */
  autoBoost: boolean;
  controllerIndex: number;
  controllerIndexWasSet: boolean;
  steerRange: number;
  /** Wheel mode: no steer filtering at all. */
  directSteer: boolean;
  brakeSense: number;
  mapping: Record<GamepadAction, GamepadBinding | null>;
}

/** Recovered `tt` (3162-3172). */
export const GAMEPAD_DEFAULTS: GamepadSettings = {
  steerSmoothing: 0.3,
  linearity: 0.25,
  deadzone: 5,
  autoBoost: false,
  controllerIndex: 0,
  controllerIndexWasSet: false,
  steerRange: 0.8,
  directSteer: false,
  brakeSense: 2,
  mapping: { ...GAMEPAD_MAPPING_DEFAULTS },
};

/**
 * The original's `te`; it persists under `localStorage["settings_Gamepad"]`.
 * `mapping` passes as given; a key that is not a row of the Controller tab is
 * valid when the group defines it (`DevMidlineGenerator.7013ef99.js:3255-3278`).
 */
export const gamepadSettings = new SettingsStore<GamepadSettings>(
  GAMEPAD_DEFAULTS,
  "settings_Gamepad",
  metaRules<GamepadSettings>(GAMEPAD_META.settings ?? {}, { alwaysValid: ["mapping"], defaults: GAMEPAD_DEFAULTS }),
);

/** Recovered `te.updateMapping` (3279-3281). */
export function updateGamepadMapping(): void {
  gamepadSettings.set("mapping", { ...GAMEPAD_MAPPING_DEFAULTS, ...gamepadSettings.get("mapping") }, true);
}

export interface CameraState {
  smoothing: number;
  near: number;
  fov: number;
  mode: number;
  isCinecam: boolean;
  isInterior: boolean;
}

/** Recovered `gd` (3282-3289). */
export const CAMERA_STATE_DEFAULTS: CameraState = {
  smoothing: 0.3,
  near: 0.35,
  fov: 75,
  mode: 0,
  isCinecam: false,
  isInterior: false,
};

/**
 * The original's `Je` (`hi` in the page controller): the camera's live state.
 * It is not one of the persisted settings groups (`d1`,
 * `SettingsManager.a31845d6.js:34550-34562`), so it is not saved.
 */
export const cameraState = new SettingsStore<CameraState>(CAMERA_STATE_DEFAULTS);
