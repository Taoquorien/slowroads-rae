import { Alea } from "../core/Random";
import type { HeightmapLayers } from "./HeightmapLayerState";
import { GradientNoise } from "./PerlinNoise";

/**
 * Driftmas terrain height — the recovered peak heightmap `cn`
 * (`DriftmasMidlineGenerator.13fc1bad.js:6100-6623`).
 *
 * Unlike the Hills height field (layers of radial value-noise points) the
 * Driftmas terrain is a field of cone-like peaks. Every `peakTileScale` tile
 * holds `peakCount` peaks, placed by rejection sampling with a minimum
 * spacing; a sample sums `(1 - d / radius)^2 * height` over the peaks of its
 * tile and of the neighbouring tiles that can reach into it. A small Perlin
 * map adds detail, blended in by the peak height. The lookup coordinates are
 * first warped by a second Perlin map.
 *
 * Faithful details that look like defects and are kept on purpose:
 * - the per-tile peak cache is module-level and keyed by tile only, so it is
 *   shared by the scene's heightmap and the midline generator's own copy, and
 *   survives a layer switch or a new world;
 * - `getXZLayer` is inherited in shape but would fail on peak tiles; the
 *   original never calls it for this class, so it is not implemented here;
 * - `generatePeaks`, `generatePeaksPoisson`, `generatePeakClusters`,
 *   `getXZInverted` and `getRidgeXZ` are never called by the scene.
 */

export interface DriftmasHeightmapConfig {
  seed: string | number;
  scale: number;
  offset: number;
  resolution: number;
  upresFactor: number;
  depth: number;
  upscale: number;
  depthHeightFactor: number;
  layerResolutions: number[];
  squared: boolean;
  temper: boolean;
  /** Base heightmap's temper base; carried by the bundled treemap config. */
  temperBase?: number;
  temperBelow: number;
  temperMin: number;
  spiralise: boolean;
  maxCached: number;
  tileScaleRandom: number;
  peakTileScale: number;
  peakScale: number;
  peakOffset: number;
  peakDistortFactor: number;
  peakDistortRes: number;
  peakDistortDepth: number;
  peakDistortUpscale: number;
  peakCount: number;
  peakRadiusMin: number;
  peakRadiusMargin: number;
  peakHeightRatioMin: number;
  peakHeightRatioMargin: number;
  peakNegativeChance: number;
  peakNegativeFactor: number;
  peakSpacingFactor: number;
  peakAdditive: boolean;
  blendElev: number;
  blendMin: number;
  blendSq: boolean;
  treeElevScale: number;
  treePeakFactor: number;
  midlinePeakFactor: number;
}

/** The class defaults (`cn`'s own config literal, lines 6104-6143). */
export const DRIFTMAS_HEIGHTMAP_DEFAULTS: DriftmasHeightmapConfig = {
  seed: "a",
  scale: 1,
  offset: 0,
  resolution: 5,
  upresFactor: 2,
  depth: 3,
  upscale: 4,
  depthHeightFactor: 1,
  layerResolutions: [],
  squared: false,
  temper: false,
  temperBelow: 100,
  temperMin: 0.25,
  spiralise: true,
  maxCached: 32,
  tileScaleRandom: 0,
  peakTileScale: 4000,
  peakScale: 1,
  peakOffset: 10,
  peakDistortFactor: 1,
  peakDistortRes: 2,
  peakDistortDepth: 2,
  peakDistortUpscale: 3,
  peakCount: 50,
  peakRadiusMin: 1000,
  peakRadiusMargin: 2000,
  peakHeightRatioMin: 0.1,
  peakHeightRatioMargin: 0.4,
  peakNegativeChance: 0,
  peakNegativeFactor: 0.5,
  peakSpacingFactor: 0.8,
  peakAdditive: true,
  blendElev: 400,
  blendMin: 0,
  blendSq: true,
  treeElevScale: 1,
  treePeakFactor: 0.2,
  midlinePeakFactor: 0.9,
};

/** `[x, z, radius, height, radius²]` — the recovered peak tuple. */
export type DriftmasPeak = [number, number, number, number, number];

/** Recovered module-level `te`: peaks per tile, shared by every instance. */
const peakTiles: Record<number, Record<number, DriftmasPeak[]>> = {};

export class DriftmasHeightmap {
  readonly config: DriftmasHeightmapConfig;
  /**
   * The config this heightmap was constructed from (recovered `r`). The scene
   * hands the same object to the midline generator, which builds its private
   * heightmap from it; it must not be read from `config` instead, which the
   * constructor adjusts (`depth` becomes `layerResolutions.length`).
   */
  readonly sourceConfig: Partial<DriftmasHeightmapConfig>;
  /** `peakTileScale` — the peak grid's tile edge. */
  readonly tileSize: number;
  private curLayer: [number, number] = [0, 0];
  private readonly distortMap: GradientNoise;
  private readonly perlinMap: GradientNoise;
  /** Peaks of the 3 × 3 neighbourhood per tile (`allPeaksCache`). */
  private readonly allPeaksCache: Record<number, Record<number, DriftmasPeak[]>> = {};

  constructor(config: Partial<DriftmasHeightmapConfig> = {}) {
    this.sourceConfig = config;
    this.config = {
      ...DRIFTMAS_HEIGHTMAP_DEFAULTS,
      ...config,
      layerResolutions: [...(config.layerResolutions ?? DRIFTMAS_HEIGHTMAP_DEFAULTS.layerResolutions)],
    };
    this.tileSize = this.config.peakTileScale;
    this.distortMap = new GradientNoise({
      resolution: this.config.peakDistortRes,
      depth: this.config.peakDistortDepth,
      upscale: this.config.peakDistortUpscale,
    });
    // The detail map is built before the layer resolutions adjust `depth`, so
    // it keeps the configured depth (3 in the bundled scene config).
    this.perlinMap = new GradientNoise({
      scale: this.config.scale,
      offset: this.config.offset,
      resolution: this.config.resolution,
      depth: this.config.depth,
      upscale: this.config.upscale,
    });
    if (this.config.layerResolutions.length > 0) {
      this.config.depth = this.config.layerResolutions.length;
    } else {
      this.generateLayerResolutions();
    }
  }

  private generateLayerResolutions(): void {
    let resolution = this.config.resolution;
    for (let h = 0; h < this.config.depth; h++) {
      this.config.layerResolutions.push(resolution);
      resolution += this.config.upresFactor * (h + 1);
    }
  }

  /**
   * Recovered `Rf.setLayers`: a heightmap whose config has `spiralise` off
   * ignores layer changes unless `force` is set. The peak cache is keyed by
   * tile alone, so switching layers only changes the seed of tiles generated
   * from now on.
   */
  setLayers(layers: HeightmapLayers, force = false): void {
    if (!this.config.spiralise && !force) return;
    this.curLayer = [layers[0], layers[1]];
  }

  /** Peaks of one tile (`generateTile`), cached in the module-level table. */
  generateTile(tx: number, tz: number): DriftmasPeak[] {
    const row = (peakTiles[tx] ??= {});
    const cached = row[tz];
    if (cached) return cached;

    const rand = new Alea(
      `${this.config.seed}#${this.curLayer[tx < 0 ? 0 : 1]}#${tx}#${tz}`,
    );
    const heightRatio = this.config.peakHeightRatioMin + this.config.peakHeightRatioMargin;
    const count = this.config.peakCount * (1 + this.config.tileScaleRandom * (rand.next() - 0.5));
    const grid = Math.max(0, Math.sqrt(count)) + 1;
    const spacing = (this.tileSize / grid) * this.config.peakSpacingFactor;
    const spacingSq = spacing * spacing;
    const inset = spacing / 2 / this.tileSize;
    const span = 1 - inset * 2;
    const peaks: DriftmasPeak[] = [];
    const originX = tx * this.tileSize;
    const originZ = tz * this.tileSize;

    for (let i = 0; i < count; i++) {
      let x: number;
      let z: number;
      let nearest: number;
      do {
        x = originX + (inset + span * rand.next()) * this.tileSize;
        z = originZ + (inset + span * rand.next()) * this.tileSize;
        nearest = spacingSq;
        for (const peak of peaks) {
          const dSq = (x - peak[0]) ** 2 + (z - peak[1]) ** 2;
          if (dSq < spacingSq) {
            nearest = dSq;
            break;
          }
        }
      } while (nearest < spacingSq);
      const radius = this.config.peakRadiusMin + rand.next() * this.config.peakRadiusMargin;
      let height = radius * (heightRatio - rand.next() * this.config.peakHeightRatioMargin);
      if (rand.next() < this.config.peakNegativeChance) height *= -this.config.peakNegativeFactor;
      peaks.push([x, z, radius, height, radius * radius]);
    }
    row[tz] = peaks;
    return peaks;
  }

  /** `getDistortedXZ`: the lookup point warped by the distortion map. */
  getDistortedXZ(x: number, z: number, factor = 1): { wx: number; wz: number } {
    const angle = this.distortMap.getXZ(x, z) * 2 * Math.PI;
    return {
      wx: x + Math.sin(angle) * 200 * factor,
      wz: z + Math.cos(angle) * 200 * factor,
    };
  }

  getPerlinXZ(x: number, z: number): number {
    return this.perlinMap.getXZ(x, z);
  }

  /** The summed peak height at a point (`getPeakXZ`). */
  getPeakXZ(x: number, z: number): number {
    const warped = this.getDistortedXZ(x, z, this.config.peakDistortFactor);
    x = warped.wx;
    z = warped.wz;
    let height = 0;
    const tx = Math.floor(x / this.tileSize);
    const tz = Math.floor(z / this.tileSize);
    let peaks: DriftmasPeak[];
    const cachedRow = this.allPeaksCache[tx];
    if (cachedRow && tz in cachedRow) {
      peaks = cachedRow[tz]!;
    } else {
      peaks = [];
      const row = (this.allPeaksCache[tx] ??= {});
      const centreX = (tx + 0.5) * this.tileSize;
      const centreZ = (tz + 0.5) * this.tileSize;
      for (let di = -1; di < 2; di++) {
        for (let dj = -1; dj < 2; dj++) {
          if (di === 0 && dj === 0) {
            peaks.push(...this.generateTile(tx + di, tz + dj));
          } else {
            for (const peak of this.generateTile(tx + di, tz + dj)) {
              const reach = this.tileSize / 2 + peak[2];
              const dx = Math.abs(peak[0] - centreX);
              const dz = Math.abs(peak[1] - centreZ);
              if (dx < reach && dz < reach) peaks.push(peak);
            }
          }
        }
      }
      row[tz] = peaks;
    }

    for (const peak of peaks) {
      const dx = x - peak[0];
      const dz = z - peak[1];
      let dSq = dx * dx + dz * dz;
      if (dSq > peak[4]) continue;
      dSq = Math.sqrt(dSq);
      let falloff = 1 - dSq / peak[2];
      falloff *= falloff;
      if (this.config.peakAdditive) {
        height += falloff * peak[3];
      } else if (peak[3] > 0 && height > 0) {
        height = Math.max(height, falloff * peak[3]);
      } else if (peak[3] < 0 && height < 0) {
        height = Math.min(height, falloff * peak[3]);
      } else {
        height += falloff * peak[3];
      }
    }
    return height * this.config.peakScale + this.config.peakOffset;
  }

  /**
   * Terrain height. `peakFactor` scales the peak field; `midline` turns on the
   * original's low-ground rule, which eases the factor back to 1 where the
   * peaks are below 10 m so the road follows the full peak height there.
   */
  getXZ(x: number, z: number, peakFactor = 1, midline = false): number {
    const peaks = this.getPeakXZ(x, z);
    let detail = 1;
    const blendElev = this.config.blendElev;
    if (peaks < blendElev) detail = peaks > 0 ? peaks / blendElev : 0;
    if (this.config.blendSq) detail *= detail;
    detail = Math.max(this.config.blendMin, detail);
    if (midline && peaks < 10) {
      const low = peaks / 10;
      peakFactor = peakFactor * low + (1 - low);
    }
    return peakFactor * peaks + this.getPerlinXZ(x, z) * detail;
  }

  /** Recovered `getTreeXZ`: the tree density map's height. */
  getTreeXZ(x: number, z: number): number {
    return this.getXZ(x, z, this.config.treePeakFactor) / this.config.treeElevScale;
  }

  /** Recovered `getMidlineXZ`: the height the road generator steers by. */
  getMidlineXZ(x: number, z: number): number {
    return this.getXZ(x, z, this.config.midlinePeakFactor, true);
  }

  /** Recovered `getCurvature`: always zero for the peak heightmap. */
  getCurvature(): number {
    return 0;
  }
}
