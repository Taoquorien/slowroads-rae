/**
 * Graphics settings: the view-distance and detail presets, the first-visit
 * selection rule, and every constant the original derives from the selected
 * pair.
 *
 * Evidence (all read-only original bundles under
 * `slowroads-src/_app/immutable/chunks/`):
 * - `DevMidlineGenerator.7013ef99.js:16165-16350` — the `graphics.viewDistance`
 *   and `graphics.detail` tables of the default scene's settings schema (`mi`).
 * - `DriftmasMidlineGenerator.13fc1bad.js:824-955` — the Driftmas scene's own
 *   `K.graphics` tables (`rn`, `:5466-5508`); the derivation below is the same
 *   function, only the presets differ.
 * - `DevMidlineGenerator.7013ef99.js:21811-21857` — `Mp(viewDistance, detail)`,
 *   the derivation of every scene constant from the two presets.
 * - `DevMidlineGenerator.7013ef99.js:20703-20725` — `df` / `cf`, the derived
 *   dissolve, sprout, cloud-altitude and terrain-sink values.
 * - `DevMidlineGenerator.7013ef99.js:21858-21886` — `Lp` / `Rp`, the road-style
 *   loader and the road-width dependent constants.
 * - `conifers.26f84295.js:25654-25674` — the `Low..Ultra` enums, the
 *   "Graphics" store (`hn` / `C_`) and its render-scale and frame-rate tables.
 * - `SettingsManager.a31845d6.js:34585-34602` — the visit counter and the
 *   first-visit override.
 *
 * The selection comes from the persisted "Graphics" store; the settings
 * manager applies the first-visit rule once while it loads. `?viewDistance=` /
 * `?detail=` override the stored pair for validation captures.
 */

import { SettingsStore } from "./SettingsStore";
import { GRAPHICS_META } from "./settingsMeta";
import { metaRules } from "./settingsRules";

export enum ViewDistanceLevel {
  Low = 0,
  Medium = 1,
  High = 2,
  VeryHigh = 3,
  Ultra = 4,
}

export enum DetailLevel {
  Low = 0,
  Medium = 1,
  High = 2,
  VeryHigh = 3,
  Ultra = 4,
}

export interface ViewDistancePreset {
  /** Terrain/field tile edge length (`va` / `B0`). */
  tileSize: number;
  /** Midline nodes kept ahead of the vehicle (`Mn`). */
  roadNodes: number;
  /** Node distance inside which tiles render at LOD 0 (`Ln` / `Ts`). */
  lod0Horizon: number;
  /** Node distance inside which tiles/chunks render at LOD 1 (`ki` / `ms`). */
  lod1Horizon: number;
  imposterDissolveStart: number;
  /** Midline nodes behind the vehicle after which objects despawn (`il`). */
  objectDespawnHorizon: number;
  bridgeLookahead: number;
  /** Cloud layer altitude (`Ia`). */
  cloudAltitude: number;
  /** Field layout tile edge length (`fl`). */
  fieldMapScale: number;
  /** Half-width of the road-segment index scan window (`pl` / `M6`). */
  midlineIndexMargin: number;
  /** Midline nodes ahead of the vehicle that get fine samples (`yo`). */
  midlineFineHorizon: number;
  /** Longest run of nodes a single wall segment may span (`xs` / `M1`). */
  maxWallLength: number;
  heightmapMaxCached: number;
  imposterInstanceSize: number;
  treeInstanceSize: number;
}

export interface DetailPreset {
  shadowRes: number;
  /** Subdivisions of each 10 m chunk cell (`rs` / `cs`). */
  cellRes: number;
  sea: { res: number; depth: boolean; waves: boolean };
  trees: { has3D: boolean; typeCount: number };
  bridges: { genArches: boolean; segments: number };
  grass: { margin: number; density: number };
  fields: { render: boolean; treeDensity: number; col: boolean; boundary: boolean };
}

/** `mi.graphics.viewDistance`. */
export const VIEW_DISTANCE_PRESETS: readonly ViewDistancePreset[] = [
  {
    tileSize: 240,
    roadNodes: 20,
    lod0Horizon: 50,
    lod1Horizon: 13,
    imposterDissolveStart: 32,
    objectDespawnHorizon: 5,
    bridgeLookahead: 50,
    cloudAltitude: 300,
    fieldMapScale: 700,
    midlineIndexMargin: 140,
    midlineFineHorizon: 200,
    maxWallLength: 20,
    heightmapMaxCached: 12,
    imposterInstanceSize: 400,
    treeInstanceSize: 400,
  },
  {
    tileSize: 480,
    roadNodes: 25,
    lod0Horizon: 80,
    lod1Horizon: 16,
    imposterDissolveStart: 48,
    objectDespawnHorizon: 10,
    bridgeLookahead: 90,
    cloudAltitude: 300,
    fieldMapScale: 800,
    midlineIndexMargin: 160,
    midlineFineHorizon: 300,
    maxWallLength: 25,
    heightmapMaxCached: 16,
    imposterInstanceSize: 1600,
    treeInstanceSize: 450,
  },
  {
    tileSize: 840,
    roadNodes: 30,
    lod0Horizon: 100,
    lod1Horizon: 19,
    imposterDissolveStart: 64,
    objectDespawnHorizon: 15,
    bridgeLookahead: 160,
    cloudAltitude: 400,
    fieldMapScale: 1000,
    midlineIndexMargin: 180,
    midlineFineHorizon: 400,
    maxWallLength: 30,
    heightmapMaxCached: 20,
    imposterInstanceSize: 4000,
    treeInstanceSize: 475,
  },
  {
    tileSize: 1500,
    roadNodes: 35,
    lod0Horizon: 120,
    lod1Horizon: 22,
    imposterDissolveStart: 96,
    objectDespawnHorizon: 15,
    bridgeLookahead: 200,
    cloudAltitude: 500,
    fieldMapScale: 1000,
    midlineIndexMargin: 200,
    midlineFineHorizon: 500,
    maxWallLength: 30,
    heightmapMaxCached: 28,
    imposterInstanceSize: 7500,
    treeInstanceSize: 500,
  },
  {
    tileSize: 2000,
    roadNodes: 40,
    lod0Horizon: 140,
    lod1Horizon: 25,
    imposterDissolveStart: 128,
    objectDespawnHorizon: 15,
    bridgeLookahead: 300,
    cloudAltitude: 600,
    fieldMapScale: 1000,
    midlineIndexMargin: 200,
    midlineFineHorizon: 600,
    maxWallLength: 30,
    heightmapMaxCached: 40,
    imposterInstanceSize: 16000,
    treeInstanceSize: 525,
  },
];

/** `mi.graphics.detail`. */
export const DETAIL_PRESETS: readonly DetailPreset[] = [
  {
    shadowRes: 256,
    cellRes: 10,
    sea: { res: 0.2, depth: false, waves: false },
    trees: { has3D: false, typeCount: 2 },
    bridges: { genArches: false, segments: 4 },
    grass: { margin: 0, density: 0 },
    fields: { render: false, treeDensity: 0, col: false, boundary: false },
  },
  {
    shadowRes: 512,
    cellRes: 16,
    sea: { res: 0.3, depth: false, waves: true },
    trees: { has3D: true, typeCount: 2 },
    bridges: { genArches: true, segments: 4 },
    grass: { margin: 16, density: 0.5 },
    fields: { render: true, treeDensity: 0.7, col: false, boundary: false },
  },
  {
    shadowRes: 1024,
    cellRes: 20,
    sea: { res: 0.4, depth: true, waves: true },
    trees: { has3D: true, typeCount: 2 },
    bridges: { genArches: true, segments: 8 },
    grass: { margin: 20, density: 0.65 },
    fields: { render: true, treeDensity: 1, col: true, boundary: false },
  },
  {
    shadowRes: 2048,
    cellRes: 20,
    sea: { res: 0.5, depth: true, waves: true },
    trees: { has3D: true, typeCount: 2 },
    bridges: { genArches: true, segments: 8 },
    grass: { margin: 24, density: 0.75 },
    fields: { render: true, treeDensity: 1, col: true, boundary: false },
  },
  {
    shadowRes: 2048,
    cellRes: 20,
    sea: { res: 0.5, depth: true, waves: true },
    trees: { has3D: true, typeCount: 2 },
    bridges: { genArches: true, segments: 8 },
    grass: { margin: 28, density: 0.85 },
    fields: { render: true, treeDensity: 1, col: true, boundary: true },
  },
];

/** One scene's pair of preset tables: `mi.graphics` (default) or `K.graphics` (Driftmas). */
export interface GraphicsPresetTables {
  viewDistance: readonly ViewDistancePreset[];
  detail: readonly DetailPreset[];
}

const DEFAULT_GRAPHICS_PRESETS: GraphicsPresetTables = {
  viewDistance: VIEW_DISTANCE_PRESETS,
  detail: DETAIL_PRESETS,
};

/**
 * The Driftmas scene's tables (`DriftmasMidlineGenerator.13fc1bad.js:824-955`).
 * Every detail level uses 24 cell subdivisions; the grass densities are
 * 0 / 0.2 / 0.3 / 0.4 / 0.4 and the imposter instance sizes
 * 800 / 2500 / 5000 / 16000 / 25000.
 */
export const DRIFTMAS_GRAPHICS_PRESETS: GraphicsPresetTables = {
  viewDistance: [
    {
      tileSize: 240,
      roadNodes: 20,
      lod0Horizon: 50,
      lod1Horizon: 13,
      imposterDissolveStart: 32,
      objectDespawnHorizon: 5,
      bridgeLookahead: 50,
      cloudAltitude: 300,
      fieldMapScale: 700,
      midlineIndexMargin: 140,
      midlineFineHorizon: 200,
      maxWallLength: 20,
      heightmapMaxCached: 12,
      imposterInstanceSize: 800,
      treeInstanceSize: 400,
    },
    {
      tileSize: 480,
      roadNodes: 25,
      lod0Horizon: 80,
      lod1Horizon: 16,
      imposterDissolveStart: 48,
      objectDespawnHorizon: 10,
      bridgeLookahead: 90,
      cloudAltitude: 300,
      fieldMapScale: 800,
      midlineIndexMargin: 160,
      midlineFineHorizon: 300,
      maxWallLength: 25,
      heightmapMaxCached: 16,
      imposterInstanceSize: 2500,
      treeInstanceSize: 450,
    },
    {
      tileSize: 840,
      roadNodes: 30,
      lod0Horizon: 100,
      lod1Horizon: 19,
      imposterDissolveStart: 64,
      objectDespawnHorizon: 15,
      bridgeLookahead: 160,
      cloudAltitude: 400,
      fieldMapScale: 1000,
      midlineIndexMargin: 180,
      midlineFineHorizon: 400,
      maxWallLength: 30,
      heightmapMaxCached: 20,
      imposterInstanceSize: 5000,
      treeInstanceSize: 475,
    },
    {
      tileSize: 1500,
      roadNodes: 35,
      lod0Horizon: 120,
      lod1Horizon: 22,
      imposterDissolveStart: 96,
      objectDespawnHorizon: 15,
      bridgeLookahead: 200,
      cloudAltitude: 500,
      fieldMapScale: 1000,
      midlineIndexMargin: 200,
      midlineFineHorizon: 500,
      maxWallLength: 30,
      heightmapMaxCached: 28,
      imposterInstanceSize: 16000,
      treeInstanceSize: 500,
    },
    {
      tileSize: 2000,
      roadNodes: 40,
      lod0Horizon: 140,
      lod1Horizon: 25,
      imposterDissolveStart: 128,
      objectDespawnHorizon: 15,
      bridgeLookahead: 300,
      cloudAltitude: 600,
      fieldMapScale: 1000,
      midlineIndexMargin: 200,
      midlineFineHorizon: 600,
      maxWallLength: 30,
      heightmapMaxCached: 40,
      imposterInstanceSize: 25000,
      treeInstanceSize: 525,
    },
  ],
  detail: [
    {
      shadowRes: 256,
      cellRes: 24,
      sea: { res: 0.2, depth: false, waves: false },
      trees: { has3D: false, typeCount: 2 },
      bridges: { genArches: false, segments: 4 },
      grass: { margin: 0, density: 0 },
      fields: { render: false, treeDensity: 0, col: false, boundary: false },
    },
    {
      shadowRes: 512,
      cellRes: 24,
      sea: { res: 0.3, depth: false, waves: true },
      trees: { has3D: true, typeCount: 2 },
      bridges: { genArches: true, segments: 4 },
      grass: { margin: 16, density: 0.2 },
      fields: { render: true, treeDensity: 0.7, col: false, boundary: false },
    },
    {
      shadowRes: 1024,
      cellRes: 24,
      sea: { res: 0.4, depth: true, waves: true },
      trees: { has3D: true, typeCount: 2 },
      bridges: { genArches: true, segments: 8 },
      grass: { margin: 20, density: 0.3 },
      fields: { render: true, treeDensity: 1, col: true, boundary: false },
    },
    {
      shadowRes: 2048,
      cellRes: 24,
      sea: { res: 0.5, depth: true, waves: true },
      trees: { has3D: true, typeCount: 2 },
      bridges: { genArches: true, segments: 8 },
      grass: { margin: 24, density: 0.4 },
      fields: { render: true, treeDensity: 1, col: true, boundary: false },
    },
    {
      shadowRes: 2048,
      cellRes: 24,
      sea: { res: 0.5, depth: true, waves: true },
      trees: { has3D: true, typeCount: 2 },
      bridges: { genArches: true, segments: 8 },
      grass: { margin: 28, density: 0.4 },
      fields: { render: true, treeDensity: 1, col: true, boundary: true },
    },
  ],
};

export interface GraphicsSelection {
  viewDistance: ViewDistanceLevel;
  detail: DetailLevel;
}

/** Recovered `yg` (`conifers.26f84295.js:24697-24700`). */
const MOBILE_USER_AGENT = /Mobi|Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i;

export function isMobileDevice(): boolean {
  // The original reads `navigator` directly; the reconstruction also imports
  // this module from Node (the unit tests), where neither global exists.
  if (typeof navigator === "undefined") return false;
  return MOBILE_USER_AGENT.test(navigator.userAgent);
}

/** Recovered `Dg` (`conifers.26f84295.js:25388-25394`). */
export function isTouchCapable(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") return false;
  return (
    "ontouchstart" in window ||
    navigator.maxTouchPoints > 0 ||
    ((navigator as Navigator & { msMaxTouchPoints?: number }).msMaxTouchPoints ?? 0) > 0
  );
}

/**
 * The "Graphics" settings group (`C_` / `We` /
 * `X` in the original; `conifers.26f84295.js:25659-25674`).
 *
 * `snowEffects`, `fovEffects`, `cameraUseMotionDir` and `cameraUseSteerDir`
 * are stored by the original but never read by the Dev scene.
 */
export interface GraphicsSettings {
  viewDistance: ViewDistanceLevel;
  detail: DetailLevel;
  snowEffects: boolean;
  /** Index into `RENDER_SCALES`. */
  renderScale: number;
  verticalFov: number;
  cameraSmoothing: number;
  /** Index into `MAX_FRAMERATES`; 0 (the default) means no limit. */
  maxFramerate: number;
  useNativeRenderScale: boolean;
  fovEffects: boolean;
  fovEffectStrength: number;
  cameraUseMotionDir: boolean;
  cameraUseSteerDir: boolean;
  motionDirBlend: number;
  steerDirBlend: number;
}

/** Recovered `kg`: the render-scale choices, as device pixel ratios. */
export const RENDER_SCALES = [0.5, 0.75, 1, 1.5, 2] as const;

/** Recovered `Gg`: the frame-rate choices. */
export const MAX_FRAMERATES = [-1, 30, 45, 60, 90, 120, 144, 160, 240] as const;

/** Recovered `hn`: mobile or touch devices start one step lower. */
export const GRAPHICS_DEFAULTS: GraphicsSettings = {
  viewDistance: isMobileDevice() || isTouchCapable() ? ViewDistanceLevel.Low : ViewDistanceLevel.High,
  detail: isMobileDevice() || isTouchCapable() ? DetailLevel.Medium : DetailLevel.High,
  snowEffects: true,
  renderScale: 2,
  verticalFov: 68,
  cameraSmoothing: 0.3,
  maxFramerate: 0,
  useNativeRenderScale: false,
  fovEffects: true,
  fovEffectStrength: 0.8,
  cameraUseMotionDir: false,
  cameraUseSteerDir: false,
  motionDirBlend: 0,
  steerDirBlend: 0,
};

/**
 * The original's module-level `C_`; it persists under
 * `localStorage["settings_Graphics"]`. The rows of the Graphics tab's camera
 * section are range-checked and rounded to their precision; every other key
 * passes as given (`conifers.26f84295.js:25674-25685`).
 */
export const graphicsSettings = new SettingsStore<GraphicsSettings>(
  GRAPHICS_DEFAULTS,
  "settings_Graphics",
  metaRules<GraphicsSettings>(GRAPHICS_META.camera ?? {}, { acceptUnknown: true }),
);

/** The desktop defaults (`hn` on a device that is neither mobile nor touch). */
export const STORED_GRAPHICS_DEFAULTS: GraphicsSelection = {
  viewDistance: ViewDistanceLevel.High,
  detail: DetailLevel.High,
};

/**
 * Recovered first-visit rule (`SettingsManager.a31845d6.js:34595-34602`):
 * mobile user agents get Low/Medium, screens smaller than 1600x960 get
 * Medium/Medium, screens larger than 2000x1100 get Medium view distance, and
 * anything else is left alone.
 */
export function firstVisitGraphics(
  isMobile: boolean,
  screenWidth: number,
  screenHeight: number,
): Partial<GraphicsSelection> {
  if (isMobile) return { viewDistance: ViewDistanceLevel.Low, detail: DetailLevel.Medium };
  if (screenWidth < 1600 || screenHeight < 960) {
    return { viewDistance: ViewDistanceLevel.Medium, detail: DetailLevel.Medium };
  }
  if (screenWidth > 2000 || screenHeight > 1100) return { viewDistance: ViewDistanceLevel.Medium };
  return {};
}

function parseLevel(value: string | null, fallback: number): number {
  if (value === null || value === "") return fallback;
  const parsed = Number(value);
  if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 4) return parsed;
  const byName: Record<string, number> = {
    low: 0,
    medium: 1,
    high: 2,
    veryhigh: 3,
    "very high": 3,
    ultra: 4,
  };
  return byName[value.toLowerCase()] ?? fallback;
}

/**
 * Resolve the selection for a page load: the stored "Graphics" values. The
 * `?viewDistance=` / `?detail=` overrides are for validation captures and are
 * not written to the store.
 */
export function resolveGraphicsSelection(params: URLSearchParams): GraphicsSelection {
  const stored = {
    viewDistance: graphicsSettings.get("viewDistance"),
    detail: graphicsSettings.get("detail"),
  };
  return {
    viewDistance: parseLevel(params.get("viewDistance"), stored.viewDistance) as ViewDistanceLevel,
    detail: parseLevel(params.get("detail"), stored.detail) as DetailLevel,
  };
}

/** Road-width dependent constants (`Rp`, `DevMidlineGenerator:21871-21886`). */
export interface RoadWidthConstants {
  /** `it` — the style's road width (also the ribbon half-width). */
  roadWidth: number;
  /** `ms` — narrow roads (`it < 2.25`) use the other barrier constants. */
  narrow: boolean;
  /** `$n` — wall distance from the centreline: road width + 2. */
  wallDistance: number;
  /** `Do` — half the road width. */
  halfWidth: number;
  /** `Mo` — corridor blend margin: `20 - roadWidth`. */
  vergeMargin: number;
  /** `ya` — BARRIER_GRADIENT_THRESHOLD. */
  barrierGradientThreshold: number;
  /** `Da` — BARRIER_GRADIENT_MAINT. */
  barrierGradientMaint: number;
  /** `Ma`. */
  barrierMaint: number;
  /** `La`. */
  barrierLanding: number;
  /** `Ra` — BARRIER_DIST. */
  barrierDist: number;
  /** `Ca`. */
  barrierClearance: number;
  /** `ma`. */
  barrierEnabled: boolean;
}

export function deriveRoadWidthConstants(roadWidth: number): RoadWidthConstants {
  const narrow = roadWidth < 2.25;
  return {
    roadWidth,
    narrow,
    wallDistance: 2 + roadWidth,
    halfWidth: roadWidth / 2,
    vergeMargin: 20 - roadWidth,
    barrierGradientThreshold: narrow ? 4 : 2,
    barrierGradientMaint: narrow ? 2.5 : 1.5,
    barrierMaint: narrow ? 1 : 0.4,
    barrierLanding: narrow ? 0.5 : 0.2,
    barrierDist: narrow ? 0.8 : 0.4,
    barrierClearance: narrow ? 1.2 : 0.8,
    barrierEnabled: !narrow,
  };
}

/**
 * Every scene constant derived from the selected presets (`Mp` + `df` + `cf`).
 * Original minified names are given in comments so each value can be traced.
 */
export interface GraphicsConstants {
  viewDistance: ViewDistancePreset;
  detail: DetailPreset;

  /** `Dn` — heightmap tiles kept cached. */
  heightmapMaxCached: number;
  /** `Dt` — fog distance: `tileSize * 2`. */
  fogDistance: number;
  /** `ws` — `detail > 2`. */
  highDetailFog: boolean;
  /** `Mn`. */
  roadNodes: number;
  /** `va` / `B0` — terrain and field tile edge length. */
  tileSize: number;
  /** `rs` / `cs` — chunk cell subdivisions. */
  cellRes: number;
  /** `Ln` / `Ts`. */
  lod0Horizon: number;
  /** `ki` / `ms`. */
  lod1Horizon: number;
  /** `sl` — `lod1Horizon * 2`. */
  lod1HorizonDouble: number;
  /** `al` — `lod1Horizon / 2`. */
  lod1HorizonHalf: number;
  /** `SIGN_LOOKAHEAD` (`bf`) — `lod1Horizon * 2`: nodes ahead of the vehicle signs are placed for. */
  signLookahead: number;
  /** `SIGN_RETIRE_HORIZON` (`bg`) — `lod1Horizon / 2`: nodes behind a sign's node at which it retires. */
  signRetireHorizon: number;
  /** `Gn` / `Se`. */
  shadowRes: number;
  /** `wa` — sea grid resolution scaled to the tile size. */
  seaRes: number;
  /** `Rn` — `seaRes + 1`. */
  seaResPlusOne: number;
  /** `Zn`. */
  trees3D: boolean;
  /** `Qn`. */
  treeTypeCount: number;
  /** `jn`. */
  imposterInstanceSize: number;
  /** `Xn`. */
  treeInstanceSize: number;
  /** `xs` / `M1`. */
  maxWallLength: number;
  /** `Jn` / `Y3` — `maxWallLength / 2 - 4`. */
  wallSplitMargin: number;
  /** `il`. */
  objectDespawnHorizon: number;
  /** `ol`. */
  bridgeLookahead: number;
  /** `rl`. */
  bridgeArches: boolean;
  /** `Ta`. */
  bridgeSegments: number;
  /** `Ia` / `E3`. */
  cloudAltitude: number;
  /** `Fa` — `max(fogDistance * 2, cloudAltitude * 12)`. */
  cloudRange: number;
  /** `ll` — `max(20, cloudRange / 400)`. */
  cloudSegmentSize: number;
  /** `Sa`. */
  grassMargin: number;
  /** `ba`. */
  grassDensity: number;
  /** `xa` — grass instance budget. */
  grassInstances: number;
  /** `Kn` — `grassInstances * 0.2`. */
  grassInstancesReserve: number;
  /** `Yn` — `detail == 0`. */
  lowestDetail: boolean;
  /** `fl`. */
  fieldMapScale: number;
  /** `pl` / `M6`. */
  midlineIndexMargin: number;
  /** `yo`. */
  midlineFineHorizon: number;
  /** `Al` / `ct` — fields render. */
  fieldsRender: boolean;
  /** `vl` / `t6` — field colours. */
  fieldsColour: boolean;
  /** `wl` — field boundary. */
  fieldsBoundary: boolean;
  /** `ml` — field tree density factor. */
  fieldTreeDensity: number;

  // `cf` — view-distance derived material/streaming values.
  /** `oe.dissolveFar` — 3D tree dissolve far distance. */
  treeDissolveFar: number;
  /** `oe.dissolveInterval`. */
  treeDissolveInterval: number;
  /** `oe.dissolveNear`. */
  treeDissolveNear: number;
  /** `ae.userData.dissolveFar` — imposter dissolve far distance. */
  imposterDissolveFar: number;
  /** `ae.userData.dissolveInterval`. */
  imposterDissolveInterval: number;
  /** `ae.userData.dissolveNear`. */
  imposterDissolveNear: number;
  /** `ge.userData.sproutFar` — squared distance. */
  grassSproutFar: number;
  /** `ge.userData.sproutNear` — squared distance. */
  grassSproutNear: number;
  /** `Re.userData.sproutFar`. */
  bushSproutFar: number;
  /** `Re.userData.sproutNear`. */
  bushSproutNear: number;

  // `df` — detail derived water defines.
  /** `WATER_DEPTH`. */
  waterDepth: boolean;
  /** `WATER_WAVES`. */
  waterWaves: boolean;
}

/**
 * Recovered `Mp(viewDistanceIndex, detailIndex)` (default scene) and `rn`
 * (Driftmas): the same derivation over the selected scene's preset tables.
 */
export function deriveGraphicsConstants(
  selection: GraphicsSelection,
  presets: GraphicsPresetTables = DEFAULT_GRAPHICS_PRESETS,
): GraphicsConstants {
  const viewDistance = presets.viewDistance[selection.viewDistance] ?? presets.viewDistance[2]!;
  const detail = presets.detail[selection.detail] ?? presets.detail[2]!;

  const fogDistance = viewDistance.tileSize * 2;
  const lod1Horizon = viewDistance.lod1Horizon;
  const cloudRange = Math.max(fogDistance * 2, viewDistance.cloudAltitude * 12);
  const grassInstances = detail.cellRes * detail.cellRes * detail.grass.density * lod1Horizon * (1 + detail.grass.margin / 12);

  const treeDissolveFar = lod1Horizon * 10;
  const treeDissolveInterval = Math.floor(lod1Horizon * 10 * 0.3);
  const treeDissolveNear = treeDissolveFar - treeDissolveInterval;
  const imposterDissolveFar = treeDissolveNear + treeDissolveInterval * 0.6;
  const imposterDissolveInterval = treeDissolveInterval;
  const imposterDissolveNear = imposterDissolveFar - imposterDissolveInterval;
  const grassSproutFar = (lod1Horizon * 12.5) ** 2;
  const grassSproutNear = (lod1Horizon * 12.5 * 0.5) ** 2;

  return {
    viewDistance,
    detail,
    heightmapMaxCached: viewDistance.heightmapMaxCached,
    fogDistance,
    highDetailFog: selection.detail > 2,
    roadNodes: viewDistance.roadNodes,
    tileSize: viewDistance.tileSize,
    cellRes: detail.cellRes,
    lod0Horizon: viewDistance.lod0Horizon,
    lod1Horizon,
    lod1HorizonDouble: lod1Horizon * 2,
    lod1HorizonHalf: lod1Horizon / 2,
    // `SIGN_LOOKAHEAD = LOD_1_HORIZON * 2`, `SIGN_RETIRE_HORIZON =
    // LOD_1_HORIZON / 2` (`DevMidlineGenerator.7013ef99.js:23412-23413, 23472-23474`).
    signLookahead: lod1Horizon * 2,
    signRetireHorizon: lod1Horizon / 2,
    shadowRes: detail.shadowRes,
    seaRes: Math.max(1, Math.floor(detail.sea.res * (viewDistance.tileSize / 20))),
    seaResPlusOne: Math.max(1, Math.floor(detail.sea.res * (viewDistance.tileSize / 20))) + 1,
    trees3D: detail.trees.has3D,
    treeTypeCount: detail.trees.typeCount,
    imposterInstanceSize: viewDistance.imposterInstanceSize,
    treeInstanceSize: viewDistance.treeInstanceSize,
    maxWallLength: viewDistance.maxWallLength,
    wallSplitMargin: viewDistance.maxWallLength / 2 - 4,
    objectDespawnHorizon: viewDistance.objectDespawnHorizon,
    bridgeLookahead: viewDistance.bridgeLookahead,
    bridgeArches: detail.bridges.genArches,
    bridgeSegments: detail.bridges.segments,
    cloudAltitude: viewDistance.cloudAltitude,
    cloudRange,
    cloudSegmentSize: Math.max(20, cloudRange / 400),
    grassMargin: detail.grass.margin,
    grassDensity: detail.grass.density,
    grassInstances,
    grassInstancesReserve: grassInstances * 0.2,
    lowestDetail: selection.detail === 0,
    fieldMapScale: viewDistance.fieldMapScale,
    midlineIndexMargin: viewDistance.midlineIndexMargin,
    midlineFineHorizon: viewDistance.midlineFineHorizon,
    fieldsRender: detail.fields.render,
    fieldsColour: detail.fields.col,
    fieldsBoundary: detail.fields.boundary,
    fieldTreeDensity: detail.fields.treeDensity,
    treeDissolveFar,
    treeDissolveInterval,
    treeDissolveNear,
    imposterDissolveFar,
    imposterDissolveInterval,
    imposterDissolveNear,
    grassSproutFar,
    grassSproutNear,
    bushSproutFar: grassSproutFar,
    bushSproutNear: grassSproutNear,
    waterDepth: detail.sea.depth,
    waterWaves: detail.sea.waves,
  };
}
