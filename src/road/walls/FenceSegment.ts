import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Mesh, Vector3 } from "three";
import type { Material } from "three";
import type { RoadNode } from "../RoadNode";
import { WALL_MAX_LENGTH, WallSegment, WallSegmentObject, updateSegmentBounds } from "./WallTypes";
import type { WallContext } from "./WallTypes";

/**
 * Post-and-rail fence segment — the recovered `Gr` (`u9`)
 * (`SettingsManager.a31845d6.js:14015-14400`).
 *
 * Unlike the other walls the fence works per midline node and places two
 * sections per node: one at the node and one at the middle of the span. Each
 * section is six vertices (two rails, front and back) indexed from a template,
 * and most sections also get a square post. The index buffer is rebuilt for
 * every segment, because the rail and post indices are concatenated at the end.
 */

/** Recovered `c3`: fence sections per node. */
const SECTIONS_PER_NODE = 2;
/** Recovered `Fr`: how far the mesh is sunk below the road. */
const MESH_SINK = 0.15;
/** Recovered `N2`: fence height. */
const FENCE_HEIGHT = 1;
/** Recovered `D5`, `l4`, `Ot`, `L5`, `Z7`: texture `v` of each rail vertex. */
const RAIL_UV_LOW = 0.52;
const RAIL_UV_MID = 0.56;
const RAIL_UV_HIGH = 0.8;
const RAIL_UV_TOP = 0.956;
const RAIL_UV_BACK = 1;
/** The rail's height is also a texture coordinate: the lower rail sits at 0.56. */
const LOWER_RAIL_HEIGHT = RAIL_UV_MID;
/** Recovered rail thickness: `0.08` along the span, `0.1` at the closing section. */
const RAIL_THICKNESS = 0.08;
const END_RAIL_THICKNESS = 0.1;
/** Recovered post footprint: `0.02` to `0.11` across the fence, `±0.06` along it. */
const POST_INSET = 0.02;
const POST_DEPTH = 0.11;
const POST_HALF_WIDTH = 0.06;
/** Recovered: the post top stands this far above the rails. */
const POST_TOP_EXTRA = 0.03;
/** Recovered shadow scale (`* 2`). */
const SHADOW_SCALE = 2;
/** Recovered rail jitter: `Math.random() * 0.06 - 0.03`. */
const RAIL_JITTER = 0.06;
/** Triangles per fence section, and the indices they take. */
const TRIANGLES_PER_SECTION = 10;
const INDICES_PER_SECTION = TRIANGLES_PER_SECTION * 3;
/** A post has nine vertices and ten triangles. */
const POST_VERTICES = 9;
const POST_INDICES = 30;

/** Recovered module state `_2`, `d9`, `l9`, `d4`. */
let sectionCount = 0;
let railFloats = 0;
let postFloats = 0;
let floatCount = 0;
/** Recovered `X7`, `T5`: the geometry cache. */
let cachedFloatCount = 0;
let cachedGeometry: BufferGeometry | null = null;

export class FenceSegment extends WallSegmentObject {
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
  private readonly tangent = new Vector3();
  private pi = 0;
  private ui = 0;
  private shi = 0;
  private ni = 0;
  private si = 0;
  private ox = 0;
  private oz = 0;
  private side = 0;
  private uvDist = 0;
  private postI = 0;
  private postUVI = 0;
  private postSHI = 0;
  private postIndexCount = 0;
  private postDrawCount = 0;
  private fenceDrawCount = 0;
  private fenceVertCount = 0;
  private fenceTriangleCount = 0;

  constructor(ctx: WallContext, seg: WallSegment | null = null) {
    super(ctx);
    sectionCount = WALL_MAX_LENGTH * SECTIONS_PER_NODE + 1;
    railFloats = sectionCount * 6 * 3;
    postFloats = sectionCount * 4 * 3;
    floatCount = railFloats + postFloats;
    this.mesh = new Mesh(FenceSegment.getGeo(), ctx.materials.fence);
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
    this.fenceIndexTemplate = FenceSegment.getFenceIndex();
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
    this.uvDist = 0;
    this.side = Math.sign(seg.distance);
    this.si = 0;
    this.fenceDrawCount = TRIANGLES_PER_SECTION * 3 * SECTIONS_PER_NODE * seg.length;
    this.fenceVertCount = 0;
    this.fenceIndex.length = 0;
    this.fenceTriangleCount = 0;
    this.postIndexCount = (seg.length * SECTIONS_PER_NODE + 1) * 6;
    this.postDrawCount = 0;
    return this.drawNextNode();
  }

  override drawNextNode(): boolean {
    let node = this.drawNode!;
    this.updateBounds(node);
    const thisP = node.p;
    const nextP = node.next!.p;
    let midP: { x: number; y: number; z: number };
    let midN: { x: number; z: number };
    if (node.fs < 2) {
      midP = { x: (thisP.x + nextP.x) / 2, y: (thisP.y + nextP.y) / 2, z: (thisP.z + nextP.z) / 2 };
      this.tangent.set(-(nextP.z - thisP.z), 0, nextP.x - thisP.x).normalize();
      midN = this.tangent;
    } else if (node.fs == 2) {
      midP = node.nextFine!.p;
      midN = node.nextFine!.n;
    } else {
      let fn = node;
      const half = node.fs / 2;
      for (let fni = 0; fni < half; fni++) fn = fn.nextFine!;
      if (node.fs % 2 == 0) {
        midP = fn.p;
      } else {
        midP = {
          x: (fn.p.x + fn.prevFine!.p.x) / 2,
          y: (fn.p.y + fn.prevFine!.p.y) / 2,
          z: (fn.p.z + fn.prevFine!.p.z) / 2,
        };
      }
      midN = fn.n;
    }

    for (let j = 0; j < 2; j++) {
      const pj = j == 0 ? node.p : midP;
      const nj = j == 0 ? node.n : midN;
      // The fence faces the road.
      const nx = nj.x * -this.side;
      const nz = nj.z * -this.side;
      const x = pj.x + nj.x * this.seg.distance - this.ox;
      const x1 = x + nj.x * RAIL_THICKNESS * this.side;
      const z = pj.z + nj.z * this.seg.distance - this.oz;
      const z1 = z + nj.z * RAIL_THICKNESS * this.side;
      const shadow = (this.side < 0 ? node.shadowLeft : node.shadowRight) * SHADOW_SCALE;
      const rand = Math.random() * RAIL_JITTER - RAIL_JITTER / 2;
      const rand2 = Math.random() * RAIL_JITTER - RAIL_JITTER / 2;
      this.drawFenceVert(x, pj.y, z, 0, 0, rand, nx, nz, shadow);
      this.drawFenceVert(x, pj.y, z, LOWER_RAIL_HEIGHT, RAIL_UV_LOW, rand, nx, nz, shadow);
      this.drawFenceVert(x1, pj.y, z1, LOWER_RAIL_HEIGHT, RAIL_UV_MID, rand, nx, nz, shadow);
      this.drawFenceVert(x, pj.y, z, RAIL_UV_HIGH, RAIL_UV_HIGH, rand2, nx, nz, shadow);
      this.drawFenceVert(x, pj.y, z, 1, RAIL_UV_TOP, rand2, nx, nz, shadow);
      this.drawFenceVert(x1, pj.y, z1, 1, RAIL_UV_BACK, rand2, nx, nz, shadow);
      // The first section of a segment has no preceding section to join.
      if (this.ni > 0 || j == 0) this.buildNextFenceIndex();
      // A free start has no post on its first section.
      if (this.ni > 0 || this.seg.contiguousStart || j) this.drawFencePost(x, z, nj, pj.y, shadow);
      this.si++;
    }
    this.ni++;
    node = node.next!;
    this.drawNode = node;
    if (node.i < this.seg.endNode.i) return false;

    this.updateBounds(node);
    const pj = node.p;
    const nj = node.n;
    const nx = nj.x * -this.side;
    const nz = nj.z * -this.side;
    const x = pj.x + nj.x * this.seg.distance - this.ox;
    const z = pj.z + nj.z * this.seg.distance - this.oz;
    const x1 = x + nj.x * END_RAIL_THICKNESS * this.side;
    const z1 = z + nj.z * END_RAIL_THICKNESS * this.side;
    const shadow = (this.side < 0 ? node.shadowLeft : node.shadowRight) * SHADOW_SCALE;
    this.drawFenceVert(x, pj.y, z, 0, 0, 0, nx, nz, shadow);
    this.drawFenceVert(x, pj.y, z, LOWER_RAIL_HEIGHT, RAIL_UV_LOW, 0, nx, nz, shadow);
    this.drawFenceVert(x1, pj.y, z1, LOWER_RAIL_HEIGHT, RAIL_UV_MID, 0, nx, nz, shadow);
    this.drawFenceVert(x, pj.y, z, RAIL_UV_HIGH, RAIL_UV_HIGH, 0, nx, nz, shadow);
    this.drawFenceVert(x, pj.y, z, 1, RAIL_UV_TOP, 0, nx, nz, shadow);
    this.drawFenceVert(x1, pj.y, z1, 1, RAIL_UV_BACK, 0, nx, nz, shadow);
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
      this.ctx.objects.addObject(
        "VergeMarker",
        this.p,
        Math.PI + Math.PI / 2 - this.seg.startNode.a,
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

  private updateBounds(node: RoadNode): void {
    updateSegmentBounds(this.bounds, node.p, this.ox, this.oz, this.ni == 0);
  }

  /** One rail vertex: `height` and `v` select the rail, `jitter` shifts it vertically. */
  private drawFenceVert(
    x: number,
    yBase: number,
    z: number,
    height: number,
    v: number,
    jitter: number,
    nx: number,
    nz: number,
    shadow: number,
  ): void {
    this.normArr[this.pi] = nx;
    this.posArr[this.pi++] = x;
    this.normArr[this.pi] = 0;
    this.posArr[this.pi++] = yBase + FENCE_HEIGHT * height + jitter;
    this.normArr[this.pi] = nz;
    this.posArr[this.pi++] = z;
    this.shadowArr[this.shi++] = shadow;
    this.uvArr[this.ui++] = this.si;
    this.uvArr[this.ui++] = v * 0.4;
  }

  /** Copies the next section's triangles from the template. */
  private buildNextFenceIndex(): void {
    const from = this.fenceTriangleCount * 3;
    for (let i = 0; i < INDICES_PER_SECTION; i++) this.fenceIndex.push(this.fenceIndexTemplate[from + i]!);
    this.fenceTriangleCount += TRIANGLES_PER_SECTION;
  }

  /** A square post at the fence line, with a flat cap. */
  private drawFencePost(x: number, z: number, nj: { x: number; z: number }, yBase: number, shadow: number): void {
    const side = this.side;
    const xA = x - nj.x * POST_INSET * side - nj.z * POST_HALF_WIDTH;
    const zA = z - nj.z * POST_INSET * side + nj.x * POST_HALF_WIDTH;
    const xB = x + nj.x * POST_DEPTH * side - nj.z * POST_HALF_WIDTH;
    const zB = z + nj.z * POST_DEPTH * side + nj.x * POST_HALF_WIDTH;
    const xC = x + nj.x * POST_DEPTH * side + nj.z * POST_HALF_WIDTH;
    const zC = z + nj.z * POST_DEPTH * side - nj.x * POST_HALF_WIDTH;
    const xD = x - nj.x * POST_INSET * side + nj.z * POST_HALF_WIDTH;
    const zD = z - nj.z * POST_INSET * side - nj.x * POST_HALF_WIDTH;
    const top = yBase + FENCE_HEIGHT + POST_TOP_EXTRA;
    const push = (px: number, py: number, pz: number): void => {
      this.normArr[this.postI] = 0;
      this.posArr[this.postI++] = px;
      this.normArr[this.postI] = 1;
      this.posArr[this.postI++] = py;
      this.normArr[this.postI] = 0;
      this.posArr[this.postI++] = pz;
      this.shadowArr[this.postSHI++] = shadow;
    };
    push(xA, yBase, zA);
    push(xA, top, zA);
    push(xB, yBase, zB);
    push(xB, top, zB);
    push(xC, yBase, zC);
    push(xC, top, zC);
    push(xD, yBase, zD);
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
