import { ConfigType } from "./ConfigMeta";

/**
 * The metadata the settings menu's list component renders: one entry per
 * section, one row per key.
 *
 * Evidence (`conifers.26f84295.js` unless noted): `Dt` (25460-25653, Gameplay),
 * `kn` (25655-25752, Graphics), `w_` (24702-24794, Audio), `Yt` (25041-25180,
 * Mouse), `at` (`DevMidlineGenerator.7013ef99.js:2999-3090`, Keys), `ot`
 * (`DevMidlineGenerator.7013ef99.js:3173-3281`, Gamepad), `u2`
 * (`SettingsManager.a31845d6.js:34503-34546`, Touch), the key labels `vs`
 * (`nodes/3.da2ad8c8.js:12445-12474`) and the profile overview `Cd`
 * (`DevMidlineGenerator.7013ef99.js:4884-4900`).
 *
 * A section's own flags (`oneSection`, `hideForTouchscreen`) are entries of
 * the section with the value `true`; the list skips anything that is not a
 * row. `default` is not read by the menu — resetting a section asks the store
 * for its own default — and is kept only where the original records it.
 */
export interface SettingsRowMeta {
  readable: string;
  type: ConfigType;
  desc?: string;
  /** The choices of an enum row; the row shows `labels[value]`. */
  labels?: readonly string[];
  /** An enum row wraps from the last choice to the first (the default). */
  wraparound?: boolean;
  min?: number;
  max?: number;
  /** Decimals of a range row; one when the row does not say. */
  precision?: number;
  step?: number;
  /** Keys greyed out while this row is on. */
  overrides?: readonly string[];
  /** Keys greyed out while this row is off. */
  enables?: readonly string[];
  hideForTouchscreen?: boolean;
  default?: number | boolean | string;
}

export type SettingsSectionMeta = Record<string, SettingsRowMeta | true>;
export type SettingsMeta = Record<string, SettingsSectionMeta>;

export function isRowMeta(value: SettingsRowMeta | true | undefined): value is SettingsRowMeta {
  return typeof value === "object" && value !== null;
}

const LEVELS = ["Low", "Medium", "High", "Very High", "Ultra"] as const;

/** Recovered `Dt`. */
export const GAMEPLAY_META: SettingsMeta = {
  general: {
    cameraMode: { readable: "Camera mode", type: ConfigType.Enum, labels: ["Chase", "Far chase", "First-person", "Bonnet", "Bumper"] },
    roadWidth: {
      readable: "Road width",
      type: ConfigType.Enum,
      wraparound: false,
      desc: "Auto will automatically set the appropriate width for the chosen road style",
      labels: ["Auto", "Narrow", "Regular", "Wide"],
    },
    touchscreen: {
      readable: "Touchscreen mode",
      type: ConfigType.Boolean,
      desc: "Displays the touchscreen controls and hides some settings",
    },
    pauseOnUnfocus: {
      readable: "Pause when unfocused",
      type: ConfigType.Boolean,
      desc: "Controls whether the game pauses when not running in the active window (e.g. on a second monitor)",
      hideForTouchscreen: true,
    },
    fullscreen: {
      readable: "Fullscreen",
      type: ConfigType.Boolean,
      desc: "Toggle fullscreen",
    },
  },
  vehicle: {
    steerAssist: {
      readable: "Steer assist",
      type: ConfigType.Range,
      min: 0,
      max: 1,
      step: 0.1,
      desc: "Alters steer range/sensitivity dynamically to help you to retain control",
    },
    softBrakeForce: {
      readable: "One-pedal driving",
      type: ConfigType.Range,
      min: 0,
      max: 1,
      step: 0.1,
      desc: "Applies gentle braking whenever you release the acceleration",
    },
    speedFactor: {
      readable: "Speed factor",
      type: ConfigType.Range,
      min: 0.2,
      max: 2,
      step: 0.1,
      desc: "Applies a multiplier to the speed. Settings above 1 do not apply to the bike.",
    },
    gripFactor: {
      readable: "Grip factor",
      type: ConfigType.Range,
      min: 0.2,
      max: 2,
      step: 0.1,
      desc: "Alters the vehicle's lateral grip properties. Does not apply to the bike.",
    },
    autodriveMode: {
      readable: "Autodrive mode",
      type: ConfigType.Enum,
      wraparound: true,
      desc: "Select whether autodrive performs auomatic steering, speed management, or both",
      labels: ["Full auto", "Only speed", "Only steering"],
    },
    autodriveSpeedFactor: {
      readable: "Autodrive speed",
      type: ConfigType.Range,
      min: 0.1,
      max: 1,
      step: 0.1,
      desc: "How fast the autodrive should drive as a proportion of the vehicle's top speed",
    },
    driveLane: {
      readable: "Autodrive lane",
      type: ConfigType.Enum,
      wraparound: true,
      desc: "Which lane autodrive should use. For switching the vehicle interior, use the Vehicle config panel",
      labels: ["Left", "Right", "Center"],
    },
  },
  interior: {
    driverSide: {
      readable: "Driver side",
      type: ConfigType.Enum,
      desc: "Controls which side of the vehicle the driver sits, if available",
      labels: ["Left", "Right"],
    },
    showInteriorHud: {
      readable: "Show interior HUD",
      type: ConfigType.Boolean,
      desc: "Controls whether the HUD remains visible when in interior view",
      hideForTouchscreen: true,
    },
    showWheel: {
      readable: "Show steering wheel",
      type: ConfigType.Boolean,
      desc: "Toggles steering wheel visibility on interior view",
      hideForTouchscreen: true,
    },
    wheelRotation: {
      readable: "Wheel rotation range",
      type: ConfigType.Range,
      min: 180,
      max: 1080,
      precision: 0,
      desc: "How far the wheel can turn, in degrees. Visual effect only.",
      hideForTouchscreen: true,
    },
    seatPosition: {
      readable: "Seat forward",
      type: ConfigType.Range,
      min: 0,
      max: 1,
      precision: 1,
      desc: "Adjusts the forward/back position of the interior camera",
      hideForTouchscreen: true,
    },
    seatHeight: {
      readable: "Seat height",
      type: ConfigType.Range,
      min: 0,
      max: 1,
      precision: 1,
      desc: "Adjusts the height of the interior camera",
      hideForTouchscreen: true,
    },
  },
  ui: {
    units: {
      readable: "Units",
      type: ConfigType.Enum,
      desc: "Units to use for speed and distance",
      labels: ["Kilometers", "Miles"],
    },
    odomMode: {
      readable: "Odometer mode",
      type: ConfigType.Enum,
      wraparound: true,
      desc: "Choose between overall distance travelled in Slow Roads, or the distance along this particular road",
      labels: ["Total distance", "Road distance"],
    },
    showUpcomingRoad: {
      readable: "Show upcoming road",
      type: ConfigType.Enum,
      desc: "Change when the upcoming road worm is visible",
      labels: ["Always", "Manual drive only", "Never"],
    },
    hideUI: {
      readable: "Hide UI",
      type: ConfigType.Boolean,
      desc: "Toggles UI visibility. Press Esc to open the settings while UI is hidden.",
      hideForTouchscreen: true,
    },
  },
  misc: {
    showDebug: {
      readable: "Show debug overlay",
      type: ConfigType.Boolean,
      desc: "Toggles debug overlay",
      hideForTouchscreen: true,
    },
    hideForTouchscreen: true,
  },
};

/** Recovered `kn`. */
export const GRAPHICS_META: SettingsMeta = {
  general: {
    viewDistance: { readable: "View distance", type: ConfigType.Enum, wraparound: false, labels: LEVELS },
    detail: { readable: "Detail", type: ConfigType.Enum, wraparound: false, labels: LEVELS },
    renderScale: { readable: "Render scale", type: ConfigType.Enum, wraparound: false, labels: ["50%", "75%", "100%", "150%", "200%"] },
    useNativeRenderScale: {
      readable: "Use native pixel density",
      type: ConfigType.Boolean,
      desc: "Will adhere to your device's native pixel density",
      overrides: ["renderScale"],
      hideForTouchscreen: true,
    },
    maxFramerate: {
      readable: "Framerate limit",
      type: ConfigType.Enum,
      wraparound: false,
      labels: ["Match screen", "30fps", "45fps", "60fps", "90fps", "120fps", "144fps", "160fps", "240fps"],
      default: 0,
    },
  },
  camera: {
    cameraSmoothing: { readable: "Camera smoothing", type: ConfigType.Range, min: 0, max: 1, precision: 1 },
    verticalFov: { readable: "Vertical FoV", type: ConfigType.Range, min: 30, max: 100, precision: 0 },
    fovEffectStrength: {
      readable: "FoV effects",
      type: ConfigType.Range,
      min: 0,
      max: 1,
      precision: 1,
      desc: "Adjusts how strongly the FoV widens as speed increases",
    },
  },
};

/** Recovered `w_`. */
export const AUDIO_META: SettingsMeta = {
  master: {
    master: { readable: "Master volume", type: ConfigType.Range, min: 0, max: 1, precision: 2, default: 0.5 },
  },
  environment: {
    ambient: { readable: "Ambient", type: ConfigType.Range, min: 0, max: 1, precision: 2, default: 1 },
    wind: { readable: "Wind", type: ConfigType.Range, min: 0, max: 1, precision: 2, default: 1 },
  },
  vehicle: {
    engine: { readable: "Engine", type: ConfigType.Range, min: 0, max: 1, precision: 2 },
    brakes: { readable: "Brakes", type: ConfigType.Range, min: 0, max: 1, precision: 2, default: 1 },
    roll: { readable: "Tire roll", type: ConfigType.Range, min: 0, max: 1, precision: 2, default: 1 },
    skid: { readable: "Tire screech", type: ConfigType.Range, min: 0, max: 1, precision: 2, default: 1 },
    collisions: { readable: "Collisions", type: ConfigType.Range, min: 0, max: 1, precision: 2, default: "1.00" },
  },
};

/** Recovered `Yt`. `speedSteerFactor` is named in `enables` but is not a key of the store. */
export const MOUSE_META: SettingsMeta = {
  settings: {
    useMouse: {
      readable: "Enable mouse control",
      type: ConfigType.Boolean,
      desc: "Use mouse position for steering input",
      enables: [
        "accelFactor",
        "clickInputMode",
        "doubleClickBoost",
        "doubleClickInterval",
        "showSteerIndicator",
        "steerBarWidth",
        "smoothing",
        "speedSteerFactor",
        "linearity",
      ],
    },
    accelFactor: {
      readable: "Acceleration power",
      type: ConfigType.Range,
      min: 0.1,
      max: 1,
      precision: 1,
      desc: "Alters the maximum acceleration of the vehicle",
    },
    clickInputMode: {
      readable: "Mouse click mode",
      type: ConfigType.Enum,
      desc: "Whether your clicks must be held or act as toggles",
      labels: ["Hold", "Toggle"],
    },
    doubleClickBoost: { readable: "Double-click to boost", type: ConfigType.Boolean, desc: "" },
    doubleClickInterval: {
      readable: "Double-click interval",
      type: ConfigType.Range,
      min: 0.05,
      max: 0.5,
      precision: 2,
      desc: "Max time between clicks to be registered as a double-click",
    },
    showSteerIndicator: { readable: "Show steer bar", type: ConfigType.Boolean },
    steerBarWidth: {
      readable: "Steer bar screen width",
      type: ConfigType.Range,
      min: 0.2,
      max: 1,
      precision: 1,
      desc: "How wide the steering input bar is in your screen",
      default: 0.2,
    },
    smoothing: {
      readable: "Steer smoothing",
      type: ConfigType.Range,
      min: 0,
      max: 1,
      precision: 2,
      desc: "How slowly the steer should catch up to your mouse position",
    },
    linearity: {
      readable: "Steer linearity",
      type: ConfigType.Range,
      min: 0,
      max: 1,
      precision: 2,
      desc: "How much the sensitivity varies with distance from the center point",
    },
  },
};

/** Recovered `at`. */
export const KEYBOARD_META: SettingsMeta = {
  settings: {
    accelFactor: {
      readable: "Acceleration power",
      type: ConfigType.Range,
      min: 0.1,
      max: 1,
      precision: 1,
      desc: "Alters the maximum acceleration of the vehicle",
    },
    softSteer: {
      readable: "Steer style",
      type: ConfigType.Enum,
      desc: "Soft steering is more gentle; Quick steering is more direct",
      labels: ["Quick", "Soft"],
    },
    steerSpeed: {
      readable: "Steer sensitivity",
      type: ConfigType.Range,
      min: 0.2,
      max: 3,
      precision: 1,
      desc: "How quickly the wheels turn under input",
    },
    recenterSpeed: {
      readable: "Re-center sensitivity",
      type: ConfigType.Range,
      min: 0.2,
      max: 3,
      precision: 1,
      desc: "How quickly the wheels recenter when input is released",
    },
    lockedSteerMode: {
      readable: "Steer lock mode",
      type: ConfigType.Enum,
      desc: "When active, prevents the steer from re-centering",
      labels: ["Hold", "Toggle"],
    },
    lockedSteerSpeed: {
      readable: "Locked steer sensitivity",
      type: ConfigType.Range,
      min: 0.2,
      max: 1,
      precision: 2,
      desc: "Steer sensitivity when using steer lock",
    },
    toggleBoost: { readable: "Boost mode", type: ConfigType.Enum, labels: ["Hold", "Toggle"] },
    doubleTapBoost: {
      readable: "Double-tap to boost",
      type: ConfigType.Boolean,
      desc: "Engage boost by double-tapping forwards",
    },
  },
};

/** Recovered `ot`. `speedSteerFactor` is named in `overrides` but is not a key of the store. */
export const GAMEPAD_META: SettingsMeta = {
  settings: {
    directSteer: {
      readable: "Wheel mode",
      type: ConfigType.Boolean,
      desc: "For wheel controllers - disables all steer input filtering",
      overrides: ["steerSmoothing", "steerRange", "speedSteerFactor", "linearity", "deadzone"],
    },
    autoBoost: {
      readable: "Auto-boost at max throttle",
      type: ConfigType.Boolean,
      desc: "Applies boost when at max throttle",
    },
    brakeSense: {
      readable: "Brake sensitivity",
      type: ConfigType.Range,
      min: 1,
      max: 10,
      precision: 0,
      desc: "Controls how strongly the brake responds to input",
      default: 0.3,
    },
    steerSmoothing: {
      readable: "Steer smoothing",
      type: ConfigType.Range,
      min: 0,
      max: 1,
      precision: 2,
      desc: "Applies gentle smoothing to the steering input",
    },
    steerRange: {
      readable: "Steer range",
      type: ConfigType.Range,
      min: 0,
      max: 1,
      precision: 2,
      desc: "Limits the maximum steering range",
    },
    linearity: {
      readable: "Steer linearity",
      type: ConfigType.Range,
      min: 0,
      max: 1,
      precision: 2,
      desc: "Less linearity means more precision at small steer angles",
    },
    deadzone: {
      readable: "Axis Deadzone %",
      type: ConfigType.Range,
      min: 0,
      max: 15,
      precision: 1,
      desc: "Width of deadzone as a percentage",
    },
    controllerIndex: {
      readable: "Controller to use",
      type: ConfigType.Enum,
      labels: ["Controller 1", "Controller 2", "Controller 3", "Controller 4"],
    },
  },
};

/** Recovered `vs`: the name of every bindable action. */
export const KEY_LABELS: Record<string, string> = {
  Forward: "Forwards",
  Backward: "Backwards",
  Left: "Left",
  Right: "Right",
  Boost: "Boost",
  Handbrake: "Handbrake",
  ToggleHandbrake: "Toggle handbrake",
  Autodrive: "Toggle autodrive",
  AutodriveMode: "Toggle autodrive mode",
  Reset: "Reset",
  Headlights: "Toggle headlights",
  StickySteer: "Locked steering",
  NextScene: "Next scene",
  PrevScene: "Prev scene",
  CameraMode: "Change camera",
  Mute: "Mute",
  Pause: "Pause",
  ToggleUI: "Toggle UI",
  ToggleCinecam: "Toggle cinecam",
  ToggleDebug: "Toggle debug overlay",
  ToggleSpeedControl: "Toggle cruise control",
  ToggleSpeedControlMode: "Toggle cruise control mode",
  IncSpeedControl: "Cruise control increase",
  DecSpeedControl: "Cruise control decrease",
  CameraLeft: "Camera left",
  CameraRight: "Camera right",
  CameraUp: "Camera up",
  CameraDown: "Camera down",
};

/** The save-file version the profile manager writes (`ds`, `DevMidlineGenerator.7013ef99.js:4904`). */
export const PROFILE_VERSION = "2.4.2";
