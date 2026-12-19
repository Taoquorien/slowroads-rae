import { SettingsStore } from "./SettingsStore";
import { isMobileDevice } from "./GraphicsSettings";

/**
 * The original's "Audio" settings group.
 *
 * Evidence: `ln` (the defaults), `zn = new nr("Audio", ln, validate,
 * sanitise)` and the row metadata `w_` (`conifers.26f84295.js:24702-24794`).
 *
 * A level is a number until the key is first set; the sanitiser then stores
 * `Math.max(Math.min(1, value), 0).toFixed(2)`, a string such as `"0.50"`.
 * The store compares the value as given, so a later `set("master", 0.5)` is a
 * change from `"0.50"` and stores the string again.
 *
 * All eight levels are consumed: `master` by `AudioManager`, `ambient` and
 * `wind` by the World loops, and `engine`, `brakes`, `roll`, `skid` and
 * `collisions` by the vehicle audio controllers.
 */
export type AudioLevel = number | string;

export interface AudioSettings {
  master: AudioLevel;
  ambient: AudioLevel;
  wind: AudioLevel;
  engine: AudioLevel;
  brakes: AudioLevel;
  roll: AudioLevel;
  skid: AudioLevel;
  collisions: AudioLevel;
}

/** Recovered `ln`: `master` starts at 0 on a mobile user agent. */
export const AUDIO_DEFAULTS: AudioSettings = {
  master: isMobileDevice() ? 0 : 0.5,
  ambient: 1,
  wind: 1,
  engine: 1,
  brakes: 1,
  roll: 1,
  skid: 1,
  collisions: (1).toFixed(2),
};

/** The original's `zn`; it persists under `localStorage["settings_Audio"]`. */
export const audioSettings = new SettingsStore<AudioSettings>(AUDIO_DEFAULTS, "settings_Audio", {
  validate: (_key, value) => {
    try {
      return !Number.isNaN(Number.parseFloat(value as string));
    } catch {
      return false;
    }
  },
  sanitise: (_key, value) => Math.max(Math.min(1, value as number), 0).toFixed(2),
});
