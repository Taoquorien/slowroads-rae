import type { HeightFieldConfig } from "../terrain/HeightField";
import type { RoadConfig } from "../road/RoadPath";

export interface RoadStyleDefinition {
  id: string;
  /** Index in the recovered `bH.roadStyle` array. */
  sourceIndex: number;
  label: string;
  road: Partial<RoadConfig>;
  heightmap: Partial<HeightFieldConfig>;
  /** The style's tree density map (`roadStyle[i].treemap`, `Vn` / `TREEMAP`). */
  treemap: Partial<HeightFieldConfig>;
}

/**
 * The five `bH.roadStyle` entries, translated field-for-field.
 *
 * Names are reconstruction labels; the original has no readable style names in
 * the recovered literal. `halfWidth` is the recovered `width` used as-is: the
 * segment builder offsets each node by `+/- width` along its normal
 * (`DevMidlineGenerator` `Pe`, `nt = aL`), and `aL < 2.25` selects the
 * single-track road textures (`cH`).
 *
 * Each heightmap entry lists only the fields its source literal sets, on top
 * of `HILLS_HEIGHTMAP` (which carries the style-0 values). Styles 1-4 do not
 * set `spiralise`, so they inherit the heightmap class default (`true`); only
 * style 0 turns it off.
 */
export const ROAD_STYLES: RoadStyleDefinition[] = [
  {
    id: "straight",
    sourceIndex: 0,
    label: "Straight",
    road: {
      isStraight: true,
      genRadius: 100,
      maxGrad: 0.2,
      maxTurnDelta: 0.25,
      minStartElev: 10,
      maxStartElev: 1000,
      minFineSegs: 4,
      smoothFactor: 0.7,
      spiralise: false,
      halfWidth: 1.8,
      solidLineThreshold: 0.1,
      solidLineCrestThreshold: -0.02,
      markingsMargin: 12,
    },
    heightmap: { spiralise: false },
    treemap: {
      scale: 3,
      offset: 1.7,
      layerResolutions: [21, 9, 31],
      squared: true,
      depthHeightFactor: 1.2,
      temper: false,
      tileScaleRandom: 0.3,
      spiralise: true,
    },
  },
  {
    id: "rolling",
    sourceIndex: 1,
    label: "Rolling",
    road: {
      isStraight: false,
      feelDist: 30,
      maxGrad: 0.16,
      maxTurnDelta: 0.1,
      minFineSegs: 3,
      smoothFactor: 0.5,
      halfWidth: 4,
      solidLineThreshold: 0.08,
      solidLineCrestThreshold: -0.3,
      markingsMargin: 8,
    },
    heightmap: {
      scale: 110,
      offset: 110,
      layerResolutions: [3, 9, 17],
      depthHeightFactor: 0.8,
      temperMin: 0.2,
      tileScaleRandom: 0.35,
      spiralise: true,
    },
    treemap: {
      scale: 0.6,
      offset: 2.2,
      layerResolutions: [3, 13, 29],
      squared: false,
      depthHeightFactor: 2.2,
      temper: false,
      tileScaleRandom: 0.35,
      spiralise: true,
    },
  },
  {
    id: "regular",
    sourceIndex: 2,
    label: "Regular",
    road: {
      isStraight: false,
      feelDist: 10,
      maxGrad: 0.14,
      maxTurnDelta: 0.25,
      minFineSegs: 2,
      smoothFactor: 0.7,
      halfWidth: 3.2,
      solidLineThreshold: 0.08,
      solidLineCrestThreshold: -0.5,
      markingsMargin: 6,
    },
    heightmap: {
      scale: 75,
      offset: 105,
      layerResolutions: [3, 11, 5, 27],
      depthHeightFactor: 1,
      temperBelow: 250,
      temperMin: 0.7,
      tileScaleRandom: 0.5,
      spiralise: true,
    },
    treemap: {
      scale: 0.5,
      offset: 2.6,
      layerResolutions: [3, 11, 5, 17, 29],
      squared: true,
      depthHeightFactor: 2,
      temper: false,
      tileScaleRandom: 0.5,
      spiralise: true,
    },
  },
  {
    id: "mountain",
    sourceIndex: 3,
    label: "Mountain",
    road: {
      isStraight: false,
      roadSink: 0.4,
      maxGrad: 0.12,
      maxTurnDelta: 0.2,
      smoothFactor: 0.75,
      halfWidth: 1.8,
      solidLineThreshold: 0.18,
      solidLineCrestThreshold: -0.5,
      markingsMargin: 5,
    },
    heightmap: {
      scale: 60,
      offset: 100,
      layerResolutions: [3, 9, 13, 27, 31],
      depthHeightFactor: 1.25,
      temperBelow: 500,
      temperMin: 0.5,
      tileScaleRandom: 0.25,
      spiralise: true,
    },
    treemap: {
      scale: 0.75,
      offset: 2.75,
      layerResolutions: [3, 9, 11, 29],
      squared: false,
      depthHeightFactor: 1.8,
      temper: false,
      tileScaleRandom: 0.25,
      spiralise: true,
    },
  },
  {
    id: "wide",
    sourceIndex: 4,
    label: "Wide",
    road: {
      isStraight: true,
      roadSink: 0.4,
      maxGrad: 0.15,
      smoothFactor: 0.9,
      maxTurnDelta: 0.4,
      maxStartElev: 1000,
      spiralise: false,
      halfWidth: 20,
      solidLineThreshold: 0.18,
      solidLineCrestThreshold: -0.5,
      markingsMargin: 5,
    },
    heightmap: {
      scale: 0,
      offset: 150,
      layerResolutions: [2, 3, 5],
      depthHeightFactor: 1.1,
      temperMin: 0.75,
      tileScaleRandom: 0.25,
      spiralise: true,
    },
    treemap: {
      scale: 0,
      offset: 2.75,
      layerResolutions: [2, 7, 17, 29],
      squared: false,
      depthHeightFactor: 1.8,
      temper: false,
      tileScaleRandom: 0.25,
      spiralise: true,
    },
  },
];

export const DEFAULT_ROAD_STYLE = ROAD_STYLES[2] as RoadStyleDefinition;

/** Resolve `?style=` values: name, index or source index; default regular. */
export function resolveRoadStyle(value: string | null | undefined): RoadStyleDefinition {
  if (!value) return DEFAULT_ROAD_STYLE;
  const needle = value.toLowerCase();
  return (
    ROAD_STYLES.find((style) => style.id === needle) ??
    ROAD_STYLES.find((style) => String(style.sourceIndex) === needle) ??
    DEFAULT_ROAD_STYLE
  );
}
