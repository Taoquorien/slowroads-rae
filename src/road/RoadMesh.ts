import { Group, type Material } from "three";
import type { RoadNode } from "./RoadNode";
import type { RoadPath } from "./RoadPath";
import { RoadSegment, RoadSegmentBase } from "./RoadSegment";

/**
 * Road surface controller.
 *
 * Evidence: the recovered controller `Qr`
 * (`SettingsManager.a31845d6.js:15294-15360`) that the `HILLS` scene builds in
 * `initRoad()` (15730-15734). It pools three segments (`prevSeg`, `curSeg`,
 * `nextSeg`) and walks a lookahead node that trails the vehicle by up to
 * `2 * nodeCount` midline nodes:
 *
 * - `curSeg` grows one span per `update()` call, following the lookahead;
 * - when it holds `nodeCount` spans it is finalised and becomes `prevSeg`,
 *   the old `prevSeg` stays in the scene as `nextSeg`, and the old `nextSeg`
 *   starts a new life at the lookahead node;
 * - every `nodeCount` vehicle nodes `prevSeg` switches to the fine index
 *   range and `curSeg` back to the coarse one.
 *
 * `nodeCount` is the recovered `ROAD_NODES` (the view-distance preset's
 * `roadNodes`: 20 / 25 / 30 / 35 / 40). The scene's `initRoad()` queues
 * `init` as a blocking job and `load` on the background lane; `init` starts
 * the first segment at the head of the chain and each `load` call advances
 * one `update()` until the lookahead is `nodeCount` nodes ahead of the
 * vehicle.
 *
 * The Driftmas scene's SimpleRoad (`Wn`, `SettingsManager.a31845d6.js:9966-10032`)
 * is the same controller with its own segment class; it is used by passing
 * that class through `createSegment`.
 */
export class RoadMesh {
  /** Recovered `container`: the group the scene adds. */
  readonly mesh = new Group();
  private lookaheadNode!: RoadNode;
  private nextSwapIndex = 0;
  private prevSeg: RoadSegmentBase;
  private curSeg: RoadSegmentBase;
  private nextSeg: RoadSegmentBase;
  private readonly nodeCount: number;

  constructor(
    private readonly path: RoadPath,
    material: Material,
    nodeCount: number,
    createSegment: (count: number, material: Material, width: number) => RoadSegmentBase = (count, mat, width) =>
      new RoadSegment(count, mat, width),
  ) {
    this.nodeCount = nodeCount;
    this.mesh.matrixAutoUpdate = false;
    // Recovered: constructing a segment resets the shared V coordinate.
    this.prevSeg = createSegment(nodeCount, material, path.config.halfWidth);
    this.mesh.add(this.prevSeg.mesh);
    this.curSeg = createSegment(nodeCount, material, path.config.halfWidth);
    this.mesh.add(this.curSeg.mesh);
    this.nextSeg = createSegment(nodeCount, material, path.config.halfWidth);
    this.mesh.add(this.nextSeg.mesh);
  }

  /** Recovered `init`: the first segment starts at the head of the chain. */
  init(): boolean {
    let node = this.path.vehicleNode;
    while (node.prev) node = node.prev;
    this.lookaheadNode = node;
    this.nextSwapIndex = this.lookaheadNode.i + this.nodeCount / 2;
    this.curSeg.initGeneration(this.lookaheadNode);
    return true;
  }

  /** Recovered `load`: one `update()` per call until the lookahead is `nodeCount` nodes ahead. */
  load(): boolean {
    this.update();
    return this.lookaheadNode.i >= this.path.vehicleIndex + this.nodeCount;
  }

  /** Recovered `update`, called once per frame. */
  update(): void {
    const vehicleIndex = this.path.vehicleIndex;
    if (this.lookaheadNode.i < vehicleIndex + this.nodeCount * 2 && this.lookaheadNode.next) {
      this.lookaheadNode = this.lookaheadNode.next;
    }
    if (this.lookaheadNode.i > this.curSeg.node.i && this.curSeg.genNext()) {
      this.curSeg.finalise(vehicleIndex);
      const recycled = this.nextSeg;
      this.nextSeg = this.prevSeg;
      this.prevSeg = this.curSeg;
      this.curSeg = recycled;
      this.curSeg.initGeneration(this.lookaheadNode);
    }
    if (vehicleIndex >= this.nextSwapIndex) {
      this.prevSeg.upgrade();
      this.curSeg.downgrade();
      this.nextSwapIndex += this.nodeCount;
    }
  }

  dispose(): void {
    this.mesh.clear();
    this.prevSeg.destroy();
    this.curSeg.destroy();
    this.nextSeg.destroy();
  }
}
