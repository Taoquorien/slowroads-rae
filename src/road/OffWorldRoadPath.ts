import type { HeightmapLayerState } from "../terrain/HeightmapLayerState";
import { OffWorldHeightmap } from "../terrain/OffWorldHeightmap";
import { GradientNoise } from "../terrain/PerlinNoise";
import { RoadPath } from "./RoadPath";
import type { RoadConfig, RoadHeightSource } from "./RoadPath";
import type { RoadNode } from "./RoadNode";

/**
 * The Off-World centreline generator — the recovered `th extends R8`
 * (`SettingsManager.a31845d6.js:16154-16183`).
 *
 * It is the base generator (`DA`, which has no road markings and no node
 * shadows) with two differences:
 * - `extendMidline` gives every new tail node its corridor blend from the
 *   blend field (`Jr`), averaged with the previous node's blend. Unlike the
 *   Hills generator it does not default the head's blend;
 * - `smoothHeight` annotates `bank` on the node it has just smoothed: 0.6 times
 *   the heading change across the node, averaged with the previous node's bank.
 *
 * The scene builds it as `new th(style.midline, sceneHeightmapConfig, q7, layerState)`
 * and then `initialise(worldSeed, startNode)`. The reconstruction's `RoadPath`
 * takes the heightmap class and the config in one constructor, so the seed
 * flow of the original is restored here (see the constructor).
 */

/** `qr` — the bank is the heading change across the node, times 0.6. */
const BANK_FACTOR = 0.6;

/**
 * `Jr` — the corridor blend field, module-level in the original. Same
 * parameters as the Hills generator's `Ir`: `repeated`, and no seed key, so it
 * is seeded with the noise class's default `"a"`. (`spiralise: false` in the
 * original's literal is not a key of the noise class and is left out.)
 */
const blendNoise = new GradientNoise({
  scale: 1,
  offset: 0.5,
  resolution: 5,
  depth: 3,
  upscale: 3,
  tileSize: 400,
  repeated: true,
});

/** `_.seed` of `DA`: the road styles carry no seed, so the start-pose stream is seeded with 1. */
const START_POSE_SEED = 1;

/**
 * The generator's private heightmap.
 *
 * `DA` builds it as `new s(e)` from the scene heightmap's config, so it keeps
 * the scene's seed. The midline config's own seed — here the start-pose seed —
 * never reaches a heightmap.
 */
function privateHeightmap(config: { seed?: string | number; maxCached: number }): RoadHeightSource {
  const map = new OffWorldHeightmap(config);
  return {
    config: { seed: map.config.seed, maxCached: map.config.maxCached },
    getXZ: (x, z) => map.getXZ(x, z),
    getMidlineXZ: (x, z) => map.getMidlineXZ(x, z),
    setLayers: (layers, force) => map.setLayers(layers, force),
  };
}

export class OffWorldRoadPath extends RoadPath {
  /**
   * @param sceneHeightField the scene's `q7` heightmap; its config (seed
   *   included) is what the generator's private copy is built from.
   * @param heightmapLayerState the shared head-side layer state (`r8`).
   * @param config the road style's midline config plus `startNode`. Keys it
   *   leaves out fall back to `DA`'s own defaults where the reconstruction's
   *   `NORMAL_ROAD_CONFIG` differs from them (`_a`: `maxTurnDelta` 0.7,
   *   `maxGrad` 0.18, `smoothFactor` 1, `minFineSegs` 1).
   * @param shadowDensity unused by this scene (there are no trees); pass null.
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
      {
        maxTurnDelta: 0.7,
        maxGrad: 0.18,
        smoothFactor: 1,
        minFineSegs: 1,
        ...config,
        seed: config.seed ?? START_POSE_SEED,
        // Recovered `DA` constructor: `"spiralise" in i ? i.spiralise : !_.direction && !_.isStraight`.
        // The styles carry neither key, so a straight road does not spiralise.
        spiralise: "spiralise" in config ? config.spiralise : !config.isStraight,
        // The base generator has no road markings; only the Hills generator adds them.
        markings: false,
      },
      shadowDensity,
      privateHeightmap,
      // Recovered `initialise(w0.seed, …)`: `this.rand = new window.alea(seed)`
      // takes the world seed, not the start-pose seed. The base constructor
      // runs the synchronous `initialise` part; the stepwise `load()` job
      // draws from the stream when a revert retracts past the retract limit,
      // so it has to be seeded before that.
      sceneHeightField.config.seed,
    );
  }

  /**
   * Recovered `th.extendMidline` post-step: the corridor blend of a new tail
   * node. The head's blend default of `0` belongs to the Hills generator and
   * is not applied here.
   */
  protected override applyMidlinePostStep(tail: RoadNode): void {
    if (!tail.blend) {
      const clamped = Math.min(Math.max(0, blendNoise.getXZ(tail.p.x, tail.p.z)), 1);
      tail.blend = 1 - clamped ** 2;
      if (tail.prev?.blend) tail.blend = tail.prev.blend * 0.5 + tail.blend * 0.5;
    }
  }

  /**
   * Recovered `th.smoothHeight`: after the base has moved the smoothing window
   * on, the node behind it gets its `bank`. The original reads
   * `smoothWindowHead.prev` without a guard; the null check only satisfies the
   * type system.
   */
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
    node.bank = node.bank * 0.5 + prev.bank * 0.5;
  }
}
