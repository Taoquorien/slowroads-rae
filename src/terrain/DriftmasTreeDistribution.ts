import { CycleFloat, CycleInt } from "../core/Random";
import { DriftmasHeightmap } from "./DriftmasHeightmap";
import type { DriftmasHeightmapConfig } from "./DriftmasHeightmap";
import type { HeightmapLayerState } from "./HeightmapLayerState";
import { ValueNoise } from "./PerlinNoise";

/**
 * Driftmas tree arrangement — the recovered `xn` class and its tables
 * (`DriftmasMidlineGenerator.13fc1bad.js:6706-6951`).
 *
 * The density comes from the peak heightmap's tree height (`getTreeXZ`,
 * `treePeakFactor` 0.2 scaled by `treeElevScale` 50), so trees fill the
 * valleys and thin out up the peaks. Each 10 m cell with trees takes one of
 * 192 arrangements (8 position sets × 4 parameter sets × 6 variant rows) and
 * one of four variant rows chosen by a low-frequency noise and the tree type.
 *
 * The three random streams and the variant noise are module-level in the
 * original and are kept that way: their position in the cycle carries across
 * worlds.
 */

/** `nt` — two tree types (broadleaf, conifer). */
export const DRIFTMAS_TREE_TYPE_COUNT = 2;
/** `_o` — four model variants per type. */
export const DRIFTMAS_TREE_VARIANT_COUNT = 4;

/** `Lt` — the eight position sets. */
const POSITIONS: [number, number][][] = [
  [[5.28, 8.81], [4.07, 4.7], [8.36, 8.29], [0.73, 6.62]],
  [[4.81, 3.69], [2.11, 6.46], [8.58, 2.78], [7.66, 8.88]],
  [[2.04, 2.85], [5.76, 7.39], [6.07, 2.44], [3.46, 5.57]],
  [[3.91, 7.36], [3.93, 2.11], [7.27, 9.11], [7.9, 4.54]],
  [[4.81, 7.08], [1.42, 8.06], [1.36, 4.91], [8.31, 7.76]],
  [[4.77, 4.89], [1.14, 2.74], [7.4, 2.45], [7.49, 9.23]],
  [[1.64, 8.36], [5.85, 2.37], [6.85, 7.86], [2.42, 2.18]],
  [[7.25, 6.91], [3.67, 4.08], [7.77, 2.79], [2.88, 6.94]],
];

/** `wt` — the four parameter sets: `[rotation, scale]`. */
const PARAMS: [number, number][][] = [
  [[0.97, 1.21], [4.37, 1.4], [3.03, 1.17], [0.33, 1.77]],
  [[1.91, 1.11], [5.23, 1.17], [5.35, 1.08], [2.88, 1.51]],
  [[4.78, 1.12], [5.24, 1.27], [0.42, 1.48], [1.46, 1.51]],
  [[3.26, 1.16], [1.42, 1.3], [6.06, 1.34], [0.08, 1.48]],
];

/** `xt` — the six variant rows. */
const VARIANT_ROWS: number[][] = [
  [1, 3, 0, 0],
  [0, 2, 1, 0],
  [2, 3, 1, 2],
  [3, 1, 3, 2],
  [2, 0, 3, 0],
  [3, 3, 0, 1],
];

/** `mn` — variant rows per noise band for type 0 (broadleaf). */
const BROADLEAF_VARIANTS: number[][][] = [
  [[0, 0, 1, 0], [0, 3, 0, 0], [0, 0, 0, 0], [0, 0, 2, 0]],
  [[1, 3, 1, 1], [1, 3, 1, 0], [3, 1, 0, 1], [0, 1, 1, 1]],
  [[2, 2, 0, 2], [1, 2, 2, 2], [2, 3, 2, 2], [2, 2, 2, 2]],
  [[3, 1, 3, 3], [0, 3, 3, 3], [3, 0, 2, 3], [1, 3, 3, 3]],
];

/** `un` — variant rows per noise band for type 1 (conifer). */
const CONIFER_VARIANTS: number[][][] = [
  [[2, 2, 2, 1], [2, 0, 2, 2], [2, 2, 2, 2], [0, 2, 2, 2]],
  [[3, 0, 3, 3], [3, 3, 3, 0], [1, 3, 3, 3], [3, 3, 3, 3]],
  [[0, 0, 1, 0], [1, 0, 0, 0], [2, 0, 0, 0], [0, 0, 0, 0]],
  [[1, 0, 1, 0], [0, 1, 3, 1], [1, 1, 3, 1], [1, 1, 1, 1]],
];

/** Noise thresholds that pick the variant band (`pn`/`An`/`Dn`, `Sn`/`Mn`/`_n`). */
const BAND_1 = 0.46;
const BAND_2 = 0.58;
const BAND_3 = 0.7;

/** One arrangement entry: positions `t`, parameters `p` and variant row `v`. */
export interface DriftmasArrangement {
  t: [number, number][];
  p: [number, number][];
  v: number[];
}

/** `ne` — the 192 arrangements, once per tree type. */
const ARRANGEMENTS: DriftmasArrangement[][] = [];
for (let type = 0; type < DRIFTMAS_TREE_TYPE_COUNT; type++) {
  const list: DriftmasArrangement[] = [];
  for (const t of POSITIONS) {
    for (const p of PARAMS) {
      for (const v of VARIANT_ROWS) list.push({ t, p, v });
    }
  }
  ARRANGEMENTS.push(list);
}

/** `Ct` — arrangements per type. */
export const DRIFTMAS_ARRANGEMENT_COUNT = ARRANGEMENTS[0]!.length;

/** `It` — the variant-band noise. */
const variantNoise = new ValueNoise(4, 4);
/** `Tt` — the arrangement index stream. */
const arrangementStream = new CycleInt("slowroads", DRIFTMAS_ARRANGEMENT_COUNT * 3, DRIFTMAS_ARRANGEMENT_COUNT);
/** `Nt` — the variant row stream. */
const variantStream = new CycleInt("slowroads", 31, DRIFTMAS_TREE_VARIANT_COUNT);
/** `wn` — the clump-size stream. */
const clumpStream = new CycleFloat("slowroads", 101);

/** The shared result object `g.get`; fields other than `d` and `c` are stale when `c` is 0. */
export interface DriftmasTreeSample {
  /** Density at the sample point. */
  d: number;
  /** Trees in the clump (0..3). */
  c: number;
  /** Arrangement index. */
  i: number;
  /** Tree type (always 1). */
  y: number;
  /** The arrangement entry. */
  a: DriftmasArrangement;
  /** Variant ids for the clump's trees. */
  v: number[];
  /** Always 0. */
  t: number;
}

function createSample(): DriftmasTreeSample {
  return {
    d: 0,
    c: 0,
    i: 0,
    y: 0,
    a: ARRANGEMENTS[0]![0]!,
    v: VARIANT_ROWS[0]!,
    t: 0,
  };
}

export class DriftmasTreeDistribution {
  private map: DriftmasHeightmap | null = null;
  private readonly sample = createSample();

  /**
   * @param layerState the shared head-side heightmap layers; the density map
   *   follows them, as the original's listener on `_t` does.
   * @param detail the Graphics `detail` level (`Ee.detail`).
   */
  constructor(
    private readonly layerState: HeightmapLayerState,
    private detail: number,
  ) {
    layerState.addListener((layers) => this.map?.setLayers(layers));
  }

  /** Recovered `init(seed, treemapConfig)`. */
  init(seed: string | number, treemapConfig: Partial<DriftmasHeightmapConfig>): void {
    this.map = new DriftmasHeightmap({ seed, ...treemapConfig });
    this.map.setLayers(this.layerState.value);
  }

  setDetail(detail: number): void {
    this.detail = detail;
  }

  getDensityAt(x: number, z: number): number {
    return 1 - Math.max(Math.min(1, this.map!.getTreeXZ(x, z)), 0);
  }

  getShadowDensityAt(x: number, z: number): number {
    const d = 1 - Math.max(Math.min(1, this.map!.getTreeXZ(x, z)), 0);
    return d > 0.05 ? Math.min(1, d * 1.5 + 0.3) : 0;
  }

  getTypeAt(): number {
    return 1;
  }

  /** Recovered `getTreesAt`: the clump for one cell. The returned object is shared. */
  getTreesAt(x: number, z: number): DriftmasTreeSample {
    const out = this.sample;
    out.d = this.getDensityAt(x, z);
    let count = (out.d - 0.001) * 4;
    const fraction = count % 1;
    count *= 0.8;
    count = Math.floor(count);
    if (clumpStream.next() < fraction) count++;
    out.c = count;
    if (out.c <= 0) {
      out.c = 0;
      return out;
    }
    if (this.detail < 1 && out.c > 1) out.c = 1;
    else if (this.detail < 2 && out.c > 2) out.c = 2;
    else if (out.c > 3) out.c = 3;
    out.i = arrangementStream.next();
    out.y = this.getTypeAt();
    out.a = ARRANGEMENTS[out.y]![out.i]!;
    if (out.y === 0) {
      const noise = variantNoise.get(x / 1000, z / 1000);
      let band = 0;
      if (noise > BAND_1) band = noise < BAND_2 ? 1 : noise < BAND_3 ? 2 : 3;
      out.v = BROADLEAF_VARIANTS[band]![variantStream.next()]!;
    } else {
      const noise = variantNoise.get(x / 2000, z / 2000);
      if (out.c < 2 && this.detail > 0) out.c = 2;
      let band = 0;
      if (noise > BAND_1) band = noise < BAND_2 ? 1 : noise < BAND_3 ? 2 : 3;
      out.v = CONIFER_VARIANTS[band]![variantStream.next()]!;
    }
    out.t = 0;
    return out;
  }

  getArrangementIndex(): number {
    return 0;
  }

  getArrangement(index: number, type = 0): DriftmasArrangement {
    return ARRANGEMENTS[type]![index]!;
  }

  getTreesForDensity(density: number, type = 0): DriftmasArrangement | [] {
    return density < 0.2 ? [] : ARRANGEMENTS[type]![arrangementStream.next()]!;
  }

  /**
   * Recovered `addExtraTree` / `removeExtraTree`: the density map itself adds
   * no trees. The Driftmas terrain replaces both with its own (`td`).
   */
  addExtraTree(_x: number, _y: number, _z: number, _r: number, _s: number, _t: number, _v: number): number {
    return -1;
  }

  removeExtraTree(_x: number, _z: number, _index: number): void {}
}
