import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Mesh } from "three";
import type { Material } from "three";
import { CycleFloat } from "../../core/Random";
import {
  WALL_BASE_HALF,
  WALL_HEIGHT,
  WALL_SINK,
  WALL_TOP_HALF,
  WALL_UV_BAND,
} from "../../terrain/fields/FieldWallMaterial";
import type { RoadNode } from "../RoadNode";
import { WALL_MAX_LENGTH, WallSegment, WallSegmentObject, updateSegmentBounds } from "./WallTypes";
import type { WallContext } from "./WallTypes";

/**
 * Drystone wall segment — the recovered `_r`
 * (`SettingsManager.a31845d6.js:13700-13940`).
 *
 * The roadside drystone wall is the same wall the field system draws, run
 * along the flagged nodes of one road side: it uses the field walls' LOD 1
 * material and the same profile (foot, inner top, outer top, outer foot), but
 * it follows the terrain beside the road rather than a field boundary, and its
 * distance and height are jittered per fine node from the shared cyclic
 * stream so the top line wanders.
 */

/** Recovered `Et`: top width. */
const WALL_TOP = WALL_TOP_HALF * 2;
/** Recovered `b2`: how far each face's foot spreads outwards. */
const FOOT_SPREAD = WALL_BASE_HALF / 2;
/** Recovered `G7`: fine sections a node span may have at most. */
const FINE_SECTIONS_PER_NODE = 5;
/** Recovered `P7`: shadow scale. */
const SHADOW_SCALE = 1.5;
/** Recovered `Ur`: texture metres per node span. */
const UV_METRES_PER_SPAN = 2;
/** Recovered `B7`: the cyclic jitter stream, `±0.1` m. */
const wallJitter = new CycleFloat("wall", 31, 0.2, 0.1);

/** Recovered module state `C2`. */
let nodeCapacity = 0;
/** Recovered `H7`, `N5`: the geometry cache. */
let cachedCapacity = 0;
let cachedGeometry: BufferGeometry | null = null;

export class DrystoneSegment extends WallSegmentObject {
  readonly mesh: Mesh<BufferGeometry, Material>;
  private posAttribute!: BufferAttribute;
  private posArr!: Float32Array;
  private uvAttribute!: BufferAttribute;
  private uvArr!: Float32Array;
  private shadowAttribute!: BufferAttribute;
  private shadowArr!: Float32Array;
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

  constructor(ctx: WallContext, seg: WallSegment | null = null) {
    super(ctx);
    nodeCapacity = WALL_MAX_LENGTH * FINE_SECTIONS_PER_NODE + 1;
    this.mesh = new Mesh(DrystoneSegment.getGeo(), ctx.materials.drystone);
    this.mesh.matrixAutoUpdate = false;
    this.mesh.geometry.setDrawRange(0, 0);
    this.readAttributes();
    if (seg) this.drawSegment(seg);
  }

  override drawSegment(seg: WallSegment): boolean {
    if (seg.endNode.i - seg.startNode.i > WALL_MAX_LENGTH) this.prepareMesh(seg);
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
    // On the left side the wall's inner face is kept on the flagged distance.
    this.lOffset = seg.distance < 0 ? WALL_TOP : 0;
    this.uvDist = 0;
    return this.drawNextNode();
  }

  override drawNextNode(): boolean {
    let node = this.drawNode!;
    const baseNode = node;
    updateSegmentBounds(this.bounds, node.p, this.ox, this.oz, this.ni == 0);
    const nextNode = node.next!;
    let fineSegs = 0;
    let actualSegs = 0;
    do {
      // The first span is unjittered so a segment meets its neighbour cleanly.
      const jittered = this.ni > 0;
      const distance = jittered ? this.seg.distance + wallJitter.next() : this.seg.distance;
      const height = jittered ? WALL_HEIGHT + wallJitter.next() : WALL_HEIGHT;
      fineSegs++;
      actualSegs++;
      this.wallNodeCount++;
      this.pushSection(node, baseNode, distance, height);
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

    this.pushSection(node, node, this.seg.distance, WALL_HEIGHT);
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
    this.mesh.position.set(this.ox, -WALL_SINK, this.oz);
    this.posAttribute.needsUpdate = true;
    this.uvAttribute.needsUpdate = true;
    this.shadowAttribute.needsUpdate = true;
    this.mesh.visible = true;
    this.mesh.updateMatrix();
    return true;
  }

  override retire(): void {
    this.mesh.visible = false;
  }

  /** Replaces the geometry with one long enough for an over-length segment. */
  private prepareMesh(seg: WallSegment): void {
    this.mesh.geometry = DrystoneSegment.getGeo((seg.endNode.i - seg.startNode.i) * FINE_SECTIONS_PER_NODE + 1);
    this.mesh.matrixAutoUpdate = false;
    this.mesh.geometry.setDrawRange(0, 0);
    this.readAttributes();
  }

  private readAttributes(): void {
    this.posAttribute = this.mesh.geometry.attributes.position as BufferAttribute;
    this.posArr = this.posAttribute.array as Float32Array;
    this.uvAttribute = this.mesh.geometry.attributes.uv as BufferAttribute;
    this.uvArr = this.uvAttribute.array as Float32Array;
    this.shadowAttribute = this.mesh.geometry.attributes.shadow as BufferAttribute;
    this.shadowArr = this.shadowAttribute.array as Float32Array;
  }

  /**
   * Writes the four vertices of one fine node. The base elevation comes from
   * the roadside height at the wall's position, sampled relative to the span's
   * start node (or the end node for the closing section).
   */
  private pushSection(node: RoadNode, baseNode: RoadNode, distance: number, height: number): void {
    const pj = node.p;
    const nj = node.n;
    const offset = distance - this.lOffset;
    const x = pj.x + nj.x * offset;
    const xw = x + nj.x * WALL_TOP;
    const z = pj.z + nj.z * offset;
    const zw = z + nj.z * WALL_TOP;
    const elev = this.ctx.terrain.getRoadsideHeight(x, z, baseNode);
    this.posArr[this.pi++] = x - this.ox - nj.x * FOOT_SPREAD;
    this.posArr[this.pi++] = elev;
    this.posArr[this.pi++] = z - this.oz - nj.z * FOOT_SPREAD;
    this.posArr[this.pi++] = x - this.ox;
    this.posArr[this.pi++] = elev + height;
    this.posArr[this.pi++] = z - this.oz;
    this.posArr[this.pi++] = xw - this.ox;
    this.posArr[this.pi++] = elev + height;
    this.posArr[this.pi++] = zw - this.oz;
    this.posArr[this.pi++] = xw - this.ox + nj.x * FOOT_SPREAD;
    this.posArr[this.pi++] = elev;
    this.posArr[this.pi++] = zw - this.oz + nj.z * FOOT_SPREAD;
    const shadow = Math.sqrt(this.side < 0 ? node.shadowLeft : node.shadowRight) * SHADOW_SCALE;
    this.shadowArr[this.si++] = shadow;
    this.shadowArr[this.si++] = shadow;
    this.shadowArr[this.si++] = shadow;
    this.shadowArr[this.si++] = shadow;
  }

  static getGeo(nodes = nodeCapacity): BufferGeometry {
    if (cachedGeometry !== null && cachedCapacity == nodeCapacity && nodes == nodeCapacity) {
      return cachedGeometry.clone();
    }
    const geometry = new BufferGeometry();
    geometry.setIndex(DrystoneSegment.getIndex(nodes));
    const position = new BufferAttribute(new Float32Array(nodes * 3 * 4), 3);
    position.setUsage(DynamicDrawUsage);
    geometry.setAttribute("position", position);
    const uv = new BufferAttribute(new Float32Array(DrystoneSegment.getUV(nodes)), 2);
    uv.setUsage(DynamicDrawUsage);
    geometry.setAttribute("uv", uv);
    const shadow = new BufferAttribute(new Float32Array(nodes * 4), 1);
    shadow.setUsage(DynamicDrawUsage);
    geometry.setAttribute("shadow", shadow);
    if (nodes == nodeCapacity) {
      cachedGeometry = geometry;
      cachedCapacity = nodeCapacity;
    }
    return geometry;
  }

  static getUV(nodes = nodeCapacity): number[] {
    const uv: number[] = [];
    for (let n = 0; n < nodes; n++) uv.push(0, 1, 0, 1 - WALL_UV_BAND, 0, WALL_UV_BAND, 0, 0);
    return uv;
  }

  static getIndex(nodes = nodeCapacity): number[] {
    const index: number[] = [];
    for (let U = 0; U < nodes; U++) {
      const n = U * 4;
      const r = n + 1;
      const h = n + 2;
      const d = n + 3;
      const m = (U + 1) * 4;
      const v = m + 1;
      const N = m + 2;
      const D = m + 3;
      index.push(n, r, m, r, v, m, r, h, v, h, N, v, h, d, N, d, D, N);
    }
    return index;
  }
}
