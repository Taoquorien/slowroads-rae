import { Alea } from "../core/Random";
import type { HeightmapLayers } from "./HeightmapLayerState";

export interface HeightFieldConfig {
  seed: string | number;
  scale: number;
  offset: number;
  resolution: number;
  upresFactor: number;
  depth: number;
  depthHeightFactor: number;
  layerResolutions: number[];
  squared: boolean;
  temper: boolean;
  temperBase: number;
  temperBelow: number;
  temperMin: number;
  spiralise: boolean;
  maxCached: number;
  tileScaleRandom: number;
  tileSize: number;
}

export interface HeightPoint {
  /** Normalised x inside the tile (0..1). */
  x: number;
  /** Height contribution. */
  y: number;
  /** Normalised z inside the tile (0..1). */
  z: number;
  /** Grid radius of influence. */
  r: number;
  r2: number;
}

interface Tile {
  layers: HeightPoint[][][];
  access: number;
}

const DEFAULT_TILE_SIZE = 3000;
const CACHE_BIAS = 100;

export const HILLS_HEIGHTMAP: HeightFieldConfig = {
  seed: "a",
  scale: 80,
  offset: 90,
  resolution: 5,
  upresFactor: 2,
  depth: 4,
  depthHeightFactor: 0.7,
  layerResolutions: [3, 21, 17, 31],
  squared: true,
  temper: true,
  temperBase: 50,
  temperBelow: 400,
  temperMin: 0,
  spiralise: false,
  maxCached: 32,
  tileScaleRandom: 0.3,
  tileSize: DEFAULT_TILE_SIZE,
};

/**
 * Layered value-noise height field with radial smooth interpolation.
 *
 * Ported from the recovered `HillsHeightmap`/`Rf` classes. Evidence:
 * - tile size 3000, cache bias +100, access-count pruning
 * - `generateTile` seeding `seed#layer#tileX#tileZ`
 * - squared height shaping, per-layer `depthHeightFactor`
 * - `smootherLerp(d2/r2) * y` contribution for each of 4 nearest points
 * - `getCurvature` = 0 (the Hills class overrides the base `average(±5) - center) * 0.005`)
 */
export class HeightField {
  readonly config: HeightFieldConfig;
  private cache = new Map<string, Tile>();
  private cacheCount = 0;
  private curLayer: [number, number] = [0, 0];

  constructor(config: Partial<HeightFieldConfig> = {}) {
    this.config = { ...HILLS_HEIGHTMAP, ...config };
    if (this.config.layerResolutions.length > 0) {
      this.config.depth = this.config.layerResolutions.length;
    } else {
      this.generateLayerResolutions();
    }
  }

  get tileSize(): number {
    return this.config.tileSize;
  }

  private generateLayerResolutions(): void {
    const resolutions: number[] = [];
    let resolution = this.config.resolution;
    for (let h = 0; h < this.config.depth; h++) {
      resolutions.push(resolution);
      resolution += this.config.upresFactor * (h + 1);
    }
    this.config.layerResolutions = resolutions;
  }

  /**
   * Switch the spiral layers (recovered `Rf.setLayers`).
   *
   * A heightmap whose config has `spiralise` off ignores layer changes unless
   * `force` is set; every switch prunes the tiles that were generated under
   * the previous layers (`pruneCache(true)`).
   */
  setLayers(layers: HeightmapLayers, force = false): void {
    if (!this.config.spiralise && !force) return;
    this.curLayer = [layers[0], layers[1]];
    const prefix = `${this.curLayer[0]}|${this.curLayer[1]}|`;
    for (const key of [...this.cache.keys()]) {
      if (!key.startsWith(prefix)) {
        this.cache.delete(key);
        this.cacheCount--;
      }
    }
    this.pruneCache(true);
  }

  private cacheKey(tx: number, tz: number): string {
    return `${this.curLayer[0]}|${this.curLayer[1]}|${tx + CACHE_BIAS}|${tz + CACHE_BIAS}`;
  }

  private getTile(tx: number, tz: number): Tile {
    const key = this.cacheKey(tx, tz);
    const hit = this.cache.get(key);
    if (hit) {
      hit.access = 2;
      return hit;
    }
    return this.cacheTile(tx, tz, key);
  }

  private cacheTile(tx: number, tz: number, key = this.cacheKey(tx, tz)): Tile {
    this.cacheCount++;
    this.pruneCache();
    const tile: Tile = { layers: this.generateTile(tx, tz), access: 2 };
    this.cache.set(key, tile);
    return tile;
  }

  private pruneCache(force = false): void {
    if (!force && this.cacheCount <= this.config.maxCached) return;
    for (const [key, tile] of this.cache) {
      if (tile.access < 0) {
        this.cache.delete(key);
        this.cacheCount--;
        if (!force && this.cacheCount <= this.config.maxCached) break;
      } else {
        tile.access -= 1;
      }
    }
  }

  generateTile(tx: number, tz: number): HeightPoint[][][] {
    const out: HeightPoint[][][] = [];
    const rand = new Alea(`${this.config.seed}#${this.curLayer[tx < 0 ? 0 : 1]}#${tx}#${tz}`);
    const tileScale = 1 + rand.next() * this.config.tileScaleRandom - this.config.tileScaleRandom / 2;
    let depthHeightFactor = this.config.depthHeightFactor;

    for (let layer = 0; layer < this.config.depth; layer++) {
      const resolution = this.config.layerResolutions[layer] ?? 1;
      const amplitude = (this.config.resolution / resolution) * depthHeightFactor;
      depthHeightFactor *= this.config.depthHeightFactor;
      const radius = 1 / resolution;
      const points: HeightPoint[][] = [];

      for (let i = 0; i < resolution; i++) {
        const row: HeightPoint[] = [];
        for (let j = 0; j < resolution; j++) {
          let h = rand.next() * 2 - 1;
          if (this.config.squared) {
            if (h < 0) h *= -(h * (1 + h)) * 4;
            else h *= h * (1 - h) * 4;
          }
          h *= amplitude;
          row.push({
            x: (i + 0.5) / resolution,
            y: h * this.config.scale * tileScale,
            z: (j + 0.5) / resolution,
            r: radius,
            r2: radius * radius,
          });
        }
        points.push(row);
      }
      out.push(points);
    }
    return out;
  }

  /** Height lookup at world x/z, optionally limited to the first `maxDepth` layers. */
  getXZ(x: number, z: number, maxDepth = this.config.depth): number {
    const wx = x / this.tileSize;
    const wz = z / this.tileSize;
    const ox = Math.floor(wx);
    const oz = Math.floor(wz);
    const px = wx - ox;
    const pz = wz - oz;
    const tile = this.getTile(ox, oz);

    let height = 0;
    let totalDepth = Math.min(maxDepth, this.config.depth);

    for (let depth = 0; depth < totalDepth; depth++) {
      const layer = tile.layers[depth];
      if (!layer) continue;
      const sq = this.config.layerResolutions[depth] ?? 1;
      const sqb = sq - 1;
      const ix = Math.floor(px * sq - 0.5);
      const iz = Math.floor(pz * sq - 0.5);
      let sum = 0;

      if (ix >= 0) {
        if (iz >= 0) sum += this.lerpHeight(px, pz, layer[ix]?.[iz]);
        else sum += this.lerpHeight(px, pz + 1, this.getTile(ox, oz - 1).layers[depth]?.[ix]?.[sqb]);
        if (iz < sqb) sum += this.lerpHeight(px, pz, layer[ix]?.[iz + 1]);
        else sum += this.lerpHeight(px, pz - 1, this.getTile(ox, oz + 1).layers[depth]?.[ix]?.[0]);
      } else {
        if (iz >= 0) sum += this.lerpHeight(px + 1, pz, this.getTile(ox - 1, oz).layers[depth]?.[sqb]?.[iz]);
        else sum += this.lerpHeight(px + 1, pz + 1, this.getTile(ox - 1, oz - 1).layers[depth]?.[sqb]?.[sqb]);
        if (iz < sqb) sum += this.lerpHeight(px + 1, pz, this.getTile(ox - 1, oz).layers[depth]?.[sqb]?.[iz + 1]);
        else sum += this.lerpHeight(px + 1, pz - 1, this.getTile(ox - 1, oz + 1).layers[depth]?.[sqb]?.[0]);
      }

      if (ix < sqb) {
        if (iz >= 0) sum += this.lerpHeight(px, pz, layer[ix + 1]?.[iz]);
        else sum += this.lerpHeight(px, pz + 1, this.getTile(ox, oz - 1).layers[depth]?.[ix + 1]?.[sqb]);
        if (iz < sqb) sum += this.lerpHeight(px, pz, layer[ix + 1]?.[iz + 1]);
        else sum += this.lerpHeight(px, pz - 1, this.getTile(ox, oz + 1).layers[depth]?.[ix + 1]?.[0]);
      } else {
        if (iz >= 0) sum += this.lerpHeight(px - 1, pz, this.getTile(ox + 1, oz).layers[depth]?.[0]?.[iz]);
        else sum += this.lerpHeight(px - 1, pz + 1, this.getTile(ox + 1, oz - 1).layers[depth]?.[0]?.[sqb]);
        if (iz < sqb) sum += this.lerpHeight(px - 1, pz, this.getTile(ox + 1, oz).layers[depth]?.[0]?.[iz + 1]);
        else sum += this.lerpHeight(px - 1, pz - 1, this.getTile(ox + 1, oz + 1).layers[depth]?.[0]?.[0]);
      }

      let temper = 1;
      if (this.config.temper && depth > 0) {
        temper = Math.min(
          Math.max(this.config.temperMin, (height + this.config.offset + this.config.temperBase) / this.config.temperBelow),
          1,
        );
      }
      height += sum * temper;
    }
    return height + this.config.offset;
  }

  /** Height contribution of a single layer, used by the road's midline depth. */
  getXZLayer(x: number, z: number, layerIndex: number, maxDepth = this.config.depth): number {
    const wx = x / this.tileSize;
    const wz = z / this.tileSize;
    const ox = Math.floor(wx);
    const oz = Math.floor(wz);
    const px = wx - ox;
    const pz = wz - oz;
    const tile = this.getTile(ox, oz);
    const totalDepth = Math.min(maxDepth, this.config.depth);
    let height = 0;

    for (let depth = 0; depth < totalDepth; depth++) {
      const layer = tile.layers[depth];
      if (!layer) continue;
      const sq = this.config.layerResolutions[depth] ?? 1;
      const sqb = sq - 1;
      if (depth !== layerIndex) continue;
      const ix = Math.floor(px * sq - 0.5);
      const iz = Math.floor(pz * sq - 0.5);
      if (ix >= 0 && iz >= 0) height += this.lerpHeight(px, pz, layer[ix]?.[iz]);
      else if (ix >= 0) height += this.lerpHeight(px, pz + 1, this.getTile(ox, oz - 1).layers[depth]?.[ix]?.[sqb]);
      else if (iz >= 0) height += this.lerpHeight(px + 1, pz, this.getTile(ox - 1, oz).layers[depth]?.[sqb]?.[iz]);
      else height += this.lerpHeight(px + 1, pz + 1, this.getTile(ox - 1, oz - 1).layers[depth]?.[sqb]?.[sqb]);

      if (ix < sqb && iz < sqb) height += this.lerpHeight(px, pz, layer[ix + 1]?.[iz + 1]);
      else if (ix < sqb) height += this.lerpHeight(px, pz - 1, this.getTile(ox, oz + 1).layers[depth]?.[ix + 1]?.[0]);
      else if (iz < sqb) height += this.lerpHeight(px - 1, pz, this.getTile(ox + 1, oz).layers[depth]?.[0]?.[iz + 1]);
      else height += this.lerpHeight(px - 1, pz - 1, this.getTile(ox + 1, oz + 1).layers[depth]?.[0]?.[0]);
      break;
    }
    return height + this.config.offset;
  }

  /**
   * Height the road generator steers by. The original's base heightmap
   * (`Ja.getMidlineXZ`) forwards to `getXZ`; its `midlineDepth` argument is
   * unset on every heightmap, so the full depth applies.
   */
  getMidlineXZ(x: number, z: number, depth?: number): number {
    return this.getXZ(x, z, depth);
  }

  /**
   * Recovered `getCurvature` (`HillsHeightmap.1d759caa.js:94-96`): the Hills
   * heightmap overrides the base class's `(average(±5) - center) * 0.005`
   * (`DevMidlineGenerator.7013ef99.js:21358`) with a constant 0, so the
   * terrain's curvature attribute is zero everywhere in this scene.
   */
  getCurvature(_x: number, _z: number): number {
    return 0;
  }

  private lerpHeight(px: number, pz: number, point: HeightPoint | undefined): number {
    if (!point) return 0;
    const d = (point.x - px) * (point.x - px) + (point.z - pz) * (point.z - pz);
    if (d < point.r2) return smootherLerp(d / point.r2) * point.y;
    return 0;
  }
}

/** `-1 * ((t * (t * 6 - 15) + 10) * t^3) + 1` from the recovered class. */
export function smootherLerp(t: number): number {
  return -1 * ((t * (t * 6 - 15) + 10) * t * t * t) + 1;
}

export function smoothLerp(t: number): number {
  return -1 * (3 - t * 2) * t * t + 1;
}
