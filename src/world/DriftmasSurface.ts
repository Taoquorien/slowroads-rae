import { DRIFTMAS_ROAD_SIDING, createDriftmasLookup } from "../config/DriftmasConfig";
import type { DriftmasConfig } from "../config/DriftmasConfig";
import { coarseLookup, fineLookup } from "../road/RoadLookups";
import type { FineLookup } from "../road/RoadLookups";
import type { RoadNode } from "../road/RoadNode";
import type { RoadPath } from "../road/RoadPath";
import { createGroundState } from "../terrain/TerrainSurface";
import type { GroundState, GroundSurface, SurfaceSample } from "../terrain/TerrainSurface";
import type { DriftmasTileTerrain } from "../terrain/tiles/DriftmasTileTerrain";

/**
 * The ground the vehicle drives on in the Driftmas scene — the recovered
 * `getRoadsideHeight` and `getGroundState` of the scene class `Ed`
 * (`SettingsManager.a31845d6.js:34281-34357`), which the original binds to the
 * shared ground interface `x0`.
 *
 * The differences from the Hills ground (`TerrainSurface`):
 * - the height comes from `getRoadBlendedHeight`, which adds the snow lying on
 *   the road and its verges to the corridor blend;
 * - the chunk's snow depth lowers the ground away from the road: ploughed
 *   snow leaves a factor of 0.95 on the road itself, and the depth that is
 *   cleared is spread over the verge;
 * - there is no corridor pass: the chunk height is already blended;
 * - below the water line the surface is ice (friction 0.5) when the water is
 *   frozen, and when it is not frozen heights below sea level clamp to 0.
 */

/** Ground state plus the fields the Driftmas ground writes and reads. */
export interface DriftmasGroundState extends GroundState {
  /** Recovered `rs`: the side of the road the sample is on (the lookup's `s`). */
  rs: number;
  /** Recovered `sf`: how much of the chunk's snow depth applies at this distance from the road. */
  sf: number;
  /** Recovered `sd`: the snow depth the chunk lookup wrote. */
  sd?: number;
  /** Recovered `insideWall`: which side of a wall face the caller is on, when it knows. */
  insideWall?: boolean;
}

export function createDriftmasGroundState(): DriftmasGroundState {
  return { ...createGroundState(), rs: 1, sf: 1 };
}

export class DriftmasSurface implements GroundSurface {
  private readonly lookup = createDriftmasLookup();
  private terrain: DriftmasTileTerrain | null = null;

  constructor(
    private readonly config: DriftmasConfig,
    private readonly road: RoadPath,
  ) {}

  attachTerrain(terrain: DriftmasTileTerrain): void {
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
   * Recovered `getRoadsideHeight(x, z, node, fine, snowFactor, skipWidth)`:
   * the road height and the snow inside the corridor, otherwise the terrain
   * height. `snowFactor` scales the snow (a vehicle high above the ground
   * gets less of it).
   */
  roadsideHeight(x: number, z: number, node: RoadNode, fine = true, snowFactor = 1, skipWidth = false): number {
    // Recovered: both lookups write into the same scratch object (`o0.m`).
    const m = this.lookup;
    if (fine) fineLookup(x, z, node, m);
    else coarseLookup(x, z, node, m);
    const h = this.naturalHeight(x, z);
    if (!this.config.animateWater && h < 0) return 0;
    return this.config.getRoadBlendedHeight(h, m, x, z, Math.min(1, snowFactor), skipWidth);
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
   * Recovered `getGroundState(x, z, node, r, corridor, skipWalls, snowScale)`.
   *
   * `corridor` is accepted and ignored: the original's Driftmas ground does
   * not use it either. `skipWalls` is the original's sixth argument, which
   * the vehicle passes when it only wants the surface; `snowScale` scales how
   * much of the cleared snow is taken off the height.
   */
  getGroundState(
    x: number,
    z: number,
    node: RoadNode,
    out: DriftmasGroundState,
    _corridor = false,
    skipWalls = false,
    snowScale = 1,
  ): DriftmasGroundState {
    const config = this.config;
    const roadWidth = config.roadWidth;
    out.f = config.grassFriction;
    out.r = false;
    out.w = false;
    out.h = 0;
    out.b = config.grassBounce;
    // Recovered: the original writes `n.y` twice, the second time 0. The
    // terrain lookup below overwrites the normal in every case.
    out.n.x = 0;
    out.n.y = 0;
    const m = fineLookup(x, z, node, this.lookup);
    out.rs = m.s;
    if (!skipWalls) {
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
    out.s = config.offroadSurface;
    this.terrain?.getGroundState(x, z, node, out);
    out.sf = 1;
    // How much of the snow survives at this distance from the centre line:
    // 0.95 on the road, back to 1 two metres beyond the ploughed strip.
    const ploughed = roadWidth * 0.45;
    if (m.d < ploughed) out.sf = 0.95;
    else if (m.d > ploughed + 2) out.sf = m.d > ploughed + 4 ? 1 : 1 - 0.5 * ((ploughed + 4 - m.d) / 2);
    else out.sf = 0.95 - (0.45 * (m.d - ploughed)) / 2;
    if (out.sd) {
      const cleared = (1 - out.sf) * 0.4;
      out.sf = 1 - Math.min(1, cleared / out.sd);
      if (snowScale == 1) out.h -= out.sd * (1 - out.sf);
      else out.h -= out.sd * (1 - Math.max(Math.min(1, out.sf * snowScale), 0));
    }
    if (m.d < roadWidth) out.h = Math.max(m.y, out.h);
    if (m.d < roadWidth && out.h < m.y + 0.01) {
      out.f = config.roadFriction;
      out.b = config.roadBounce;
      out.s = config.roadSurface;
      out.r = true;
    } else if (m.d > roadWidth && out.c && m.d < roadWidth + DRIFTMAS_ROAD_SIDING) {
      out.f = config.gravelFriction;
      out.b = config.gravelBounce;
    }
    if (!config.animateWater && out.h < 0) {
      out.h = 0;
      out.n.x = 0;
      out.n.y = 1;
      out.n.z = 0;
      out.s = config.offroadSurface;
      out.f = config.iceFriction;
      out.b = config.iceBounce;
    }
    return out;
  }
}
