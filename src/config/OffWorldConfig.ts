import type { StarsPreset } from "../environment/Presets";
import { RoadWidth } from "./ControlSettings";
import type { GraphicsSelection } from "./GraphicsSettings";
import type { CoarseLookup, FineLookup } from "../road/RoadLookups";
import type { RoadNode } from "../road/RoadNode";
import { GradientNoise } from "../terrain/PerlinNoise";
import type { OffWorldHeightmapConfig } from "../terrain/OffWorldHeightmap";
import {
  OFFWORLD_GRAPHICS,
  OFFWORLD_ROAD_STYLES,
  OFFWORLD_ROAD_WIDTHS,
} from "../world/offworld/styleTable";
import type { OffWorldAudio, OffWorldLights, OffWorldStyle } from "../world/offworld/styleTable";

/**
 * The Off-World scene's configuration module — the recovered module-level
 * state and loaders of `SettingsManager.a31845d6.js:17397-17595`.
 *
 * The original keeps every scene constant in module-level variables that four
 * loaders overwrite (`li` graphics, `ui` road style, `p9` road width, `gi`
 * aesthetic style), and two functions the terrain, the walls and the surface
 * all call (`x9` corridor blend, `pi`/`f9` blend curve). One instance of this
 * class plays that role for one Off-World world, as `DriftmasConfig` does for
 * Driftmas.
 */

/** `Qh`: the road-surface bump noise in `x9` (`scale 0.6`, 80 m tiles). */
const roadBumpNoise = new GradientNoise({
  scale: 0.6,
  offset: 0,
  resolution: 5,
  depth: 3,
  upscale: 3,
  tileSize: 80,
  repeated: true,
});

/** `Kh`: the terrain blend noise in `x9` (`scale 16`, 100 m tiles). */
const terrainBlendNoise = new GradientNoise({
  scale: 16,
  offset: 8,
  resolution: 8,
  depth: 2,
  upscale: 3,
  tileSize: 100,
  repeated: true,
});

/** Recovered `f9`: the smootherstep used by the road profile. */
export function smootherstep(c: number): number {
  return (c * (c * 6 - 15) + 10) * c * c * c;
}

/** Recovered `pi`: the road-blend curve, `sqrt(f9(c))`. */
export function roadLerp(c: number): number {
  return Math.sqrt(smootherstep(c));
}

/** Scratch object `V0` of `x9`. */
const V0 = { h: 0, l: 0, la: 0, rm: 0, lt: 0, rd: 0 };

/** A road lookup plus the scratch fields `x9` writes. */
export interface OffWorldLookup extends FineLookup, CoarseLookup {
  /** Interpolated smoothing offset of the segment's nodes (`i.h`). */
  h: number;
  /** Interpolated `|gf|` (`i.gfa`). */
  gfa: number;
  /** Crossfall/noise factor (`i.ga`). */
  ga: number;
  /** Half-width of the flat road zone (`i.w`). */
  w: number;
  /** Interpolated corridor blend (`i.blend`). */
  blend: number;
  /** Interpolated bank (`i.slope`). */
  slope: number;
}

export function createOffWorldLookup(): OffWorldLookup {
  return {
    d: 0,
    y: 0,
    da: 0,
    s: 1,
    g: 0,
    t: 0,
    n: null as unknown as RoadNode,
    nf: null as unknown as RoadNode,
    t1: 0,
    h: 0,
    gfa: 0,
    ga: 0,
    w: 0,
    blend: 0,
    slope: 0,
  };
}

/** The road-style heightmap block (`k9`): kept as the raw table entry. */
export type OffWorldHeightmapStyle = Record<string, unknown>;

export class OffWorldConfig {
  // ---- graphics (`li`) ---------------------------------------------------
  /** `U9` — `HEIGHTMAP_MAX_CACHED`. */
  heightmapMaxCached = 32;
  /** `n1` — `FWD_VIEW_DISTANCE`: `tileSize * 2`. */
  viewDistance = 0;
  /** `K8` — `ROAD_NODES`. */
  roadNodes = 0;
  /** `G9` — `TILE_SIZE`. */
  tileSize = 0;
  /** `P9` — `CELL_SIZE` (always 20). */
  cellSize = 20;
  /** `H9` — `CELL_RES`. */
  cellRes = 0;
  /** `B9` — `LOD_0_HORIZON`. */
  lod0Horizon = 0;
  /** `Z9` — `LOD_1_HORIZON`. */
  lod1Horizon = 0;
  /** `nt` — `SHADOW_RES`. */
  shadowRes = 256;
  /** `pe` — rubble instances (`lod1Horizon * cellRes * 10`). */
  rubbleMaxCount = 1e3;
  /** `E3` — `CLOUD_ALTITUDE`. */
  cloudAltitude = 200;
  /** `P2` — cloud plane size: `max(viewDistance * 2, cloudAltitude * 12)`. */
  cloudRange = 1600;
  /** `O3` — cloud plane subdivisions: `max(20, cloudRange / 400)`. */
  cloudRes = 20;
  /** `Y9` — `FOG_EXP2` (`detail >= 2`). */
  fogExp2 = false;
  /** `ge` — `FOG_DENSITY`: `sqrt(5 / viewDistance^2)`. */
  fogDensity = 0;

  // ---- road style (`ui`) -------------------------------------------------
  /** `k9` — `HEIGHTMAP`. */
  heightmap: OffWorldHeightmapStyle = {};
  /** `_9` — `MIDLINE`. */
  midline: Record<string, unknown> = {};
  /** `N3` — `ROAD_WIDTH_AUTO`: the road style's own width. */
  roadStyleWidth = 0;
  /** `u1` — `ROAD_WIDTH`. */
  roadWidth = 0;
  /** `j9` — `ROAD_WIDTH_HALF`. */
  roadWidthHalf = 0;
  /** `F9` — `ROAD_MARGIN` (`24 - roadWidth`). */
  roadMargin = 16;
  /** `q8` — `ROAD_WIDTH_EXTRA` (0). */
  readonly roadWidthExtra = 0;

  // ---- aesthetic style (`gi`) --------------------------------------------
  /** `L3` / `T3` / `R3` — fog colours. */
  fogColA = 0;
  fogColB = 0;
  fogColC = 0;
  /** `de` — fog near, as a fraction of the view distance. */
  fogNearFactor = 0;
  /** `le` / `ue` — fog near and far distances. */
  fogNear = 0;
  fogFar = 0;
  /** `$9` / `Q9` — fog haze. */
  fogHazeHeight = 0;
  fogHazeIntensity = 0;
  /** `D3` / `X9` — road and off-road friction. */
  roadFriction = 1.1;
  regolithFriction = 0.75;
  /** `ei` / `ti` — road and off-road bounce. */
  roadBounce = 0.8;
  offroadBounce = 0.25;
  /** `W9` / `V9` — road and off-road surface ids. */
  roadSurface = 0;
  offroadSurface = 1;
  /** `E1` — lights. */
  lights: OffWorldLights | null = null;
  /** `j2` — audio loops. */
  audio: OffWorldAudio | null = null;
  /** `j3` — `HAS_RUBBLE`. */
  hasRubble = true;
  /** `ee` — `HAS_STARS` (`!!stars`). */
  hasStars = false;
  /** `k3` — the stars preset (`stars`), false/undefined when there are none. */
  starConfig: StarsPreset | false | undefined = undefined;
  /** `U3` — `HAS_EARTH`. */
  hasEarth = false;
  /** `K9` — `NIGHT_EARTH` (0 or 1; the earthrise plane's roll). */
  nightEarth = 0;
  /** `rt` — `HAS_CLOUDS`. */
  hasClouds = false;
  /** `ni` — the earthrise's offset from the camera (`worldPos + ni`). */
  readonly earthOffset = { x: 50, y: 25, z: -100 };

  // ---- fixed scene constants ---------------------------------------------
  /** `si` — speed (m/s) at which the wind loop is at full volume. */
  readonly audioWindSpeed = 30;
  /** `ai` — wind volume share at full speed. */
  readonly audioWindVol = 0.75;

  // ---- graphics (`li`) ---------------------------------------------------
  /**
   * Recovered `li(viewDistance, detail)`. `vh(t)` (the cloud altitude and the
   * terrain sink distance uniforms) is applied by the world after this.
   */
  loadGraphicsSettings(selection: GraphicsSelection): void {
    const view = OFFWORLD_GRAPHICS.viewDistance[selection.viewDistance] ?? OFFWORLD_GRAPHICS.viewDistance[2]!;
    const detail = OFFWORLD_GRAPHICS.detail[selection.detail] ?? OFFWORLD_GRAPHICS.detail[2]!;
    this.heightmapMaxCached = view.heightmapMaxCached;
    this.viewDistance = view.tileSize * 2;
    this.fogExp2 = selection.detail >= 2;
    this.fogDensity = Math.sqrt(5 / (this.viewDistance * this.viewDistance));
    this.fogNear = this.viewDistance * this.fogNearFactor;
    this.fogFar = this.viewDistance;
    this.roadNodes = view.roadNodes;
    this.tileSize = view.tileSize;
    this.cellSize = 20;
    this.cellRes = detail.cellRes;
    this.lod0Horizon = view.lod0Horizon;
    this.lod1Horizon = view.lod1Horizon;
    this.shadowRes = detail.shadowRes;
    this.rubbleMaxCount = view.lod1Horizon * detail.cellRes * 10;
    this.cloudAltitude = view.cloudAltitude;
    this.cloudRange = Math.max(this.viewDistance * 2, this.cloudAltitude * 12);
    this.cloudRes = Math.max(20, this.cloudRange / 400);
  }

  /** Recovered `ui(roadStyle, width)`: the road style's midline and heightmap blocks. */
  loadWorldSettings(roadStyle: number, width: number | null = null): void {
    const style = OFFWORLD_ROAD_STYLES[roadStyle] ?? OFFWORLD_ROAD_STYLES[2]!;
    this.roadStyleWidth = width ? width : style.road.width;
    this.heightmap = style.heightmap as OffWorldHeightmapStyle;
    this.midline = style.midline as Record<string, unknown>;
  }

  /** Recovered `p9(roadWidth)`: the active road width. Null is the AUTO setting. */
  loadRoadWidth(setting: number | null): void {
    this.roadWidth =
      setting === null || setting === RoadWidth.Auto ? this.roadStyleWidth : OFFWORLD_ROAD_WIDTHS[setting]!;
    this.roadWidthHalf = this.roadWidth / 2;
    this.roadMargin = 24 - this.roadWidth;
  }

  /**
   * Recovered `gi(styleValue)`: everything a style change sets except the
   * material update `Ah`, which the materials module owns.
   */
  loadAestheticSettings(style: OffWorldStyle): void {
    this.roadFriction = style.friction.road;
    this.regolithFriction = style.friction.regolith;
    this.fogColA = style.fog.colA;
    this.fogColB = style.fog.colB;
    this.fogColC = style.fog.colC;
    this.fogNearFactor = style.fog.near;
    this.fogDensity = Math.sqrt(5 / (this.viewDistance * this.viewDistance));
    this.fogNear = this.viewDistance * this.fogNearFactor;
    this.fogFar = this.viewDistance;
    this.fogHazeHeight = style.fog.hazeHeight ?? 0;
    this.fogHazeIntensity = style.fog.hazeIntensity ?? 0;
    this.lights = style.lights;
    this.roadSurface = style.surfaces.road;
    this.offroadSurface = style.surfaces.offroad;
    this.audio = style.audio;
    this.hasRubble = style.hasRubble;
    this.hasStars = !!style.stars;
    this.starConfig = style.stars;
    this.hasClouds = style.clouds.hasClouds;
    this.hasEarth = !!style.hasEarth;
    this.nightEarth = style.nightEarth ? 1 : 0;
  }

  /**
   * Recovered `x9(height, m, x, z)`: the road-corridor blend.
   *
   * `m` is the fine or coarse road lookup; `height` is the terrain height at
   * the point. Outside the road margin the terrain height (plus the terrain
   * blend noise near the road) is returned; inside the road the road height
   * `m.y` carries the surface bump and bank, and across the margin the terrain
   * height is blended into the road height with the `pi` curve.
   */
  getRoadBlendedHeight(height: number, m: OffWorldLookup, x: number, z: number): number {
    let c = height;
    V0.h = 0;
    const next = m.n.next!;
    m.h = m.n.h + m.t * (next.h - m.n.h);
    m.gfa = m.n.gfa + m.t * (next.gfa - m.n.gfa);
    m.ga = m.s == Math.sign(m.g) ? Math.max(0, Math.abs(m.g) - 1) / 2 : 0;
    m.w = this.roadWidth + this.roadWidthExtra;
    m.ga = Math.min(1, Math.max(0, m.ga)) ** 2;
    // The original interpolates `i.n.blend` and `i.n.next.blend` with no
    // default. The Off-World generator (`th`) never gives the head a blend, so
    // for the segment that starts at the head the interpolation is NaN, `rm`
    // is NaN and the corridor test below fails: the terrain height is returned
    // untouched. The road is still painted there, from the lookup attributes.
    const nodeBlend = m.n.blend as number;
    const nextBlend = next.blend as number;
    m.blend = nodeBlend + m.t * (nextBlend - nodeBlend);
    V0.rm = this.roadMargin * (0.5 + 0.5 * m.blend);
    let n = (m.d - m.w) / 16;
    if (n < 0) n = 0;
    if (n > 1) n = 1;
    n = (1 - n) ** 2;
    if (n > 0 && m.ga > 0) c += terrainBlendNoise.getXZ(x, z) * n * m.ga;
    if (m.d < m.w + V0.rm) {
      V0.l = 1;
      V0.la = 1.5;
      let r = 1;
      const h = 2.8;
      const d = 0.1;
      if (m.d < m.w) {
        V0.l = m.d / m.w;
        if (m.d < m.w - h) {
          const v = 1 - m.d / (m.w - h);
          r = smootherstep(v) * d;
        } else {
          const v = 1 - (m.w - m.d) / h;
          r = smootherstep(v) ** 2;
        }
        m.y -= (1 - r) * 0.25;
        V0.la = 1 - (1 - r) * 0.9;
      } else if (m.d < m.w + 2) {
        V0.la = 1 + (m.d - m.w) / 4;
      }
      V0.l *= m.s;
      m.y += roadBumpNoise.getXZ(x, z) * V0.la;
      const mT = m.t;
      m.slope = m.n.bank * (1 - mT) + next.bank * mT;
      m.y += m.slope * V0.l;
      if (m.d < this.roadWidthHalf) return m.y;
      V0.lt = Math.max(0, Math.min(1, (m.d - m.w) / V0.rm));
      V0.lt = roadLerp(V0.lt);
      V0.h = c;
      V0.rd = m.d - m.w;
      return V0.h * V0.lt + m.y * (1 - V0.lt);
    }
    return c;
  }

  /** The heightmap config the scene builds: `{ seed, ...k9, maxCached: U9 }`. */
  heightmapConfig(seed: string): Partial<OffWorldHeightmapConfig> {
    return { seed, ...this.heightmap, maxCached: this.heightmapMaxCached } as Partial<OffWorldHeightmapConfig>;
  }
}
