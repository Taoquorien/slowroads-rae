import { SettingsStore } from "./SettingsStore";

/**
 * The original's "Flags" settings group: the one-off hints and warnings the
 * UI has already shown.
 *
 * Evidence: `nn` (the defaults) and `i9 = new pt("Flags", nn)`
 * (`SettingsManager.a31845d6.js:404-417`), loaded from and saved to
 * `localStorage["settings_Flags"]` (`SettingsManager.a31845d6.js:34636-34637,
 * 34751`). The config panel reads and writes `hasSeenConfig`; the settings
 * menu uses `hasSeenSettings`, `hasSeenGraphicsWarning` and
 * `hasSeenHWAWarning` to decide whether to show its prompts.
 */
export interface FlagSettings {
  hasSeenSettings: boolean;
  hasSeenGraphicsWarning: boolean;
  hasSeenHWAWarning: boolean;
  /** The config panel's tabs have been opened once. */
  hasSeenConfig: boolean;
  hasChangedConfig: boolean;
  hasUsedBoost: boolean;
  hasUsedReset: boolean;
  hasChangedCamera: boolean;
  hasSeenItch: boolean;
  hasSeenSteam: boolean;
  hasSeenDemo: boolean;
  /**
   * Not a default: the settings bar's Steam link adds it with
   * `tt.set("hasSeenSteam2", true)` when the link is clicked, and the store
   * keeps keys it does not define.
   */
  hasSeenSteam2?: boolean;
}

/** Recovered `nn`. */
export const FLAG_DEFAULTS: FlagSettings = {
  hasSeenSettings: false,
  hasSeenGraphicsWarning: false,
  hasSeenHWAWarning: false,
  hasSeenConfig: false,
  hasChangedConfig: false,
  hasUsedBoost: false,
  hasUsedReset: false,
  hasChangedCamera: false,
  hasSeenItch: false,
  hasSeenSteam: false,
  hasSeenDemo: false,
};

/** Recovered `i9` (imported as `tt`). */
export const flagSettings = new SettingsStore<FlagSettings>(FLAG_DEFAULTS, "settings_Flags");
