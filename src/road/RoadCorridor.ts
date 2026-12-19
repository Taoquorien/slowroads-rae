import { GradientNoise } from "../terrain/PerlinNoise";
import { coarseLookup, createCoarseLookup, createFineLookup, fineLookup } from "./RoadLookups";
import type { CoarseLookup, FineLookup } from "./RoadLookups";
import type { RoadNode } from "./RoadNode";

/**
 * Road corridor shaping — the recovered `getRoadBlendedHeight` (`_p`) and
 * `getRoadsideHeight`.
 *
 * Evidence: `DevMidlineGenerator.7013ef99.js`
 * - `_p` (21946-21990) — blends the natural terrain height into the road
 *   height across the verge. The flat road-height zone reaches
 *   `w = roadWidth + 0.4 + 0.25 + ga`, then eases out over
 *   `rm = (20 - roadWidth) * (0.4 + 0.6 * blend)` with the recovered `Sl`
 *   curve; two small noise fields roughen the verge, weighted by
 *   `a = (1 - clamp01((d - w) / 16))^2`.
 * - `Ip` / `Fp` (21925-21944) — the two noise fields. Both are `repeated`
 *   tiles without a seed, i.e. `new window.alea(undefined)`.
 * - `Sl` (21991-21994) — the verge easing curve.
 * - `SettingsManager.a31845d6.js:15922-15929` — `getRoadsideHeight`: the
 *   road height inside the road width, otherwise the blended height.
 * - `Rp` (21871-21886) — `Do = width / 2`, `Mo = 20 - width`.
 */
export const CORRIDOR_EXTRA_WIDTH = 0.4;

/** Recovered `Sl`. */
export function vergeEase(t: number): number {
  if (t > 0.3333) {
    const lerp = 1 - (t - 0.3333) / 0.6667;
    return 1 - lerp * lerp * 0.5;
  }
  return t * 1.5;
}

export class RoadCorridor {
  /** `it` — the style's road width (also the ribbon half-width). */
  readonly roadWidth: number;
  /** `Do` — half the road width; inside it the terrain is exactly road height. */
  readonly halfWidth: number;
  /** `Mo` — `20 - roadWidth`. */
  readonly vergeMargin: number;

  /** Shared lookup scratch, mirroring the original's module-level `u0.m`. */
  readonly fine: FineLookup = createFineLookup();
  readonly coarse: CoarseLookup = createCoarseLookup();

  /**
   * Recovered `Ip` and `Fp` (`DevMidlineGenerator.7013ef99.js:21925-21944`).
   * Neither passes a seed, so both use the noise class's default `"a"`.
   */
  private readonly noiseA = new GradientNoise({
    scale: 5,
    offset: 0,
    resolution: 5,
    depth: 2,
    upscale: 2,
    tileSize: 200,
    repeated: true,
  });
  private readonly noiseB = new GradientNoise({
    scale: 8,
    offset: 1,
    resolution: 7,
    depth: 2,
    upscale: 3,
    tileSize: 100,
    repeated: true,
  });

  constructor(roadWidth: number) {
    this.roadWidth = roadWidth;
    this.halfWidth = roadWidth / 2;
    this.vergeMargin = 20 - roadWidth;
  }

  /**
   * Recovered `_p(naturalHeight, lookup, x, z)`. Like the original it lowers
   * `lookup.y` by `0.01 + 0.01 * gfa`; the lookup is re-initialised by every
   * `fineLookup`/`coarseLookup` call, so this never accumulates.
   */
  blend(naturalHeight: number, m: FineLookup | CoarseLookup, x: number, z: number): number {
    const n = m.n;
    const next = n.next ?? n;
    const gfa = n.gfa + m.t * (next.gfa - n.gfa);
    let ga = m.s === Math.sign(m.g) ? Math.max(0, Math.abs(m.g) - 1) / 3 : 0;
    const w = this.roadWidth + CORRIDOR_EXTRA_WIDTH + 0.25 + ga;
    m.y -= 0.01 + 0.01 * gfa;
    ga = Math.min(1, Math.max(0, ga)) ** 2;
    const blend = (n.blend ?? 0) + m.t * ((next.blend ?? 0) - (n.blend ?? 0));
    const rm = this.vergeMargin * (0.4 + 0.6 * blend);

    let a = (m.d - w) / 16;
    if (a < 0) a = 0;
    else if (a > 1) a = 1;
    a = (1 - a) ** 2;

    let height = naturalHeight;
    if (a > 0) {
      height += a * this.noiseA.getXZ(x, z);
      if (ga > 0) height += this.noiseB.getXZ(x, z) * a * ga;
    }

    if (m.d >= w + rm) return height;
    if (m.d < this.halfWidth && !n.bridge) return m.y;

    let lt = Math.max(0, Math.min(1, (m.d - w) / rm));
    lt = vergeEase(lt);
    let blended = height;
    if (n.bridge && next.bridge) {
      if (next.next?.bridge) {
        if (n.prev?.bridge) lt = 1;
        else lt = Math.max(m.t, lt);
      } else {
        lt = Math.max(1 - m.t, lt);
      }
      if (m.d < this.roadWidth + CORRIDOR_EXTRA_WIDTH + 1 && blended > m.y) blended = m.y;
    }
    return blended * lt + m.y * (1 - lt);
  }

  /**
   * Recovered `getRoadsideHeight(x, z, node, fine)`. The result is left in
   * `this.fine` / `this.coarse` for callers that need the lookup (the
   * original reads `u0.m` after the call).
   */
  roadsideHeight(
    x: number,
    z: number,
    node: RoadNode,
    fine: boolean,
    naturalHeight: (x: number, z: number) => number,
  ): number {
    const m = fine ? fineLookup(x, z, node, this.fine) : coarseLookup(x, z, node, this.coarse);
    if (m.d < this.roadWidth) return m.y;
    return this.blend(naturalHeight(x, z), m, x, z);
  }
}
