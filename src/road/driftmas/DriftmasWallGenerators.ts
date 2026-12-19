import { DRIFTMAS_WALL_TYPE } from "../../config/DriftmasConfig";
import type { RoadNode } from "../RoadNode";
import { WallSegment } from "../walls/WallTypes";
import { DriftmasWallGenerator } from "./DriftmasWallContext";

/**
 * Driftmas wall generators — the recovered `Wo` (bridge wall), `Xo` (sea
 * wall), `Go` (barrier and fence) and `$o` (drystone)
 * (`SettingsManager.a31845d6.js:31721-31787, 32044-32130, 32377-32423`).
 *
 * A generator is asked at every node, per side, whether a segment starts
 * there. `generate` then walks back to the run's first node and forward to its
 * last, so a segment can begin up to `wallLengthBackfill` nodes before the
 * node that triggered it. A segment that starts within `minWallGap` of the
 * previous one continues it: both are marked contiguous and share a distance,
 * so the join has no end ramp.
 *
 * The thresholds are the module-level values of the original's config module
 * (`DriftmasMidlineGenerator.13fc1bad.js:5403-5425`, set by `nn` and `rn`),
 * which the scene's `DriftmasConfig` holds. `$o.testGen` (line 32414) has no
 * call site.
 */

/** Recovered `Bo`: road height below which a sea wall run may start. */
const SEA_WALL_START_ELEVATION = 3;
/** Recovered `f8`: the cross slope that calls for a sea wall. */
const SEA_WALL_GRADIENT = 0.3;
/** Recovered `c8`: the height offset below which a sea wall is called for. */
const SEA_WALL_HEIGHT_OFFSET = 1;
/** Recovered `p8`: road height below which a barrier run ends. */
const BARRIER_MIN_ELEVATION = 3;

/** Recovered `Wo`: parapets along bridge decks. */
export class DriftmasBridgeWallGenerator extends DriftmasWallGenerator {
  readonly typeID = DRIFTMAS_WALL_TYPE.BridgeWall;

  protected override generate(node: RoadNode): WallSegment | null {
    const config = this.driftmas.config;
    const prev = this.prev!;
    let start = node.prev!;
    let end = node.next!;
    for (
      ;
      this.test(start) && start.prev && start.i > prev.endNode.i && end.i - start.i < config.wallLengthBackfill;
    ) {
      start = start.prev;
    }
    for (
      start.i - prev.endNode.i < config.minWallGap && (start = prev.endNode);
      this.test(end) && end.i - start.i < config.maxWallLength;
    ) {
      end = end.next!;
    }
    const segment = new WallSegment(start, end, this.typeID, config.roadWidth * this.side);
    if (prev.endNode.i == start.i && prev.type == segment.type) {
      prev.contiguousEnd = true;
      segment.contiguousStart = true;
      segment.distance = prev.distance;
    }
    return segment;
  }

  public override testGenLeft(node: RoadNode): boolean {
    return node.bridge;
  }

  public override testGenRight(node: RoadNode): boolean {
    return node.bridge;
  }

  public override testLeft(node: RoadNode): boolean {
    return node.bridge;
  }

  public override testRight(node: RoadNode): boolean {
    return node.bridge;
  }
}

/** Recovered `Xo`: sea walls where the road runs low beside the water. */
export class DriftmasSeaWallGenerator extends DriftmasWallGenerator {
  readonly typeID = DRIFTMAS_WALL_TYPE.SeaWall;

  protected override generate(node: RoadNode): WallSegment | null {
    const config = this.driftmas.config;
    const prev = this.prev!;
    let start = node;
    for (
      ;
      this.test(start) && start.prev && start.i > prev.endNode.i && node.i - start.i < config.wallLengthBackfill;
    ) {
      start = start.prev;
    }
    for (
      start.i - prev.endNode.i < config.minWallGap && (start = prev.endNode);
      this.test(node) && node.i - start.i < config.maxWallLength;
    ) {
      node = node.next!;
    }
    const segment = new WallSegment(
      start,
      node,
      this.typeID,
      (config.roadWidth + config.seawallDist) * this.side,
    );
    if (prev.endNode.i == start.i && prev.type == segment.type) {
      prev.contiguousEnd = true;
      segment.contiguousStart = true;
      segment.distance = prev.distance;
    }
    return segment;
  }

  public override testGenLeft(node: RoadNode): boolean {
    return node.i >= this.prevLeft!.endNode.i && this.testLeft(node) && this.testGen(node);
  }

  public override testGenRight(node: RoadNode): boolean {
    return node.i >= this.prevRight!.endNode.i && this.testRight(node) && this.testGen(node);
  }

  /** A run may only start low, or where it continues a previous run. */
  private testGen(node: RoadNode): boolean {
    return (
      node.p.y <= SEA_WALL_START_ELEVATION ||
      (node.i == this.prev!.endNode.i && node.p.y < this.driftmas.config.seawallElev)
    );
  }

  public override testLeft(node: RoadNode): boolean {
    return (
      !node.bridge &&
      node.p.y < this.driftmas.config.seawallElev &&
      (node.g < -SEA_WALL_GRADIENT || node.h < -SEA_WALL_HEIGHT_OFFSET)
    );
  }

  public override testRight(node: RoadNode): boolean {
    return (
      !node.bridge &&
      node.p.y < this.driftmas.config.seawallElev &&
      (node.g > SEA_WALL_GRADIENT || node.h < -SEA_WALL_HEIGHT_OFFSET)
    );
  }
}

/**
 * Recovered `Go`: barriers on steep cross slopes and on the outside of
 * curves; at detail 2 and above it lays a fence instead. In the Driftmas
 * scene both types are drawn by the same fence segment.
 */
export class DriftmasBarrierGenerator extends DriftmasWallGenerator {
  readonly fenceID: number = DRIFTMAS_WALL_TYPE.Fence;
  readonly typeID: number = DRIFTMAS_WALL_TYPE.Barrier;

  protected override generate(node: RoadNode): WallSegment | null {
    const config = this.driftmas.config;
    const prev = this.prev!;
    let start = node;
    for (
      ;
      this.test(start) && start.prev && start.i > prev.endNode.i && node.i - start.i < config.wallLengthBackfill;
    ) {
      start = start.prev;
    }
    // The run stops one node short of a span whose fine nodes are not built.
    for (
      start.i - prev.endNode.i < config.minWallGap && (start = prev.endNode);
      node.next!.nextFine && this.test(node) && node.i - start.i < config.maxWallLength;
    ) {
      node = node.next!;
    }
    if (node.i - start.i < config.minWallLength) return null;
    let type = this.typeID;
    if (
      this.driftmas.detail > 1 &&
      (start.i % 2 == 0 || (prev.endNode.i == start.i && prev.type == this.fenceID))
    ) {
      type = this.fenceID;
    }
    const segment = new WallSegment(start, node, type, (config.roadWidth + config.barrierDist) * this.side);
    if (prev.endNode.i == start.i && prev.type == segment.type) {
      prev.contiguousEnd = true;
      segment.contiguousStart = true;
      segment.distance = prev.distance;
    }
    return segment;
  }

  public override testGenLeft(node: RoadNode): boolean {
    const c = this.driftmas.config;
    return (
      !node.bridge &&
      node.p.y > c.seawallElev &&
      node.i >= this.prevLeft!.endNode.i &&
      (node.g < -c.barrierGradientThreshold ||
        (node.g < 0 && node.da > c.barrierTurnThreshold && node.h < 0.6))
    );
  }

  public override testGenRight(node: RoadNode): boolean {
    const c = this.driftmas.config;
    return (
      !node.bridge &&
      node.p.y > c.seawallElev &&
      node.i >= this.prevRight!.endNode.i &&
      (node.g > c.barrierGradientThreshold ||
        (node.g > 0 && node.da < -c.barrierTurnThreshold && node.h < 0.6))
    );
  }

  public override testLeft(node: RoadNode): boolean {
    const c = this.driftmas.config;
    return (
      !node.bridge &&
      node.p.y > c.seawallElev &&
      node.p.y > BARRIER_MIN_ELEVATION &&
      (node.g < -c.barrierGradientMaint || (node.g < 0.1 && node.da < -c.barrierTurnMaint && node.h < 0.6))
    );
  }

  public override testRight(node: RoadNode): boolean {
    const c = this.driftmas.config;
    return (
      !node.bridge &&
      node.p.y > c.seawallElev &&
      node.p.y > BARRIER_MIN_ELEVATION &&
      (node.g > c.barrierGradientMaint || (node.g > -0.1 && node.da > c.barrierTurnMaint && node.h < 0.6))
    );
  }
}

/**
 * Recovered `$o`: drystone walls along the nodes the field system flagged
 * (`dswl` / `dswr`). Runs longer than `maxWallLength` are cut; the node after
 * the cut is remembered so the next call continues the run there.
 */
export class DriftmasDrystoneGenerator extends DriftmasWallGenerator {
  readonly typeID = DRIFTMAS_WALL_TYPE.Drystone;
  lastExceededIndexRight = -100;
  lastExceededIndexLeft = -100;

  protected override generate(node: RoadNode): WallSegment | null {
    const config = this.driftmas.config;
    const prev = this.prev!;
    let start = node;
    for (; start.prev && this.test(start.prev) && start.i > prev.endNode.i; ) {
      start = start.prev;
    }
    for (
      start.i - prev.endNode.i < config.minWallGap && (start = prev.endNode);
      this.test(node, true) && node.i - start.i < config.maxWallLength;
    ) {
      node = node.next!;
    }
    if (this.test(node, true) && node.i - start.i == config.maxWallLength) {
      if (this.side < 0) this.lastExceededIndexLeft = node.i;
      else this.lastExceededIndexRight = node.i;
    }
    const segment = new WallSegment(start, node, this.typeID, this.side < 0 ? start.dswl : start.dswr);
    if (prev.endNode.i == start.i && prev.type == segment.type) {
      prev.contiguousEnd = true;
      segment.contiguousStart = true;
      segment.distance = prev.distance;
    }
    return segment;
  }

  public override testGenLeft(node: RoadNode): boolean {
    return node.i >= this.prevLeft!.endNode.i && this.testLeft(node);
  }

  public override testGenRight(node: RoadNode): boolean {
    return node.i >= this.prevRight!.endNode.i && this.testRight(node);
  }

  /** `strict` ignores the continuation node remembered from a cut run. */
  public override testLeft(node: RoadNode, strict = false): boolean {
    return !!node.dswl || (!strict && node.i == this.lastExceededIndexLeft + 1);
  }

  public override testRight(node: RoadNode, strict = false): boolean {
    return !!node.dswr || (!strict && node.i == this.lastExceededIndexRight + 1);
  }
}
