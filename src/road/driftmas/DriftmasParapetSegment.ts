import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Mesh, Vector3 } from "three";
import type { Material } from "three";
import { DRIFTMAS_WALL_TYPE } from "../../config/DriftmasConfig";
import type { RoadNode } from "../RoadNode";
import { updateSegmentBounds } from "../walls/WallTypes";
import type { WallSegment } from "../walls/WallTypes";
import { DriftmasWallSegmentObject } from "./DriftmasWallContext";
import type { DriftmasWallContext } from "./DriftmasWallContext";

/**
 * Driftmas bridge and sea wall segment — the recovered `lt`
 * (`SettingsManager.a31845d6.js:31802-32043`).
 *
 * Both types are the same low masonry parapet: a foot, an inner top, an outer
 * top and an outer foot per fine node. Only the verge marker differs — bridge
 * walls get one at a free start, sea walls do not. The geometry has no normal
 * attribute; the material (`et`) is flat shaded.
 *
 * The original keeps its temporaries in the module-level scratch object `k`
 * (line 31801); they are local variables here.
 */

/** Recovered `Po`: how far the mesh is sunk below the road. */
const MESH_SINK = 0.2;
/** Recovered `D2`: parapet height. */
const PARAPET_HEIGHT = 1;
/** Recovered `u4`: parapet thickness. */
const PARAPET_THICKNESS = 0.25;
/** Recovered `l2`: how far each face's foot spreads outwards. */
const FOOT_SPREAD = 0.15;
/** Recovered `Ho`: fine sections a node span may have at most. */
const FINE_SECTIONS_PER_NODE = 5;
/** Recovered `Zo`: texture metres per node span. */
const UV_METRES_PER_SPAN = 2.5;
/** Recovered `W5`: vertical texture scale. */
const UV_SCALE = 1;

/** Recovered module state `g4`. */
let nodeCapacity = 0;
/** Recovered `X5`, `x8`: the geometry cache. */
let cachedCapacity = 0;
let cachedGeometry: BufferGeometry | null = null;

export class DriftmasParapetSegment extends DriftmasWallSegmentObject {
  readonly mesh: Mesh<BufferGeometry, Material>;
  private readonly posAttribute: BufferAttribute;
  private readonly posArr: Float32Array;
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
  private lOffset = 0;
  private uvDist = 0;

  constructor(ctx: DriftmasWallContext, seg: WallSegment | null = null) {
    super(ctx);
    nodeCapacity = ctx.config.maxWallLength * FINE_SECTIONS_PER_NODE + 1;
    this.mesh = new Mesh(DriftmasParapetSegment.getGeo(), ctx.materials.parapet);
    this.mesh.matrixAutoUpdate = false;
    this.mesh.geometry.setDrawRange(0, 0);
    this.posAttribute = this.mesh.geometry.attributes.position as BufferAttribute;
    this.posArr = this.posAttribute.array as Float32Array;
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
    this.ni = 0;
    this.ui = 0;
    this.si = 0;
    this.ox = seg.startNode.p.x;
    this.oz = seg.startNode.p.z;
    this.side = Math.sign(seg.distance);
    this.wallNodeCount = 0;
    // On the left side the wall's inner face is kept on the road edge.
    this.lOffset = seg.distance < 0 ? PARAPET_THICKNESS : 0;
    this.uvDist = 0;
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
      this.pushSection(node);
      node = node.nextFine!;
      if (node.i != nextNode.i && !(fineSegs == 1 && node.nextFine!.i == nextNode.i)) {
        actualSegs++;
        node = node.nextFine!;
      }
    } while (node.i != nextNode.i);
    this.drawNode = node;

    const step = UV_METRES_PER_SPAN / actualSegs;
    const subsampledUVs = actualSegs != fineSegs;
    const evenUVs = actualSegs % 2 == 0;
    for (let i = 0; i < fineSegs; i++) {
      for (let uvCount = 4; uvCount > 0; ) {
        this.uvArr[this.ui] = this.uvDist;
        this.ui += 2;
        uvCount--;
      }
      this.uvDist += step;
      if (subsampledUVs && (evenUVs || i < fineSegs - 1)) this.uvDist += step;
    }
    this.ni++;
    if (node.i < this.seg.endNode.i) return false;

    this.pushSection(node);
    for (let uvCount = 4; uvCount > 0; ) {
      this.uvArr[this.ui] = this.uvDist;
      this.ui += 2;
      uvCount--;
    }
    this.wallNodeCount++;
    const drawCount = (this.wallNodeCount - 1) * (3 * 2) * 3;
    this.mesh.geometry.setDrawRange(0, drawCount);
    this.computeBoundingSphere();
    this.mesh.geometry.boundingSphere = this.boundingSphere;
    this.mesh.position.set(this.ox, -MESH_SINK, this.oz);
    this.posAttribute.needsUpdate = true;
    this.uvAttribute.needsUpdate = true;
    this.shadowAttribute.needsUpdate = true;
    this.mesh.visible = true;
    this.mesh.updateMatrix();
    if (!this.seg.contiguousStart) {
      if (this.seg.type == DRIFTMAS_WALL_TYPE.BridgeWall) {
        this.p.set(
          (this.posArr[0]! + this.posArr[9]!) / 2 + this.mesh.position.x,
          this.posArr[1]!,
          (this.posArr[2]! + this.posArr[11]!) / 2 + this.mesh.position.z,
        );
        this.driftmas.objects.addObject(
          "VergeMarker",
          this.p,
          Math.PI + Math.PI / 2 - this.seg.startNode.a,
          this.seg.startNode.i,
        );
      }
      // Ramp the free end down to the road.
      for (let ii = 0; ii < 4; ii++) {
        const index = ii * 3 + 1;
        this.posArr[index] = this.posArr[index]! - PARAPET_HEIGHT;
      }
    }
    if (!this.seg.contiguousEnd) {
      for (let ii = 0; ii < 4; ii++) {
        const index = this.pi - (ii * 3 + 2);
        this.posArr[index] = this.posArr[index]! - PARAPET_HEIGHT;
      }
    }
    return true;
  }

  override retire(): void {
    this.mesh.visible = false;
  }

  /** Writes the four vertices of one fine node. */
  private pushSection(node: RoadNode): void {
    const pj = node.p;
    const nj = node.n;
    const offset = this.seg.distance - this.lOffset;
    const x = pj.x + nj.x * offset;
    const xw = x + nj.x * PARAPET_THICKNESS;
    const z = pj.z + nj.z * offset;
    const zw = z + nj.z * PARAPET_THICKNESS;
    this.posArr[this.pi++] = x - this.ox - nj.x * FOOT_SPREAD;
    this.posArr[this.pi++] = pj.y;
    this.posArr[this.pi++] = z - this.oz - nj.z * FOOT_SPREAD;
    this.posArr[this.pi++] = x - this.ox;
    this.posArr[this.pi++] = pj.y + PARAPET_HEIGHT;
    this.posArr[this.pi++] = z - this.oz;
    this.posArr[this.pi++] = xw - this.ox;
    this.posArr[this.pi++] = pj.y + PARAPET_HEIGHT;
    this.posArr[this.pi++] = zw - this.oz;
    this.posArr[this.pi++] = xw - this.ox + nj.x * FOOT_SPREAD;
    this.posArr[this.pi++] = pj.y;
    this.posArr[this.pi++] = zw - this.oz + nj.z * FOOT_SPREAD;
    const shadow = this.side < 0 ? node.shadowLeft : node.shadowRight;
    this.shadowArr[this.si++] = shadow;
    this.shadowArr[this.si++] = shadow;
    this.shadowArr[this.si++] = shadow;
    this.shadowArr[this.si++] = shadow;
  }

  static getGeo(): BufferGeometry {
    if (cachedGeometry !== null && cachedCapacity == nodeCapacity) return cachedGeometry.clone();
    const geometry = new BufferGeometry();
    geometry.setIndex(DriftmasParapetSegment.getIndex());
    const position = new BufferAttribute(new Float32Array(nodeCapacity * 3 * 4), 3);
    position.setUsage(DynamicDrawUsage);
    geometry.setAttribute("position", position);
    const uv = new BufferAttribute(new Float32Array(DriftmasParapetSegment.getUV()), 2);
    uv.setUsage(DynamicDrawUsage);
    geometry.setAttribute("uv", uv);
    const shadow = new BufferAttribute(new Float32Array(nodeCapacity * 4), 1);
    shadow.setUsage(DynamicDrawUsage);
    geometry.setAttribute("shadow", shadow);
    cachedGeometry = geometry;
    cachedCapacity = nodeCapacity;
    return geometry;
  }

  /** `v` runs down the inner face, across the top and down the outer face. */
  static getUV(): number[] {
    const uv: number[] = [];
    const face = Math.atan(PARAPET_HEIGHT / FOOT_SPREAD);
    const total = face + PARAPET_THICKNESS + face;
    const faceFraction = face / total;
    const topFraction = PARAPET_THICKNESS / total;
    for (let d = 0; d < nodeCapacity; d++) {
      uv.push(
        0,
        1 * UV_SCALE * 2,
        0,
        (1 - faceFraction) * UV_SCALE * 2,
        0,
        (1 - faceFraction - topFraction) * UV_SCALE * 2,
        0,
        0,
      );
    }
    return uv;
  }

  static getIndex(): number[] {
    const index: number[] = [];
    for (let D = 0; D < nodeCapacity; D++) {
      const e = D * 4;
      const n = e + 1;
      const r = e + 2;
      const h = e + 3;
      const d = (D + 1) * 4;
      const m = d + 1;
      const v = d + 2;
      const N = d + 3;
      index.push(e, n, d, n, m, d, n, r, m, r, v, m, r, h, v, h, N, v);
    }
    return index;
  }
}
