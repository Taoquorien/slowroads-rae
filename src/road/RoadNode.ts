import { Vector3 } from "three";
import type { TerrainChunk } from "../terrain/tiles/TerrainChunk";

/**
 * One node of the recovered road model.
 *
 * The original keeps a single doubly linked chain in which every midline node
 * (10 m spacing) is also the first "fine" node of its span, with the
 * intermediate Catmull-Rom samples chained in between:
 *
 * ```
 * mid(n) --nextFine--> fine --nextFine--> fine --nextFine--> mid(n+1)
 *    |  <--prevFine--          <--prevFine--          <--prevFine--  |
 *    +---------------------- next / prev (midline links) -----------+
 * ```
 *
 * `DevMidlineGenerator.7013ef99.js:22832-22878` (`extendFine`) builds that
 * chain; `Go` (`fineLookup`) and `jp` (`coarseLookup`) walk it, and the
 * terrain, field and wall systems read and write the per-node flags on it.
 * The reconstruction uses the same single representation: `RoadPath.midNodes`
 * and `RoadPath.fineNodes` are two views of the same objects (a midline node
 * appears in both).
 *
 * Field names follow the recovered node fields (`i`, `p`, `n`, `a`, `da`,
 * `g`, `gf`, `gfa`, `h`, `fs`, `dswl`, `dswr`, `lWallDist`, `rWallDist`,
 * `wallSide`, `drawn`, `shadowLeft`, `shadowRight`, `blend`); the view
 * accessors at the bottom keep the reconstruction's earlier consumer-facing
 * names working.
 */
export class RoadNode {
  /** Midline index (`i`); intermediate fine nodes carry their span's start index. */
  i: number;
  /** World position (`p`). */
  p: Vector3;
  /** Right-hand lateral unit vector (`n`): `(-dir.z, dir.x)` of the travel direction. */
  n: { x: number; z: number };
  /** Heading in radians (`a`). */
  a: number;
  /** Turn applied at this node (`da`). */
  da: number;
  /** Target-direction dot product at generation time (`d`). */
  d: number;
  /** Clamped turn ratio (`t`). */
  t: number;
  /** Lateral terrain gradient (`g`). */
  g: number;
  /** Longitudinal terrain gradient (`gf`). */
  gf: number;
  /** Smoothed `|gf|` (`gfa`). */
  gfa: number;
  /** Superelevation the Driftmas generator annotates on the node (`bank`). */
  bank = 0;
  /** Height offset applied by the smoothing window (`h`). */
  h: number;
  /** True on bridge deck nodes (`bridge`). */
  bridge: boolean;
  /** Target overflow carried by the node (`o`). */
  o: number | undefined;
  /** Fine segments in the span that starts at this midline node (`fs`). */
  fs = 0;

  /** Next midline node; for an intermediate fine node, the span's end node. */
  next: RoadNode | null = null;
  /** Previous midline node; for an intermediate fine node, the span's start node. */
  prev: RoadNode | null = null;
  nextFine: RoadNode | null = null;
  prevFine: RoadNode | null = null;

  /** Corridor blend factor written by the wall controller (`blend`). */
  blend: number | undefined;
  /** Tree/field shadow density on each side (`shadowLeft` / `shadowRight`). */
  shadowLeft = 0;
  shadowRight = 0;
  /** Field wall distance from the centreline: left negative, right positive. */
  dswl = 0;
  dswr = 0;
  /** Physical wall distances written by the wall controller. */
  lWallDist = 0;
  rWallDist = 0;
  /** `-1` right wall only, `1` left wall only, `0` both. */
  wallSide = 0;
  /** Set once a field wall has been attached to this node at the road edge. */
  drawn = false;
  /** Corridor chunk that covers this node's cell; assigned by the tile terrain. */
  chunk: TerrainChunk | null = null;
  /**
   * Speed limit the autodriver annotated on this midline node
   * (`$a.annotateSpeedLimit`); unset until the autodriver reaches it.
   */
  maxSpeed: number | undefined = undefined;

  // Road-marking state. `RoadMarkings` writes the two solid-line weights
  // (0 or 1) and the merge-arrow flags; the road segment builder derives the
  // three boolean flags below from the weights and writes them back.
  /** Recovered `paintSolidLeftWeight`. */
  paintSolidLeftWeight = 0;
  /** Recovered `paintSolidRightWeight`. */
  paintSolidRightWeight = 0;
  /** Recovered `paintSolid`: both solid lines are on. */
  paintSolid = false;
  /** Recovered `paintSolidLeft`. */
  paintSolidLeft = false;
  /** Recovered `paintSolidRight`. */
  paintSolidRight = false;
  /** Recovered `paintMergeLeft`. */
  paintMergeLeft = false;
  /** Recovered `paintMergeRight`. */
  paintMergeRight = false;

  /** Absolute fine index, counted from the road's first node; `-1` until the fine span is emitted. */
  index = -1;
  /** Absolute midline index (the span's start node for fine samples). */
  midIndex = -1;
  /** Curvature view (`da / nodeSpacing`), set by the generator. */
  curvature = 0;

  constructor(
    readonly isMid: boolean,
    i: number,
    position: Vector3,
    normal: { x: number; z: number },
  ) {
    this.i = i;
    this.p = position;
    this.n = normal;
    this.a = 0;
    this.da = 0;
    this.d = 0;
    this.t = 0;
    this.g = 0;
    this.gf = 0;
    this.gfa = 0;
    this.h = 0;
    this.bridge = false;
  }

  // ---------------------------------------------------------------------
  // View accessors for the reconstruction's consumers.
  // ---------------------------------------------------------------------

  get position(): Vector3 {
    return this.p;
  }

  get midNodeId(): number {
    return this.i;
  }

  get normalX(): number {
    return this.n.x;
  }

  set normalX(value: number) {
    this.n.x = value;
  }

  get normalZ(): number {
    return this.n.z;
  }

  set normalZ(value: number) {
    this.n.z = value;
  }

  get heading(): number {
    return this.a;
  }

  set heading(value: number) {
    this.a = value;
  }

  get delta(): number {
    return this.da;
  }

  set delta(value: number) {
    this.da = value;
  }

  get gradientLat(): number {
    return this.g;
  }

  set gradientLat(value: number) {
    this.g = value;
  }

  get gradientLon(): number {
    return this.gf;
  }

  set gradientLon(value: number) {
    this.gf = value;
  }

  get wallDrawn(): boolean {
    return this.drawn;
  }

  set wallDrawn(value: boolean) {
    this.drawn = value;
  }
}
