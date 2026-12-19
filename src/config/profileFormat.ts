import { gameplaySettings } from "./ControlSettings";
import { DIST_CONVERSION } from "./VehicleSettings";

/**
 * The profile overview's value formatters.
 *
 * Evidence: the distance formatter `L_` (`conifers.26f84295.js:25407-25409`),
 * the duration formatter `Wi` and the overview rows `Cd`
 * (`DevMidlineGenerator.7013ef99.js:4876-4900`).
 */

/** Recovered `L_`: metres to the chosen unit, with its unit label. */
export function formatDistance(metres: number, digits = 1): string {
  const units = gameplaySettings.get("units");
  return ((metres / 1e3) * (DIST_CONVERSION[units] ?? 1)).toFixed(digits) + " " + (units === 1 ? "mi" : "km");
}

/**
 * Recovered `Wi`: milliseconds as days, hours and minutes. The original's
 * boolean chain leaves a leading space when there are no days, and two spaces
 * between a day count and a minute count; both are kept.
 */
export function formatDuration(ms: number): string {
  let minutes = Math.floor(ms / 6e4);
  let hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  hours %= 24;
  minutes %= 60;
  let text = "";
  const wholeDays = days > 0 && hours === 0 && minutes === 0;
  if (days > 0) text += days === 1 ? "1 day" : days + " days";
  if (wholeDays) return text;
  text += " ";
  const wholeHours = hours > 0 && minutes === 0;
  if (hours > 0) text += hours === 1 ? "1 hour" : hours + " hours";
  if (wholeHours) return text;
  text += " ";
  text += minutes === 1 ? "1 min" : minutes + " mins";
  return text;
}

export interface OverviewEntry {
  readable: string;
  convert: (value: number) => string | number;
}

/** Recovered `Cd`. */
export const OVERVIEW_META: Record<string, OverviewEntry> = {
  totalDist: { readable: "Total travel distance", convert: (value) => formatDistance(value) },
  manualDist: { readable: " - Driven distance", convert: (value) => formatDistance(value) },
  autodriveDist: { readable: " - Autodrive distance", convert: (value) => formatDistance(value) },
  totalTime: { readable: "Total travel time", convert: (value) => formatDuration(value) },
  manualTime: { readable: " - Drive time", convert: (value) => formatDuration(value) },
  autodriveTime: { readable: " - Autodrive time", convert: (value) => formatDuration(value) },
  longestDrive: { readable: "Longest single journey", convert: (value) => formatDuration(value) },
  furthestDrive: { readable: "Furthest single journey", convert: (value) => formatDistance(value) },
  totalVisits: { readable: "Total visits", convert: (value) => value },
};

/** `en()` (`DevMidlineGenerator.7013ef99.js:4896-4900`): a Slow Roads 1 save adds its own row. */
if (typeof localStorage !== "undefined" && localStorage.getItem("has-sr1-distance")) {
  OVERVIEW_META.sr1Distance = { readable: "SR1 distance", convert: (value) => formatDistance(value) };
}
