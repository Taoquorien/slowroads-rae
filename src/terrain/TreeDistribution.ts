import { CycleFloat, CycleInt } from "../core/Random";
import { HeightField } from "./HeightField";
import type { HeightFieldConfig } from "./HeightField";
import type { HeightmapLayerState } from "./HeightmapLayerState";
import { GradientNoise, ValueNoise } from "./PerlinNoise";

/**
 * Tree placement recovered from the original world generator.
 *
 * Evidence: `SettingsManager.a31845d6.js`:
 * - `Un.getTreesAt` / `Un.getDensityAt` — tree density field (`treemap` preset,
 *   `densityFactor = 0.5 + min(0.5, detail / 5)`), density → clump count and
 *   the arrangement/variant draws.
 * - `Xn.genNormals0` → `customGenNormals0` — walks the **whole tile grid** (not
 *   the streamed cell band), samples every 10 m cell once and creates the
 *   billboard imposters for all of them.
 * - `Xn.loadTrees` — runs only for streamed (`cellMap`) cells: applies the
 *   per-tree visibility rules (`h >= 2`, `r >= 1.8`, `n >= 0.7`, type-1 road
 *   clearance), repositions the corridor imposters (`y = h - 0.3`,
 *   `dissolve = 1`) and registers the 3D tree.
 * - `u7` (8×4 positions), `g7` (4×4 [rotation, scale]), `p7` (6 quads),
 *   `bn`/`Cn` (variant quads) literals.
 *
 * This module only recovers the arrangement (`getTreesAt`); the two tiers are
 * assembled in `Vegetation`.
 */

/** Regular road style treemap preset (`roadStyle[2].treemap`). */
export const TREEMAP_REGULAR = {
  scale: 0.5,
  offset: 2.6,
  layerResolutions: [3, 11, 5, 17, 29],
  squared: true,
  depthHeightFactor: 2,
  temper: false,
  tileScaleRandom: 0.5,
  maxCached: 16,
  /** Not set by the source literal, so the heightmap class default applies. */
  spiralise: true,
};

/** `u7`: four tree offsets inside each 10 m arrangement cell. */
const U7: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  [[5.28, 8.81], [4.07, 4.7], [8.36, 8.29], [0.73, 6.62]],
  [[4.81, 3.69], [2.11, 6.46], [8.58, 2.78], [7.66, 8.88]],
  [[2.04, 2.85], [5.76, 7.39], [6.07, 2.44], [3.46, 5.57]],
  [[3.91, 7.36], [3.93, 2.11], [7.27, 9.11], [7.9, 4.54]],
  [[4.81, 7.08], [1.42, 8.06], [1.36, 4.91], [8.31, 7.76]],
  [[4.77, 4.89], [1.14, 2.74], [7.4, 2.45], [7.49, 9.23]],
  [[1.64, 8.36], [5.85, 2.37], [6.85, 7.86], [2.42, 2.18]],
  [[7.25, 6.91], [3.67, 4.08], [7.77, 2.79], [2.88, 6.94]],
];

/** `g7`: orientation and scale multiplier per tree. */
const G7: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  [[0.97, 1.21], [4.37, 1.4], [3.03, 1.17], [0.33, 1.77]],
  [[1.91, 1.11], [5.23, 1.17], [5.35, 1.08], [2.88, 1.51]],
  [[4.78, 1.12], [5.24, 1.27], [0.42, 1.48], [1.46, 1.51]],
  [[3.26, 1.16], [1.42, 1.3], [6.06, 1.34], [0.08, 1.48]],
];

/** `p7`: unused variant quads that still occupy an axis of the arrangement table. */
const P7_LENGTH = 6;

/** Type-0 variant quads (`bn`). */
const BN: ReadonlyArray<ReadonlyArray<readonly number[]>> = [
  [[0, 0, 1, 0], [0, 3, 0, 0], [0, 0, 0, 0], [0, 0, 2, 0]],
  [[1, 3, 1, 1], [1, 3, 1, 0], [3, 1, 0, 1], [0, 1, 1, 1]],
  [[2, 2, 0, 2], [1, 2, 2, 2], [2, 3, 2, 2], [2, 2, 2, 2]],
  [[3, 1, 3, 3], [0, 3, 3, 3], [3, 0, 2, 3], [1, 3, 3, 3]],
];

/** Type-1 variant quads (`Cn`). */
const CN: ReadonlyArray<ReadonlyArray<readonly number[]>> = [
  [[2, 2, 2, 1], [2, 0, 2, 2], [2, 2, 2, 2], [0, 2, 2, 2]],
  [[3, 0, 3, 3], [3, 3, 3, 0], [1, 3, 3, 3], [3, 3, 3, 3]],
  [[0, 0, 1, 0], [1, 0, 0, 0], [2, 0, 0, 0], [0, 0, 0, 0]],
  [[1, 0, 1, 0], [0, 1, 3, 1], [1, 1, 3, 1], [1, 1, 1, 1]],
];

/** Recovered `TREE_*` constants. */
export const TREE_MIN_ELEVATION = 2;
export const TREE_ROAD_MARGIN = 1.8;
export const TREE_MIN_FLATNESS = 0.7;
export const TREE_MODEL_OFFSET = -0.3;
export const TREE_TYPE_COUNT = 2;

/**
 * Approximate half-width of the streamed cell band, measured as road-edge
 * distance (`roadArr = distance - halfWidth`). The original adds terrain cells
 * in a five-cell band (±2 cells of 10 m) around the lookahead node as it
 * advances along the road; `__lk` samples in the instrumented original peak at
 * `r ≈ 32`, which bounds the band this side of the centreline.
 */
export const TREE_CORRIDOR_MAX = 34;

/** One tree's placement inside an arrangement cell (`t`, `p` and `v` arrays). */
export interface TreePlacement {
  /** World X of the tree. */
  x: number;
  /** World Z of the tree. */
  z: number;
  /** `p[0]`: model rotation around Y in radians. */
  rotation: number;
  /** `p[1]`: scale multiplier applied on top of `TreeCellSample.scale`. */
  scaleMultiplier: number;
  /** `v`: model variant inside the type's four geometries. */
  variant: number;
}

/** Recovered `getTreesAt` result for one 10 m cell. */
export interface TreeCellSample {
  /** Sample point (world X) the density/type noise was read at. */
  x: number;
  /** Sample point (world Z). */
  z: number;
  /** `y`: arrangement type (0 broadleaf, 1 conifer). */
  type: number;
  /** `i`: index into the 192-entry arrangement table (`getArrangement`). */
  arrangement: number;
  /** `nd`: mean density at the four diagonal neighbours; only computed at detail > 2. */
  nd: number;
  /** `c`: number of trees in the clump (raised to 2 for conifers at detail > 0). */
  count: number;
  /** `tm.s`: `type * 0.5 + 1.08` (+0.08 for triple clumps). */
  scale: number;
  /** `tm.d`: `sqrt(count / 3)` fake-shadow density passed to the tree shader. */
  density: number;
  /** The clump's `c` placements. */
  trees: TreePlacement[];
}

/**
 * Deterministic tree field. The density/type fields are world-space and match
 * the original; the arrangement and variant streams are seeded per instance.
 */
export class TreeDistribution {
  private readonly density: HeightField;
  private readonly types: GradientNoise;
  private readonly variantNoise: ValueNoise;
  private clumpRand = new CycleFloat("slowroads", 101);
  private arrangementRand = new CycleInt("slowroads", 192 * 3, 192);
  private variantRand = new CycleInt("slowroads", 31, 4);
  /** Recovered `Zn = new a_3`: imposter LOD bucket selector (values in [0, 1)). */
  private lodRand = new CycleFloat("a");
  private readonly detail: number;
  private readonly densityFactor: number;

  /**
   * @param treemap the road style's `treemap` literal (`Vn` / `TREEMAP`). The
   *   scene calls `Un.init(seed, { ...TREEMAP, maxCached })`, which builds the
   *   density map as `new t9({ seed, ...treemap })` — so a field the literal
   *   leaves out falls back to the height map class default.
   */
  constructor(
    seed: string,
    detail = 1,
    heightmapLayers?: HeightmapLayerState,
    treemap: Partial<HeightFieldConfig> = TREEMAP_REGULAR,
  ) {
    this.detail = detail;
    this.density = new HeightField({ ...treemap, seed, tileSize: 3000 });
    // Recovered `Un.init`: the density map takes the shared head-side layers
    // and subscribes to later switches.
    if (heightmapLayers) {
      this.density.setLayers(heightmapLayers.value);
      heightmapLayers.addListener((layers) => this.density.setLayers(layers));
    }
    this.types = new GradientNoise({
      seed,
      scale: 1,
      resolution: 11,
      depth: 4,
      upscale: 2,
      offset: 0.45,
    });
    this.variantNoise = new ValueNoise(4, 4, "perlin");
    this.densityFactor = 0.5 + Math.min(0.5, detail / 5);
  }

  /** Density in [0, 1] before the detail factor. */
  densityAt(x: number, z: number): number {
    return (1 - clamp(this.density.getXZ(x, z), 0, 1)) * this.densityFactor;
  }

  /**
   * Recovered `Un.getShadowDensityAt`: the terrain `treeMask` vertex attribute.
   * `d > 0.05 ? min(1, d * 1.5 + 0.3) : 0`, with `d` the raw tree density
   * (before the arrangement clump count).
   */
  shadowDensityAt(x: number, z: number): number {
    const density = this.densityAt(x, z);
    return density > 0.05 ? Math.min(1, density * 1.5 + 0.3) : 0;
  }

  typeAt(x: number, z: number): number {
    return clamp(Math.round(this.types.getXZ(x, z)), 0, TREE_TYPE_COUNT - 1);
  }

  /**
   * Recovered `Un.getTreesAt`: the clump arrangement for one 10 m cell.
   * Arrangement axes decode as `tIndex * 4 * 6 + gIndex * 6 + pIndex`; the
   * random draws happen in the original order (clump → arrangement → variant).
   */
  sampleCell(x: number, z: number): TreeCellSample | null {
    const density = this.densityAt(x, z);
    // Recovered `get.nd`: the diagonal mean, read before the clump draw.
    const nd =
      this.detail > 2
        ? (this.densityAt(x + 10, z + 10) +
            this.densityAt(x + 10, z - 10) +
            this.densityAt(x - 10, z - 10) +
            this.densityAt(x - 10, z + 10)) /
          4
        : 0;
    let count = Math.floor((density - 0.001) * 3);
    const frac = ((density - 0.001) * 3) % 1;
    if (this.clumpRand.next() < frac) count++;
    if (count <= 0) return null;

    let type = this.typeAt(x, z);
    const arrangement = this.arrangementRand.next();
    const tIndex = Math.floor(arrangement / (G7.length * P7_LENGTH));
    const gIndex = Math.floor(arrangement / P7_LENGTH) % G7.length;
    const positions = U7[tIndex]!;
    const orientationScale = G7[gIndex]!;

    // The arrangement's variant quad holds one model variant per tree.
    let vn: number;
    if (type === 0) {
      const pn = this.variantNoise.get(x / 1000, z / 1000);
      vn = pn > 0.46 ? (pn < 0.58 ? 1 : pn < 0.7 ? 2 : 3) : 0;
    } else {
      const pn = this.variantNoise.get(x / 2000, z / 2000);
      if (count < 2 && this.detail > 0) count = 2;
      vn = pn > 0.46 ? (pn < 0.58 ? 1 : pn < 0.7 ? 2 : 3) : 0;
    }
    const quad = (type === 0 ? BN : CN)[vn]![this.variantRand.next()]!;

    const trees: TreePlacement[] = [];
    for (let i = 0; i < count; i++) {
      const position = positions[i]!;
      trees.push({
        x: x + position[0],
        z: z + position[1],
        rotation: orientationScale[i]![0],
        scaleMultiplier: orientationScale[i]![1],
        variant: quad[i]!,
      });
    }

    return {
      x,
      z,
      type,
      arrangement,
      nd,
      count,
      // `tm.s = y * 0.5 + 1.08`, plus 0.08 for triple clumps.
      scale: type * 0.5 + 1.08 + (count === 3 ? 0.08 : 0),
      // `tm.d = sqrt(c / 3)` at detail < 3.
      density: Math.sqrt(count / 3),
      trees,
    };
  }

  /**
   * Recovered `getArrangement(index, type = 0)` (`te[type][index]`): the tree
   * offsets `t` and the `[rotation, scale]` pairs `p` of one arrangement. The
   * corridor chunk calls it with the index alone, exactly as the original.
   */
  getArrangement(index: number, type = 0): { t: ReadonlyArray<readonly [number, number]>; p: ReadonlyArray<readonly [number, number]> } {
    // Both type tables are built from the same `u7` / `g7` rows, so the type
    // does not change the offsets.
    const tIndex = Math.floor(index / (G7.length * P7_LENGTH));
    const gIndex = Math.floor(index / P7_LENGTH) % G7.length;
    return { t: U7[tIndex]!, p: G7[gIndex]! };
  }

  /**
   * Recovered existence test (`customGenNormals0`): the imposter height is the
   * raw heightmap height lowered by `2 + (1 - c/3)`, and the imposter only
   * exists when that stays above `L8` (2 m). The reconstruction runs at the
   * default detail preset (`detail < 3`), where `tm.d = c/3`; the higher-detail
   * branch (`nd` = mean diagonal density, `th -= 3 * (1 - nd)`) is not used.
   */
  imposterHeight(naturalHeight: number, count: number): number {
    return naturalHeight - 2 - (1 - count / 3);
  }

  /**
   * Recovered `customGenNormals0`: `N = 0` for single trees; for clumps,
   * `N = Zn.next() > 1 / (count * 0.8) ? 1 : 0`. `Zn` cycles 101 values in
   * [0, 1), so about 37% of two-tree clumps and 58% of three-tree clumps land
   * in the tile's second (LOD 1) imposter mesh. The stream is only consumed
   * when the clump has more than one tree.
   */
  nextImposterLod(count: number): number {
    return count > 1 && this.lodRand.next() > 1 / (count * 0.8) ? 1 : 0;
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
