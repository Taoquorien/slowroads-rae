import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Mesh, Vector3 } from "three";
import type { Material } from "three";
import type { RoadNode } from "../RoadNode";
import {
  WALL_MAX_BACKTRACK,
  WALL_MAX_LENGTH,
  WALL_MIN_GAP,
  WallGenerator,
  WallSegment,
  WallSegmentObject,
  updateSegmentBounds,
} from "../walls/WallTypes";
import type { WallConfig, WallContext } from "../walls/WallTypes";

/**
 * Off-World barrier wall — the recovered `ie` (segment) and `uo` (generator)
 * (`SettingsManager.a31845d6.js:18199-18464`).
 *
 * The barrier is a single textured strip hugging the terrain beside the road
 * on the downhill side: at each fine node a four-vertex cross-section runs
 * from a foot `0.1` m beyond the road edge out to a wall `0.8` m tall. Unlike
 * the Hills barrier it has no normal or shadow attributes; its material is the
 * flat-shaded double-sided `O9` with the planet's barrier texture.
 *
 * The original's `_3 = { Barrier: 0 }` is a local enum for this scene only;
 * the Off-World wall config lists one class, so the segment type is the pool
 * index `0`.
 */

/** Recovered `_3.Barrier` — the pool index of the Off-World barrier class. */
export const OFFWORLD_BARRIER_TYPE = 0;

/** `Math.TAU` as the original uses it (`2π`; the reconstruction does not polyfill the global). */
const TAU = Math.PI * 2;

/** Recovered `ho`: the barrier stands this far beyond the road edge. */
const BARRIER_EDGE_OFFSET = 0.4;
/** Recovered `t8`: gradient that starts a barrier run. */
const GENERATE_GRADIENT = 2;
/** Recovered `e8`: gradient that continues a barrier run. */
const CONTINUE_GRADIENT = 1.5;
/** Recovered `i8`: cross-slope that starts a gentler barrier run. */
const GENERATE_SLOPE = 0.4;
/** Recovered `s8`: cross-slope that continues a gentler barrier run. */
const CONTINUE_SLOPE = 0.2;
/** Recovered `a8`: height below which a barrier run always continues. */
const LOW_HEIGHT = -1;
/** Recovered `oo`: fine sections per wall node the geometry pool is sized for. */
const FINE_SECTIONS_PER_NODE = 5;
/** Recovered `lo`: how far the mesh is sunk below the road node height. */
const MESH_SINK = 0.1;
/** Recovered `U4`: barrier height. */
const BARRIER_HEIGHT = 0.8;
/** Recovered `j5` / `F5`: the profile's middle heights as fractions of the barrier height. */
const PROFILE_HEIGHT_A = 0.65;
const PROFILE_HEIGHT_B = 0.9;
/** Recovered `0.1`: the foot of the profile is this far beyond the wall line. */
const FOOT_OFFSET = 0.1;
/** Recovered `0.99`: the top of the texture strip in the proto geometry. */
const UV_TOP = 0.99;

/** Recovered `_4` / `n8` / `G5`: the proto geometry and the capacity it was built for. */
let protoCapacity = 0;
let cachedGeometry: BufferGeometry | null = null;
/** Recovered `n8`: the capacity the cached proto geometry was built for. */
let cachedCapacity = 0;

/** Recovered `ie extends B2`: the pooled barrier segment object. */
export class OffWorldBarrierSegment extends WallSegmentObject {
  readonly mesh: Mesh<BufferGeometry, Material>;
  private readonly posAttribute: BufferAttribute;
  private readonly posArr: Float32Array;
  private readonly uvAttribute: BufferAttribute;
  private readonly uvArr: Float32Array;
  /** Scratch: the verge marker position (`Z0.addObject`). */
  private readonly markerPosition = new Vector3();
  private pi = 0;
  private ui = 0;
  private ox = 0;
  private oz = 0;
  private side = 0;
  private ni = 0;
  private wallNodeCount = 0;
  private uvDist = 0;

  constructor(ctx: WallContext, seg: WallSegment | null = null) {
    super(ctx);
    protoCapacity = WALL_MAX_LENGTH * FINE_SECTIONS_PER_NODE + 1;
    this.mesh = new Mesh(OffWorldBarrierSegment.getGeo(), ctx.materials.barrier);
    this.mesh.matrixAutoUpdate = false;
    this.mesh.geometry.setDrawRange(0, 0);
    this.posAttribute = this.mesh.geometry.attributes.position as BufferAttribute;
    this.posArr = this.posAttribute.array as Float32Array;
    this.uvAttribute = this.mesh.geometry.attributes.uv as BufferAttribute;
    this.uvArr = this.uvAttribute.array as Float32Array;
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
    this.wallNodeCount = 0;
    this.uvDist = 0;
    return this.drawNextNode();
  }

  override drawNextNode(): boolean {
    let node = this.drawNode!;
    updateSegmentBounds(this.bounds, node.p, this.ox, this.oz, this.ni == 0);
    let fineSegs = 0;
    let actualSegs = 0;
    const nextNode = node.next!;
    const baseNode = node;
    // The original multiplies `O.bank` by the side here; `O.bank` is never
    // assigned or read, so the line has no effect and is left out.
    do {
      fineSegs++;
      actualSegs++;
      this.wallNodeCount++;
      this.pushProfile(node, baseNode);
      node = node.nextFine!;
      if (node.i != nextNode.i && !(fineSegs == 1 && node.nextFine!.i == nextNode.i)) {
        actualSegs++;
        node = node.nextFine!;
      }
    } while (node.i != nextNode.i);
    this.drawNode = node;

    // UV run: four vertices per fine section; a shaded-out section advances
    // the texture distance twice.
    let uvDist = 4 / actualSegs;
    const subsampledUVs = actualSegs != fineSegs;
    const evenUVs = actualSegs % 2 == 0;
    for (let i = 0; i < fineSegs; i++) {
      for (let uvCount = 4; uvCount > 0; ) {
        this.uvArr[this.ui] = uvDist;
        this.ui += 2;
        uvCount--;
      }
      uvDist += 4 / actualSegs;
      if (subsampledUVs && (evenUVs || i < fineSegs - 1)) uvDist += 4 / actualSegs;
    }
    this.uvDist = uvDist;

    this.ni++;
    if (node.i < this.seg.endNode.i) return false;

    // The end node closes the strip with one more section.
    this.pushProfile(node, baseNode);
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
    this.mesh.visible = true;
    this.mesh.updateMatrix();
    if (!this.seg.contiguousStart) {
      this.markerPosition.x = this.posArr[0]! + this.mesh.position.x;
      this.markerPosition.y = this.posArr[1]!;
      this.markerPosition.z = this.posArr[2]! + this.mesh.position.z;
      this.ctx.objects.addObject(
        "BarrierMarker",
        this.markerPosition,
        TAU - this.seg.startNode.a - (Math.PI / 2) * this.side,
        this.seg.startNode.i,
      );
    }
    return true;
  }

  /** One fine node's four-vertex cross-section (positions, then bounds-free). */
  private pushProfile(node: RoadNode, baseNode: RoadNode): void {
    const pj = node.p;
    const nj = node.n;
    const x = pj.x + nj.x * this.seg.distance;
    const x1 = x + nj.x * FOOT_OFFSET * this.side;
    const z = pj.z + nj.z * this.seg.distance;
    const z1 = z + nj.z * FOOT_OFFSET * this.side;
    let elev = this.ctx.terrain.getRoadsideHeight(x, z, baseNode);
    elev = pj.y * 0.5 + 0.5 * elev;
    const arr = this.posArr;
    arr[this.pi++] = x1 - this.ox;
    arr[this.pi++] = elev;
    arr[this.pi++] = z1 - this.oz;
    arr[this.pi++] = x - this.ox;
    arr[this.pi++] = elev + BARRIER_HEIGHT * PROFILE_HEIGHT_A;
    arr[this.pi++] = z - this.oz;
    arr[this.pi++] = x - this.ox;
    arr[this.pi++] = elev + BARRIER_HEIGHT * PROFILE_HEIGHT_B;
    arr[this.pi++] = z - this.oz;
    arr[this.pi++] = x1 - this.ox;
    arr[this.pi++] = elev + BARRIER_HEIGHT;
    arr[this.pi++] = z1 - this.oz;
  }

  override retire(): void {
    this.mesh.visible = false;
  }

  /** Recovered `ie.getUV()`: the proto geometry's texture coordinates. */
  static getUV(): number[] {
    const uvs: number[] = [];
    for (let e = 0; e < protoCapacity; e++) {
      uvs.push(e, 0, e, PROFILE_HEIGHT_A, e, PROFILE_HEIGHT_B, e, UV_TOP);
    }
    return uvs;
  }

  /** Recovered `ie.getGeo()`: builds the proto geometry once; later meshes get clones. */
  static getGeo(): BufferGeometry {
    if (cachedGeometry !== null && cachedCapacity == protoCapacity) return cachedGeometry.clone();
    const geometry = new BufferGeometry();
    geometry.setIndex(OffWorldBarrierSegment.getIndex());
    const position = new BufferAttribute(new Float32Array(protoCapacity * 3 * 4), 3);
    geometry.setAttribute("position", position);
    position.setUsage(DynamicDrawUsage);
    const uv = new BufferAttribute(new Float32Array(OffWorldBarrierSegment.getUV()), 2);
    geometry.setAttribute("uv", uv);
    uv.setUsage(DynamicDrawUsage);
    cachedGeometry = geometry;
    cachedCapacity = protoCapacity;
    return geometry;
  }

  /** Recovered `ie.getIndex()`: six triangles join each section to the next. */
  static getIndex(): number[] {
    const indices: number[] = [];
    for (let D = 0; D < protoCapacity; D++) {
      const e = D * 4;
      const n = e + 1;
      const r = e + 2;
      const h = e + 3;
      const d = (D + 1) * 4;
      const m = d + 1;
      const v = d + 2;
      const N = d + 3;
      indices.push(e, n, d, n, m, d, n, r, m, r, v, m, r, h, v, h, N, v);
    }
    return indices;
  }
}

/**
 * Recovered `uo extends A2`: the Off-World barrier generator. A run starts
 * on the downhill side (`h < 0`) where the fall is steep — or gentler with
 * the road bending with it — and continues while the barrier test holds.
 */
export class OffWorldBarrierGenerator extends WallGenerator {
  readonly typeID = OFFWORLD_BARRIER_TYPE;

  protected override generate(node: RoadNode): WallSegment | null {
    const prev = this.prev!;
    let start = node.prev!;
    let end = node.next!;
    for (
      ;
      this.test(start) && start.prev && start.i > prev.endNode.i && end.i - start.i < WALL_MAX_BACKTRACK;

    ) {
      start = start.prev;
    }
    for (start.i - prev.endNode.i < WALL_MIN_GAP && (start = prev.endNode); this.test(end) && end.i - start.i < WALL_MAX_LENGTH; ) {
      end = end.next!;
    }
    const segment = new WallSegment(
      start,
      end,
      OFFWORLD_BARRIER_TYPE,
      (this.ctx.roadWidth.roadWidth + BARRIER_EDGE_OFFSET) * this.side,
    );
    if (prev.endNode.i == start.i && prev.type == segment.type) {
      prev.contiguousEnd = true;
      segment.contiguousStart = true;
      segment.distance = prev.distance;
    }
    return segment;
  }

  protected override testGenLeft(node: RoadNode): boolean {
    // `t.lWallDist == null` in the original; the reconstruction's RoadNode initialises it to 0.
    return (
      !node.lWallDist &&
      node.i >= this.prevLeft!.endNode.i &&
      node.h < 0 &&
      (node.g < -GENERATE_GRADIENT || (node.g < -1 && node.da > GENERATE_SLOPE))
    );
  }

  protected override testGenRight(node: RoadNode): boolean {
    return (
      !node.rWallDist &&
      node.i >= this.prevRight!.endNode.i &&
      node.h < 0 &&
      (node.g > GENERATE_GRADIENT || (node.g > 1 && node.da < -GENERATE_SLOPE))
    );
  }

  protected override testLeft(node: RoadNode): boolean {
    return (
      (node.h < 0 && node.g < -CONTINUE_GRADIENT) ||
      (node.g < -0.5 && node.da < -CONTINUE_SLOPE) ||
      node.h < LOW_HEIGHT
    );
  }

  protected override testRight(node: RoadNode): boolean {
    return (
      (node.h < 0 && node.g > CONTINUE_GRADIENT) ||
      (node.g > 0.5 && node.da > CONTINUE_SLOPE) ||
      node.h < LOW_HEIGHT
    );
  }
}

/** Recovered `initWalls`' wall config: one class (the barrier), one generator. */
export function createOffWorldWallConfig(): WallConfig {
  return {
    classes: [{ id: OFFWORLD_BARRIER_TYPE, label: "Barrier", class: OffWorldBarrierSegment }],
    generators: [OffWorldBarrierGenerator],
  };
}
