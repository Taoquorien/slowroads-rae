import type { SeasonId } from "../environment/Seasons";
import type { SnowPreset, StarsPreset, TimeId, WeatherId } from "../environment/Presets";
import { Ui } from "../world/driftmas/styleTable";

/**
 * The style object the Driftmas scene resolves its look from — the original's
 * `{...K.style[season].common, ...K.style[season][time][weather]}`
 * (`DriftmasMidlineGenerator.13fc1bad.js:5649-5684`, `sn`).
 *
 * The table is the recovered `Ui` (`src/world/driftmas/styleTable.ts`), the
 * Driftmas scene's own: its friction, fog, lights, water and snowfall are not
 * the Hills presets. This module is the scene configuration's view of a style
 * — the fields `DriftmasConfig.loadAestheticSettings` reads — and nothing
 * else; the materials take the same table through
 * `resolveDriftmasMaterialStyle`.
 */

/** `mt` — surface ids, `Ht` in `DevMidlineGenerator.7013ef99.js:3967`. */
export const SURFACE = { Tarmac: 0, Gravel: 1, Ice: 2 } as const;

export interface DriftmasAudioSource {
  src: string;
  loopStart: number;
  loopEnd: number;
}

export interface DriftmasAudioConfig {
  ambiance: DriftmasAudioSource;
  wind: DriftmasAudioSource;
}

export interface DriftmasStyle {
  season: SeasonId;
  friction: { road: number; grass: number; gravel: number };
  fog: {
    colA: number;
    colB: number;
    colC?: number;
    near: number;
    far: number;
    hazeHeight?: number;
    hazeIntensity?: number;
  };
  water: { underwater: number; body: number };
  effects: { frozenWater: boolean };
  colours: { clear: number };
  stars: StarsPreset | null;
  snow: SnowPreset | null;
  lights: {
    headlights: { on: boolean; intensity: number; col?: number };
    sun: { col: number; intensity: number };
    ambient: { col: number; intensity: number };
    fresnelFactor: number;
    radiance: number;
  };
  surfaces: { road: number; offroad: number };
  clouds: { hasClouds: boolean };
  audio: DriftmasAudioConfig;
}

/** One time/weather block of the table, as far as the scene reads it. */
interface DriftmasStyleBlock {
  friction: DriftmasStyle["friction"];
  fog: DriftmasStyle["fog"];
  water: DriftmasStyle["water"];
  effects?: { frozenWater?: boolean };
  stars?: StarsPreset;
  snow?: SnowPreset;
  lights: DriftmasStyle["lights"];
  /** In `common` only; a time/weather block does not override it. */
  surfaces?: DriftmasStyle["surfaces"];
  clouds: { hasClouds?: boolean };
  audio: DriftmasAudioConfig;
}

/**
 * Recovered `sn`'s style. The Driftmas table has one season, winter, so the
 * season only labels the result; the scene forces the live season to it.
 */
export function resolveDriftmasStyle(season: SeasonId, time: TimeId, weather: WeatherId): DriftmasStyle {
  const block = Ui[time][weather] as DriftmasStyleBlock;
  const common = Ui.common;
  return {
    season,
    friction: { ...block.friction },
    fog: { ...block.fog },
    water: { underwater: block.water.underwater, body: block.water.body },
    effects: { frozenWater: !!(block.effects ?? common.effects).frozenWater },
    colours: { clear: common.colours.clear },
    stars: block.stars ?? null,
    snow: block.snow ?? null,
    lights: { ...block.lights },
    surfaces: { ...(block.surfaces ?? common.surfaces) },
    clouds: { hasClouds: block.clouds.hasClouds !== false },
    audio: block.audio,
  };
}
