import { Sphere } from "three";
import type { BufferGeometry, Material, Mesh, Vector3 } from "three";
import type { LoadQueue } from "../../terrain/tiles/LoadQueue";
import type { RoadWidthConstants } from "../../config/GraphicsSettings";
import type { RoadNode } from "../RoadNode";
import type { RoadPath } from "../RoadPath";
import type { RoadsideObjectManager } from "./RoadsideObjects";
import type { WallMaterials } from "./WallMaterials";

/**
 * Shared types of the roadside wall system — the recovered `op` (`j1`),
 * `Z1`, `B2` and `A2` (`SettingsManager.a31845d6.js:12719-12845`).
 *
 * The wall controller walks the road one node at a time. At every node each
 * generator is asked, per side, whether a wall segment starts here; a segment
 * is a run of nodes with a wall type and a signed distance from the centre
 * line. The controller turns segments into pooled segment objects, which draw
 * themselves a span at a time.
 */

/** Recovered `op` (`j1`): the wall types, in the order of the class pools. */
export enum WallType {
  BridgeWall = 0,
  SeaWall = 1,
  Barrier = 2,
  Fence = 3,
  Drystone = 4,
}

/** Recovered `xs` (`M1`): the longest run of nodes one segment covers. */
export const WALL_MAX_LENGTH = 30;
/** Recovered `ap` (`Wi`): the shortest run a barrier or fence may have. */
export const WALL_MIN_BARRIER = 3;
/** Recovered `Co` (`$3`): a segment starting this close to the previous one continues it. */
export const WALL_MIN_GAP = 4;
/** Recovered `Jn` (`Y3`): how far back a segment may reach for its start. */
export const WALL_MAX_BACKTRACK = WALL_MAX_LENGTH / 2 - WALL_MIN_GAP;

/** Recovered `Tr`: road height below which a sea wall segment may start. */
export const SEA_WALL_START_ELEVATION = 3;
/** Recovered `up` (`y4`): the height that separates sea walls from barriers. */
export const SEA_WALL_ELEVATION = 4;
/** Recovered `_7`: the cross slope that calls for a sea wall. */
export const SEA_WALL_GRADIENT = 0.3;
/** Recovered `j7`: the height offset below which a sea wall is called for. */
export const SEA_WALL_HEIGHT_OFFSET = 1;

/** Everything the wall system reads from the scene. */
export interface WallContext {
  /** Recovered `I`. */
  road: RoadPath;
  /** Recovered `V`. */
  loadQueue: LoadQueue;
  /** Recovered `X.detail`. */
  detail: number;
  /** Recovered `g0` plus the barrier and sea wall constants derived from it. */
  roadWidth: RoadWidthConstants;
  /** Recovered `x0`. */
  terrain: { getRoadsideHeight(x: number, z: number, node: RoadNode, fine?: boolean): number };
  materials: WallMaterials;
  /** Recovered `Z0`. */
  objects: RoadsideObjectManager;
}

/** Recovered `Z1`: one wall segment. */
export class WallSegment {
  /** The segment object drawing this segment (`i.obj`). */
  obj: WallSegmentObject | null = null;
  /** Nodes covered: `endNode.i - startNode.i`. */
  readonly length: number;
  /** True when the previous segment of the same type ends where this one starts. */
  contiguousStart = false;
  /** True when the next segment of the same type starts where this one ends. */
  contiguousEnd = false;

  constructor(
    public startNode: RoadNode,
    public endNode: RoadNode,
    public type: number,
    public distance: number,
  ) {
    this.length = endNode.i - startNode.i;
  }

  copy(other: WallSegment): void {
    this.startNode = other.startNode;
    this.endNode = other.endNode;
    this.type = other.type;
    this.distance = other.distance;
    (this as { length: number }).length = other.length;
    this.contiguousStart = other.contiguousStart;
    this.contiguousEnd = other.contiguousEnd;
  }
}

/** Recovered `B2.bounds`. */
export interface SegmentBounds {
  maxX: number;
  minX: number;
  maxY: number;
  minY: number;
  maxZ: number;
  minZ: number;
}

/**
 * The bounds update every segment class runs at the top of `drawNextNode`:
 * the first call of a segment resets the box, later calls grow it. Positions
 * are mesh-local, so they are relative to the segment's origin.
 */
export function updateSegmentBounds(
  bounds: SegmentBounds,
  p: Vector3,
  ox: number,
  oz: number,
  reset: boolean,
): void {
  if (reset) {
    bounds.maxX = p.x - ox;
    bounds.minX = p.x - ox;
    bounds.maxY = p.y;
    bounds.minY = p.y;
    bounds.maxZ = p.z - oz;
    bounds.minZ = p.z - oz;
  } else {
    bounds.maxX = Math.max(bounds.maxX, p.x - ox);
    bounds.minX = Math.min(bounds.minX, p.x - ox);
    bounds.maxY = Math.max(bounds.maxY, p.y);
    bounds.minY = Math.min(bounds.minY, p.y);
    bounds.maxZ = Math.max(bounds.maxZ, p.z - oz);
    bounds.minZ = Math.min(bounds.minZ, p.z - oz);
  }
}

/** Recovered `B2`: a pooled object that draws one segment at a time. */
export abstract class WallSegmentObject {
  readonly boundingSphere = new Sphere();
  readonly bounds: SegmentBounds = { maxX: 0, minX: 0, maxY: 0, minY: 0, maxZ: 0, minZ: 0 };
  seg!: WallSegment;
  drawNode: RoadNode | null = null;
  drawnNode = 0;
  abstract readonly mesh: Mesh<BufferGeometry, Material>;

  constructor(protected readonly ctx: WallContext) {}

  computeBoundingSphere(): void {
    const { minX, maxX, minY, maxY, minZ, maxZ } = this.bounds;
    const centre = this.boundingSphere.center;
    centre.x = (minX + maxX) / 2;
    centre.y = (minY + maxY) / 2;
    centre.z = (minZ + maxZ) / 2;
    this.boundingSphere.radius =
      Math.sqrt((maxX - minX) * (maxX - minX) + (maxY - minY) * (maxY - minY) + (maxZ - minZ) * (maxZ - minZ)) / 2 + 10;
  }

  /** Starts a segment; false when more nodes remain to be drawn. */
  abstract drawSegment(seg: WallSegment): boolean;
  /** Draws the next node of the current segment; true once it is complete. */
  abstract drawNextNode(): boolean;
  postProcess(): void {}
  retire(): void {
    this.drawNode = null;
  }
  destroy(): void {
    this.drawNode = null;
    this.mesh?.geometry.dispose();
  }
}

/** Recovered `A2`: generates segments on one side of the road at a time. */
export abstract class WallGenerator {
  prevRight: WallSegment | null;
  prevLeft: WallSegment | null;
  /** Scratch: the side test of the current call. */
  test!: (node: RoadNode, strict?: boolean) => boolean;
  /** Scratch: the previous segment on the side being generated. */
  prev!: WallSegment | null;
  /** Scratch: `-1` on the left, `1` on the right. */
  side = 0;
  /** Scratch: the segment the current call produced. */
  seg: WallSegment | null = null;

  constructor(
    protected readonly ctx: WallContext,
    node: RoadNode,
  ) {
    this.prevRight = new WallSegment(node, node, -1, 0);
    this.prevLeft = new WallSegment(node, node, -1, 0);
  }

  generateLeft(node: RoadNode): WallSegment | null {
    this.test = this.testLeft;
    this.prev = this.prevLeft;
    this.side = -1;
    this.seg = null;
    if ((!this.prev || node.i > this.prev.endNode.i) && this.testGenLeft(node)) {
      this.seg = this.generate(node);
      if (this.seg) this.prevLeft = this.seg;
    }
    return this.seg;
  }

  generateRight(node: RoadNode): WallSegment | null {
    this.test = this.testRight;
    this.prev = this.prevRight;
    this.side = 1;
    this.seg = null;
    if ((!this.prev || node.i > this.prev.endNode.i) && this.testGenRight(node)) {
      this.seg = this.generate(node);
      if (this.seg) this.prevRight = this.seg;
    }
    return this.seg;
  }

  protected testGenLeft(_node: RoadNode): boolean {
    return false;
  }

  protected testGenRight(_node: RoadNode): boolean {
    return false;
  }

  protected generate(_node: RoadNode): WallSegment | null {
    return null;
  }

  protected abstract testLeft(node: RoadNode, strict?: boolean): boolean;
  protected abstract testRight(node: RoadNode, strict?: boolean): boolean;
}

/** The constructor a pooled segment class must have. */
export type WallSegmentClass = new (ctx: WallContext, seg: WallSegment | null) => WallSegmentObject;

/** The constructor a generator must have. */
export type WallGeneratorClass = new (ctx: WallContext, node: RoadNode) => WallGenerator;

/** Recovered `wallConfig`. */
export interface WallConfig {
  classes: Array<{ id: WallType; label: string; class: WallSegmentClass }>;
  generators: WallGeneratorClass[];
}
