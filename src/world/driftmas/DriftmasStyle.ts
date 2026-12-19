import type { bi } from "./assets";
import { Ui } from "./styleTable";

/**
 * The Driftmas style table as the material update reads it.
 *
 * `Ui` is the recovered `K.style.winter` (`DriftmasMidlineGenerator.13fc1bad.js:204-552`).
 * A style is the common block with the time/weather block spread over it, as
 * in the recovered `sn` (`:5648-5683`), which passes the result to `Zr`.
 */

/** The recovered style table. */
export type DriftmasStyleTable = typeof Ui;
export type DriftmasTimeId = Exclude<keyof DriftmasStyleTable, "common">;
export type DriftmasWeatherId = keyof DriftmasStyleTable[DriftmasTimeId];

/** One tree type's maps: the atlas `d` and its normal map or alpha map `n`. */
export interface DriftmasTreeMap {
  d: string;
  n: string;
}

/**
 * The recovered map table (`bi`) with the two optional road shadow maps `Zr`
 * looks for. The Driftmas table has neither, so the road never blends a
 * shadow map. `trees` holds exactly two entries: the conifer (normal map)
 * and the broadleaf (alpha map).
 */
export type DriftmasMaps = Omit<typeof bi, "trees"> & {
  trees: [DriftmasTreeMap, DriftmasTreeMap];
  roadShadow?: string;
  roadSingleShadow?: string;
};

/** The part of a style the materials read. */
export interface DriftmasMaterialStyle {
  maps: DriftmasMaps;
  colours: { road: number };
  foliage: { grassAlphaTest: number; bushAlphaTest: number; imposterAlphaTest: number };
  ground: {
    grassColA: number;
    grassColB: number;
    peakColA: number;
    peakColB: number;
    fieldDiscolouration: number;
  };
  effects: { shadowFactor?: number; treeDiscolouration?: number; hasSnow?: boolean };
  lights: { sun: { intensity: number }; radiance?: number; fresnelFactor?: number };
  water: { base: number; body: number; highlight: number };
  clouds: {
    highlight: number;
    lowlight: number;
    shelfHeight0: number;
    shelfHeight1: number;
    skyScale0: number;
    skyScale1: number;
    mode: number;
  };
}

/** Recovered `{ ...K.style[a.season].common, ...K.style[a.season][a.time][a.weather] }`. */
export function resolveDriftmasMaterialStyle(time: DriftmasTimeId, weather: DriftmasWeatherId): DriftmasMaterialStyle {
  const style = { ...Ui.common, ...Ui[time][weather] };
  // The generated table infers `trees` as a plain array; the map type declares the two entries `Zr` reads.
  return { ...style, maps: style.maps as DriftmasMaps };
}

/** The detail and view-distance settings `Kr` and `qr` read. */
export interface DriftmasGraphicsSettings {
  detail: { sea: { depth: boolean; waves: boolean } };
  viewDistance: { lod0Horizon: number; lod1Horizon: number; cloudAltitude: number };
}
