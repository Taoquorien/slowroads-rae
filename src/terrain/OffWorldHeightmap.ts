import { Alea } from "../core/Random";
import type { HeightmapLayers } from "./HeightmapLayerState";

/**
 * Off-World terrain height — the recovered `q7 extends Fs`
 * (`SettingsManager.a31845d6.js:17764-18108`) on top of the base heightmap `Rf`
 * (`DevMidlineGenerator.7013ef99.js:21338-21546`).
 *
 * The planet is tiling gradient noise. Every 3000 m tile holds `depth` layers
 * of unit gradients, each layer `upscaleFactor` times finer than the one
 * before, blended with a smootherstep; the layers compound (a layer's
 * amplitude is scaled by the height so far), the sum is squared, and craters
 * are added on top of the squared height. Per crater layer a grid of cells
 * holds one bowl with a central peak each; inside the peak the layer's own
 * noise is flattened.
 *
 * Faithful details that look like defects and are kept on purpose:
 * - `q7`'s config literal has no `spiralise` key and the class field replaces
 *   the base's config, so `setLayers` is a no-op unless `force` is set. The
 *   scene's heightmap only ever receives unforced calls (it listens to the
 *   shared layer state); the generator's private copy is forced once after 20
 *   failed start attempts;
 * - tiles are cached under `tx + 100`, and the cache is pruned by access count
 *   once it holds more than `maxCached` tiles. The crater cache is keyed by the
 *   raw tile coordinates, so `pruneCache`'s crater deletes never match the tile
 *   they belong to: a tile's craters stay the ones generated when it was first
 *   sampled, through layer switches and pruning, for the lifetime of the
 *   heightmap (pruning a tile only drops the crater entry of the tile 100 away
 *   in both axes, if there is one);
 * - the `px == 1` / `pz == 1` corrections, `maxDepth || depth`, and the
 *   depth-1 samples of `getCurvature` against the full-depth centre.
 *
 * Left out because nothing calls it: the base's `getXZLayer`, `incrementLayer`,
 * `customPruneTile` (never overridden) and its unused lerp helpers, and
 * `q7`'s own `sharpLerp`, `smoothLerp` and `sharpLerpW`.
 */

const TAU = Math.PI * 2;

/** Recovered `Di` (`Gs` in the scene bundle): bias added to tile coordinates to key the caches. */
const TILE_KEY_BIAS = 100;

interface Gradient {
  x: number;
  y: number;
}
type GradientLayer = Gradient[][];
type GradientTile = GradientLayer[];

/** Recovered crater tuple `{ x, y, z, r, r2, r3 }`. */
export interface OffWorldCrater {
  /** Centre in tile coordinates. */
  x: number;
  /** Depth: `-(1 + rand) * craterDepth`. */
  y: number;
  /** Centre in tile coordinates. */
  z: number;
  /** Bowl radius in tile coordinates. */
  r: number;
  /** `r^2`. */
  r2: number;
  /** `r^3 * 0.512` — the central peak's radius is `0.8 r`. */
  r3: number;
}

/** Craters of one crater layer, keyed `[cellX][cellZ]`. */
export type OffWorldCraterLayer = Record<number, Record<number, OffWorldCrater>>;

export interface OffWorldHeightmapConfig {
  seed: string | number;
  scale: number;
  resolution: number;
  depth: number;
  upscaleFactor: number;
  offset: number;
  initialHeight: number;
  squared: boolean;
  compound: boolean;
  craterLayers: number;
  craterDepth: number;
  craterProb: number;
  maxCached: number;
  /**
   * Base-class flag (`Lf.spiralise`). `q7`'s own defaults do not set it, so it
   * is `undefined` — and layer changes are ignored — unless a caller passes it.
   */
  spiralise?: boolean;
}

/** The class defaults (`q7`'s own config literal, lines 17766-17779). */
export const OFFWORLD_HEIGHTMAP_DEFAULTS: OffWorldHeightmapConfig = {
  seed: "a",
  scale: 70,
  resolution: 2,
  depth: 5,
  upscaleFactor: 3,
  offset: 0,
  initialHeight: 1,
  squared: true,
  compound: true,
  craterLayers: 2,
  craterDepth: 1.5,
  craterProb: 1,
  maxCached: 32,
};

/**
 * Recovered module-level scratch `A` (`SettingsManager.a31845d6.js:17763`):
 * one object shared by every instance, so sampling allocates nothing. The
 * scene heightmap and the generator's private copy are never sampled at the
 * same time. `sqb` is not carried over: nothing reads it.
 */
const A = {
  h: 0,
  ch: 0,
  sq: 0,
  wx: 0,
  wz: 0,
  ox: 0,
  oz: 0,
  px: 0,
  pz: 0,
  tile: [] as GradientTile,
  depth: 0,
  heightFactor: 1,
  sx: 0,
  sz: 0,
  ix: 0,
  ix1: 0,
  iz: 0,
  iz1: 0,
  qx: 0,
  qz: 0,
  n0: 0,
  n1: 0,
  int0: 0,
  int1: 0,
  cl: 1,
  craterFactor: 0,
  c: undefined as OffWorldCrater | undefined,
  d: 0,
};

export class OffWorldHeightmap {
  readonly config: OffWorldHeightmapConfig;
  /** Recovered `Rf.tileSize` — `q7` keeps the base value of 3000 m. */
  readonly tileSize = 3000;
  private readonly curLayer: HeightmapLayers = [0, 0];
  private cache: Record<number, Record<number, GradientTile>> = {};
  private cacheAccess: Record<number, Record<number, number>> = {};
  private cacheLayer: Record<number, Record<number, number>> = {};
  private cacheCount = 0;
  private readonly craterCache: Record<number, Record<number, OffWorldCraterLayer[]>> = {};

  constructor(config: Partial<OffWorldHeightmapConfig> = {}) {
    this.config = { ...OFFWORLD_HEIGHTMAP_DEFAULTS, ...config };
  }

  /**
   * Recovered `Rf.destroy`: the three cache tables are deleted, not emptied.
   * The crater cache is left alone, as in the original; the scene drops the
   * heightmap right after calling this.
   */
  destroy(): void {
    Reflect.deleteProperty(this, "cache");
    Reflect.deleteProperty(this, "cacheAccess");
    Reflect.deleteProperty(this, "cacheLayer");
  }

  /**
   * Recovered `Rf.setLayers`: a heightmap whose config has `spiralise` off
   * ignores layer changes unless `force` is set. A forced change prunes every
   * tile that belongs to another layer.
   */
  setLayers(layers: HeightmapLayers, force = false): void {
    if (!this.config.spiralise && !force) return;
    this.curLayer[0] = layers[0];
    this.curLayer[1] = layers[1];
    this.pruneCache(true);
  }

  /**
   * Recovered `Rf.getCurvature`: the mean of the four depth-1 samples 5 m
   * around the point, minus the full-depth height at the point, times 0.005.
   */
  getCurvature(x: number, z: number): number {
    let avg = 0;
    avg += this.getXZ(x + 5, z, 1);
    avg += this.getXZ(x - 5, z, 1);
    avg += this.getXZ(x, z + 5, 1);
    avg += this.getXZ(x, z - 5, 1);
    avg = avg / 4 - this.getXZ(x, z);
    return avg * 0.005;
  }

  /** Recovered `Rf.getTile`: a hit refreshes the tile's access count. */
  private getTile(tx: number, tz: number): GradientTile {
    const bx = tx + TILE_KEY_BIAS;
    const bz = tz + TILE_KEY_BIAS;
    if (this.cache[bx]?.[bz]) this.cacheAccess[bx]![bz] = 2;
    else this.cacheTile(tx, tz);
    return this.cache[bx]![bz]!;
  }

  /** Recovered `Rf.cacheTile`: prune first, then generate and store. */
  private cacheTile(tx: number, tz: number): void {
    this.cacheCount++;
    this.pruneCache();
    const tile = this.generateTile(tx, tz);
    const bx = tx + TILE_KEY_BIAS;
    const bz = tz + TILE_KEY_BIAS;
    if (!(bx in this.cache)) {
      this.cache[bx] = {};
      this.cacheLayer[bx] = {};
      this.cacheAccess[bx] = {};
    }
    this.cache[bx]![bz] = tile;
    this.cacheLayer[bx]![bz] = this.curLayer[tx < 0 ? 0 : 1];
    this.cacheAccess[bx]![bz] = 2;
  }

  /**
   * Recovered `q7.pruneCache`: drops tiles whose access count has run out or
   * that belong to another layer, ageing every other tile by one, until at
   * most `maxCached` remain — or every tile of another layer when forced. The
   * crater deletes use the biased tile key and miss (see the class comment).
   */
  private pruneCache(force = false): void {
    if (!force && this.cacheCount <= this.config.maxCached) return;
    for (const ex in this.cache) {
      const e = Number(ex);
      for (const nz in this.cache[e]) {
        const n = Number(nz);
        if (this.cacheAccess[e]![n]! < 0 || this.cacheLayer[e]![n] !== this.curLayer[e < TILE_KEY_BIAS ? 0 : 1]) {
          delete this.cache[e]![n];
          delete this.cacheAccess[e]![n];
          delete this.cacheLayer[e]![n];
          if (e in this.craterCache) delete this.craterCache[e]![n];
          this.cacheCount--;
          if (!force && this.cacheCount <= this.config.maxCached) break;
        } else {
          this.cacheAccess[e]![n]! -= 1;
        }
      }
      if (Object.keys(this.cache[e]!).length == 0) {
        delete this.cache[e];
        delete this.cacheAccess[e];
        delete this.cacheLayer[e];
        delete this.craterCache[e];
      }
      if (!force && this.cacheCount <= this.config.maxCached) break;
    }
  }

  /** Recovered `checkTileCrater`: the crater of `layer` whose cell holds the tile-space point. */
  checkTileCrater(tx: number, tz: number, px: number, pz: number, layer: number): OffWorldCrater | undefined {
    if (!(this.craterCache[tx] && this.craterCache[tx]![tz])) this.cacheTileCraters(tx, tz);
    const column = this.craterCache[tx]![tz]![layer]![Math.floor(px * ((layer + 1) * 2))];
    return column?.[Math.floor(pz * ((layer + 1) * 2))];
  }

  /**
   * Recovered `cacheTileCraters`: one crater per cell of every crater layer
   * (the layer `l` grid is `(l + 1) * 2` cells wide, `craterProb` craters per
   * cell on average), cached per tile. A later crater overwrites an earlier
   * one in the same cell. The tile's random stream is the gradient tile's.
   */
  cacheTileCraters(tx: number, tz: number): OffWorldCraterLayer[] {
    const layers: OffWorldCraterLayer[] = [];
    const rand = new Alea(`${this.config.seed}#${this.curLayer[tx < 0 ? 0 : 1]}#${tx}#${tz}`);
    for (let l = 0; l < this.config.craterLayers; l++) {
      const layer: OffWorldCraterLayer = {};
      const cells = (l + 1) * 2;
      const half = 1 / (cells * 2);
      const cellSize = 1 / cells / 2;
      const minRadius = cellSize / 2;
      const radiusSpan = cellSize - minRadius;
      const count = this.config.craterProb * cells * cells;
      for (let i = 0; i < count; i++) {
        const r = minRadius + rand.next() * radiusSpan;
        const margin = cellSize - r;
        const offset = -(margin / 2);
        const cellX = Math.floor(rand.next() * cells);
        const cellZ = Math.floor(rand.next() * cells);
        (layer[cellX] ||= {})[cellZ] = {
          x: cellX / cells + half + (rand.next() * margin + offset),
          y: -(1 + rand.next()) * this.config.craterDepth,
          z: cellZ / cells + half + (rand.next() * margin + offset),
          r,
          r2: r * r,
          r3: r * r * r * 0.512,
        };
      }
      layers.push(layer);
    }
    (this.craterCache[tx] ||= {})[tz] = layers;
    return layers;
  }

  /** Recovered `generateTile`: `depth` gradient grids, row by row, starting at `resolution`. */
  generateTile(tx: number, tz: number): GradientTile {
    const rand = new Alea(`${this.config.seed}#${this.curLayer[tx < 0 ? 0 : 1]}#${tx}#${tz}`);
    let res = this.config.resolution;
    const tile: GradientTile = [];
    for (let depth = 0; depth < this.config.depth; depth++) {
      const layer: GradientLayer = [];
      for (let x = 0; x < res; x++) {
        layer.push([]);
        for (let z = 0; z < res; z++) {
          const angle = rand.next() * TAU;
          layer[x]!.push({ x: Math.cos(angle), y: Math.sin(angle) });
        }
      }
      tile.push(layer);
      res = this.getNextDepthResolution(res, depth);
    }
    return tile;
  }

  /** Recovered `getNextDepthResolution`. */
  getNextDepthResolution(res: number, _depth: number): number {
    return Math.round(res * this.config.upscaleFactor);
  }

  /** Recovered `dotGridGradient`. */
  private dotGridGradient(layer: GradientLayer, ix: number, iz: number, sx: number, sz: number): number {
    const grad = layer[ix]![iz]!;
    return (sx - ix) * grad.x + (sz - iz) * grad.y;
  }

  /** Recovered `smootherLerp` (three-argument form). */
  private smootherLerp(a: number, b: number, t: number): number {
    return (b - a) * ((t * (t * 6 - 15) + 10) * t * t * t) + a;
  }

  /** Recovered `smootherLerpW`. */
  private smootherLerpW(t: number): number {
    return -1 * ((t * (t * 6 - 15) + 10) * t * t * t) + 1;
  }

  /** Recovered `smoothLerpW`. */
  private smoothLerpW(t: number): number {
    return -1 * (3 - t * 2) * t * t + 1;
  }

  /** Recovered `getMidlineXZ`: the road steers by the full terrain height. */
  getMidlineXZ(x: number, z: number): number {
    return this.getXZ(x, z);
  }

  /**
   * Recovered `getXZ`. `maxDepth` limits the number of layers (the curvature
   * samples use 1). Gradient lookups that run past a tile edge continue in the
   * neighbouring tile, so the surface is continuous across tiles.
   */
  getXZ(x: number, z: number, maxDepth?: number): number {
    A.sq = this.config.resolution;
    A.wx = x / this.tileSize;
    A.wz = z / this.tileSize;
    A.ox = Math.floor(A.wx);
    A.oz = Math.floor(A.wz);
    A.px = A.wx - A.ox;
    if (A.px == 1) A.px -= 1e-7;
    A.pz = A.wz - A.oz;
    if (A.pz == 1) A.pz -= 1e-7;
    A.tile = this.getTile(A.ox, A.oz);
    const depthLimit = maxDepth || this.config.depth;
    A.depth = 0;
    A.h = this.config.initialHeight;
    A.ch = 0;
    for (const layer of A.tile) {
      if (A.depth == depthLimit) break;
      A.sx = A.px * A.sq;
      A.sz = A.pz * A.sq;
      A.ix = Math.floor(A.sx);
      A.ix1 = A.ix + 1;
      A.iz = Math.floor(A.sz);
      A.iz1 = A.iz + 1;
      A.qx = A.sx - A.ix;
      A.qz = A.sz - A.iz;
      A.n0 = this.dotGridGradient(layer, A.ix, A.iz, A.sx, A.sz);
      A.n1 = A.ix1 < A.sq
        ? this.dotGridGradient(layer, A.ix1, A.iz, A.sx, A.sz)
        : this.dotGridGradient(this.getTile(A.ox + 1, A.oz)[A.depth]!, 0, A.iz, A.sx - A.sq, A.sz);
      A.int0 = this.smootherLerp(A.n0, A.n1, A.qx);
      if (A.iz1 < A.sq) {
        A.n0 = this.dotGridGradient(layer, A.ix, A.iz1, A.sx, A.sz);
        A.n1 = A.ix1 < A.sq
          ? this.dotGridGradient(layer, A.ix1, A.iz1, A.sx, A.sz)
          : this.dotGridGradient(this.getTile(A.ox + 1, A.oz)[A.depth]!, 0, A.iz1, A.sx - A.sq, A.sz);
      } else {
        A.n0 = this.dotGridGradient(this.getTile(A.ox, A.oz + 1)[A.depth]!, A.ix, 0, A.sx, A.sz - A.sq);
        A.n1 = A.ix1 < A.sq
          ? this.dotGridGradient(this.getTile(A.ox, A.oz + 1)[A.depth]!, A.ix1, 0, A.sx, A.sz - A.sq)
          : this.dotGridGradient(this.getTile(A.ox + 1, A.oz + 1)[A.depth]!, 0, 0, A.sx - A.sq, A.sz - A.sq);
      }
      A.int1 = this.smootherLerp(A.n0, A.n1, A.qx);
      A.heightFactor = this.config.resolution / A.sq;
      if (this.config.compound) A.heightFactor *= A.h;
      A.cl = 1;
      if (A.depth < this.config.craterLayers) {
        A.craterFactor = 1 / ((A.depth + 1) * 2);
        A.c = this.checkTileCrater(A.ox, A.oz, A.px, A.pz, A.depth);
        if (A.c) {
          A.d = (A.c.x - A.px) * (A.c.x - A.px) + (A.c.z - A.pz) * (A.c.z - A.pz);
          if (A.d < A.c.r2) {
            // The bowl: 0.5 of the crater's depth at its centre, fading to the rim.
            A.ch -= A.c.y * (1 - this.smoothLerpW(1 - A.d / A.c.r2)) * A.craterFactor * 0.5 * A.cl;
            A.d *= Math.sqrt(A.d);
            if (A.d < A.c.r3) {
              // The central peak, which also flattens this layer's noise.
              A.d = A.d / A.c.r3;
              A.ch += A.c.y * (1 - this.smootherLerpW(1 - A.d)) * A.craterFactor * A.cl;
              A.cl = Math.min(A.cl, A.d);
            }
          }
        }
      }
      A.h += this.smootherLerp(A.int0, A.int1, A.qz) * A.heightFactor * A.cl;
      A.sq = this.getNextDepthResolution(A.sq, A.depth);
      A.depth++;
    }
    if (this.config.squared) A.h *= A.h;
    A.h += A.ch;
    return A.h * this.config.scale + this.config.offset;
  }
}
