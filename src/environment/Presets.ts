/**
 * Time-of-day and weather preset resolution.
 *
 * The preset data lives in `PresetData.ts`: the four season style tables
 * recovered from `DevMidlineGenerator.7013ef99.js`. This module resolves a
 * season / time / weather triple into the `EnvironmentPreset` the scene
 * manager consumes. The scene manager copies `lights`, `fog`, `water` and
 * `clouds` straight into its uniforms (`SettingsManager.a31845d6.js:15543-15560`)
 * and adds the values that do not vary per preset:
 *
 *  - `sunOffset`: the sun sits ten metres above the car, straight up;
 *  - `viewDistance`: graphics view distance 1, `tileSize * 2` (the recovered
 *    `FWD_VIEW_DISTANCE`);
 *  - `cloudAltitude` and `exposure`.
 */
import { SEASON_PRESETS } from "./PresetData";
import type { TimeId, TimeWeatherPreset, WeatherId } from "./PresetData";
import type { SeasonId } from "./Seasons";

export type { CloudPreset, SnowPreset, StarsPreset, TimeId, WeatherId } from "./PresetData";

export interface EnvironmentPreset extends TimeWeatherPreset {
  time: TimeId;
  weather: WeatherId;
  /** Recovered `sunOffset`: the sun sits ten metres above the car, straight up. */
  sunOffset: [number, number, number];
  /** Graphics viewDistance 1: `tileSize * 2` (DevMidline `FWD_VIEW_DISTANCE`). */
  viewDistance: number;
  cloudAltitude: number;
  exposure: number;
}

/** Graphics viewDistance index 1 (the setting used by the reference capture). */
const VIEW_DISTANCE = 960;
const CLOUD_ALTITUDE = 300;

export function resolveTime(value: string | null | undefined): TimeId {
  if (value === "morning" || value === "day" || value === "evening" || value === "night") return value;
  return "day";
}

export function resolveWeather(value: string | null | undefined): WeatherId {
  return value === "overcast" ? "overcast" : "clear";
}

export function getEnvironmentPreset(season: SeasonId, time: TimeId, weather: WeatherId): EnvironmentPreset {
  return {
    time,
    weather,
    ...SEASON_PRESETS[season][time][weather],
    sunOffset: [0, 10, 0],
    viewDistance: VIEW_DISTANCE,
    cloudAltitude: CLOUD_ALTITUDE,
    exposure: 1,
  };
}
