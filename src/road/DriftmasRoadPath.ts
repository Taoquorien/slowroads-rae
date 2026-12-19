import { DriftmasHeightmap } from "../terrain/DriftmasHeightmap";
import type { HeightmapLayerState } from "../terrain/HeightmapLayerState";
import { RoadPath } from "./RoadPath";
import type { RoadConfig, RoadHeightSource } from "./RoadPath";

/**
 * The Driftmas centreline generator — the recovered `jn extends DA`
 * (`DriftmasMidlineGenerator.13fc1bad.js:6962-7085`).
 *
 * It is the base generator with three differences:
 * - it steers by the Driftmas peak heightmap (`getMidlineXZ` = the peak field
 *   at 90 % with the low-ground rule);
 * - `smoothHeight` annotates `bank` on the node it has just smoothed: the
 *   heading change across the node, so the snow can pile up on the outside of
 *   a bend;
 * - `update()` lets the smoothing window trail the tail by 11 nodes (`Tn`)
 *   instead of 7, and the generator does not annotate road markings or the
 *   corridor blend.
 *
 * The scene builds it as `new ba(Ca, r, K6, ke)` — the midline config, the
 * scene heightmap's config, the heightmap class and the layer state — and then
 * calls `initialise(w0.seed, w0.startNode)`
 * (`SettingsManager.a31845d6.js:33985-33986`). The reconstruction's `RoadPath`
 * takes the heightmap class and the config in one constructor, so the seed
 * flow of the original is restored here (see the constructor).
 *
 * The bundled scene config (`Fa.midline`) has no `minFineSegs`, so in the
 * original that key is `undefined` and the fine-segment count is never raised
 * to a minimum; `1` reproduces that, unless a config sets the key itself.
 */

/** `Nn` — the bank is the heading change across the node, times 1. */
const BANK_FACTOR = 1;

/**
 * The generator's private heightmap.
 *
 * The base generator builds it as `new K6(r)` from the config object the
 * scene's heightmap was constructed from, so it keeps the world seed. The
 * midline config's own seed — the bundled 62 — seeds only the start-pose
 * stream (`new Ff(_.seed + "" + this.generationCount)`,
 * `DevMidlineGenerator.7013ef99.js:22683`) and never reaches a heightmap.
 */
function privateHeightmap(config: { seed?: string | number; maxCached: number }): RoadHeightSource {
  const map = new DriftmasHeightmap(config);
  return {
    config: { seed: map.config.seed, maxCached: map.config.maxCached },
    getXZ: (x, z) => map.getXZ(x, z),
    getMidlineXZ: (x, z) => map.getMidlineXZ(x, z),
    setLayers: (layers, force) => map.setLayers(layers, force),
  };
}

export class DriftmasRoadPath extends RoadPath {
  /**
   * @param sceneHeightField the scene's `K6` heightmap; its config (seed
   *   included) is what the generator's private copy is built from.
   * @param heightmapLayerState the shared head-side layer state (`ke`).
   * @param config the bundled midline config plus `startNode`, `halfWidth`
   *   (the road width `x`: the generator samples tree shadows that far to each
   *   side and the road surface is built with it), `smoothLag` and
   *   `markings: false`.
   * @param shadowDensity `ge.getShadowDensityAt`.
   */
  constructor(
    sceneHeightField: RoadHeightSource,
    heightmapLayerState: HeightmapLayerState,
    config: Partial<RoadConfig> = {},
    shadowDensity: ((x: number, z: number) => number) | null = null,
  ) {
    super(
      sceneHeightField,
      heightmapLayerState,
      { minFineSegs: 1, ...config },
      shadowDensity,
      privateHeightmap,
      // Recovered `initialise(w0.seed, …)`: `this.rand = new window.alea(seed)`
      // takes the world seed, not the midline config's 62. The base
      // constructor runs the synchronous `initialise` part; the stepwise
      // `load()` job draws from the stream when a revert retracts past the
      // retract limit, so it has to be seeded before that.
      sceneHeightField.config.seed,
    );
  }

  /** The base generator has no `extendMidline` post-step. */
  protected override applyMidlinePostStep(): void {}

  protected override smoothHeight(): void {
    super.smoothHeight();
    const node = this.smoothWindowHead.prev;
    if (!node) return;
    const prev = node.prev;
    if (!prev) {
      node.bank = 0;
      return;
    }
    let da = node.next!.a - prev.a;
    if (da > Math.PI) da -= Math.PI * 2;
    else if (da < -Math.PI) da += Math.PI * 2;
    node.bank = da * BANK_FACTOR;
  }
}
