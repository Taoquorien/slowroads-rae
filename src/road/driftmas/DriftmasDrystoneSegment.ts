import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Mesh } from "three";
import type { Material } from "three";
import { CycleFloat } from "../../core/Random";
import type { RoadNode } from "../RoadNode";
import { updateSegmentBounds } from "../walls/WallTypes";
import type { WallSegment } from "../walls/WallTypes";
import { DriftmasWallSegmentObject } from "./DriftmasWallContext";
import type { DriftmasWallContext } from "./DriftmasWallContext";

/**
 * Driftmas drystone wall segment — the recovered `dt`
 * (`SettingsManager.a31845d6.js:32142-32376`).
 *
 * The wall follows the terrain beside the road rather than the road surface:
 * its base elevation is the roadside height at the wall's position, and from
 * the second node span on its distance and height are jittered from the shared
 * cyclic stream, so the top line wanders. There are no end ramps: a segment
 * that ends freely simply stops at its last section.
 *
 * The original keeps its temporaries in the module-level scratch object `T`
 * (line 32328); they are local variables here. `T.debug` (line 32250) is never
 * read.
 */

/** Recovered `Ft` (`ga * 2`): top width. */
const WALL_TOP = 0.32;
/** Recovered `L2` (`pa / 2`): how far each face's foot spreads outwards. */
const FOOT_SPREAD = 0.2375;
/** Recovered `m8`: fine sections a node span may have at most. */
const FINE_SECTIONS_PER_NODE = 5;
/** Recovered `e3`: wall height. */
const WALL_HEIGHT = 1.1;
/** Recovered `Vo`: how far the mesh is sunk below the road. */
const WALL_SINK = 0.2;
/** Recovered `Yo`: texture metres per node span. */
const UV_METRES_PER_SPAN = 2;
/** Recovered `G6`: the share of the texture the outer face takes. */
const WALL_UV_BAND = 0.475;
/** Recovered `w8`: the cyclic jitter stream, `±0.1` m. */
const wallJitter = new CycleFloat("wall", 31, 0.2, 0.1);

/** Recovered module state `T2`. */
let nodeCapacity = 0;
/** Recovered `V5`, `z8`: the geometry cache. */
let cachedCapacity = 0;
let cachedGeometry: BufferGeometry | null = null;

export class DriftmasDrystoneSegment extends DriftmasWallSegmentObject {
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

  constructor(ctx: DriftmasWallContext, seg: WallSegment | null = null) {
    super(ctx);
    nodeCapacity = ctx.config.maxWallLength * FINE_SECTIONS_PER_NODE + 1;
    this.mesh = new Mesh(DriftmasDrystoneSegment.getGeo(), ctx.materials.drystone);
    this.mesh.matrixAutoUpdate = false;
    this.mesh.geometry.setDrawRange(0, 0);
    this.readAttributes();
    if (seg) this.drawSegment(seg);
  }

  override drawSegment(seg: WallSegment): boolean {
    if (seg.endNode.i - seg.startNode.i > this.driftmas.config.maxWallLength) this.prepareMesh(seg);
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
    // The first span is unjittered so a segment meets its neighbour cleanly;
    // every later span of the segment shares one pair of jitter values.
    let distance = this.seg.distance;
    let height = WALL_HEIGHT;
    if (this.ni > 0) {
      distance = this.seg.distance + wallJitter.next();
      height = WALL_HEIGHT + wallJitter.next();
    }
    do {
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
    this.mesh.geometry = DriftmasDrystoneSegment.getGeo(
      (seg.endNode.i - seg.startNode.i) * FINE_SECTIONS_PER_NODE + 1,
    );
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
    const elev = this.driftmas.terrain.getRoadsideHeight(x, z, baseNode);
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
    const shadow = this.side < 0 ? node.shadowLeft : node.shadowRight;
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
    geometry.setIndex(DriftmasDrystoneSegment.getIndex(nodes));
    const position = new BufferAttribute(new Float32Array(nodes * 3 * 4), 3);
    position.setUsage(DynamicDrawUsage);
    geometry.setAttribute("position", position);
    const uv = new BufferAttribute(new Float32Array(DriftmasDrystoneSegment.getUV(nodes)), 2);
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
