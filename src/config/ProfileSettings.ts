import { SettingsStore } from "./SettingsStore";

/**
 * The original's "Profile" settings group: the player's lifetime statistics.
 *
 * Evidence: `Rd` (the defaults) and `Kp = new Ve("Profile", Rd)`
 * (`DevMidlineGenerator.7013ef99.js:4857-4903`). The profile store `V1` / `qe`
 * persists the whole object under `localStorage["profile"]`
 * (`profileChanged`, `SettingsManager.a31845d6.js:34711`).
 */
export interface ProfileSettings {
  name: string;
  /** Milliseconds driven, and the manual / autodrive split. */
  totalTime: number;
  manualTime: number;
  autodriveTime: number;
  /** Metres driven, and the manual / autodrive split. */
  totalDist: number;
  manualDist: number;
  autodriveDist: number;
  totalVisits: number;
  firstVisit: number;
  longestDrive: number;
  furthestDrive: number;
  achievements: Record<string, boolean>;
  /** Distance imported from Slow Roads 1 (`sr1Distance`). */
  sr1Distance: number;
}

/** Recovered `Rd`. */
export const PROFILE_DEFAULTS: ProfileSettings = {
  name: "Profile 1",
  totalTime: 0,
  totalDist: 0,
  manualTime: 0,
  manualDist: 0,
  autodriveTime: 0,
  autodriveDist: 0,
  totalVisits: 0,
  firstVisit: Date.now(),
  longestDrive: 0,
  furthestDrive: 0,
  achievements: {},
  sr1Distance: 0,
};

/** Recovered `qe` (`P as qe` in `nodes/3.da2ad8c8.js`). */
export const profileSettings = new SettingsStore<ProfileSettings>(PROFILE_DEFAULTS, "profile");
