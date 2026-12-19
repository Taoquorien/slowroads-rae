import type { RoadNode } from "./RoadNode";
import type { RoadPath } from "./RoadPath";
import type { LoadQueue } from "../terrain/tiles/LoadQueue";

/**
 * Per-tile index of the road's midline segments — the recovered `zn`
 * (`SettingsManager.a31845d6.js:6782-7086`, exported instance `U1`).
 *
 * Every midline node registers the tiles at `(+/- margin, +/- margin)` around
 * it, so a tile holds the segments of the route that pass within `margin`
 * (`M6` = `midlineIndexMargin`) of it. A segment grows while consecutive
 * nodes land in the same tile and is closed once it spans `MAX_SEGMENT_NODES`
 * (`mn` = 20) or a node is skipped. The terrain, field and wall systems use
 * the index to find, for any world position, the closest midline node without
 * walking the whole chain.
 *
 * Evidence for the recovered constants: `mn = 20`, `m1 = 1000` (6776-6777);
 * `initialise` (6790-6800) sets `Ct = 2 * margin`, halved when it exceeds the
 * tile size, and `p5 = clamp(tileSize * 1.5, 500, 1900)`, the number of nodes
 * the index loads ahead of the head before the scene is ready.
 */

const MAX_SEGMENT_NODES = 20;
const TILE_KEY_OFFSET = 1000;

export interface IndexSegment {
  head: RoadNode;
  tail: RoadNode;
  /** Midpoint node, set once a closed segment is longer than 15 nodes. */
  mid: RoadNode | null;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
}

export interface ClosestNode {
  /** The closest midline node. */
  n: RoadNode;
  /** Squared XZ distance from the query point to that node. */
  d: number;
}

interface SegmentPoint {
  t: number;
  dSq: number;
}

/** Recovered `pA` (`A1`): a fresh result object per call, as in the original. */
function closestOnSegment(
  x: number,
  z: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): SegmentPoint {
  const l2 = (bx - ax) * (bx - ax) + (bz - az) * (bz - az);
  if (l2 === 0) return { t: 0, dSq: (bx - x) * (bx - x) + (bz - z) * (bz - z) };
  let t = ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l2;
  if (t > 1) t = 1;
  else if (t < 0) t = 0;
  const cx = ax + t * (bx - ax);
  const cz = az + t * (bz - az);
  return { t, dSq: (cx - x) * (cx - x) + (cz - z) * (cz - z) };
}

function distSq(x: number, z: number, node: RoadNode): number {
  return (x - node.p.x) * (x - node.p.x) + (z - node.p.z) * (z - node.p.z);
}

export class RoadTileIndex {
  private tileIndex: Record<number, Record<number, IndexSegment[]>> = {};
  private lastSeenIndex: Record<number, Record<number, number>> = {};
  /** The node the scan is currently registering. */
  lookaheadNode!: RoadNode;
  private margin = 120;
  private step = 240;
  private scanLimit = 1000;

  constructor(
    private readonly path: RoadPath,
    /** Terrain/field tile edge length (`B0`). */
    private readonly tileSize: number,
    /** `V` — the load queue the blocking index job is added to. */
    private readonly loadQueue: LoadQueue,
  ) {}

  /** Recovered `initialise(margin)`. */
  initialise(margin = this.margin): void {
    this.tileIndex = {};
    this.lastSeenIndex = {};
    this.lookaheadNode = this.path.head;
    this.margin = margin;
    this.step = margin * 2;
    if (this.step > this.tileSize) this.step *= 0.5;
    this.scanLimit = Math.max(500, Math.min(1900, this.tileSize * 1.5));
    this.loadQueue.addJob(this.load.bind(this), 0, "MidlineIndex", "Road index", true);
  }

  /** Recovered `load()`: scan nodes until the lookahead is `p5` past the head. */
  load(): boolean {
    this.update();
    return this.lookaheadNode.i >= this.path.head.i + this.scanLimit;
  }

  /** Recovered `update()`: register the tiles around the next node. */
  update(): void {
    const head = this.path.head;
    if (this.lookaheadNode.i >= head.i + this.scanLimit) return;
    const node = this.lookaheadNode;
    const margin = this.margin;
    const step = this.step;
    let prevTx = Number.NaN;
    let prevTz = Number.NaN;
    for (let x = -margin; x <= margin; x += step) {
      for (let z = -margin; z <= margin; z += step) {
        const tx = Math.floor((node.p.x + x) / this.tileSize) + TILE_KEY_OFFSET;
        const tz = Math.floor((node.p.z + z) / this.tileSize) + TILE_KEY_OFFSET;
        if (tx === prevTx && tz === prevTz) continue;
        prevTx = tx;
        prevTz = tz;
        const column = (this.tileIndex[tx] ??= {});
        const seenColumn = (this.lastSeenIndex[tx] ??= {});
        const segments = (column[tz] ??= []);
        seenColumn[tz] = node.i;
        const seg = segments[0];
        if (!seg || seg.tail.i < node.i - 2 || seg.tail.i - seg.head.i >= MAX_SEGMENT_NODES) {
          if (seg && seg.tail.i - seg.head.i > 15) {
            seg.mid = seg.head;
            const half = (seg.tail.i + seg.head.i) / 2;
            while (seg.mid.i < half) seg.mid = seg.mid.next!;
          }
          segments.unshift({
            head: node,
            tail: node,
            mid: null,
            bounds: { minX: node.p.x, maxX: node.p.x, minZ: node.p.z, maxZ: node.p.z },
          });
          continue;
        }
        if (seg.tail.i !== node.i) {
          seg.tail = node;
          const bounds = seg.bounds;
          bounds.minX = Math.min(node.p.x, bounds.minX);
          bounds.maxX = Math.max(node.p.x, bounds.maxX);
          bounds.minZ = Math.min(node.p.z, bounds.minZ);
          bounds.maxZ = Math.max(node.p.z, bounds.maxZ);
        }
      }
    }
    const next = this.lookaheadNode.next;
    if (!next) {
      throw new Error(
        `TileMidlineIndex caught up to midline tail at node ${this.lookaheadNode.i}, ${this.path.tail.i}`,
      );
    }
    this.lookaheadNode = next;
  }

  /** Recovered `retireTile`. */
  retireTile(tileX: number, tileZ: number): void {
    const tx = tileX + TILE_KEY_OFFSET;
    const tz = tileZ + TILE_KEY_OFFSET;
    const column = this.tileIndex[tx];
    if (!column || !column[tz]) return;
    delete column[tz];
    delete this.lastSeenIndex[tx]?.[tz];
    if (Object.keys(column).length === 0) {
      delete this.tileIndex[tx];
      delete this.lastSeenIndex[tx];
    }
  }

  /** Recovered `getSegmentsForTile`: newest segment first. */
  getSegmentsForTile(tileX: number, tileZ: number): IndexSegment[] | undefined {
    return this.tileIndex[tileX + TILE_KEY_OFFSET]?.[tileZ + TILE_KEY_OFFSET];
  }

  /** Recovered `getLastSeenIndexForTile`. */
  getLastSeenIndexForTile(tileX: number, tileZ: number): number | undefined {
    return this.lastSeenIndex[tileX + TILE_KEY_OFFSET]?.[tileZ + TILE_KEY_OFFSET];
  }

  /** Recovered `getClosestNode(x, z, radius)`. */
  getClosestNode(x: number, z: number, radius = 50): ClosestNode | null {
    return this.getClosestNodeForTile(Math.floor(x / this.tileSize), Math.floor(z / this.tileSize), x, z, radius);
  }

  /** Recovered `isCloseToRoad(tileX, tileZ, x, z, radius)`. */
  isCloseToRoad(tileX: number, tileZ: number, x: number, z: number, radius = 50): boolean {
    const tile = this.tileIndex[tileX + TILE_KEY_OFFSET]?.[tileZ + TILE_KEY_OFFSET];
    if (!tile) return false;
    const radiusSq = radius * radius;
    for (const seg of tile) {
      if (
        x < seg.bounds.minX - radius ||
        x > seg.bounds.maxX + radius ||
        z < seg.bounds.minZ - radius ||
        z > seg.bounds.maxZ + radius
      ) {
        continue;
      }
      let closest = closestOnSegment(x, z, seg.head.p.x, seg.head.p.z, seg.tail.p.x, seg.tail.p.z);
      if (seg.mid && closest.dSq < radiusSq * 1.5) {
        const pointA = closestOnSegment(x, z, seg.head.p.x, seg.head.p.z, seg.mid.p.x, seg.mid.p.z);
        const pointB = closestOnSegment(x, z, seg.mid.p.x, seg.mid.p.z, seg.tail.p.x, seg.tail.p.z);
        if (pointA.dSq < pointB.dSq) {
          if (pointA.dSq < closest.dSq) closest = pointA;
        } else if (pointB.dSq < closest.dSq) {
          closest = pointB;
        }
      }
      if (closest.dSq < radiusSq) return true;
    }
    return false;
  }

  /**
   * Recovered `getClosestNodeForTile(tileX, tileZ, x, z, radius)`: the closest
   * midline node within `radius`, or `null`. `d` is the squared distance.
   */
  getClosestNodeForTile(tileX: number, tileZ: number, x: number, z: number, radius = 50): ClosestNode | null {
    const tile = this.tileIndex[tileX + TILE_KEY_OFFSET]?.[tileZ + TILE_KEY_OFFSET];
    if (!tile) return null;
    let closestDist = radius;
    let closestDistSq = radius * radius;
    let closestNode: RoadNode | null = null;
    for (const seg of tile) {
      if (
        x < seg.bounds.minX - closestDist ||
        x > seg.bounds.maxX + closestDist ||
        z < seg.bounds.minZ - closestDist ||
        z > seg.bounds.maxZ + closestDist
      ) {
        continue;
      }
      let closest = closestOnSegment(x, z, seg.head.p.x, seg.head.p.z, seg.tail.p.x, seg.tail.p.z);
      let useMidA = false;
      let useMidB = false;
      if (seg.mid && closest.dSq < closestDistSq * 2) {
        const pointA = closestOnSegment(x, z, seg.head.p.x, seg.head.p.z, seg.mid.p.x, seg.mid.p.z);
        const pointB = closestOnSegment(x, z, seg.mid.p.x, seg.mid.p.z, seg.tail.p.x, seg.tail.p.z);
        if (pointA.dSq < pointB.dSq) {
          if (pointA.dSq < closest.dSq) {
            closest = pointA;
            useMidA = true;
          }
        } else if (pointB.dSq < closest.dSq) {
          closest = pointB;
          useMidB = true;
        }
      }
      if (closest.dSq < closestDistSq * 1.25) {
        closestDistSq = closest.dSq;
        closestDist = Math.sqrt(closestDistSq);
        if (closest.t < 0.5) closestNode = useMidB ? seg.mid : seg.head;
        else closestNode = useMidA ? seg.mid : seg.tail;
      }
    }
    if (!closestNode) return null;
    let n = closestNode;
    let d = distSq(x, z, n);
    let dn = distSq(x, z, n.next!);
    while (dn < d) {
      n = n.next!;
      d = dn;
      dn = distSq(x, z, n.next!);
    }
    if (n.i === closestNode.i && n.prev) {
      let prev = n.prev;
      d = distSq(x, z, n);
      let dp = distSq(x, z, prev);
      while (dp < d && prev.prev) {
        n = prev;
        d = dp;
        prev = prev.prev;
        dp = distSq(x, z, prev);
      }
    }
    return d > radius * radius ? null : { n, d };
  }
}
