import { createOffWorldLookup } from "../config/OffWorldConfig";
import type { OffWorldConfig, OffWorldLookup } from "../config/OffWorldConfig";
import { coarseLookup, fineLookup } from "../road/RoadLookups";
import type { FineLookup } from "../road/RoadLookups";
import type { RoadNode } from "../road/RoadNode";
import type { RoadPath } from "../road/RoadPath";
import { createGroundState } from "../terrain/TerrainSurface";
import type { GroundState, GroundSurface, SurfaceSample } from "../terrain/TerrainSurface";
import type { OffWorldTileTerrain } from "../terrain/tiles/OffWorldTileTerrain";

/**
 * The ground the vehicle drives on in the Off-World scene — the recovered
 * `getGroundState` and `getRoadsideHeight` of the scene class `Rd`
 * (`SettingsManager.a31845d6.js:19046-19089`), which the original binds to the
 * shared ground interface `x0` (`getRoadsideHeight`, `getXZ` and
 * `getGroundState`).
 *
 * The differences from the Hills ground (`TerrainSurface`):
 * - the height comes from the scene's corridor blend `x9`, which carries the
 *   road surface bump, the profile drop near the road edge, the bank, and the
 *   terrain blend noise beside the road;
 * - the road test is the active road width `u1` (the vehicle and the terrain
 *   both read it), with the style's road and regolith friction/bounce/surface;
 * - the terrain chunk lookup supplies the natural height, the normal and the
 *   chunk-covered flag `c`; the wall beside the point is reported from the
 *   fine lookup's wall distances (`lWallDist`/`rWallDist`) once a chunk covers
 *   it.
 */

/** Ground state plus the field the parent checks for a wall beside the point. */
export interface OffWorldGroundState extends GroundState {
  /** Recovered `insideWall`: which side of a wall face the caller is on, when it knows. */
  insideWall?: boolean;
}

export function createOffWorldGroundState(): OffWorldGroundState {
  return { ...createGroundState() };
}

export class OffWorldSurface implements GroundSurface {
  private readonly lookup: OffWorldLookup = createOffWorldLookup();
  private terrain: OffWorldTileTerrain | null = null;

  constructor(
    private readonly config: OffWorldConfig,
    private readonly road: RoadPath,
  ) {}

  attachTerrain(terrain: OffWorldTileTerrain | null): void {
    this.terrain = terrain;
  }

  /** Recovered `x0.getXZ`: the terrain's, and 0 while the scene is still loading. */
  private naturalHeight(x: number, z: number): number {
    return this.terrain ? this.terrain.getXZ(x, z) : 0;
  }

  heightAt(x: number, z: number): number {
    return this.roadsideHeight(x, z, this.road.vehicleNode, true);
  }

  /**
   * Recovered `getRoadsideHeight(x, z, node, fine = true)`: the fine or coarse
   * road lookup, the terrain height (`x0.getXZ`), and the scene's corridor
   * blend `x9` of the two.
   */
  roadsideHeight(x: number, z: number, node: RoadNode, fine = true): number {
    const m = this.lookup;
    if (fine) fineLookup(x, z, node, m);
    else coarseLookup(x, z, node, m);
    const h = this.naturalHeight(x, z);
    return this.config.getRoadBlendedHeight(h, m, x, z);
  }

  get roadWidth(): number {
    return this.config.roadWidth;
  }

  /** Recovered `H1(x, z, node)`: the fine road lookup on its own. */
  fineLookupAt(x: number, z: number, node: RoadNode = this.road.vehicleNode): FineLookup {
    return fineLookup(x, z, node, this.lookup);
  }

  sample(x: number, z: number): SurfaceSample {
    const height = this.heightAt(x, z);
    return { height, roadWeight: this.lookup.d < this.config.roadWidth ? 1 : 0 };
  }

  /**
   * Recovered `getGroundState(x, z, node, r)`.
   *
   * `_corridor` is accepted and ignored: the original's Off-World ground
   * takes four arguments only (`SettingsManager.a31845d6.js:19046`).
   */
  getGroundState(
    x: number,
    z: number,
    node: RoadNode,
    out: OffWorldGroundState,
    _corridor = false,
  ): OffWorldGroundState {
    const config = this.config;
    out.f = config.regolithFriction;
    out.r = false;
    out.w = false;
    out.h = 0;
    out.b = config.offroadBounce;
    out.s = config.offroadSurface;
    out.n.x = 0;
    out.n.y = 1;
    // Recovered: the original writes `n.y` twice, the second time 0. The
    // terrain lookup below writes the normal for the chunk-covered point.
    out.n.y = 0;
    const m = fineLookup(x, z, node, this.lookup);
    if (m.d < config.roadWidth) {
      out.r = true;
      out.f = config.roadFriction;
      out.s = config.roadSurface;
      out.b = config.roadBounce;
    }
    this.terrain?.getGroundState(x, z, node, out);
    if (out.c) {
      if (m.n.lWallDist && m.s == 1) {
        out.w = true;
        out.wi = Math.floor(m.n.lWallDist * 100);
        out.wd =
          m.d -
          (out.insideWall === true ? m.n.lWallDist - 0.2 : out.insideWall === false ? m.n.lWallDist + 0.2 : m.n.lWallDist);
        out.ws = m.s;
        out.wn = m.n.n;
      }
      if (m.n.rWallDist && m.s == -1) {
        out.w = true;
        out.wi = Math.floor(m.n.rWallDist * 100) * -1;
        out.wd =
          m.d -
          (out.insideWall === true ? m.n.rWallDist - 0.2 : out.insideWall === false ? m.n.rWallDist + 0.2 : m.n.rWallDist);
        out.wn = m.n.n;
        out.ws = m.s;
      }
    }
    return out;
  }
}
