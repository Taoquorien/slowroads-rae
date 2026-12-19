import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Mesh, Vector3 } from "three";
import type { Material } from "three";
import type { RoadNode } from "../RoadNode";
import { WALL_MAX_LENGTH, WallSegment, WallSegmentObject, updateSegmentBounds } from "./WallTypes";
import type { WallContext } from "./WallTypes";

/**
 * W-beam barrier segment — the recovered `Cr` (`s1`)
 * (`SettingsManager.a31845d6.js:12847-13274`).
 *
 * Each fine node contributes a vertical profile of `2 + j0` vertices: a foot
 * on the road side, up to three points on the beam's face, and a top. The
 * beam's cross-section faces away from the road; the material is double sided
 * with a normal map, so the geometry has no thickness.
 *
 * Fine nodes are subsampled on shallow curves: a span draws every fine node,
 * but skips one when the next pair of fine nodes is nearly straight, which
 * keeps `wallNodeCount` (and so the draw range) consistent with the UV run.
 */

/** Recovered `R7`: road height below which a barrier run ends. */
export const BARRIER_MIN_ELEVATION = 3;
/** Recovered `Sr`: fine sections a node span may have at most. */
const FINE_SECTIONS_PER_NODE = 5;
/** Recovered `br`: how far the mesh is sunk below the road. */
const MESH_SINK = 0.15;
/** Recovered `q1`: barrier height. */
const BARRIER_HEIGHT = 0.78;
/** Recovered `Ye`, `M5`, `Rt`: profile heights as fractions of the barrier height. */
const PROFILE_A = 0.55;
const PROFILE_B = 0.68;
const PROFILE_C = 0.88;
/** Recovered `k7`: shadow scale. */
const SHADOW_SCALE = 1.5;
/** Texture metres per node span (`6 / actualSegs`). */
const UV_METRES_PER_SPAN = 6;

/** Recovered module state `j0`: profile detail, `min(3, X.detail)`. */
let detailLevel = 2;
/** Recovered `N1`: fine sections a segment may have. */
let nodeCapacity = 0;
/** Recovered `E7`, `O7`, `S5`: the geometry cache. */
let cachedDetail = 0;
let cachedCapacity = 0;
let cachedGeometry: BufferGeometry | null = null;

export class BarrierSegment extends WallSegmentObject {
  static indexL: number[] | null = null;
  static indexR: number[] | null = null;

  readonly mesh: Mesh<BufferGeometry, Material>;
  private readonly geo: BufferGeometry;
  private readonly posAttribute: BufferAttribute;
  private readonly posArr: Float32Array;
  private readonly normAttribute: BufferAttribute;
  private readonly normArr: Float32Array;
  private readonly uvAttribute: BufferAttribute;
  private readonly uvArr: Float32Array;
  private readonly shadowAttribute: BufferAttribute;
  private readonly shadowArr: Float32Array;
  /** Scratch position of the verge marker. */
  private readonly p = new Vector3();
  private wallNodeCount = 0;
  private pi = 0;
  private ui = 0;
  private si = 0;
  private ni = 0;
  private ox = 0;
  private oz = 0;
  private side = 0;
  private uvDist = 0;

  constructor(ctx: WallContext, seg: WallSegment | null = null) {
    super(ctx);
    detailLevel = Math.min(3, ctx.detail);
    nodeCapacity = WALL_MAX_LENGTH * FINE_SECTIONS_PER_NODE + 1;
    this.geo = BarrierSegment.getGeo();
    this.mesh = new Mesh(this.geo, ctx.materials.barrier);
    this.mesh.matrixAutoUpdate = false;
    this.mesh.geometry.setDrawRange(0, 0);
    this.posAttribute = this.mesh.geometry.attributes.position as BufferAttribute;
    this.posArr = this.posAttribute.array as Float32Array;
    this.normAttribute = this.mesh.geometry.attributes.normal as BufferAttribute;
    this.normArr = this.normAttribute.array as Float32Array;
    this.uvAttribute = this.mesh.geometry.attributes.uv as BufferAttribute;
    this.uvArr = this.uvAttribute.array as Float32Array;
    this.shadowAttribute = this.mesh.geometry.attributes.shadow as BufferAttribute;
    this.shadowArr = this.shadowAttribute.array as Float32Array;
    if (seg) this.drawSegment(seg);
  }

  override drawSegment(seg: WallSegment): boolean {
    this.seg = seg;
    this.drawNode = seg.startNode;
    this.pi = 0;
    this.ui = 0;
    this.ox = seg.startNode.p.x;
    this.oz = seg.startNode.p.z;
    this.side = Math.sign(seg.distance);
    this.ni = 0;
    this.si = 0;
    this.wallNodeCount = 0;
    this.uvDist = 0;
    const [left, right] = BarrierSegment.getIndexPair();
    this.geo.setIndex(this.side < 0 ? left : right);
    return this.drawNextNode();
  }

  override drawNextNode(): boolean {
    let node = this.drawNode!;
    updateSegmentBounds(this.bounds, node.p, this.ox, this.oz, this.ni == 0);
    const nextNode = node.next!;
    let fineSegs = 0;
    let actualSegs = 0;
    do {
      fineSegs++;
      actualSegs++;
      this.wallNodeCount++;
      this.pushProfile(node, this.seg.distance);
      node = node.nextFine!;
      if (node.i != nextNode.i && !(fineSegs == 1 && node.nextFine!.i == nextNode.i)) {
        actualSegs++;
        node = node.nextFine!;
      }
    } while (node.i != nextNode.i);
    this.drawNode = node;

    // One u value per profile vertex. `uvDist` starts at 0 for a segment and
    // advances by `step` per drawn section; on subsampled spans it advances by
    // two steps, except on the last section of an odd run.
    const step = UV_METRES_PER_SPAN / actualSegs;
    const subsampledUVs = actualSegs != fineSegs;
    const evenUVs = actualSegs % 2 == 0;
    for (let i = 0; i < fineSegs; i++) {
      for (let uvCount = 2 + detailLevel; uvCount > 0; ) {
        this.uvArr[this.ui] = this.uvDist;
        this.ui += 2;
        uvCount--;
      }
      this.uvDist += step;
      if (subsampledUVs && (evenUVs || i < fineSegs - 1)) this.uvDist += step;
    }
    this.ni++;
    if (node.i < this.seg.endNode.i) return false;

    this.pushProfile(node, this.seg.distance);
    for (let uvCount = 2 + detailLevel; uvCount > 0; ) {
      this.uvArr[this.ui] = this.uvDist;
      this.ui += 2;
      uvCount--;
    }
    this.wallNodeCount++;
    const drawCount = (this.wallNodeCount - 1) * ((detailLevel + 1) * 2) * 3;
    this.mesh.geometry.setDrawRange(0, drawCount);
    this.computeBoundingSphere();
    this.mesh.geometry.boundingSphere = this.boundingSphere;
    this.mesh.position.set(this.ox, -MESH_SINK, this.oz);
    this.posAttribute.needsUpdate = true;
    this.normAttribute.needsUpdate = true;
    this.uvAttribute.needsUpdate = true;
    this.shadowAttribute.needsUpdate = true;
    this.mesh.visible = true;
    this.mesh.updateMatrix();
    if (!this.seg.contiguousStart) {
      this.p.set(this.posArr[0]! + this.mesh.position.x, this.posArr[1]!, this.posArr[2]! + this.mesh.position.z);
      this.ctx.objects.addObject(
        "VergeMarker",
        this.p,
        Math.PI + Math.PI / 2 - this.seg.startNode.a,
        this.seg.startNode.i,
      );
      // Ramp the free end down to the road.
      for (let ii = 0; ii < detailLevel + 2; ii++) {
          const index = ii * 3 + 1;
          this.posArr[index] = this.posArr[index]! - BARRIER_HEIGHT;
        }
    }
    if (!this.seg.contiguousEnd) {
      for (let ii = 0; ii < detailLevel + 2; ii++) {
          const index = this.pi - (ii * 3 + 2);
          this.posArr[index] = this.posArr[index]! - BARRIER_HEIGHT;
        }
    }
    return true;
  }

  override retire(): void {
    this.mesh.visible = false;
  }

  /** Writes the profile of one fine node: `2 + detailLevel` vertices. */
  private pushProfile(node: RoadNode, distance: number): void {
    const pj = node.p;
    const nj = node.n;
    const nx = nj.x * this.side;
    const nz = nj.z * this.side;
    const x = pj.x + nj.x * distance;
    const x1 = x + nj.x * 0.1 * this.side;
    const z = pj.z + nj.z * distance;
    const z1 = z + nj.z * 0.1 * this.side;
    const shadow = (this.side < 0 ? node.shadowLeft : node.shadowRight) * SHADOW_SCALE;
    this.pushVertex(x1, pj.y, z1, nx, nz, shadow);
    if (detailLevel > 2) this.pushVertex(x1, pj.y + BARRIER_HEIGHT * PROFILE_A, z1, nx, nz, shadow);
    if (detailLevel > 1) this.pushVertex(x, pj.y + BARRIER_HEIGHT * PROFILE_B, z, nx, nz, shadow);
    if (detailLevel > 0) this.pushVertex(x, pj.y + BARRIER_HEIGHT * PROFILE_C, z, nx, nz, shadow);
    this.pushVertex(x1, pj.y + BARRIER_HEIGHT, z1, nx, nz, shadow);
  }

  private pushVertex(x: number, y: number, z: number, nx: number, nz: number, shadow: number): void {
    this.normArr[this.pi] = nx;
    this.posArr[this.pi++] = x - this.ox;
    this.normArr[this.pi] = 0;
    this.posArr[this.pi++] = y;
    this.normArr[this.pi] = nz;
    this.posArr[this.pi++] = z - this.oz;
    this.shadowArr[this.si++] = shadow;
  }

  static getNorms(): number[] {
    const normals: number[] = [];
    for (let e = 0; e < nodeCapacity * (detailLevel + 2); e++) normals.push(0, 0, 1);
    return normals;
  }

  static getUV(): number[] {
    const uv: number[] = [];
    for (let e = 0; e < nodeCapacity; e++) {
      if (detailLevel == 0) uv.push(e, 0, e, 0.98);
      else if (detailLevel == 1) uv.push(e, 0, e, PROFILE_C, e, 0.98);
      else if (detailLevel == 2) uv.push(e, 0, e, PROFILE_A, e, PROFILE_C, e, 0.98);
      else uv.push(e, 0, e, PROFILE_A, e, PROFILE_B, e, PROFILE_C, e, 0.98);
    }
    return uv;
  }

  /** The cached prototype geometry, cloned for each pooled object. */
  static getGeo(): BufferGeometry {
    if (cachedGeometry !== null && cachedDetail == detailLevel && cachedCapacity == nodeCapacity) {
      return cachedGeometry.clone();
    }
    const geometry = new BufferGeometry();
    geometry.setIndex(BarrierSegment.getIndexPair()[0]);
    const position = new BufferAttribute(new Float32Array(nodeCapacity * 3 * (detailLevel + 2)), 3);
    position.setUsage(DynamicDrawUsage);
    geometry.setAttribute("position", position);
    const uv = new BufferAttribute(new Float32Array(BarrierSegment.getUV()), 2);
    uv.setUsage(DynamicDrawUsage);
    geometry.setAttribute("uv", uv);
    const normal = new BufferAttribute(new Float32Array(BarrierSegment.getNorms()), 3);
    normal.setUsage(DynamicDrawUsage);
    geometry.setAttribute("normal", normal);
    const shadow = new BufferAttribute(new Float32Array(nodeCapacity * (detailLevel + 2)), 1);
    shadow.setUsage(DynamicDrawUsage);
    geometry.setAttribute("shadow", shadow);
    cachedGeometry = geometry;
    cachedDetail = detailLevel;
    cachedCapacity = nodeCapacity;
    return geometry;
  }

  /** Left and right index buffers: the two sides wind in opposite directions. */
  static getIndexPair(): [number[], number[]] {
    if (BarrierSegment.indexL == null || BarrierSegment.indexR == null) {
      const left: number[] = [];
      const right: number[] = [];
      if (detailLevel == 0) {
        for (let m = 0; m < nodeCapacity; m++) {
          const n = m * 2;
          const r = n + 1;
          const h = (m + 1) * 2;
          const d = h + 1;
          left.push(n, r, h, r, d, h);
          right.push(n, h, r, r, h, d);
        }
      } else if (detailLevel == 1) {
        for (let N = 0; N < nodeCapacity; N++) {
          const n = N * 3;
          const r = n + 1;
          const h = n + 2;
          const d = (N + 1) * 3;
          const m = d + 1;
          const v = d + 2;
          left.push(n, r, d, r, m, d, r, h, m, h, v, m);
          right.push(n, d, r, r, d, m, r, m, h, h, m, v);
        }
      } else if (detailLevel == 2) {
        for (let U = 0; U < nodeCapacity; U++) {
          const n = U * 4;
          const r = n + 1;
          const h = n + 2;
          const d = n + 3;
          const m = (U + 1) * 4;
          const v = m + 1;
          const N = m + 2;
          const D = m + 3;
          left.push(n, r, m, r, v, m, r, h, v, h, N, v, h, d, N, d, D, N);
          right.push(n, m, r, r, m, v, r, v, h, h, v, N, h, N, d, d, N, D);
        }
      } else {
        for (let d0 = 0; d0 < nodeCapacity; d0++) {
          const n = d0 * 5;
          const r = n + 1;
          const h = n + 2;
          const d = n + 3;
          const m = n + 4;
          const v = (d0 + 1) * 5;
          const N = v + 1;
          const D = v + 2;
          const U = v + 3;
          const e0 = v + 4;
          left.push(n, r, v, r, N, v, r, h, N, h, D, N, h, d, D, d, U, D, d, m, U, m, e0, U);
          right.push(n, v, r, r, v, N, r, N, h, h, N, D, h, D, d, d, D, U, d, U, m, m, U, e0);
        }
      }
      BarrierSegment.indexL = left;
      BarrierSegment.indexR = right;
    }
    return [BarrierSegment.indexL, BarrierSegment.indexR];
  }
}
