import { Vector3 } from "three";
import type { HeightField } from "./HeightField";
import { coarseLookup, createCoarseLookup, createFineLookup, fineLookup } from "../road/RoadLookups";
import type { FineLookup } from "../road/RoadLookups";
import type { RoadCorridor } from "../road/RoadCorridor";
import type { RoadPath } from "../road/RoadPath";
import type { RoadNode } from "../road/RoadNode";
import type { TileTerrain } from "./tiles/TileTerrain";

export interface SurfaceSample {
  height: number;
  /** 1 inside the road width, 0 beyond it. */
  roadWeight: number;
}

/**
 * Ground constants recovered from `DevMidlineGenerator.7013ef99.js`
 * (21686-21707): `Cn`/`Of` (default friction/bounce), `In`/`Uf`/`Fn` (road),
 * `_n` (off-road surface id), `Aa`/`Tn`/`Bf` (shoulder) and `Nf`/`Hf` (water),
 * plus `x0.seaLevel`.
 *
 * These are the module's initial values. `Cp` (21890-21900) replaces the three
 * friction values with the active style's table before the scene is built
 * (`In = friction.road`, `Cn = friction.grass`, `Tn = friction.gravel`), so
 * the running game never uses the initial 0.5 / 1 / 0.8.
 */
export const GROUND: {
  friction: number;
  bounce: number;
  roadFriction: number;
  roadBounce: number;
  roadSurface: number;
  offroadSurface: number;
  shoulderWidth: number;
  shoulderFriction: number;
  shoulderBounce: number;
  waterFriction: number;
  waterBounce: number;
  seaLevel: number;
} = {
  friction: 0.5,
  bounce: 0.4,
  roadFriction: 1,
  roadBounce: 1,
  roadSurface: 0,
  offroadSurface: 1,
  shoulderWidth: 0.4,
  shoulderFriction: 0.8,
  shoulderBounce: 0.8,
  waterFriction: 0.5,
  waterBounce: 1,
  seaLevel: 0,
};

/** A style's friction table (`{ road, grass, gravel }`). */
export interface GroundFriction {
  road: number;
  grass: number;
  gravel: number;
}

/** Recovered `Cp`'s friction assignments; call once, before the scene is built. */
export function applyGroundFriction(friction: GroundFriction): void {
  GROUND.roadFriction = friction.road;
  GROUND.friction = friction.grass;
  GROUND.shoulderFriction = friction.gravel;
}

/** Ground state written by `getGroundState` (the original's `r`). */
export interface GroundState {
  /** Ground normal (`n`). */
  n: Vector3;
  /** Friction (`f`). */
  f: number;
  /** Surface id (`s`): 0 road, 1 off-road. */
  s: number;
  /** Bounce (`b`). */
  b: number;
  /** Height (`h`). */
  h: number;
  /** On the road (`r`). */
  r: boolean;
  /** A wall is beside the point (`w`). */
  w: boolean;
  /** Wall id (`wi`): `floor(wallDist * 100)`, negated for the right wall. */
  wi: number;
  /**
   * Distance from the wall face (`wd`): negative between the road and the
   * wall, positive beyond the face.
   */
  wd: number;
  /** Wall side (`ws`): 1 left, -1 right. */
  ws: number;
  /** The wall node's lateral vector (`wn`). */
  wn: { x: number; z: number };
  /** A terrain chunk covers the point (`c`). */
  c: boolean;
}

export function createGroundState(): GroundState {
  return {
    n: new Vector3(0, 1, 0),
    f: 1,
    s: 0,
    b: 1,
    h: 0,
    r: false,
    w: false,
    wi: 0,
    wd: 0,
    ws: 0,
    wn: { x: 0, z: 0 },
    c: false,
  };
}

/**
 * What the vehicle, the camera and the application ask of the ground. The
 * Hills scene answers with `TerrainSurface`; the Driftmas scene has its own
 * ground (snow on the road, ice under the water line) in `DriftmasSurface`.
 */
export interface GroundSurface {
  /** The driving height at a point, from the vehicle's node. */
  heightAt(x: number, z: number): number;
  /** The road height inside the road width, otherwise the blended terrain height. */
  roadsideHeight(x: number, z: number, node: RoadNode, fine?: boolean): number;
  /** The half road width the surface tests against. */
  readonly roadWidth: number;
  /** The fine road lookup on its own. */
  fineLookupAt(x: number, z: number, node?: RoadNode): FineLookup;
  /** Friction, bounce, height and the wall beside a point. */
  getGroundState(x: number, z: number, node: RoadNode, out: GroundState, corridor?: boolean): GroundState;
}

/**
 * The ground the vehicle drives on.
 *
 * Recovered `getRoadsideHeight(x, z, node)`
 * (`SettingsManager.a31845d6.js:15922-15929`): the road height inside the road
 * width, otherwise the corridor blend of the terrain height. The tile terrain
 * supplies that height through `x0.getXZ(t, e)`, which is `tileTerrain.getXZ`
 * bound to the terrain (`SettingsManager.a31845d6.js:15778`) and called with
 * the *two* coordinates only. With no node its third parameter falls back to
 * `null` (`SettingsManager.a31845d6.js:7319-7338`), so the height is always
 * `lookupHeightFromTile` — the tile's bilinear natural height, never the
 * chunk's already-blended vertex height. The driving surface is therefore
 * blended once, the same as the rendered chunk vertices. Until the terrain is
 * attached the raw heightmap stands in, exactly as the terrain's own lookup
 * does for tiles that have not been staged.
 */
export class TerrainSurface implements GroundSurface {
  private readonly lookup = createFineLookup();
  private readonly coarse = createCoarseLookup();
  private terrain: TileTerrain | null = null;

  constructor(
    private readonly heightField: HeightField,
    private readonly road: RoadPath,
    private readonly corridor: RoadCorridor,
    /** Recovered `r5`: with the sea waves off, heights below sea level clamp to 0. */
    private readonly clampToSeaLevel: boolean,
  ) {}

  attachTerrain(terrain: TileTerrain): void {
    this.terrain = terrain;
  }

  heightAt(x: number, z: number): number {
    return this.roadsideHeight(x, z, this.road.vehicleNode, true);
  }

  /**
   * Recovered `getRoadsideHeight(x, z, node, fine)`: the road height inside the
   * road width, otherwise the corridor blend of the terrain height. The coarse
   * lookup (`fine = false`) walks the midline chain only; the fields use it.
   */
  roadsideHeight(x: number, z: number, node: RoadNode, fine = true): number {
    const m = fine ? fineLookup(x, z, node, this.lookup) : coarseLookup(x, z, node, this.coarse);
    if (m.d < this.corridor.roadWidth) return m.y;
    // `x0.getXZ(t, e)` passes no node: the tile's natural height, blended once.
    const h = this.terrain ? this.terrain.getXZ(x, z) : this.heightField.getXZ(x, z);
    if (this.clampToSeaLevel && h < 0) return 0;
    return this.corridor.blend(h, m, x, z);
  }

  /** `g0 = it`: the half road width the surface tests against (`m.d < g0`). */
  get roadWidth(): number {
    return this.corridor.roadWidth;
  }

  /**
   * Recovered `H1(x, z, node)`: the fine road lookup on its own. The vehicle
   * shadow update reads `d`, `s`, `t` and the segment's nodes from it.
   */
  fineLookupAt(x: number, z: number, node: RoadNode = this.road.vehicleNode): FineLookup {
    return fineLookup(x, z, node, this.lookup);
  }

  sample(x: number, z: number): SurfaceSample {
    const height = this.heightAt(x, z);
    return { height, roadWeight: this.lookup.d < this.corridor.roadWidth ? 1 : 0 };
  }

  /** Raw height field value, before road carving. */
  naturalHeightAt(x: number, z: number): number {
    return this.heightField.getXZ(x, z);
  }

  /**
   * Recovered `getGroundState(x, z, node, r, h)`
   * (`SettingsManager.a31845d6.js:15930-15985`): surface friction, bounce and
   * height, plus the wall beside the point.
   *
   * `corridor` is the original's fifth argument `h`: the vehicle passes `true`,
   * which replaces the chunk height by the corridor blend of the terrain
   * height. The ground-state object the vehicle passes (`{ n, f, s, b }`) has
   * no `insideWall` field, so the wall distance always takes the plain
   * `d - wallDist` branch.
   */
  getGroundState(x: number, z: number, node: RoadNode, out: GroundState, corridor = false): GroundState {
    out.f = GROUND.friction;
    out.r = false;
    out.w = false;
    out.h = 0;
    out.b = GROUND.bounce;
    out.n.set(0, 1, 0);
    const m = fineLookup(x, z, node, this.lookup);
    if (m.n.lWallDist && m.s == 1) {
      out.w = true;
      out.wi = Math.floor(m.n.lWallDist * 100);
      out.wd = m.d - m.n.lWallDist;
      out.ws = m.s;
      out.wn = m.n.n;
    }
    if (m.n.rWallDist && m.s == -1) {
      out.w = true;
      out.wi = Math.floor(m.n.rWallDist * 100) * -1;
      out.wd = m.d - m.n.rWallDist;
      out.wn = m.n.n;
      out.ws = m.s;
    }
    if (m.d < this.corridor.roadWidth) {
      out.h = m.y;
      out.r = true;
      out.f = GROUND.roadFriction;
      out.b = GROUND.roadBounce;
      out.s = GROUND.roadSurface;
      return out;
    }
    out.s = GROUND.offroadSurface;
    if (this.terrain) {
      // The original hands the caller's own ground state to the tile terrain
      // (`this.tileTerrain.getGroundState(t, e, n, r)`), which writes `h` and
      // `n` and only ever sets `c` to true: once a chunk has covered a wheel's
      // sample the flag stays set, and the shoulder test below keeps using it.
      this.terrain.getGroundState(x, z, node, out);
    }
    if (out.c && m.d < this.corridor.roadWidth + GROUND.shoulderWidth) {
      out.f = GROUND.shoulderFriction;
      out.b = GROUND.shoulderBounce;
    }
    if (corridor) {
      // `x0.getXZ(t, e)` passes no node: the tile's natural height, blended once.
      const h = this.terrain ? this.terrain.getXZ(x, z) : this.heightField.getXZ(x, z);
      out.h = this.corridor.blend(h, m, x, z);
    }
    if (this.clampToSeaLevel && out.h < GROUND.seaLevel) {
      out.h = GROUND.seaLevel;
      out.n.set(0, 1, 0);
      out.s = GROUND.offroadSurface;
      out.f = GROUND.waterFriction;
      out.b = GROUND.waterBounce;
    }
    return out;
  }
}
