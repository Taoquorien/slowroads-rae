import { ConfigType } from "./ConfigMeta";
import { SettingsStore } from "./SettingsStore";
import { type SettingsSectionMeta } from "./settingsMeta";
import { metaRules } from "./settingsRules";

/**
 * The original's "Touch" settings group.
 *
 * Evidence: the defaults `w3`, the row metadata `u2` and
 * `v9 = new pt("Touch", w3, validate, sanitise)` (`SettingsManager.a31845d6.js:
 * 34497-34546`).
 *
 * - Validation accepts a key that is in the metadata — the `oneSection` flag
 *   included — and nothing else, so `touchStyle` and `speedSteerFactor` can
 *   never be stored;
 * - a range row is sanitised with `pa(value, precision)`; `linearity` has no
 *   `precision`, so the default of one decimal applies (`0.2` stays `0.2`).
 */
export interface TouchSettings {
  /** Never valid: the store rejects every value for this key. */
  touchStyle: number;
  sticky: boolean;
  linearity: number;
  /** Never valid, like `touchStyle`. */
  speedSteerFactor: number;
  resetMaintainsAccel: boolean;
}

/** Recovered `w3`. */
export const TOUCH_DEFAULTS: TouchSettings = {
  touchStyle: 0,
  sticky: false,
  linearity: 0.2,
  speedSteerFactor: 0.75,
  resetMaintainsAccel: true,
};

/** Recovered `u2`. */
export const TOUCH_META: SettingsSectionMeta = {
  sticky: {
    readable: "Sticky steer",
    desc: "Whether the steer stick resets to 0 when released",
    type: ConfigType.Boolean,
    default: TOUCH_DEFAULTS.sticky,
  },
  linearity: {
    readable: "Steer linearity",
    desc: "Linearity of the steering curve",
    type: ConfigType.Range,
    min: 0,
    max: 1,
    step: 0.1,
    default: TOUCH_DEFAULTS.linearity,
  },
  resetMaintainsAccel: {
    readable: "Remember accel on reset",
    desc: "Whether resetting the vehicle on the road should retain its prior acceleration setting",
    type: ConfigType.Boolean,
    default: TOUCH_DEFAULTS.resetMaintainsAccel,
  },
  oneSection: true,
};

/** The original's `v9`; it persists under `localStorage["settings_Touch"]`. */
export const touchSettings = new SettingsStore<TouchSettings>(
  TOUCH_DEFAULTS,
  "settings_Touch",
  metaRules<TouchSettings>(TOUCH_META),
);
