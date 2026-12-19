import { Group } from "three";
import type { Mesh } from "three";
import type { RoadNode } from "../RoadNode";
import { WallGenerator, WallSegment, WallSegmentObject } from "./WallTypes";
import type { WallConfig, WallContext, WallSegmentClass } from "./WallTypes";

/**
 * Wall controller — the recovered `E9`
 * (`SettingsManager.a31845d6.js:12543-12718`).
 *
 * The controller keeps three horizons, measured in midline nodes ahead of the
 * vehicle: generation (`y5`), drawing (`I5`) and retirement behind the last
 * node of an active segment (`T7`). Generation runs one node per call and asks
 * every generator, per side, for a segment; drawing turns queued segments into
 * pooled objects; retirement hides and pools objects the vehicle has passed.
 *
 * Segments that need more than one call to draw (`drawSegment` returns false)
 * go to a staged list, which advances one node per call. During loading the
 * `load` job interleaves all three so the road ahead is built before the
 * loading screen lifts.
 */

/** Recovered `a_4` (`sn`): the static-route flag; false in the shipped game. */
const STATIC_ROUTE = false;

/** Recovered module state `y5`, `I5`, `T7` and `Tt`. */
let generationLead = 100;
let drawLead = 20;
let retireLag = 20;
let segmentClasses: WallSegmentClass[] = [];

export class WallController {
  readonly container = new Group();
  private pools: WallSegmentObject[][] = [];
  private readonly segments: WallSegment[] = [];
  private readonly activeSegments: WallSegment[] = [];
  private readonly generators: WallGenerator[] = [];
  private readonly stagedSegments: WallSegmentObject[] = [];
  private genIndex = 0;
  private genNode!: RoadNode;
  private genNodeLeft!: RoadNode;
  private genNodeRight!: RoadNode;
  private renderIndex = 0;
  private lastSeenIndex = -1;

  constructor(
    private readonly ctx: WallContext,
    private readonly config: WallConfig,
    generationHorizon = 100,
    drawHorizon = 20,
    retireHorizon = 20,
  ) {
    generationLead = generationHorizon;
    drawLead = drawHorizon;
    retireLag = retireHorizon;
    this.container.matrixAutoUpdate = false;
    segmentClasses = config.classes.map((entry) => entry.class);
    this.initPools();
  }

  destroy(): void {
    this.container.traverse((child) => {
      if ((child as Mesh).isMesh) (child as Mesh).geometry.dispose();
    });
    while (this.container.children.length) this.container.remove(this.container.children[0]!);
    for (const pool of this.pools) {
      for (const object of pool) object.destroy();
    }
  }

  /** Starts generation from the road's head and queues the loading job. */
  initialise(): boolean {
    const road = this.ctx.road;
    this.genNode = road.head.next!;
    this.genIndex = this.genNode.i;
    this.renderIndex = road.vehicleIndex;
    this.genNodeLeft = this.genNode;
    this.genNodeRight = this.genNode;
    this.generators.length = 0;
    for (const Generator of this.config.generators) this.generators.push(new Generator(this.ctx, this.genNode));
    this.ctx.loadQueue.addJob(this.load.bind(this), 0, "initWalls", "Walls");
    return true;
  }

  /** One step of the loading job: generate, then draw, then advance staged segments. */
  private load(): boolean {
    const vehicleIndex = this.ctx.road.vehicleIndex;
    if (this.genIndex < vehicleIndex + generationLead) {
      this.updateGeneration();
      return false;
    }
    if (this.segments.length > 0 && vehicleIndex + drawLead >= this.segments[0]!.startNode.i) {
      this.drawNextSegment();
      return false;
    }
    if (this.stagedSegments.length) {
      this.updateStaged();
      return false;
    }
    return true;
  }

  private initPools(): void {
    this.pools = [];
    for (const SegmentClass of segmentClasses) {
      const object = new SegmentClass(this.ctx, null);
      this.container.add(object.mesh);
      this.pools.push([object]);
    }
  }

  /** Not called by the game; kept because the original declares it. */
  handleMidlineReset(): void {
    const tail = this.ctx.road.tail;
    if (tail.i < this.genNodeLeft.i || tail.i < this.genNodeRight.i) {
      console.error("Wall controller must handle reset gracefully");
      this.genNodeLeft = tail;
      this.genNodeRight = tail;
      this.renderIndex = tail.i;
    }
  }

  private updateGeneration(): void {
    const road = this.ctx.road;
    if (!(this.genIndex >= road.vehicleIndex + generationLead || STATIC_ROUTE)) {
      this.genIndex++;
      if (this.genNodeLeft.next && this.genNodeLeft.i < this.genIndex) {
        this.genNodeLeft = this.genNodeLeft.next;
        this.checkGenerateLeftSegment();
      }
      if (this.genNodeRight.next && this.genNodeRight.i < this.genIndex) {
        this.genNodeRight = this.genNodeRight.next;
        this.checkGenerateRightSegment();
      }
      // The head node is behind the vehicle; its wall flags must not persist.
      const head = road.head as { lWallDist?: number; rWallDist?: number; wallSide?: number };
      delete head.lWallDist;
      delete head.rWallDist;
      delete head.wallSide;
    }
  }

  update(): void {
    this.updateGeneration();
    for (
      ;
      this.segments.length > 0 && this.ctx.road.vehicleIndex + drawLead >= this.segments[0]!.startNode.i;

    ) {
      this.drawNextSegment();
    }
    const vehicleIndex = this.ctx.road.vehicleIndex;
    if (this.lastSeenIndex < vehicleIndex && this.activeSegments.length) {
      // Recovered loop: `vehicleIndex > active[0].endNode.i + T7 &&
      // (retireSegment(active.shift()), active.length != 0)`. The length test
      // has to come first: retiring the last active segment leaves the list
      // empty, and reading `active[0].endNode` then threw and took the scene
      // update down with it.
      while (
        this.activeSegments.length != 0 &&
        vehicleIndex > this.activeSegments[0]!.endNode.i + retireLag
      ) {
        this.retireSegment(this.activeSegments.shift()!);
      }
      this.lastSeenIndex = vehicleIndex;
    }
    this.updateStaged();
  }

  private updateStaged(): void {
    if (this.stagedSegments.length && this.stagedSegments[0]!.drawNextNode()) this.stagedSegments.shift();
  }

  private checkGenerateLeftSegment(): void {
    for (const generator of this.generators) this.addLeftSegment(generator.generateLeft(this.genNodeLeft));
  }

  private checkGenerateRightSegment(): void {
    for (const generator of this.generators) this.addRightSegment(generator.generateRight(this.genNodeRight));
  }

  /** Records the right wall distance on every node the segment covers. */
  private addRightSegment(segment: WallSegment | null): void {
    if (!segment) return;
    let node = segment.startNode;
    for (; node.i < segment.endNode.i; node = node.next!) {
      if (!node.rWallDist || node.rWallDist > segment.distance) {
        node.rWallDist = segment.distance;
        node.wallSide = -1;
        if (node.lWallDist) node.wallSide = 0;
      }
    }
    this.segments.push(segment);
  }

  /** Records the left wall distance (stored positive) on every node the segment covers. */
  private addLeftSegment(segment: WallSegment | null): void {
    if (!segment) return;
    let node = segment.startNode;
    for (; node.i < segment.endNode.i; node = node.next!) {
      if (!node.lWallDist || node.lWallDist > -segment.distance) {
        node.lWallDist = -segment.distance;
        node.wallSide = 1;
        if (node.rWallDist) node.wallSide = 0;
      }
    }
    this.segments.push(segment);
  }

  private getSegmentObject(type: number): WallSegmentObject {
    const pool = this.pools[type]!;
    if (pool.length) return pool.pop()!;
    const object = new segmentClasses[type]!(this.ctx, null);
    this.container.add(object.mesh);
    return object;
  }

  private drawNextSegment(): void {
    const segment = this.segments.shift()!;
    const object = this.getSegmentObject(segment.type);
    if (!object.drawSegment(segment)) this.stagedSegments.push(object);
    segment.obj = object;
    this.activeSegments.push(segment);
  }

  private retireSegment(segment: WallSegment): void {
    segment.obj!.retire();
    this.pools[segment.type]!.push(segment.obj!);
  }

  disable(): void {
    this.container.visible = false;
  }

  enable(): void {
    this.container.visible = true;
  }
}
