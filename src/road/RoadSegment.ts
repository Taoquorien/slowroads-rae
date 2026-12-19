import {
  BufferAttribute,
  BufferGeometry,
  DynamicDrawUsage,
  Mesh,
  Sphere,
  Vector3,
  type Material,
} from "three";
import type { RoadNode } from "./RoadNode";

/**
 * Road surface segment builder.
 *
 * Evidence: `DevMidlineGenerator.7013ef99.js:21182-21432` (the base segment
 * `Pe`) and 21573-21724 (the paint-aware segment `cm` used by the main game).
 * A segment is a fixed-size vertex buffer for `nodeCount` midline spans (10 m
 * each) holding two LODs in one index buffer:
 *
 * - LOD 0: one quad per midline span, written from index 0;
 * - LOD 1: one quad per fine node, written from `lod1IndexStart`.
 *
 * Three segments are pooled by the controller (`RoadMesh`), so each is
 * generated one span at a time, finalised, and reused a few hundred metres
 * further on. Everything that decides what is on screen is reproduced as
 * recovered, including the details that look like accidents:
 *
 * - the V coordinate (`vCoord`) is module state shared by the pool, so the
 *   texture runs continuously from one segment to the next;
 * - the mesh matrix is only recomposed in `finalise()`, so a segment that is
 *   still growing keeps its previous matrix and bounding sphere and is
 *   frustum-culled or drawn behind the camera until it is finalised;
 * - the index buffer starts as a zero-filled template of the full size, and
 *   the draw range of the previous life stays active until the next
 *   `finalise()`;
 * - the head pair's paint weights are written by the first span's first
 *   `customGenFine` call, and a final call in `finalise()` writes the last
 *   pair.
 */

type PaintName = "paintSolid" | "paintSolidLeft" | "paintSolidRight" | "paintMergeLeft" | "paintMergeRight";

// Recovered module state (`tf`, `wt`, `nt`, `xt`, `Ji`), shared by every
// segment: constructing one resets the shared V coordinate to zero.
let segmentCount = 0;
let nodeCount = 0;
let halfWidth = 7;
let vCoord = 0;
let uvStep = 0;

/** Recovered `vr`: the ribbon is lifted 2 cm above the node heights. */
const LIFT = 0.02;

const normVec = new Vector3();
const vecA = new Vector3();

export abstract class RoadSegmentBase {
  /**
   * Recovered static index template: a zero-filled array of the full index
   * size that every segment copies when its geometry is created.
   */
  static indexTemplate: number[] | null = null;
  static indexTemplateNodeCount = 0;
  /** Recovered `Pe.uvStep` = `10 / (roadWidth * 2)`. */
  static uvStep = 10;

  readonly id: number;
  readonly geo = new BufferGeometry();
  readonly mesh: Mesh<BufferGeometry, Material>;
  /** Recovered `o`: the local origin, the head node's position with y = 0. */
  readonly o = new Vector3();
  /** The midline node the next `genNext()` call starts from. */
  node!: RoadNode;
  protected headNode!: RoadNode;
  headIndex = 0;
  tailIndex = 0;
  genNodeCount = 0;
  vertCount = 0;
  readonly bounds = { maxX: 0, minX: 0, maxY: 0, minY: 0, maxZ: 0, minZ: 0 };
  curLod = 0;
  /** Index of the first LOD 1 (fine) index. */
  readonly lod1IndexStart: number;
  lod0LiveIndex = 0;
  lod1LiveIndex = 0;

  protected genIndex = 0;
  protected uvIndex = 0;
  protected curUV = 0;
  protected readonly posArr: Float32Array;
  protected readonly normArr: Float32Array;
  protected readonly uvArr: Float32Array;
  private readonly indexArr: Uint16Array | Uint32Array;
  private lod0IndexIndex = 0;
  private lod1IndexIndex: number;

  constructor(count: number, protected readonly mat: Material, width: number) {
    this.id = segmentCount++;
    nodeCount = count;
    halfWidth = width;
    uvStep = 10 / (halfWidth * 2);
    RoadSegmentBase.uvStep = uvStep;
    vCoord = 0;

    this.mesh = new Mesh(this.geo, mat);
    this.mesh.matrixAutoUpdate = false;
    this.mesh.receiveShadow = true;
    this.vertCount = (nodeCount * 10 + 1) * 2;

    const dynamic = (name: string, itemSize: number): Float32Array => {
      const attribute = new BufferAttribute(new Float32Array(this.vertCount * itemSize), itemSize);
      attribute.setUsage(DynamicDrawUsage);
      this.geo.setAttribute(name, attribute);
      return attribute.array as Float32Array;
    };
    this.posArr = dynamic("position", 3);
    this.normArr = dynamic("normal", 3);
    this.uvArr = dynamic("uv", 2);
    // Recovered: vertex normals are supplied by the generator, never computed.
    this.geo.computeVertexNormals = () => {};
    // Recovered: the bounding sphere is owned by `finalise()`.
    this.geo.boundingSphere = new Sphere();

    const lod0IndexCount = (nodeCount - 1) * 2 * 3;
    const lod1IndexCount = (nodeCount * 10 + 1) * 2 * 3;
    this.lod1IndexStart = lod0IndexCount + 6;
    if (RoadSegmentBase.indexTemplateNodeCount !== nodeCount) {
      RoadSegmentBase.indexTemplate = new Array<number>(lod0IndexCount + lod1IndexCount).fill(0);
      RoadSegmentBase.indexTemplateNodeCount = nodeCount;
    }
    this.geo.setIndex(RoadSegmentBase.indexTemplate);
    this.indexArr = this.geo.index!.array as Uint16Array | Uint32Array;
    this.lod1IndexIndex = this.lod1IndexStart;
  }

  destroy(): void {
    this.geo.dispose();
  }

  /** Recovered `initGeneration`: start a new life at `head`. */
  initGeneration(head: RoadNode): void {
    this.headNode = head;
    this.node = head;
    this.headIndex = head.i;
    this.tailIndex = head.i + nodeCount;
    // Recovered: only the position is set here. With `matrixAutoUpdate` off
    // the matrix keeps the previous life's value until `finalise()`.
    this.mesh.position.copy(head.p);
    this.mesh.position.y = 0;
    this.o.copy(this.mesh.position);
    this.lod0IndexIndex = 0;
    this.lod1IndexIndex = this.lod1IndexStart;
    this.genIndex = 0;
    this.uvIndex = 0;
    this.genNodeCount = 0;
    vCoord %= 10;
    // The head pair's normal comes from the first fine segment. The controller
    // only initialises nodes inside the fine horizon, so the chain exists.
    this.writePair(head, head.nextFine!);
    this.uvArr[this.uvIndex++] = 0;
    this.uvArr[this.uvIndex++] = vCoord;
    this.uvArr[this.uvIndex++] = 1;
    this.uvArr[this.uvIndex++] = vCoord;
    this.bounds.minX = head.p.x;
    this.bounds.maxX = head.p.x;
    this.bounds.minY = head.p.y;
    this.bounds.maxY = head.p.y;
    this.bounds.minZ = head.p.z;
    this.bounds.maxZ = head.p.z;
  }

  /**
   * Recovered `genNext`: append the span that starts at `this.node`. Returns
   * true once the segment holds `nodeCount` spans.
   */
  genNext(): boolean {
    const spanStart = this.node;
    const spanEnd = this.node.next!;
    const genNodeCountA = this.genNodeCount;
    let na = spanStart;
    let roadNodeCount = 0;
    for (; na.nextFine && na.i !== spanEnd.i && (na = na.nextFine, !!na.nextFine); ) {
      const a = this.genNodeCount * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      const index = this.indexArr;
      let k = this.lod1IndexIndex;
      index[k++] = a;
      index[k++] = b;
      index[k++] = c;
      index[k++] = b;
      index[k++] = d;
      index[k++] = c;
      this.lod1IndexIndex = k;
      this.writePair(na, na.nextFine!);
      this.customGenNext(na);
      this.genNodeCount++;
      roadNodeCount++;
    }
    // The V coordinate advances by `uvStep` over the span, shared evenly
    // between its fine nodes.
    const uvDist = uvStep / roadNodeCount;
    const startV = vCoord;
    for (let i = 0; i < roadNodeCount; i++) {
      vCoord += uvDist;
      this.uvArr[this.uvIndex++] = 0;
      this.uvArr[this.uvIndex++] = vCoord;
      this.uvArr[this.uvIndex++] = 1;
      this.uvArr[this.uvIndex++] = vCoord;
      this.customGenFine(spanStart, spanEnd, startV, startV + uvStep, i / roadNodeCount, (i + 1) / roadNodeCount);
    }
    this.curUV = vCoord;

    const a = genNodeCountA * 2;
    const b = a + 1;
    const c = this.genNodeCount * 2;
    const d = c + 1;
    const index = this.indexArr;
    let k = this.lod0IndexIndex;
    index[k++] = a;
    index[k++] = b;
    index[k++] = c;
    index[k++] = b;
    index[k++] = d;
    index[k++] = c;
    this.lod0IndexIndex = k;

    this.node = spanEnd;
    const bounds = this.bounds;
    const p = spanEnd.p;
    if (p.x < bounds.minX) bounds.minX = p.x;
    else if (p.x > bounds.maxX) bounds.maxX = p.x;
    if (p.y < bounds.minY) bounds.minY = p.y;
    else if (p.y > bounds.maxY) bounds.maxY = p.y;
    if (p.z < bounds.minZ) bounds.minZ = p.z;
    else if (p.z > bounds.maxZ) bounds.maxZ = p.z;
    return !!spanEnd.nextFine && spanEnd.i >= this.tailIndex;
  }

  /** Recovered `finalise`: publish the buffers and pick the initial LOD. */
  finalise(vehicleIndex: number): void {
    this.curLod = 0;
    this.lod0LiveIndex = this.lod0IndexIndex;
    this.lod1LiveIndex = this.lod1IndexIndex;
    const attributes = this.geo.attributes;
    attributes.position!.needsUpdate = true;
    attributes.normal!.needsUpdate = true;
    attributes.uv!.needsUpdate = true;
    this.geo.index!.needsUpdate = true;
    const bounds = this.bounds;
    const sphere = this.geo.boundingSphere!;
    const origin = this.mesh.position;
    sphere.center.set(
      (bounds.maxX + bounds.minX) / 2 - origin.x,
      (bounds.maxY + bounds.minY) / 2 - origin.y,
      (bounds.maxZ + bounds.minZ) / 2 - origin.z,
    );
    const dx = bounds.maxX - bounds.minX;
    const dy = bounds.maxY - bounds.minY;
    const dz = bounds.maxZ - bounds.minZ;
    sphere.radius = Math.sqrt(dx * dx + dy * dy + dz * dz) / 2 + 5;
    this.mesh.updateMatrix();
    if (vehicleIndex >= this.headIndex - nodeCount / 2) {
      this.upgrade();
    } else {
      this.geo.setDrawRange(0, this.lod0LiveIndex);
    }
  }

  /** Switch to the fine (per fine node) index range. */
  upgrade(): void {
    if (this.curLod !== 1) {
      this.curLod = 1;
      this.geo.setDrawRange(this.lod1IndexStart, this.lod1LiveIndex - this.lod1IndexStart);
    }
  }

  /** Switch to the coarse (one quad per midline span) index range. */
  downgrade(): void {
    if (this.curLod !== 0) {
      this.curLod = 0;
      this.geo.setDrawRange(0, this.lod0LiveIndex);
    }
  }

  /** Write one vertex pair for `node`; its normal comes from `next`. */
  private writePair(node: RoadNode, next: RoadNode): void {
    normVec.copy(next.p).sub(node.p).normalize();
    vecA.set(-node.n.x, 0, -node.n.z);
    normVec.cross(vecA);
    const pos = this.posArr;
    const nor = this.normArr;
    let g = this.genIndex;
    pos[g] = node.p.x - node.n.x * halfWidth - this.o.x;
    nor[g++] = normVec.x;
    pos[g] = node.p.y + LIFT;
    nor[g++] = normVec.y;
    pos[g] = node.p.z - node.n.z * halfWidth - this.o.z;
    nor[g++] = normVec.z;
    pos[g] = node.p.x + node.n.x * halfWidth - this.o.x;
    nor[g++] = normVec.x;
    pos[g] = node.p.y + LIFT;
    nor[g++] = normVec.y;
    pos[g] = node.p.z + node.n.z * halfWidth - this.o.z;
    nor[g++] = normVec.z;
    this.genIndex = g;
  }

  /** Per-fine-node hook (recovered `customGenNext`). */
  protected customGenNext(_node: RoadNode): void {}

  /** Per-fine-node paint hook (recovered `customGenFine`). */
  protected customGenFine(
    _start: RoadNode,
    _end: RoadNode,
    _startV: number,
    _endV: number,
    _startFrac: number,
    _endFrac: number,
  ): void {}
}

/**
 * Recovered `cm`: the segment used by the main game. Adds the bridge, shadow
 * and five paint attributes the road shader reads.
 */
export class RoadSegment extends RoadSegmentBase {
  private readonly bridgeArr: Float32Array;
  private readonly shadowArr: Float32Array;
  private readonly solidArr: Float32Array;
  private readonly solidLeftArr: Float32Array;
  private readonly solidRightArr: Float32Array;
  private readonly mergeLeftArr: Float32Array;
  private readonly mergeRightArr: Float32Array;
  private bridgeIndex = 0;
  private shadowIndex = 0;
  private solidIndex = 0;
  private solidLeftIndex = 0;
  private solidRightIndex = 0;
  private mergeLeftIndex = 0;
  private mergeRightIndex = 0;
  /**
   * Recovered `lerpConstraints`: per paint layer, the weight the next fine
   * node must take so a line that changes state inside a fine segment crosses
   * 0.5 exactly at the next integer V (a dash boundary). Not reset between
   * lives, exactly as recovered.
   */
  private readonly lerpConstraints: Record<PaintName, number | null> = {
    paintSolid: null,
    paintSolidLeft: null,
    paintSolidRight: null,
    paintMergeLeft: null,
    paintMergeRight: null,
  };

  constructor(count: number, material: Material, width: number) {
    super(count, material, width);
    const attribute = (name: string): Float32Array => {
      const buffer = new BufferAttribute(new Float32Array(this.vertCount), 1);
      buffer.setUsage(DynamicDrawUsage);
      this.geo.setAttribute(name, buffer);
      return buffer.array as Float32Array;
    };
    this.bridgeArr = attribute("bridge");
    this.shadowArr = attribute("shadow");
    this.solidArr = attribute("paintSolid");
    this.solidLeftArr = attribute("paintSolidLeft");
    this.solidRightArr = attribute("paintSolidRight");
    this.mergeLeftArr = attribute("paintMergeLeft");
    this.mergeRightArr = attribute("paintMergeRight");
  }

  override initGeneration(head: RoadNode): void {
    super.initGeneration(head);
    this.bridgeIndex = 0;
    this.bridgeArr[this.bridgeIndex++] = head.bridge ? 1 : 0;
    this.bridgeArr[this.bridgeIndex++] = head.bridge ? 1 : 0;
    this.shadowIndex = 0;
    this.shadowArr[this.shadowIndex++] = head.shadowLeft;
    this.shadowArr[this.shadowIndex++] = head.shadowRight;
    this.solidIndex = 0;
    this.solidLeftIndex = 0;
    this.solidRightIndex = 0;
    this.mergeLeftIndex = 0;
    this.mergeRightIndex = 0;
    // Recovered: the node one span past the segment's end loses its merge
    // arrows and takes the solid-line weights of the node after it, so the
    // last generated span already carries the next span's line state.
    let tailNode = this.headNode;
    while (tailNode.i < this.tailIndex) tailNode = tailNode.next!;
    tailNode.paintMergeLeft = false;
    tailNode.paintMergeRight = false;
    const beyond = tailNode.next!;
    tailNode.paintSolidLeftWeight = beyond.paintSolidLeftWeight;
    tailNode.paintSolidRightWeight = beyond.paintSolidRightWeight;
  }

  override finalise(vehicleIndex: number): void {
    super.finalise(vehicleIndex);
    this.customGenFine(this.node, this.node.next!, this.curUV, this.curUV + RoadSegmentBase.uvStep, 0, 1);
    const attributes = this.geo.attributes;
    attributes.bridge!.needsUpdate = true;
    attributes.shadow!.needsUpdate = true;
    attributes.paintSolid!.needsUpdate = true;
    attributes.paintSolidLeft!.needsUpdate = true;
    attributes.paintSolidRight!.needsUpdate = true;
    attributes.paintMergeLeft!.needsUpdate = true;
    attributes.paintMergeRight!.needsUpdate = true;
  }

  protected override customGenNext(node: RoadNode): void {
    this.shadowArr[this.shadowIndex++] = node.shadowLeft;
    this.shadowArr[this.shadowIndex++] = node.shadowRight;
  }

  /**
   * Recovered `getPaintWeight`: the weight of one fine node for a paint layer
   * whose state changes from `startFlag` to `endFlag` across a span that
   * covers V `startV` to `endV`.
   */
  private getPaintWeight(
    name: PaintName,
    startFlag: boolean,
    endFlag: boolean,
    startV: number,
    endV: number,
    startFrac: number,
    endFrac: number,
    isMerge = false,
  ): number {
    const pending = this.lerpConstraints[name];
    let weight: number | null;
    if (startFlag === endFlag) {
      if (pending !== null) {
        weight = pending;
        this.lerpConstraints[name] = null;
      } else {
        weight = startFlag ? 1 : 0;
      }
    } else {
      const startCeil = Math.ceil(startV);
      const endCeil = Math.ceil(endV);
      if (startCeil === endCeil) {
        weight = startFlag ? 1 : 0;
      } else {
        const span = endV - startV;
        // Fraction of the span at which V crosses the next integer.
        let crossing = (startCeil - startV) / span;
        // A merge arrow needs a whole dash period to itself.
        if (isMerge && endFlag && endCeil - startCeil >= 2) crossing += (endCeil - startCeil - 1) / span;
        weight = pending;
        this.lerpConstraints[name] = null;
        if (weight === null) weight = startFrac < crossing ? (startFlag ? 1 : 0) : endFlag ? 1 : 0;
        if (startFrac < crossing && endFrac > crossing) {
          const t = (crossing - startFrac) / (endFrac - startFrac);
          this.lerpConstraints[name] = weight + (0.5 - weight) / t;
        }
      }
    }
    return weight;
  }

  protected override customGenFine(
    start: RoadNode,
    end: RoadNode,
    startV: number,
    endV: number,
    startFrac: number,
    endFrac: number,
  ): void {
    // Recovered: the bridge weight of a whole span is its end node's flag.
    const bridge = end.bridge ? 1 : 0;
    this.bridgeArr[this.bridgeIndex++] = bridge * (1 - startFrac) + bridge * endFrac;
    this.bridgeArr[this.bridgeIndex++] = bridge * (1 - startFrac) + bridge * endFrac;

    start.paintSolid = start.paintSolidLeftWeight > 0.5 && start.paintSolidRightWeight > 0.5;
    end.paintSolid = end.paintSolidLeftWeight > 0.5 && end.paintSolidRightWeight > 0.5;
    let weight = this.getPaintWeight("paintSolid", start.paintSolid, end.paintSolid, startV, endV, startFrac, endFrac);
    this.solidArr[this.solidIndex++] = weight;
    this.solidArr[this.solidIndex++] = weight;

    start.paintSolidLeft = start.paintSolidLeftWeight > 0.5;
    end.paintSolidLeft = end.paintSolidLeftWeight > 0.5;
    weight = this.getPaintWeight("paintSolidLeft", start.paintSolidLeft, end.paintSolidLeft, startV, endV, startFrac, endFrac);
    this.solidLeftArr[this.solidLeftIndex++] = weight;
    this.solidLeftArr[this.solidLeftIndex++] = weight;

    start.paintSolidRight = start.paintSolidRightWeight > 0.5;
    end.paintSolidRight = end.paintSolidRightWeight > 0.5;
    weight = this.getPaintWeight("paintSolidRight", start.paintSolidRight, end.paintSolidRight, startV, endV, startFrac, endFrac);
    this.solidRightArr[this.solidRightIndex++] = weight;
    this.solidRightArr[this.solidRightIndex++] = weight;

    weight = this.getPaintWeight("paintMergeLeft", !!start.paintMergeLeft, !!end.paintMergeLeft, startV, endV, startFrac, endFrac, true);
    this.mergeLeftArr[this.mergeLeftIndex++] = weight;
    this.mergeLeftArr[this.mergeLeftIndex++] = weight;

    weight = this.getPaintWeight("paintMergeRight", !!start.paintMergeRight, !!end.paintMergeRight, startV, endV, startFrac, endFrac, true);
    this.mergeRightArr[this.mergeRightIndex++] = weight;
    this.mergeRightArr[this.mergeRightIndex++] = weight;
  }
}
