import type { RoadNode } from "./RoadNode";

/**
 * Road lookups recovered from the original.
 *
 * Evidence: `DevMidlineGenerator.7013ef99.js`
 * - `Go` (2703-2818) — `fineLookup`: walks the fine chain from a start node and
 *   returns the distance to the centreline, the road height, the side, the
 *   midline node/parameter and the fine node/parameter of the closest segment.
 * - `jp` (2820-2871) — `coarseLookup`: the same on the midline chain only.
 * - `Zp` (2874) — `sideOfNode`.
 * - `fA` (5609) — `distSq`; `pA` (5613) — `closestOnSegment`.
 *
 * The original returns a fresh object per call; the reconstruction writes into
 * a caller-owned result so the terrain generator can run without allocating.
 * The scratch fields the corridor blend adds to the original's result object
 * (`h`, `gfa`, `ga`, `w`, `blend`) live in `RoadCorridor` instead.
 */

export interface FineLookup {
  /** Distance from the point to the centreline. */
  d: number;
  /** Road height at the closest point. */
  y: number;
  /** Turn interpolated along the midline segment. */
  da: number;
  /**
   * Side of the centreline: `side = (closest - point) . n`, so `1` when the
   * point lies on the `-n` (left) side and `-1` on the `+n` (right) side.
   */
  s: number;
  /** Lateral gradient interpolated along the midline segment. */
  g: number;
  /** Parameter along the midline segment (`n` -> `n.next`). */
  t: number;
  /** Midline node the segment starts at. */
  n: RoadNode;
  /** Fine node the fine segment starts at. */
  nf: RoadNode;
  /** Parameter along the fine segment (`nf` -> `nf.nextFine`). */
  t1: number;
}

export interface CoarseLookup {
  d: number;
  y: number;
  da: number;
  s: number;
  g: number;
  t: number;
  /** Midline node the segment starts at. */
  n: RoadNode;
}

export function createFineLookup(): FineLookup {
  return { d: 0, y: 0, da: 0, s: 1, g: 0, t: 0, n: null as unknown as RoadNode, nf: null as unknown as RoadNode, t1: 0 };
}

export function createCoarseLookup(): CoarseLookup {
  return { d: 0, y: 0, da: 0, s: 1, g: 0, t: 0, n: null as unknown as RoadNode };
}

function clamp01(value: number): number {
  return value > 1 ? 1 : value < 0 ? 0 : value;
}

/** Recovered `Go` (`H1` in the scene bundles). */
export function fineLookup(x: number, z: number, start: RoadNode, out: FineLookup): FineLookup {
  let n: RoadNode | null = start;
  let n0: RoadNode = start;
  let fine = false;

  while (n) {
    const cur: RoadNode = n;
    const t = cur.n.x * (z - cur.p.z) - cur.n.z * (x - cur.p.x);
    if (t < 0 && cur.nextFine) {
      if (fine) {
        const nextFine: RoadNode = cur.nextFine;
        const t1 = nextFine.n.x * (z - nextFine.p.z) - nextFine.n.z * (x - nextFine.p.x);
        if (t1 > 0) break;
        n = nextFine;
      } else {
        const next: RoadNode | null = cur.next;
        if (next) {
          const t1 = next.n.x * (z - next.p.z) - next.n.z * (x - next.p.x);
          if (t1 > 0) {
            n0 = cur;
            fine = true;
            continue;
          }
        }
        if (!next) {
          n0 = cur.prev ?? cur;
          break;
        }
        n = next;
      }
    } else if (t > 0 && cur.prevFine) {
      if (fine) {
        n = cur.prevFine;
      } else {
        const prev: RoadNode | null = cur.prev;
        if (prev) {
          const t1 = prev.n.x * (z - prev.p.z) - prev.n.z * (x - prev.p.x);
          if (t1 < 0) {
            n0 = prev;
            fine = true;
            continue;
          }
        }
        if (prev) n = prev;
        else break;
      }
    } else {
      // Recovered `u.n0 = u.n.i ? u.n : u.n.prev`: the original's midline
      // nodes carry `i` (index 0 is falsy) and its intermediate fine nodes
      // carry none, so `n0` is the midline node the fine span starts at.
      n0 = cur.isMid && cur.i ? cur : (cur.prev ?? cur);
      break;
    }
  }

  if (!n0.next) {
    n0 = start.prev?.prev ?? start;
    n = n0;
  }
  const current = n ?? n0;
  const segmentEnd = n0.next ?? n0;

  let x1 = n0.p.x;
  let z1 = n0.p.z;
  let x2 = segmentEnd.p.x;
  let z2 = segmentEnd.p.z;
  let len = (x2 - x1) * (x2 - x1) + (z2 - z1) * (z2 - z1);
  const t0 = clamp01(((x - x1) * (x2 - x1) + (z - z1) * (z2 - z1)) / len);

  x1 = current.p.x;
  z1 = current.p.z;
  let nf: RoadNode | null = current.next;
  if (current.nextFine) {
    nf = current.nextFine;
  } else if (!nf) {
    // Recovered tail fallback (the original throws when the point is within
    // 100 m of the tail, which the generator's fine horizon prevents).
    const ox = x1 - x;
    const oz = z1 - z;
    out.d = Math.sqrt(ox * ox + oz * oz);
    out.y = current.p.y;
    out.da = current.da;
    out.s = 1;
    out.g = current.g;
    out.t = 0;
    out.n = current;
    out.nf = current;
    out.t1 = 0;
    return out;
  }

  x2 = nf.p.x;
  z2 = nf.p.z;
  len = (x2 - x1) * (x2 - x1) + (z2 - z1) * (z2 - z1);
  const t1 = clamp01(((x - x1) * (x2 - x1) + (z - z1) * (z2 - z1)) / len);
  const x3 = x1 + t1 * (x2 - x1);
  const z3 = z1 + t1 * (z2 - z1);
  const ox = x3 - x;
  const oz = z3 - z;
  const side = ox * current.n.x + oz * current.n.z;

  out.d = Math.sqrt(ox * ox + oz * oz);
  out.y = current.p.y + t1 * (nf.p.y - current.p.y);
  out.da = n0.da + t0 * (segmentEnd.da - n0.da);
  out.s = side < 0 ? -1 : 1;
  out.g = n0.g + t0 * (segmentEnd.g - n0.g);
  out.t = t0;
  out.n = n0;
  out.nf = nf;
  out.t1 = t1;
  return out;
}

/** Recovered `jp` (`ut` in the scene bundles). */
export function coarseLookup(x: number, z: number, start: RoadNode, out: CoarseLookup): CoarseLookup {
  let n: RoadNode | null = start;
  while (n) {
    const cur: RoadNode = n;
    const t = cur.n.x * (z - cur.p.z) - cur.n.z * (x - cur.p.x);
    if (t < 0 && cur.next) {
      const following: RoadNode = cur.next;
      const t1 = following.n.x * (z - following.p.z) - following.n.z * (x - following.p.x);
      if (t1 > 0) break;
      n = following;
    } else if (t > 0 && cur.prev) {
      n = cur.prev;
    } else {
      break;
    }
  }
  const node: RoadNode = n ?? start;
  const resolved: RoadNode = node.next ? node : (start.prev?.prev ?? start);
  const next: RoadNode = resolved.next ?? resolved;

  const x1 = resolved.p.x;
  const z1 = resolved.p.z;
  const x2 = next.p.x;
  const z2 = next.p.z;
  const len = (x2 - x1) * (x2 - x1) + (z2 - z1) * (z2 - z1);
  const t = clamp01(((x - x1) * (x2 - x1) + (z - z1) * (z2 - z1)) / len);
  const x3 = x1 + t * (x2 - x1);
  const z3 = z1 + t * (z2 - z1);
  const ox = x3 - x;
  const oz = z3 - z;
  const side = ox * resolved.n.x + oz * resolved.n.z;

  out.d = Math.sqrt(ox * ox + oz * oz);
  out.y = resolved.p.y + t * (next.p.y - resolved.p.y);
  out.da = resolved.da + t * (next.da - resolved.da);
  out.s = side < 0 ? -1 : 1;
  out.g = resolved.g + t * (next.g - resolved.g);
  out.t = t;
  out.n = resolved;
  return out;
}

/**
 * Recovered `Zp` (`T8`): `1` when the point is on the node's `-n` (left) side,
 * `-1` when it is on the `+n` (right) side.
 */
export function sideOfNode(x: number, z: number, node: RoadNode): number {
  return (node.p.x - x) * node.n.x + (node.p.z - z) * node.n.z < 0 ? -1 : 1;
}

/** Recovered `fA` (`v1`): squared XZ distance to a node. */
export function distSq(x: number, z: number, node: RoadNode): number {
  return (x - node.p.x) * (x - node.p.x) + (z - node.p.z) * (z - node.p.z);
}

export interface SegmentPoint {
  /** Parameter along the segment, clamped to `[0, 1]`. */
  t: number;
  /** Squared distance from the point to the clamped closest point. */
  dSq: number;
}

const segmentPoint: SegmentPoint = { t: 0, dSq: 0 };

/** Recovered `pA` (`A1`): closest point on the segment `(ax, az) -> (bx, bz)`. */
export function closestOnSegment(
  x: number,
  z: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): SegmentPoint {
  const l2 = (bx - ax) * (bx - ax) + (bz - az) * (bz - az);
  if (l2 === 0) {
    segmentPoint.t = 0;
    segmentPoint.dSq = (ax - x) * (ax - x) + (az - z) * (az - z);
    return segmentPoint;
  }
  const t = clamp01(((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l2);
  const cx = ax + t * (bx - ax);
  const cz = az + t * (bz - az);
  segmentPoint.t = t;
  segmentPoint.dSq = (cx - x) * (cx - x) + (cz - z) * (cz - z);
  return segmentPoint;
}
