import type { RoadNode } from "../RoadNode";
import { BARRIER_MIN_ELEVATION } from "./BarrierSegment";
import {
  SEA_WALL_ELEVATION,
  SEA_WALL_GRADIENT,
  SEA_WALL_HEIGHT_OFFSET,
  SEA_WALL_START_ELEVATION,
  WALL_MAX_BACKTRACK,
  WALL_MAX_LENGTH,
  WALL_MIN_BARRIER,
  WALL_MIN_GAP,
  WallGenerator,
  WallSegment,
  WallType,
} from "./WallTypes";
import type { WallContext } from "./WallTypes";

/**
 * Wall generators — the recovered `Or` (bridge wall), `Er` (sea wall), `Nr`
 * (barrier and fence) and `jr` (drystone)
 * (`SettingsManager.a31845d6.js:13276-13340, 13598-13686, 13941-14012`).
 *
 * A generator is asked at every node, per side, whether a segment starts
 * there. `generate` then walks back to the run's first node and forward to its
 * last, so a segment can begin up to `WALL_MAX_BACKTRACK` nodes before the
 * node that triggered it. A segment that starts within `WALL_MIN_GAP` of the
 * previous one continues it: both are marked contiguous and share a distance,
 * so the join has no end ramp.
 */

/** Recovered `Or`: parapets along bridge decks. */
export class BridgeWallGenerator extends WallGenerator {
  readonly typeID = WallType.BridgeWall;

  protected override generate(node: RoadNode): WallSegment | null {
    const prev = this.prev!;
    let start = node.prev!;
    let end = node.next!;
    for (; this.test(start) && start.prev && start.i > prev.endNode.i && end.i - start.i < WALL_MAX_BACKTRACK; ) {
      start = start.prev;
    }
    for (start.i - prev.endNode.i < WALL_MIN_GAP && (start = prev.endNode); this.test(end) && end.i - start.i < WALL_MAX_LENGTH; ) {
      end = end.next!;
    }
    const segment = new WallSegment(start, end, this.typeID, this.ctx.roadWidth.roadWidth * this.side);
    if (prev.endNode.i == start.i && prev.type == segment.type) {
      prev.contiguousEnd = true;
      segment.contiguousStart = true;
      segment.distance = prev.distance;
    }
    return segment;
  }

  protected override testGenLeft(node: RoadNode): boolean {
    return node.bridge;
  }

  protected override testGenRight(node: RoadNode): boolean {
    return node.bridge;
  }

  protected override testLeft(node: RoadNode): boolean {
    return node.bridge;
  }

  protected override testRight(node: RoadNode): boolean {
    return node.bridge;
  }
}

/** Recovered `Er`: sea walls where the road runs low beside the water. */
export class SeaWallGenerator extends WallGenerator {
  readonly typeID = WallType.SeaWall;

  protected override generate(node: RoadNode): WallSegment | null {
    const prev = this.prev!;
    let start = node;
    for (; this.test(start) && start.prev && start.i > prev.endNode.i && node.i - start.i < WALL_MAX_BACKTRACK; ) {
      start = start.prev;
    }
    for (start.i - prev.endNode.i < WALL_MIN_GAP && (start = prev.endNode); this.test(node) && node.i - start.i < WALL_MAX_LENGTH; ) {
      node = node.next!;
    }
    const segment = new WallSegment(start, node, this.typeID, (this.ctx.roadWidth.roadWidth + this.ctx.roadWidth.barrierClearance) * this.side);
    if (prev.endNode.i == start.i && prev.type == segment.type) {
      prev.contiguousEnd = true;
      segment.contiguousStart = true;
      segment.distance = prev.distance;
    }
    return segment;
  }

  protected override testGenLeft(node: RoadNode): boolean {
    return node.i >= this.prevLeft!.endNode.i && this.testLeft(node) && this.testGen(node);
  }

  protected override testGenRight(node: RoadNode): boolean {
    return node.i >= this.prevRight!.endNode.i && this.testRight(node) && this.testGen(node);
  }

  /** A run may only start low, or where it continues a previous run. */
  private testGen(node: RoadNode): boolean {
    return node.p.y <= SEA_WALL_START_ELEVATION || (node.i == this.prev!.endNode.i && node.p.y < SEA_WALL_ELEVATION);
  }

  protected override testLeft(node: RoadNode): boolean {
    return !node.bridge && node.p.y < SEA_WALL_ELEVATION && (node.g < -SEA_WALL_GRADIENT || node.h < -SEA_WALL_HEIGHT_OFFSET);
  }

  protected override testRight(node: RoadNode): boolean {
    return !node.bridge && node.p.y < SEA_WALL_ELEVATION && (node.g > SEA_WALL_GRADIENT || node.h < -SEA_WALL_HEIGHT_OFFSET);
  }
}

/**
 * Recovered `Nr`: barriers on steep cross slopes and on the outside of
 * curves; at detail 2 and above it lays a fence instead.
 */
export class BarrierGenerator extends WallGenerator {
  readonly fenceID = WallType.Fence;
  readonly typeID = WallType.Barrier;

  protected override generate(node: RoadNode): WallSegment | null {
    const prev = this.prev!;
    let start = node;
    for (; this.test(start) && start.prev && start.i > prev.endNode.i && node.i - start.i < WALL_MAX_BACKTRACK; ) {
      start = start.prev;
    }
    for (start.i - prev.endNode.i < WALL_MIN_GAP && (start = prev.endNode); this.test(node) && node.i - start.i < WALL_MAX_LENGTH; ) {
      node = node.next!;
    }
    if (node.i - start.i < WALL_MIN_BARRIER) return null;
    let type = this.typeID;
    if (this.ctx.detail > 1 && (start.i % 2 == 0 || (prev.endNode.i == start.i && prev.type == this.fenceID))) {
      type = this.fenceID;
    }
    const segment = new WallSegment(start, node, type, (this.ctx.roadWidth.roadWidth + this.ctx.roadWidth.barrierDist) * this.side);
    if (prev.endNode.i == start.i && prev.type == segment.type) {
      prev.contiguousEnd = true;
      segment.contiguousStart = true;
      segment.distance = prev.distance;
    }
    return segment;
  }

  protected override testGenLeft(node: RoadNode): boolean {
    const w = this.ctx.roadWidth;
    return (
      !node.bridge &&
      node.p.y > SEA_WALL_ELEVATION &&
      node.i >= this.prevLeft!.endNode.i &&
      (node.g < -w.barrierGradientThreshold || (node.g < 0 && node.da > w.barrierMaint && node.h < 0.6))
    );
  }

  protected override testGenRight(node: RoadNode): boolean {
    const w = this.ctx.roadWidth;
    return (
      !node.bridge &&
      node.p.y > SEA_WALL_ELEVATION &&
      node.i >= this.prevRight!.endNode.i &&
      (node.g > w.barrierGradientThreshold || (node.g > 0 && node.da < -w.barrierMaint && node.h < 0.6))
    );
  }

  protected override testLeft(node: RoadNode): boolean {
    const w = this.ctx.roadWidth;
    return (
      !node.bridge &&
      node.p.y > SEA_WALL_ELEVATION &&
      node.p.y > BARRIER_MIN_ELEVATION &&
      (node.g < -w.barrierGradientMaint || (node.g < 0.1 && node.da < -w.barrierLanding && node.h < 0.6))
    );
  }

  protected override testRight(node: RoadNode): boolean {
    const w = this.ctx.roadWidth;
    return (
      !node.bridge &&
      node.p.y > SEA_WALL_ELEVATION &&
      node.p.y > BARRIER_MIN_ELEVATION &&
      (node.g > w.barrierGradientMaint || (node.g > -0.1 && node.da > w.barrierLanding && node.h < 0.6))
    );
  }
}

/**
 * Recovered `jr`: drystone walls along the nodes the field system flagged
 * (`dswl` / `dswr`). Runs longer than `WALL_MAX_LENGTH` are cut; the node
 * after the cut is remembered so the next call continues the run there.
 */
export class DrystoneGenerator extends WallGenerator {
  readonly typeID = WallType.Drystone;
  lastExceededIndexRight = -100;
  lastExceededIndexLeft = -100;

  constructor(ctx: WallContext, node: RoadNode) {
    super(ctx, node);
    this.prevRight = null;
    this.prevLeft = null;
  }

  protected override generate(node: RoadNode): WallSegment | null {
    let start = node;
    for (; start.prev && this.test(start.prev) && (!this.prev || start.i > this.prev.endNode.i); ) {
      start = start.prev;
    }
    for (
      this.prev && start.i - this.prev.endNode.i < WALL_MIN_GAP && (start = this.prev.endNode);
      this.test(node, true) && node.i - start.i < WALL_MAX_LENGTH;

    ) {
      node = node.next!;
    }
    if (this.test(node, true) && node.i - start.i == WALL_MAX_LENGTH) {
      if (this.side < 0) this.lastExceededIndexLeft = node.i;
      else this.lastExceededIndexRight = node.i;
    }
    const segment = new WallSegment(start, node, this.typeID, this.side < 0 ? start.dswl : start.dswr);
    if (this.prev && this.prev.endNode.i == start.i && this.prev.type == segment.type) {
      this.prev.contiguousEnd = true;
      segment.contiguousStart = true;
      segment.distance = this.prev.distance;
    }
    return segment;
  }

  protected override testGenLeft(node: RoadNode): boolean {
    return (!this.prevLeft || node.i >= this.prevLeft.endNode.i) && this.testLeft(node);
  }

  protected override testGenRight(node: RoadNode): boolean {
    return (!this.prevRight || node.i >= this.prevRight.endNode.i) && this.testRight(node);
  }

  /** `strict` ignores the continuation node remembered from a cut run. */
  protected override testLeft(node: RoadNode, strict = false): boolean {
    return !!node.dswl || (!strict && node.i == this.lastExceededIndexLeft + 1);
  }

  protected override testRight(node: RoadNode, strict = false): boolean {
    return !!node.dswr || (!strict && node.i == this.lastExceededIndexRight + 1);
  }
}
