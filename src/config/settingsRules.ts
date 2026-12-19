import { ConfigType } from "./ConfigMeta";
import type { StoreRules } from "./SettingsStore";
import { isRowMeta, type SettingsSectionMeta } from "./settingsMeta";

/**
 * The validate / sanitise pair every settings group derives from its row
 * metadata.
 *
 * Evidence: the Keys store (`DevMidlineGenerator.7013ef99.js:3064-3087`), the
 * Gamepad store (3255-3278), the Mouse store (`conifers.26f84295.js:25152-
 * 25177`) and the Touch store (`SettingsManager.a31845d6.js:34529-34546`),
 * with the helpers `Yi` (range), `Rg` (enum index), `pa` (round to precision)
 * and `Lg` (`conifers.26f84295.js:25021-25040`).
 *
 * All four share one shape: a key named in `alwaysValid` passes untouched;
 * a key that is a row of the metadata is range-checked or enum-checked, and a
 * range row is rounded to its `precision` (one decimal when it has none); any
 * other key is rejected, or — for Gamepad — accepted when the group defines
 * it. The enum branch of every sanitiser tests `meta.enum`, which no row has,
 * so it never runs.
 */

/** Recovered `Yi(value, min, max)`. */
export function inRange(value: unknown, min: number, max: number): boolean {
  const parsed = Number.parseFloat(value as string);
  return parsed >= min && parsed <= max;
}

/** Recovered `Rg(value, count)`: an integer index below `count`. */
export function isEnumIndex(value: unknown, count: number): boolean {
  const parsed = Number.parseInt(value as string);
  return parsed >= 0 && parsed < count;
}

/** Recovered `pa(value, precision = 1)`. */
export function roundTo(value: unknown, precision = 1): number {
  const parsed = Number.parseFloat(value as string);
  return Number.parseFloat(parsed.toFixed(precision));
}

export interface MetaRulesOptions<T extends object> {
  /** Keys that pass validation and are stored as given (`mapping`). */
  alwaysValid?: readonly string[];
  /** The group's defaults: keys outside the metadata are valid when they are defined here (Gamepad). */
  defaults?: T;
  /** Called for a key outside the metadata that `defaults` does not define (Mouse: `currentSteer`). */
  fallback?: (key: keyof T, value: unknown) => { valid: boolean; sanitised?: unknown };
  /** A key outside the metadata is valid and stored as given (Graphics, whose rows only cover the camera). */
  acceptUnknown?: boolean;
}

export function metaRules<T extends object>(meta: SettingsSectionMeta, options: MetaRulesOptions<T> = {}): StoreRules<T> {
  const alwaysValid = new Set<string>(options.alwaysValid ?? []);
  const validate = <K extends keyof T>(key: K, value: T[K]): boolean => {
    const name = key as string;
    if (alwaysValid.has(name)) return true;
    const row = meta[name];
    if (row !== undefined) {
      if (!isRowMeta(row)) return true;
      if (row.type === ConfigType.Range) return inRange(value, row.min ?? 0, row.max ?? 0);
      if (row.type === ConfigType.Enum) return isEnumIndex(value, row.labels?.length ?? 0);
      return true;
    }
    if (options.defaults) return name in options.defaults;
    if (options.fallback) return options.fallback(key, value).valid;
    return options.acceptUnknown ?? false;
  };
  const sanitise = <K extends keyof T>(key: K, value: T[K]): T[K] => {
    const name = key as string;
    if (alwaysValid.has(name)) return value;
    const row = meta[name];
    if (row !== undefined && isRowMeta(row) && row.type === ConfigType.Range) {
      return roundTo(value, row.precision) as unknown as T[K];
    }
    if (row !== undefined) return value;
    if (options.defaults && name in options.defaults) return value;
    const fallback = options.fallback?.(key, value);
    return (fallback?.sanitised ?? value) as unknown as T[K];
  };
  return { validate, sanitise };
}
