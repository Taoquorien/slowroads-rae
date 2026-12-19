import { Alea } from "../core/Random";

const TAU = Math.PI * 2;

/**
 * Value/gradient noise used for the tree variant field.
 *
 * Evidence: recovered `r9` class (`SettingsManager.a31845d6.js`) — layered
 * gradient lattices seeded from `new Ri(seed)` at angles `rand() * TAU`, each
 * layer doubling resolution, with the recovered amplitude normalisation
 * `0.5 + (1 / sum(1 + 1/2 + ...)) * 0.5` and the returned value biased by 0.5.
 */
export class ValueNoise {
  private readonly layers: Array<Array<Array<{ x: number; y: number }>>> = [];
  private readonly amplitudeFactor: number;
  private readonly depth: number;
  private readonly baseRes: number;

  constructor(depth = 3, resolution = 20, seed = "perlin") {
    this.depth = depth;
    this.baseRes = resolution;
    const rand = new Alea(seed);
    let res = resolution;
    for (let d = 0; d < depth; d++) {
      const layer: Array<Array<{ x: number; y: number }>> = [];
      for (let i = 0; i < res; i++) {
        const row: Array<{ x: number; y: number }> = [];
        for (let j = 0; j < res; j++) {
          const angle = rand.next() * TAU;
          row.push({ x: Math.cos(angle), y: Math.sin(angle) });
        }
        row.push({ ...row[0]! });
        layer.push(row);
      }
      layer.push([...layer[0]!]);
      this.layers.push(layer);
      res *= 2;
    }
    let sum = 0;
    let amp = 1;
    for (let d = 0; d < depth; d++) {
      sum += amp;
      amp /= 2;
    }
    this.amplitudeFactor = 0.5 + (1 / sum) * 0.5;
  }

  /** Noise in roughly [0, 1] for world/lattice coordinates. */
  get(x: number, z: number): number {
    const fx = x - Math.floor(x);
    const fz = z - Math.floor(z);
    let res = this.baseRes;
    let value = 0;
    let amplitude = this.amplitudeFactor;
    for (const layer of this.layers) {
      const sx = fx * res;
      const sz = fz * res;
      const ix = Math.floor(sx);
      const iz = Math.floor(sz);
      const qx = sx - ix;
      const qz = sz - iz;
      const n0 = dot(layer[ix]![iz]!, ix, iz, sx, sz);
      const n1 = dot(layer[ix + 1]![iz]!, ix + 1, iz, sx, sz);
      const int0 = smoothLerp(n0, n1, qx);
      const n2 = dot(layer[ix]![iz + 1]!, ix, iz + 1, sx, sz);
      const n3 = dot(layer[ix + 1]![iz + 1]!, ix + 1, iz + 1, sx, sz);
      const int1 = smoothLerp(n2, n3, qx);
      value += smoothLerp(int0, int1, qz) * amplitude;
      amplitude /= 2;
      res *= 2;
    }
    return value + 0.5;
  }
}

function dot(
  gradient: { x: number; y: number },
  ix: number,
  iz: number,
  sx: number,
  sz: number,
): number {
  return (sx - ix) * gradient.x + (sz - iz) * gradient.y;
}

export function smootherLerp(a: number, b: number, t: number): number {
  return (b - a) * ((t * (t * 6 - 15) + 10) * t * t * t) + a;
}

/**
 * Recovered `smoothLerp` of `r9`: the cubic smoothstep `a + (b - a) t² (3 - 2t)`.
 * `r9.get` interpolates with this one in all three places (the class also
 * defines `smootherLerp`, which its own `get` never calls).
 */
function smoothLerp(a: number, b: number, t: number): number {
  return a + (b - a) * (t * t * (3 - 2 * t));
}

export interface GradientNoiseConfig {
  /**
   * Tile seed. The original's constructor defaults it to `"a"` and spreads the
   * caller's config over its defaults (`{...this.config, ...e}`), so omitting
   * the key keeps `"a"` — every unseeded noise in the original (`Ip`, `Fp`,
   * `Ir`, `wn`) is in fact seeded with `"a"`. Passing `seed: undefined`
   * explicitly overrides the default, exactly as the spread does.
   */
  seed?: string | number;
  scale?: number;
  resolution?: number;
  depth?: number;
  upscale?: number;
  offset?: number;
  tileSize?: number;
  /** `repeated: true` — every tile is the same proto tile (recovered `protoTile`). */
  repeated?: boolean;
}

type Gradient = { x: number; y: number };

/**
 * Tiling gradient noise: the corridor blend fields, the field-inclusion noise
 * and the tree-type map.
 *
 * Evidence: recovered `bn` class, exported as `n`
 * (`DevMidlineGenerator.7013ef99.js:23161-23284`) — 2D Perlin gradients per
 * tile, layers upscaled by `upscale`, cross-tile lookups, result
 * `h * scale + offset`. The defaults (`seed: "a"`, `scale: 1`, `resolution: 5`,
 * `depth: 3`, `upscale: 3`, `offset: 0`, `tileSize: 3000`) come from its
 * constructor; `repeated` reuses one proto tile for every tile.
 */
export class GradientNoise {
  private readonly config: Required<Omit<GradientNoiseConfig, "seed">> & { seed: string | number | undefined };
  private readonly cache = new Map<string, Gradient[][][]>();
  private protoTile: Gradient[][][] | null = null;

  constructor(config: GradientNoiseConfig = {}) {
    this.config = {
      seed: "a",
      scale: 1,
      resolution: 5,
      depth: 3,
      upscale: 3,
      offset: 0,
      tileSize: 3000,
      repeated: false,
      ...config,
    };
  }

  getXZ(x: number, z: number, maxDepth: number | null = null): number {
    const { tileSize, depth, scale, offset } = this.config;
    const tx = x / tileSize;
    const tz = z / tileSize;
    const ox = Math.floor(tx);
    const oz = Math.floor(tz);
    const px = tx - ox;
    const pz = tz - oz;
    const tile = this.getTile(ox, oz);
    const limit = maxDepth ?? depth;
    let sq = this.config.resolution;
    let h = 0;
    for (let d = 0; d < limit && d < tile.length; d++) {
      const layer = tile[d]!;
      const sx = px * sq;
      const sz = pz * sq;
      const ix = Math.floor(sx);
      const iz = Math.floor(sz);
      const ix1 = ix + 1;
      const iz1 = iz + 1;
      const qx = sx - ix;
      const qz = sz - iz;
      let n0 = gradDot(layer, ix, iz, sx, sz);
      let n1 = ix1 < sq
        ? gradDot(layer, ix1, iz, sx, sz)
        : gradDot(this.getTile(ox + 1, oz)[d]!, 0, iz, sx - sq, sz);
      const int0 = smootherLerp(n0, n1, qx);
      if (iz1 < sq) {
        n0 = gradDot(layer, ix, iz1, sx, sz);
        n1 = ix1 < sq
          ? gradDot(layer, ix1, iz1, sx, sz)
          : gradDot(this.getTile(ox + 1, oz)[d]!, 0, iz1, sx - sq, sz);
      } else {
        n0 = gradDot(this.getTile(ox, oz + 1)[d]!, ix, 0, sx, sz - sq);
        n1 = ix1 < sq
          ? gradDot(this.getTile(ox, oz + 1)[d]!, ix1, 0, sx, sz - sq)
          : gradDot(this.getTile(ox + 1, oz + 1)[d]!, 0, 0, sx - sq, sz - sq);
      }
      const int1 = smootherLerp(n0, n1, qx);
      const heightFactor = this.config.resolution / sq;
      h += smootherLerp(int0, int1, qz) * heightFactor;
      sq = Math.round(sq * this.config.upscale);
    }
    return h * scale + offset;
  }

  private getTile(tx: number, tz: number): Gradient[][][] {
    const key = `${tx}|${tz}`;
    const hit = this.cache.get(key);
    if (hit) return hit;
    const tile = this.generateTile(tx, tz);
    this.cache.set(key, tile);
    return tile;
  }

  private generateTile(tx: number, tz: number): Gradient[][][] {
    const { seed, resolution, depth, upscale, repeated } = this.config;
    if (repeated && this.protoTile) return this.protoTile;
    const rand = repeated ? new Alea(seed as string) : new Alea(`${seed}#0#${tx}#${tz}`);
    const layers: Gradient[][][] = [];
    let res = resolution;
    for (let d = 0; d < depth; d++) {
      const grid: Gradient[][] = [];
      for (let i = 0; i < res; i++) {
        const row: Gradient[] = [];
        for (let j = 0; j < res; j++) {
          const angle = rand.next() * TAU;
          row.push({ x: Math.cos(angle), y: Math.sin(angle) });
        }
        grid.push(row);
      }
      layers.push(grid);
      res = Math.round(res * upscale);
    }
    if (repeated) this.protoTile = layers;
    return layers;
  }
}

function gradDot(
  layer: Gradient[][],
  ix: number,
  iz: number,
  sx: number,
  sz: number,
): number {
  const gradient = layer[ix]![iz]!;
  return (sx - ix) * gradient.x + (sz - iz) * gradient.y;
}
