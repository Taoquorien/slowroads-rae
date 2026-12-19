import { ConfigType } from "../../config/ConfigMeta";
import {
  ambianceOffworld,
  cliff,
  cliffBump,
  clouds as cloudsTexture,
  marsBarrier,
  marsIcon,
  moonIcon,
  roadMask,
  rock,
  rockBump,
  rubbleBase,
  rubbleBump,
  shale,
  shaleBump,
  surfaceBump,
  surfaceRego,
  venusBarrier,
  venusIcon,
  windOffworld,
} from "./assets";

/**
 * The Off-World style table — the recovered `C4`
 * (`SettingsManager.a31845d6.js:16962-17380`), read as text only.
 *
 * `C4` carries four tables:
 * - `styleMeta`: the STYLE tab rows (`location`, `time`) and their icons;
 * - `style`: the per-location look, split into a `common` block and a
 *   `day` / `night` block that is spread over it (`gi`, 17489-17535);
 * - `roadStyle`: the five Off-World road styles (`midline`, `heightmap`,
 *   `road.width`);
 * - `graphics`: the view-distance and detail presets (`li`, 17489-17517).
 *
 * Values and quirks are kept as in the bundle. In particular:
 * - the road-style heightmap blocks spell the crater layer count
 *   `craterlayers` (all lower case); `q7` reads `craterLayers`, so the
 *   per-style crater layer count never takes effect and the default of 2 is
 *   always used;
 * - the `midline` blocks carry `smoothWindow`, which the generator does not
 *   read;
 * - the moon and Venus both use the Venus barrier texture.
 */

/** Recovered `O4`. */
export const OFFWORLD_LOCATIONS = ["mars", "moon", "venus"] as const;
export type OffWorldLocation = (typeof OFFWORLD_LOCATIONS)[number];

/** Recovered `k4`. */
export const OFFWORLD_TIMES = ["day", "night"] as const;
export type OffWorldTime = (typeof OFFWORLD_TIMES)[number];

/** Recovered `T4` — `{ Tarmac: 0, Gravel: 1, Ice: 2 }`; both Off-World surfaces are gravel. */
const GRAVEL = 1;

/** Recovered `k5` — the planet's texture set. */
export interface OffWorldMaps {
  surface: string;
  surfaceBump: string;
  shale: string;
  shaleBump: string;
  rock: string;
  rockBump: string;
  cliff: string;
  cliffBump: string;
  road: string;
  clouds: string;
  walls: { barrier: string };
  objects: { rubble: string; rubbleBump: string };
}

const BASE_MAPS: OffWorldMaps = {
  surface: surfaceRego,
  surfaceBump,
  shale,
  shaleBump,
  rock,
  rockBump,
  cliff,
  cliffBump,
  road: roadMask,
  clouds: cloudsTexture,
  walls: { barrier: marsBarrier },
  objects: { rubble: rubbleBase, rubbleBump },
};

/** `{ ...k5, walls: { barrier: Q7 } }`: the moon and Venus reuse the Venus barrier. */
const VENUS_MAPS: OffWorldMaps = { ...BASE_MAPS, walls: { barrier: venusBarrier } };

/** Recovered `U5`. */
export const OFFWORLD_FRICTION = { road: 0.8, regolith: 0.6 } as const;

/** Recovered `K7`. */
const NO_CLOUDS = { hasClouds: false } as const;

/** Recovered `E5` / `O5`. */
const OFFWORLD_AUDIO = {
  ambiance: { src: ambianceOffworld, loopStart: 0.05, loopEnd: 0.05 },
  wind: { src: windOffworld, loopStart: 0.05, loopEnd: 0.05 },
};

/** Recovered `C4.styleMeta` without its `presets` entry (`["todo"]`). */
export const OFFWORLD_STYLE_META = {
  location: {
    key: "location",
    readable: "LOCATION",
    type: ConfigType.Selection,
    default: 0,
    options: [
      { key: "mars", readable: "Mars", icon: marsIcon },
      { key: "moon", readable: "Moon", icon: moonIcon },
      { key: "venus", readable: "Venus", icon: venusIcon },
    ],
  },
  time: {
    key: "time",
    readable: "TIME",
    type: ConfigType.Selection,
    default: 0,
    options: [
      { key: "day", readable: "Day", icon: "/img/ico_time_day.svg" },
      { key: "night", readable: "Night", icon: "/img/ico_time_night.svg" },
    ],
  },
} as const;

export interface OffWorldLights {
  headlights: { on: boolean; intensity: number; col?: number };
  sun: { col: number; offset: { x: number; y: number; z: number }; intensity: number };
  ambient: { col: number; intensity: number };
  fresnelFactor: number;
  radiance?: number;
}

export interface OffWorldFog {
  colA: number;
  colB: number;
  colC: number;
  near: number;
  far: number;
  hazeHeight: number;
  hazeIntensity: number;
}

export interface OffWorldClouds {
  hasClouds: boolean;
  highlight?: number;
  lowlight?: number;
  shelfHeight0?: number;
  shelfHeight1?: number;
  skyScale0?: number;
  skyScale1?: number;
  mode?: number;
}

export interface OffWorldColours {
  groundA: number;
  groundB: number;
  groundC: number;
  cliff: number;
  rubble: number;
  road: number;
  clear?: number;
}

export interface OffWorldStars {
  density: number;
  horizonOffset: number;
  horizonScale: number;
  horizonOpacity: number;
}

export interface OffWorldAudioLoop {
  src: string;
  loopStart: number;
  loopEnd: number;
}

export interface OffWorldAudio {
  ambiance: OffWorldAudioLoop;
  wind: OffWorldAudioLoop;
}

export interface OffWorldFrictionTable {
  road: number;
  regolith: number;
}

export interface OffWorldSurfaces {
  road: number;
  offroad: number;
}

/** One location's look after `{ ...common, ...time }` is spread. */
export interface OffWorldStyle {
  dust: number;
  maps: OffWorldMaps;
  colours: OffWorldColours;
  clouds: OffWorldClouds;
  friction: OffWorldFrictionTable;
  hasRubble: boolean;
  hasStars: boolean;
  stars?: OffWorldStars;
  hasEarth?: boolean;
  nightEarth?: boolean;
  fresnel?: number;
  audio: OffWorldAudio;
  surfaces: OffWorldSurfaces;
  lights: OffWorldLights;
  fog: OffWorldFog;
}

interface OffWorldCommonStyle {
  dust?: number;
  maps: OffWorldMaps;
  colours: OffWorldColours;
  clouds: OffWorldClouds;
  friction: OffWorldFrictionTable;
  hasRubble: boolean;
  hasStars: boolean;
  hasEarth?: boolean;
  fresnel?: number;
  audio: OffWorldAudio;
  surfaces: OffWorldSurfaces;
  lights?: OffWorldLights;
  fog?: OffWorldFog;
}

type OffWorldTimeStyle = Partial<
  Pick<OffWorldStyle, "dust" | "lights" | "fog" | "clouds" | "hasStars" | "stars" | "hasEarth" | "nightEarth">
>;

interface OffWorldLocationStyle {
  common: OffWorldCommonStyle;
  day: OffWorldTimeStyle;
  night: OffWorldTimeStyle;
}

/** Recovered `C4.style`. */
const OFFWORLD_STYLE_TABLE: Record<OffWorldLocation, OffWorldLocationStyle> = {
  mars: {
    common: {
      dust: 9074016,
      maps: { ...BASE_MAPS },
      colours: {
        groundA: 16761482,
        groundB: 6578009,
        groundC: 13805444,
        cliff: 11045233,
        rubble: 16768706,
        road: 12032379,
        clear: 16777215,
      },
      clouds: NO_CLOUDS,
      friction: OFFWORLD_FRICTION,
      hasRubble: true,
      hasStars: false,
      audio: OFFWORLD_AUDIO,
      surfaces: { road: GRAVEL, offroad: GRAVEL },
    },
    day: {
      dust: 8080429,
      lights: {
        headlights: { on: false, intensity: 20 },
        sun: { col: 16763550, offset: { x: -2, y: 10, z: -2 }, intensity: 5 },
        ambient: { col: 9074016, intensity: 3.4 },
        fresnelFactor: 1,
        radiance: undefined,
      },
      fog: {
        colA: 15383939,
        colB: 9541788,
        colC: 11375990,
        near: 0.8,
        far: 1,
        hazeHeight: 400,
        hazeIntensity: 0.2,
      },
      clouds: {
        hasClouds: false,
        highlight: 16777215,
        lowlight: 15658734,
        shelfHeight0: 1e3,
        shelfHeight1: 1200,
        skyScale0: 6e3,
        skyScale1: 3e3,
        mode: 0,
      },
    },
    night: {
      dust: 1446930,
      hasStars: true,
      stars: { density: 1, horizonOffset: 2, horizonScale: 4, horizonOpacity: 0 },
      fog: {
        colA: 3828888,
        colB: 2702412,
        colC: 5073280,
        near: 0,
        far: 1,
        hazeHeight: 300,
        hazeIntensity: 0.2,
      },
      lights: {
        headlights: { on: true, intensity: 200 },
        sun: { col: 5338516, offset: { x: -4, y: 10, z: -4 }, intensity: 1.25 },
        ambient: { col: 5338516, intensity: 0.3 },
        fresnelFactor: 1,
      },
    },
  },
  moon: {
    common: {
      maps: { ...VENUS_MAPS },
      colours: {
        groundA: 16777215,
        groundB: 0,
        groundC: 12434877,
        cliff: 12237498,
        rubble: 0,
        road: 11382189,
        clear: 0,
      },
      lights: {
        headlights: { on: false, intensity: 20 },
        sun: { col: 16316663, offset: { x: 4.75, y: 10, z: 3.5 }, intensity: 4.5 },
        ambient: { col: 16381425, intensity: 0.5 },
        fresnelFactor: 2.5,
      },
      fog: {
        colA: 0,
        colB: 0,
        colC: 0,
        near: 0.9,
        far: 1,
        hazeHeight: 0,
        hazeIntensity: -0.75,
      },
      clouds: NO_CLOUDS,
      friction: OFFWORLD_FRICTION,
      hasRubble: false,
      hasStars: true,
      hasEarth: true,
      fresnel: 0.2,
      audio: OFFWORLD_AUDIO,
      surfaces: { road: GRAVEL, offroad: GRAVEL },
    },
    day: {
      dust: 7368816,
      stars: { density: 2, horizonOffset: 0, horizonScale: 1, horizonOpacity: 0 },
    },
    night: {
      dust: 1120287,
      hasEarth: false,
      nightEarth: true,
      stars: { density: 3, horizonOffset: 0, horizonScale: 4, horizonOpacity: 0 },
      lights: {
        headlights: { on: true, intensity: 200 },
        sun: { col: 14085119, intensity: 0.2, offset: { x: 0, y: 10, z: 0 } },
        ambient: { col: 14085119, intensity: 0.12 },
        fresnelFactor: 0.5,
      },
      fog: {
        colA: 1553,
        colB: 2175055,
        colC: 2329,
        near: 0.9,
        far: 1,
        hazeHeight: 0,
        hazeIntensity: -1,
      },
    },
  },
  venus: {
    common: {
      maps: { ...VENUS_MAPS },
      colours: {
        groundA: 7368816,
        groundB: 0,
        groundC: 3552822,
        cliff: 3684408,
        rubble: 8882055,
        road: 4539717,
      },
      hasRubble: true,
      hasStars: false,
      lights: {
        headlights: { on: true, col: 8843518, intensity: 300 },
        sun: { col: 16775070, intensity: 1.5, offset: { x: 0, y: 10, z: 0 } },
        ambient: { col: 6312470, intensity: 3 },
        fresnelFactor: -0.5,
      },
      fog: {
        colA: 12628518,
        colB: 12628518,
        colC: 12628518,
        near: -0.1,
        far: 1,
        hazeHeight: -40,
        hazeIntensity: 0.25,
      },
      clouds: {
        hasClouds: true,
        highlight: 12628518,
        lowlight: 12628518,
        shelfHeight0: 1e3,
        shelfHeight1: 1500,
        skyScale0: 30,
        skyScale1: 20,
        mode: 0,
      },
      friction: OFFWORLD_FRICTION,
      audio: OFFWORLD_AUDIO,
      surfaces: { road: GRAVEL, offroad: GRAVEL },
    },
    day: { dust: 2038789 },
    night: {
      dust: 1973263,
      lights: {
        headlights: { on: true, col: 10282751, intensity: 400 },
        sun: { col: 12628550, offset: { x: 0, y: 10, z: 0 }, intensity: 0.2 },
        ambient: { col: 6312470, intensity: 0.7 },
        fresnelFactor: 1,
      },
      fog: {
        colA: 5657130,
        colB: 0,
        colC: 1118464,
        near: -0.1,
        far: 1,
        hazeHeight: -20,
        hazeIntensity: 0.58,
      },
      clouds: {
        hasClouds: true,
        highlight: 11184674,
        lowlight: 0,
        shelfHeight0: 1e3,
        shelfHeight1: 1500,
        skyScale0: 30,
        skyScale1: 20,
        mode: 0,
      },
    },
  },
};

/** Recovered `{ ...C4.style[location].common, ...C4.style[location][time] }` (`gi`). */
export function resolveOffWorldStyle(location: OffWorldLocation, time: OffWorldTime): OffWorldStyle {
  const entry = OFFWORLD_STYLE_TABLE[location];
  return { ...entry.common, ...entry[time] } as OffWorldStyle;
}

/** Recovered `qe`: the midline block all the road styles spread. */
const MIDLINE_BASE = {
  isStraight: false,
  minElev: -1e4,
  maxBridgeNodes: 0,
  minStartElev: -1e3,
  maxStartElev: 1e3,
};

/** Recovered `Qt`: road widths indexed by the RoadWidth setting (`Bt`). */
export const OFFWORLD_ROAD_WIDTHS = [3.3, 3.3, 4.1, 5] as const;

/** Recovered `C4.roadStyle` (`heightmap` blocks keep the original's lower-case `craterlayers`). */
export const OFFWORLD_ROAD_STYLES = [
  {
    midline: {
      ...MIDLINE_BASE,
      isStraight: true,
      smoothWindow: 9,
      maxGrad: 0.2,
      genRadius: 100,
      genMinRadius: 100,
    },
    heightmap: {
      scale: 160,
      offset: 0,
      resolution: 2,
      depth: 4,
      squared: false,
      craterlayers: 2,
      craterDepth: 0.5,
      craterProb: 0.5,
    },
    road: { width: OFFWORLD_ROAD_WIDTHS[2] },
  },
  {
    midline: { ...MIDLINE_BASE, smoothWindow: 9, maxGrad: 0.18, smoothFactor: 0.5 },
    heightmap: {
      scale: 200,
      offset: 0,
      resolution: 2,
      depth: 3,
      squared: false,
      craterlayers: 2,
      craterDepth: 0.5,
      craterProb: 0.5,
    },
    road: { width: OFFWORLD_ROAD_WIDTHS[3] },
  },
  {
    midline: {
      ...MIDLINE_BASE,
      smoothWindow: 7,
      maxGrad: 0.16,
      smoothFactor: 0.5,
      maxTurnDelta: 0.6,
    },
    heightmap: {
      scale: 200,
      offset: 0,
      resolution: 2,
      depth: 4,
      squared: false,
      craterlayers: 2,
      craterDepth: 0.5,
      craterProb: 0.5,
    },
    road: { width: OFFWORLD_ROAD_WIDTHS[2] },
  },
  {
    midline: { ...MIDLINE_BASE, smoothWindow: 7, maxGrad: 0.15, maxTurnDelta: 0.5 },
    heightmap: {
      scale: 150,
      offset: 0,
      resolution: 3,
      depth: 4,
      squared: false,
      craterlayers: 3,
      craterDepth: 1,
      craterProb: 0.5,
    },
    road: { width: OFFWORLD_ROAD_WIDTHS[1] },
  },
  {
    midline: {
      isStraight: true,
      smoothWindow: 7,
      maxGrad: 0.15,
      roadSink: 0.4,
      smoothFactor: 0.9,
      maxTurnDelta: 0.4,
      maxStartElev: 1e3,
    },
    heightmap: {
      scale: 0,
      offset: 150,
      layerResolutions: [2, 3, 5],
      squared: true,
      depthHeightFactor: 1.1,
      temper: true,
      temperBase: 50,
      temperBelow: 250,
      temperMin: 0.75,
      tileScaleRandom: 0.25,
    },
    road: { width: 20 },
  },
] as const;

export type OffWorldRoadStyle = (typeof OFFWORLD_ROAD_STYLES)[number];

export interface OffWorldViewDistancePreset {
  tileSize: number;
  lod0Horizon: number;
  lod1Horizon: number;
  roadNodes: number;
  objectDespawnHorizon: number;
  cloudAltitude: number;
  heightmapMaxCached: number;
}

export interface OffWorldDetailPreset {
  shadowRes: number;
  cellRes: number;
}

/** Recovered `C4.graphics`. */
export const OFFWORLD_GRAPHICS: {
  viewDistance: readonly OffWorldViewDistancePreset[];
  detail: readonly OffWorldDetailPreset[];
} = {
  viewDistance: [
    { tileSize: 300, lod0Horizon: 60, lod1Horizon: 15, roadNodes: 20, objectDespawnHorizon: 5, cloudAltitude: 300, heightmapMaxCached: 10 },
    { tileSize: 600, lod0Horizon: 80, lod1Horizon: 18, roadNodes: 25, objectDespawnHorizon: 10, cloudAltitude: 400, heightmapMaxCached: 15 },
    { tileSize: 1e3, lod0Horizon: 110, lod1Horizon: 21, roadNodes: 30, objectDespawnHorizon: 15, cloudAltitude: 500, heightmapMaxCached: 20 },
    { tileSize: 1700, lod0Horizon: 130, lod1Horizon: 24, roadNodes: 35, objectDespawnHorizon: 15, cloudAltitude: 600, heightmapMaxCached: 28 },
    { tileSize: 2500, lod0Horizon: 150, lod1Horizon: 25, roadNodes: 35, objectDespawnHorizon: 15, cloudAltitude: 700, heightmapMaxCached: 36 },
  ],
  detail: [
    { shadowRes: 256, cellRes: 20 },
    { shadowRes: 512, cellRes: 24 },
    { shadowRes: 1024, cellRes: 24 },
    { shadowRes: 2048, cellRes: 24 },
    { shadowRes: 2048, cellRes: 24 },
  ],
};
