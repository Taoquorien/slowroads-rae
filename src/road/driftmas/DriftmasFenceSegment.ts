import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Mesh, Vector3 } from "three";
import type { Material } from "three";
import type { RoadNode } from "../RoadNode";
import { updateSegmentBounds } from "../walls/WallTypes";
import type { WallSegment } from "../walls/WallTypes";
import { DriftmasWallSegmentObject } from "./DriftmasWallContext";
import type { DriftmasWallContext } from "./DriftmasWallContext";

/**
 * Driftmas barrier and fence segment — the recovered `xe`
 * (`SettingsManager.a31845d6.js:32439-32899`).
 *
 * The Driftmas scene draws both its "Barrier" and its "Fence" wall types with
 * this one class and one material (`me`): a post-and-rail fence. Unlike the
 * other walls it works per midline node and places two sections per node, one
 * at the node and one at the middle of the span. Each section is six vertices
 * (two rails, front and back) indexed from a template, and most sections also
 * get a square post. The index buffer is rebuilt for every segment, because
 * the rail and post indices are concatenated at the end.
 *
 * The fence faces the road, so its normals are the node normal turned by the
 * side. The original shares one module-level scratch object (`g`, line 32438)
 * between the node loop and the two vertex writers; it is kept as such here.
 *
 * The rails fill the front of the vertex buffer and the posts follow them,
 * starting at `(2 * length + 1) * 6` vertices. The buffer has room for
 * `(2 * maxWallLength + 1) * 4` post vertices, which a segment of more than
 * 20 nodes (at the default 30) exceeds: the writes past the end of the typed
 * arrays are dropped, exactly as in the original.
 */

/** Recovered `z3`: fence sections per node. */
const SECTIONS_PER_NODE = 2;
/** Recovered `Qo`: how far the mesh is sunk below the road. */
const MESH_SINK = 0.3;
/** Recovered `R2`: fence height. */
const FENCE_HEIGHT = 1.15;
/** Recovered `Y5`, `x4`, `Gt`, `$5`, `A8`: texture `v` of each rail vertex. */
const RAIL_UV_LOW = 0.54;
const RAIL_UV_MID = 0.565;
const RAIL_UV_HIGH = 0.82;
const RAIL_UV_TOP = 0.956;
const RAIL_UV_BACK = 1;
/** Recovered rail thickness: `0.08` along the span, `0.1` at the closing section. */
const RAIL_THICKNESS = 0.08;
const END_RAIL_THICKNESS = 0.1;
/** Recovered post footprint: `0.02` to `0.11` across the fence, `±0.06` along it. */
const POST_INSET = 0.02;
const POST_DEPTH = 0.11;
const POST_HALF_WIDTH = 0.06;
/** Recovered: the post top stands this far above the rails. */
const POST_TOP_EXTRA = 0.03;
/** Recovered rail jitter: `Math.random() * 0.06 - 0.03`. */
const RAIL_JITTER = 0.06;
/** Triangles per fence section, and the indices they take. */
const TRIANGLES_PER_SECTION = 10;
const INDICES_PER_SECTION = TRIANGLES_PER_SECTION * 3;
/** A post has nine vertices and ten triangles. */
const POST_VERTICES = 9;
const POST_INDICES = 30;

/** Recovered module state `G2`, `w9`, `A9`, `p4`. */
let sectionCount = 0;
let railFloats = 0;
let postFloats = 0;
let floatCount = 0;
/** Recovered `Q5`, `v8`: the geometry cache. */
let cachedFloatCount = 0;
let cachedGeometry: BufferGeometry | null = null;

interface Point {
  x: number;
  y: number;
  z: number;
}

/** Recovered `g`: the scratch the node loop and the vertex writers share. */
interface FenceScratch {
  tVec: Vector3;
  thisP: Point;
  nextP: Point;
  midP: Point;
  midN: { x: number; z: number };
  fn: RoadNode;
  fs: number;
  fni: number;
  j: number;
  pj: Point;
  nj: { x: number; z: number };
  njs: { x: number; z: number };
  x: number;
  x1: number;
  z: number;
  z1: number;
  shadow: number;
  rand: number;
  rand2: number;
  fi: number;
  i: number;
  ii: number;
  nup: number;
}
const g = { tVec: new Vector3() } as FenceScratch;

export class DriftmasFenceSegment extends DriftmasWallSegmentObject {
  readonly mesh: Mesh<BufferGeometry, Material>;
  private readonly posAttribute: BufferAttribute;
  private readonly posArr: Float32Array;
  private readonly normAttribute: BufferAttribute;
  private readonly normArr: Float32Array;
  private readonly uvAttribute: BufferAttribute;
  private readonly uvArr: Float32Array;
  private readonly shadowAttribute: BufferAttribute;
  private readonly shadowArr: Float32Array;
  private readonly postIndex: number[] = [];
  private readonly fenceIndex: number[] = [];
  private drawIndex: number[] = [];
  private readonly fenceIndexTemplate: number[];
  /** Scratch position of the verge marker. */
  private readonly p = new Vector3();
  private pi = 0;
  private ui = 0;
  private shi = 0;
  private ni = 0;
  private si = 0;
  private ox = 0;
  private oz = 0;
  private side = 0;
  private postI = 0;
  private postUVI = 0;
  private postSHI = 0;
  private postIndexCount = 0;
  private postDrawCount = 0;
  private fenceDrawCount = 0;
  private fenceTriangleCount = 0;

  constructor(ctx: DriftmasWallContext, seg: WallSegment | null = null) {
    super(ctx);
    sectionCount = ctx.config.maxWallLength * SECTIONS_PER_NODE + 1;
    railFloats = sectionCount * 6 * 3;
    postFloats = sectionCount * 4 * 3;
    floatCount = railFloats + postFloats;
    this.mesh = new Mesh(DriftmasFenceSegment.getGeo(), ctx.materials.fence);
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
    this.fenceIndexTemplate = DriftmasFenceSegment.getFenceIndex();
    if (seg) this.drawSegment(seg);
  }

  override drawSegment(seg: WallSegment): boolean {
    this.seg = seg;
    this.drawNode = seg.startNode;
    this.pi = 0;
    this.ui = 0;
    this.ni = 0;
    this.shi = 0;
    // Rails fill the front of the buffer; posts follow them.
    this.postI = (seg.length * 2 + 1) * 6 * 3;
    this.postUVI = (seg.length * 2 + 1) * 6 * 2;
    this.postSHI = (seg.length * 2 + 1) * 6;
    this.postIndex.length = 0;
    this.ox = seg.startNode.p.x;
    this.oz = seg.startNode.p.z;
    this.side = Math.sign(seg.distance);
    this.si = 0;
    this.fenceDrawCount = TRIANGLES_PER_SECTION * 3 * SECTIONS_PER_NODE * seg.length;
    this.fenceIndex.length = 0;
    this.fenceTriangleCount = 0;
    this.postIndexCount = (seg.length * SECTIONS_PER_NODE + 1) * 6;
    this.postDrawCount = 0;
    return this.drawNextNode();
  }

  private updateBounds(): void {
    updateSegmentBounds(this.bounds, this.drawNode!.p, this.ox, this.oz, this.ni == 0);
  }

  /** One rail vertex: `height` and `v` select the rail, `jitter` shifts it vertically. */
  private drawFenceVert(x: number, height: number, z: number, v: number, jitter = 0): void {
    this.normArr[this.pi] = g.njs.x;
    this.posArr[this.pi++] = x;
    this.normArr[this.pi] = 0;
    this.posArr[this.pi++] = g.pj.y + FENCE_HEIGHT * height + jitter;
    this.normArr[this.pi] = g.njs.z;
    this.posArr[this.pi++] = z;
    this.shadowArr[this.shi++] = g.shadow;
    this.uvArr[this.ui++] = this.si;
    this.uvArr[this.ui++] = v * 0.4;
  }

  /** Copies the next section's triangles from the template. */
  private buildNextFenceIndex(): void {
    g.fi = this.fenceTriangleCount * 3;
    for (g.i = 0; g.i < INDICES_PER_SECTION; g.i++) this.fenceIndex.push(this.fenceIndexTemplate[g.fi + g.i]!);
    this.fenceTriangleCount += TRIANGLES_PER_SECTION;
  }

  /** A square post at the fence line, with a flat cap. */
  private drawFencePost(): void {
    const side = this.side;
    const nj = g.nj;
    const xA = g.x - nj.x * POST_INSET * side + -nj.z * POST_HALF_WIDTH;
    const zA = g.z - nj.z * POST_INSET * side + nj.x * POST_HALF_WIDTH;
    const xB = g.x + nj.x * POST_DEPTH * side + -nj.z * POST_HALF_WIDTH;
    const zB = g.z + nj.z * POST_DEPTH * side + nj.x * POST_HALF_WIDTH;
    const xC = g.x + nj.x * POST_DEPTH * side - -nj.z * POST_HALF_WIDTH;
    const zC = g.z + nj.z * POST_DEPTH * side - nj.x * POST_HALF_WIDTH;
    const xD = g.x - nj.x * POST_INSET * side - -nj.z * POST_HALF_WIDTH;
    const zD = g.z - nj.z * POST_INSET * side - nj.x * POST_HALF_WIDTH;
    g.njs.x = 0;
    g.njs.z = 0;
    g.nup = 1;
    const push = (px: number, py: number, pz: number): void => {
      this.normArr[this.postI] = g.njs.x;
      this.posArr[this.postI++] = px;
      this.normArr[this.postI] = g.nup;
      this.posArr[this.postI++] = py;
      this.normArr[this.postI] = g.njs.z;
      this.posArr[this.postI++] = pz;
      this.shadowArr[this.postSHI++] = g.shadow;
    };
    const top = g.pj.y + FENCE_HEIGHT + POST_TOP_EXTRA;
    push(xA, g.pj.y, zA);
    push(xA, top, zA);
    push(xB, g.pj.y, zB);
    push(xB, top, zB);
    push(xC, g.pj.y, zC);
    push(xC, top, zC);
    push(xD, g.pj.y, zD);
    push(xD, top, zD);
    push(xD, top, zD);
    this.uvArr[this.postUVI++] = 0.25;
    this.uvArr[this.postUVI++] = 1;
    this.uvArr[this.postUVI++] = 0.25;
    this.uvArr[this.postUVI++] = 0.5;
    this.uvArr[this.postUVI++] = 0.5;
    this.uvArr[this.postUVI++] = 1;
    this.uvArr[this.postUVI++] = 0.5;
    this.uvArr[this.postUVI++] = 0.5;
    this.uvArr[this.postUVI++] = 0.75;
    this.uvArr[this.postUVI++] = 1;
    this.uvArr[this.postUVI++] = 0.75;
    this.uvArr[this.postUVI++] = 0.5;
    this.uvArr[this.postUVI++] = 0;
    this.uvArr[this.postUVI++] = 1;
    this.uvArr[this.postUVI++] = 0;
    this.uvArr[this.postUVI++] = 0.5;
    this.uvArr[this.postUVI++] = 0.5;
    this.uvArr[this.postUVI++] = 0.42;
    const c = this.postIndexCount;
    this.postIndex.push(
      c, c + 3, c + 1,
      c, c + 2, c + 3,
      c + 2, c + 5, c + 3,
      c + 2, c + 4, c + 5,
      c + 4, c + 7, c + 5,
      c + 4, c + 6, c + 7,
      c + 6, c + 1, c + 7,
      c + 6, c, c + 1,
      c + 1, c + 3, c + 8,
      c + 3, c + 5, c + 8,
    );
    this.postIndexCount += POST_VERTICES;
    this.postDrawCount += POST_INDICES;
  }

  override drawNextNode(): boolean {
    this.updateBounds();
    const node = this.drawNode!;
    g.thisP = node.p;
    g.nextP = node.next!.p;
    if (node.fs < 2) {
      g.midP = {
        x: (g.thisP.x + g.nextP.x) / 2,
        y: (g.thisP.y + g.nextP.y) / 2,
        z: (g.thisP.z + g.nextP.z) / 2,
      };
      g.tVec.set(-(g.nextP.z - g.thisP.z), 0, g.nextP.x - g.thisP.x).normalize();
      g.midN = g.tVec;
    } else if (node.fs == 2) {
      g.midP = node.nextFine!.p;
      g.midN = node.nextFine!.n;
    } else {
      g.fn = node;
      g.fs = node.fs / 2;
      for (g.fni = 0; g.fni < g.fs; g.fni++) g.fn = g.fn.nextFine!;
      // The original's diagnostics for a broken fine chain.
      if (!g.fn.nextFine) console.log("Fine fucked up", node.i, g.fn);
      if (!g.fn || !g.fn.prevFine) {
        console.log("T.fn fucked up");
        console.log(g.fn);
      }
      if (node.fs % 2 == 0) {
        g.midP = g.fn.p;
      } else {
        g.midP = g.fn.p;
        g.midP = {
          x: (g.fn.p.x + g.fn.prevFine!.p.x) / 2,
          y: (g.fn.p.y + g.fn.prevFine!.p.y) / 2,
          z: (g.fn.p.z + g.fn.prevFine!.p.z) / 2,
        };
      }
      g.midN = g.fn.n;
    }

    for (g.j = 0; g.j < 2; g.j++) {
      if (g.j == 0) {
        g.pj = node.p;
        g.nj = node.n;
      } else {
        g.pj = g.midP;
        g.nj = g.midN;
      }
      // The fence faces the road.
      g.njs = { x: g.nj.x * -this.side, z: g.nj.z * -this.side };
      g.x = g.pj.x + g.nj.x * this.seg.distance - this.ox;
      g.x1 = g.x + g.nj.x * RAIL_THICKNESS * this.side;
      g.z = g.pj.z + g.nj.z * this.seg.distance - this.oz;
      g.z1 = g.z + g.nj.z * RAIL_THICKNESS * this.side;
      g.shadow = this.side < 0 ? node.shadowLeft : node.shadowRight;
      g.rand = Math.random() * RAIL_JITTER - RAIL_JITTER / 2;
      g.rand2 = Math.random() * RAIL_JITTER - RAIL_JITTER / 2;
      this.drawFenceVert(g.x, 0, g.z, 0, g.rand);
      this.drawFenceVert(g.x, RAIL_UV_MID, g.z, RAIL_UV_LOW, g.rand);
      this.drawFenceVert(g.x1, RAIL_UV_MID, g.z1, RAIL_UV_MID, g.rand);
      this.drawFenceVert(g.x, RAIL_UV_HIGH, g.z, RAIL_UV_HIGH, g.rand2);
      this.drawFenceVert(g.x, 1, g.z, RAIL_UV_TOP, g.rand2);
      this.drawFenceVert(g.x1, 1, g.z1, RAIL_UV_BACK, g.rand2);
      // The first section of a segment has no preceding section to join.
      if (this.ni > 0 || g.j == 0) this.buildNextFenceIndex();
      // A free start has no post on its first section.
      if (this.ni > 0 || this.seg.contiguousStart || g.j) this.drawFencePost();
      this.si++;
    }
    this.ni++;
    const end = node.next!;
    this.drawNode = end;
    if (end.i < this.seg.endNode.i) return false;

    this.updateBounds();
    g.pj = end.p;
    g.nj = end.n;
    g.njs = { x: g.nj.x * -this.side, z: g.nj.z * -this.side };
    g.x = g.pj.x + g.nj.x * this.seg.distance - this.ox;
    g.z = g.pj.z + g.nj.z * this.seg.distance - this.oz;
    g.x1 = g.x + g.nj.x * END_RAIL_THICKNESS * this.side;
    g.z1 = g.z + g.nj.z * END_RAIL_THICKNESS * this.side;
    g.shadow = this.side < 0 ? end.shadowLeft : end.shadowRight;
    this.drawFenceVert(g.x, 0, g.z, 0);
    this.drawFenceVert(g.x, RAIL_UV_MID, g.z, RAIL_UV_LOW);
    this.drawFenceVert(g.x1, RAIL_UV_MID, g.z1, RAIL_UV_MID);
    this.drawFenceVert(g.x, RAIL_UV_HIGH, g.z, RAIL_UV_HIGH);
    this.drawFenceVert(g.x, 1, g.z, RAIL_UV_TOP);
    this.drawFenceVert(g.x1, 1, g.z1, RAIL_UV_BACK);
    this.buildNextFenceIndex();
    this.si++;

    this.mesh.geometry.setDrawRange(0, this.fenceDrawCount + this.postDrawCount);
    this.computeBoundingSphere();
    this.mesh.geometry.boundingSphere = this.boundingSphere;
    this.drawIndex = this.fenceIndex.concat(this.postIndex);
    this.mesh.geometry.setIndex(this.drawIndex);
    this.mesh.position.set(this.ox, -MESH_SINK, this.oz);
    this.posAttribute.needsUpdate = true;
    this.normAttribute.needsUpdate = true;
    this.uvAttribute.needsUpdate = true;
    this.shadowAttribute.needsUpdate = true;
    this.mesh.visible = true;
    this.mesh.updateMatrix();
    if (!this.seg.contiguousStart) {
      this.p.set(this.posArr[0]! + this.mesh.position.x, this.posArr[1]!, this.posArr[2]! + this.mesh.position.z);
      this.driftmas.objects.addObject(
        "VergeMarker",
        this.p,
        Math.PI - (this.side * Math.PI) / 2 - this.seg.startNode.a,
        this.seg.startNode.i,
      );
      // Ramp the free end down to the road.
      for (let ii = 0; ii < 6; ii++) {
        const index = ii * 3 + 1;
        this.posArr[index] = this.posArr[index]! - FENCE_HEIGHT;
      }
    }
    if (!this.seg.contiguousEnd) {
      for (let ii = 0; ii < 6; ii++) {
        const index = this.pi - (ii * 3 + 2);
        this.posArr[index] = this.posArr[index]! - FENCE_HEIGHT;
      }
    }
    return true;
  }

  override retire(): void {
    this.mesh.visible = false;
  }

  static getGeo(): BufferGeometry {
    if (cachedGeometry !== null && cachedFloatCount == floatCount) return cachedGeometry.clone();
    const geometry = new BufferGeometry();
    const position = new BufferAttribute(new Float32Array(floatCount * 3), 3);
    position.setUsage(DynamicDrawUsage);
    geometry.setAttribute("position", position);
    const uv = new BufferAttribute(new Float32Array(floatCount * 2), 2);
    uv.setUsage(DynamicDrawUsage);
    geometry.setAttribute("uv", uv);
    const normal = new BufferAttribute(new Float32Array(floatCount * 3), 3);
    normal.setUsage(DynamicDrawUsage);
    geometry.setAttribute("normal", normal);
    const shadow = new BufferAttribute(new Float32Array(floatCount), 1);
    shadow.setUsage(DynamicDrawUsage);
    geometry.setAttribute("shadow", shadow);
    cachedGeometry = geometry;
    cachedFloatCount = floatCount;
    return geometry;
  }

  /** The triangle template of one fence section, repeated for every section. */
  static getFenceIndex(): number[] {
    const index: number[] = [];
    for (let n0 = 0; n0 < sectionCount; n0++) {
      const e = n0 * 6;
      const n = e + 1;
      const r = e + 2;
      const h = e + 3;
      const d = e + 4;
      const m = e + 5;
      const v = (n0 + 1) * 6;
      const N = v + 1;
      const D = v + 2;
      const U = v + 3;
      const e0 = v + 4;
      const d0 = v + 5;
      index.push(e, n, v, n, N, v, n, r, N, r, D, N, r, h, D, h, U, D, h, d, U, d, e0, U, d, m, e0, m, d0, e0);
    }
    return index;
  }
}
