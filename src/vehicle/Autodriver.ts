import { Vector3 } from "three";
import { worldSettings } from "../config/WorldSettings";
import { createFineLookup, fineLookup } from "../road/RoadLookups";
import type { RoadNode } from "../road/RoadNode";
import type { RoadPath } from "../road/RoadPath";

/**
 * Autodriver recovered from the original.
 *
 * Evidence: class `$a` in `DevMidlineGenerator.7013ef99.js:5629-6041`, built by
 * the vehicle as `new $a(() => this.reset(), this)` (6255) and updated from
 * `handleInput` while autodrive is on (7658-7678).
 *
 * - `onDriveLaneChanged` (5702-5712) — the nominal lane offset from the road
 *   style's width and lane count, times 0.97.
 * - `updateCautionParameters` (5713-5742) — the caution factor from the lane
 *   clearance and road friction, and the top-speed factor derived from it.
 * - `initialise` (5743-5750) / `reset` (5751-5765) — the lookups the first
 *   target needs; the vehicle calls `reset` every time it is put back on the
 *   road.
 * - `update` (5766-5944) — pure pursuit toward a look-ahead point, blended
 *   into a "beeline" steer when the arrival angle or the car's own slip says
 *   the car is not lined up, then speed control against the annotated limit.
 * - `annotateSpeedLimit` (5945-5992) — the corner speed limit for a node from
 *   its turn, plus a walk backwards that lowers the limit of the nodes before
 *   it by at most `1.75 - cautionFactor * 0.5` per node.
 * - `updateTarget` (5993-6040) — the target point, heading and speed.
 *
 * The settings the original reads from its stores: `L.driveLane` and
 * `L.autodriveSpeedFactor` are fields here, the road style `ze.width`,
 * `ze.lanes` and `ze.friction` are written by the scene that attaches the
 * vehicle, and the World store's `Le.roadStyle` is read from `worldSettings`
 * in `updateCautionParameters`, which the store's "any" listener (5688) calls.
 * The autodrive mode (`L.autodriveMode`) is read from the vehicle, which owns
 * it. The original's debug sphere (`targetPosShape`) is not ported.
 *
 * The vehicle's `heading` is the original's `n.heading` (the chassis yaw,
 * `orientation.y`), so every angle below follows the original's signs: a
 * positive steer turns left and `angleDif` is positive when the target lies to
 * the right of the car's heading.
 */

export type AutodriveMode = "full" | "speed" | "steer";
export type DriveLane = "left" | "right" | "center";

/**
 * The vehicle fields the autodriver reads. Both physics classes satisfy it:
 * the car `ClassicVehicle` and the bike `BikePhysics` (the original's
 * autodriver `$a` reads the same node `n` fields for every vehicle).
 */
export interface AutodriverVehicle {
  readonly metrics: { readonly boxWidth: number; readonly wheelBase: number };
  readonly tuning: {
    readonly cautionFactor: number;
    readonly minCautionFactor: number;
    readonly corneringFactor: number;
    readonly corneringCaution: number;
    readonly accel: number;
    readonly topSpeed: number;
    readonly maxSteer: number;
    readonly targetDistFactor: number;
  };
  readonly road: RoadPath;
  readonly position: { readonly x: number; readonly z: number };
  readonly speed: number;
  readonly speedLerp: number;
  readonly slip: number;
  readonly heading: number;
  readonly onRoad: boolean;
  readonly direction: number;
  readonly autodriveMode: AutodriveMode;
}

/** What the autodriver hands to the vehicle (`$a.inputs`). */
export interface AutodriveInputs {
  /** Drive, in units of `tuning.accel`. */
  accel: number;
  /** Steering angle in radians; positive turns left. */
  steer: number;
  /** Brake, 0..1. */
  brake: number;
  /** Never set by the original autodriver. */
  boost: number;
}

/** `rt`. */
const TAU = Math.PI * 2;
/** `xe`. */
const GRAVITY = -9.81;
/** `Hd`: how far ahead, in midline nodes, the speed limits are annotated. */
const SPEED_ANNOTATION_LOOKAHEAD = 10;
/** `sr`: how far ahead, in midline nodes, the next bridge is looked for. */
const BRIDGE_LOOKAHEAD = 5;
/** Midline node spacing; the original divides the target distance by it. */
const NODE_SPACING = 10;
/** Off the road for this long without getting closer to the midline: reset. */
const OFFROAD_RESET_MS = 5000;
/** Below 1 m/s for this long: reset. */
const STUCK_RESET_MS = 3000;

export class Autodriver {
  readonly inputs: AutodriveInputs = { accel: 0, steer: 0, brake: 0, boost: 0 };

  /** `L.driveLane` (default `Bg.LEFT`). */
  driveLane: DriveLane = "left";
  /** `L.autodriveSpeedFactor` (`conifers.26f84295.js:25426`). */
  autodriveSpeedFactor = 0.8;
  /** `ze.width` (`g0`, the road's half width; the store's default is 3, 4836). */
  roadWidth = 3;
  /** `ze.lanes` (`D6 ? 1 : 2`, where `D6 = g0 < 2.25`). */
  roadLanes = 2;
  /** `ze.friction` (the style's `friction.road`). */
  roadFriction = 1;

  targetNode: RoadNode | null = null;
  readonly targetPos = new Vector3();
  targetHeading = 0;
  targetSpeed = 0;
  pSpeed = 0;
  angleDif = 0;
  angleDifAbs = 0;
  brakeThreshold = 0;
  beelineFactor = 0;
  cautionFactor = 1;
  topSpeedFactor = 0.65;
  driveLaneOffsetTarget = 0;
  driveLaneOffset = 0;
  offroadFactor = 0;
  nominalDriveLaneOffset = 0;
  doNotResetIfOffroad = false;
  driveLaneCorrection = 0;
  offRoadTime: number | null = null;
  offRoadMidlineDist = 0;
  vehicleIndex = 0;
  vehicleAccel = 0;
  pVehicleSpeed = 0;
  pRoadEdgeProximity = 0;
  dRoadEdgeProximity = 0;
  roadEdgeProximity = 0;
  roadEdgeProximityAbs = 0;
  readonly midlineLookup = createFineLookup();
  midlaneOffset = 0;
  speedAnnotationNode: RoadNode | null = null;
  bridgeLookaheadNode: RoadNode | null = null;
  nextBridgeIndex = -5;
  stuckTime: number | null = null;
  pDeltaSteer = 0;
  pSteer = 0;
  steerSpeed = 0;
  beelineSteer = 0;
  newSteer = 0;
  brakeFactor = 1;
  /** The snow vehicle sets this, which turns the off-road reset off. */
  hasSnow = false;
  /** The original's debug log (`se.add`). */
  onLog: ((message: string) => void) | null = null;

  constructor(
    private readonly resetVehicle: () => void,
    private readonly vc: AutodriverVehicle,
  ) {
    // `Le.addListener("any", this.updateCautionParametersBound, !0)` (5688):
    // any change of the World store re-derives the caution. The `!0` is the
    // store's "do not call now" flag (`addListener(e, t, n = !1)`,
    // `conifers.26f84295.js:24673`), so nothing runs here. The other two
    // listeners of the original (5686-5687) belong to the application and the
    // scene here, which own those settings.
    worldSettings.addListener("any", this.updateCautionParametersBound, true);
  }

  private readonly updateCautionParametersBound = (): void => {
    this.updateCautionParameters();
  };

  /** `destroy` (5692-5700): the autodriver leaves the World store. */
  destroy(): void {
    worldSettings.removeListener("any", this.updateCautionParametersBound);
  }

  /** `onDriveLaneChanged`. */
  onDriveLaneChanged(): void {
    if (this.roadLanes <= 1 || this.driveLane === "center") this.nominalDriveLaneOffset = 0;
    else if (this.driveLane === "left") this.nominalDriveLaneOffset = (this.roadWidth / 2) * -1;
    else this.nominalDriveLaneOffset = this.roadWidth / 2;
    this.driveLaneOffsetTarget = this.nominalDriveLaneOffset;
    this.driveLaneOffset = this.driveLaneOffsetTarget;
    this.driveLaneCorrection = 0;
    this.nominalDriveLaneOffset *= 0.97;
    this.updateCautionParameters();
  }

  /** `updateCautionParameters`; the lane-clearance caution only applies above style 0. */
  updateCautionParameters(): void {
    const before = this.cautionFactor;
    this.cautionFactor = 1;
    if (worldSettings.get("roadStyle") > 0) {
      this.cautionFactor = 1;
      let width = this.roadWidth;
      if (this.roadLanes <= 1 || this.nominalDriveLaneOffset == 0) width *= 2;
      const clearance = (width - this.vc.metrics.boxWidth) / 2;
      if (clearance < 1.5) {
        if (clearance < 0.25) this.cautionFactor = 0;
        else this.cautionFactor *= (clearance - 0.25) / 1.25;
      }
      this.cautionFactor /= 2 - this.roadFriction;
      this.cautionFactor = Math.min(Math.max(0, this.cautionFactor), 1);
    }
    this.cautionFactor *= this.vc.tuning.cautionFactor;
    this.cautionFactor = 1 - this.cautionFactor;
    this.cautionFactor = Math.max(this.vc.tuning.minCautionFactor, this.cautionFactor);
    if (Number.isNaN(this.cautionFactor)) this.cautionFactor = 0.25;
    if (before !== this.cautionFactor) {
      this.onLog?.(`AUTODRIVE: Setting caution factor ${this.cautionFactor.toFixed(2)}`);
    }
    this.topSpeedFactor = 0.8 - this.cautionFactor * 0.3;
  }

  /** `initialise`, called when autodrive is switched on. */
  initialise(): void {
    const n = this.vc;
    this.doNotResetIfOffroad = !n.onRoad;
    this.vehicleIndex = n.road.vehicleIndex;
    this.targetNode = n.road.vehicleNode;
    this.targetSpeed = 20;
    this.pSpeed = n.speed;
    this.onDriveLaneChanged();
    this.updateCautionParameters();
    this.reset();
  }

  /** `reset`, called every time the vehicle is put back on the road. */
  reset(): void {
    const n = this.vc;
    this.pDeltaSteer = 0;
    this.pSteer = 0;
    this.steerSpeed = 0;
    fineLookup(n.position.x, n.position.z, n.road.vehicleNode, this.midlineLookup);
    this.driveLaneCorrection =
      Math.min(this.roadWidth, this.midlineLookup.d) * -this.midlineLookup.s - this.nominalDriveLaneOffset;
    this.driveLaneOffset = Math.min(this.roadWidth, this.midlineLookup.d) * -this.midlineLookup.s;
    this.beelineFactor = 0;
    this.updateTarget(true);
  }

  /** `update(i)`. */
  update(dt: number): void {
    const n = this.vc;
    this.vehicleAccel = (n.speed - this.pVehicleSpeed) / dt;
    this.pVehicleSpeed = n.speed;
    const lookup = fineLookup(n.position.x, n.position.z, n.road.vehicleNode, this.midlineLookup);
    this.midlaneOffset = Math.abs(lookup.d - this.driveLaneOffset);
    this.offroadFactor = 0;
    if (lookup.d > this.roadWidth) {
      this.offroadFactor = Math.min(1, (lookup.d - this.roadWidth) / 2);
    }
    this.roadEdgeProximity = (lookup.d / (this.roadWidth - n.metrics.boxWidth / 2)) * lookup.s;
    if (this.roadEdgeProximity < 0) {
      this.roadEdgeProximity = Math.max(-1, Math.min(0, (this.roadEdgeProximity + 0.5) * 2));
    } else {
      this.roadEdgeProximity = Math.min(1, Math.max(0, (this.roadEdgeProximity - 0.5) * 2));
    }
    this.roadEdgeProximityAbs = Math.abs(this.roadEdgeProximity);
    this.dRoadEdgeProximity = this.roadEdgeProximityAbs - this.pRoadEdgeProximity;
    this.pRoadEdgeProximity = this.roadEdgeProximityAbs;

    if (!n.onRoad && !this.hasSnow) {
      if (!this.doNotResetIfOffroad) {
        if (this.offRoadTime == null) {
          this.offRoadTime = Date.now();
          this.offRoadMidlineDist = lookup.d;
        } else if (Date.now() - this.offRoadTime > OFFROAD_RESET_MS) {
          if (lookup.d > this.offRoadMidlineDist - 5) {
            this.resetVehicle();
            return;
          }
          this.offRoadTime = Date.now();
        }
      }
    } else {
      if (this.offRoadTime != null) this.offRoadTime = null;
      this.doNotResetIfOffroad = false;
    }

    if (n.speed < 1 && n.autodriveMode !== "steer") {
      if (this.stuckTime == null) {
        this.stuckTime = Date.now();
      } else if (Date.now() - this.stuckTime > STUCK_RESET_MS) {
        this.onLog?.("Autodrive stuck; forcing a reset");
        this.stuckTime = null;
        this.resetVehicle();
        return;
      }
    } else if (this.stuckTime !== null) {
      this.stuckTime = null;
    }

    this.updateTarget();

    this.angleDif = n.heading - Math.atan2(n.position.z - this.targetPos.z, this.targetPos.x - n.position.x);
    if (n.autodriveMode === "speed") this.angleDif = n.heading - this.targetHeading;
    if (this.angleDif > Math.PI) this.angleDif -= TAU;
    else if (this.angleDif < -Math.PI) this.angleDif += TAU;
    this.angleDifAbs = Math.abs(this.angleDif);
    const dist = Math.sqrt(
      (this.targetPos.x - n.position.x) ** 2 + (this.targetPos.z - n.position.z) ** 2,
    );
    const steerRadius = dist / 2 / Math.sin(this.angleDifAbs);
    this.inputs.steer = Math.atan(n.metrics.wheelBase / steerRadius);
    if (this.angleDif > 0) this.inputs.steer *= -1;
    const angleOfArrival = this.angleDif * -2 + n.heading;
    let targetArrivalDif = this.targetHeading - angleOfArrival;
    if (targetArrivalDif > 3) targetArrivalDif -= TAU;
    else if (targetArrivalDif < -3) targetArrivalDif += TAU;
    targetArrivalDif = Math.abs(targetArrivalDif);
    if (this.offroadFactor > 0) {
      if (targetArrivalDif > 0.3) {
        this.targetSpeed *= 1 - this.offroadFactor * 0.8;
      } else {
        this.targetSpeed *= Math.max(0.5, 1 - this.offroadFactor * 0.8 * (targetArrivalDif / 0.3));
      }
      this.targetSpeed = Math.max(5, this.targetSpeed);
    } else if (targetArrivalDif > 0.25) {
      this.targetSpeed *= Math.max(0.4, 1.25 - targetArrivalDif);
    }

    let da = (lookup.n.next?.a ?? lookup.n.a) - lookup.n.a;
    if (da > 3) da -= TAU;
    else if (da < -3) da += TAU;
    const vnHeading = lookup.n.a + lookup.t * da;
    let vnHeadingDif = n.heading + vnHeading;
    if (vnHeadingDif > 3) vnHeadingDif -= TAU;
    else if (vnHeadingDif < -3) vnHeadingDif += TAU;
    vnHeadingDif = Math.abs(vnHeadingDif);
    let beelineAssessment = targetArrivalDif * 2;
    beelineAssessment += vnHeadingDif;
    beelineAssessment += Math.abs(n.slip);
    this.beelineFactor = 1 - Math.max(0, Math.min(1, Math.cos(beelineAssessment)));
    this.beelineSteer = -this.angleDif;
    this.newSteer = this.inputs.steer * (1 - this.beelineFactor) + this.beelineSteer * this.beelineFactor;
    this.newSteer = Math.min(Math.max(-n.tuning.maxSteer, this.newSteer), n.tuning.maxSteer);
    this.newSteer *= n.direction;
    if (!n.onRoad) {
      let maxSteer = 1 - this.offroadFactor;
      if (this.offroadFactor >= 1) {
        maxSteer = 0;
        if (n.speed > this.targetSpeed * 2) maxSteer = 0;
        else if (n.speed > this.targetSpeed) maxSteer = 1 - (n.speed - this.targetSpeed) / this.targetSpeed;
        else maxSteer = 1;
      }
      maxSteer *= n.tuning.maxSteer;
      this.newSteer = Math.min(Math.max(-maxSteer, this.newSteer), maxSteer);
    }
    this.inputs.steer = this.newSteer;
    if (n.speed < 1) this.inputs.steer *= n.speed;

    const accel = (n.speed - this.pSpeed) / dt;
    this.pSpeed = n.speed;
    let tAccel = 0;
    let tBrake = 0;
    if (n.speed > this.targetSpeed) {
      tAccel = 0;
      this.brakeThreshold = 1.2 - this.cautionFactor * 0.1;
      if (this.inputs.brake > 0) this.brakeThreshold *= 0.95;
      this.brakeFactor = 1;
      if (n.speed / this.targetSpeed > this.brakeThreshold) {
        tBrake = n.speed / this.targetSpeed - this.brakeThreshold;
        tBrake *= 2;
        if (n.onRoad) {
          tBrake *= this.brakeFactor;
          tBrake = Math.min(0.5, tBrake);
        } else {
          tBrake = Math.min(1, tBrake);
        }
      } else {
        tBrake = 0;
      }
    } else if (n.speed > this.targetSpeed * 0.98) {
      tAccel = this.inputs.accel * 0.9;
      tBrake = this.inputs.brake * 0.9;
    } else {
      const speedBlend = 0.7 + n.speedLerp * 0.2;
      if (n.speed > this.targetSpeed * speedBlend) {
        tAccel =
          1 -
          Math.max(
            0.1,
            ((n.speed - this.targetSpeed * speedBlend) / (this.targetSpeed * (1 - speedBlend))) ** 2,
          );
      } else if (n.speed < this.targetSpeed * 0.5) {
        tAccel = 2 - n.speed / (this.targetSpeed * 0.5);
      } else {
        tAccel = 1;
      }
      tBrake = 0;
    }
    tAccel = Math.min(1, tAccel);
    tAccel *= tAccel;
    tAccel *= n.tuning.accel;
    if (tAccel > this.inputs.accel) {
      this.inputs.accel = this.inputs.accel * 0.975 + tAccel * 0.025;
    } else {
      this.inputs.accel = this.inputs.accel * 0.95 + tAccel * 0.05;
      if (this.inputs.accel < 0.1) this.inputs.accel = 0;
    }
    this.inputs.brake = this.inputs.brake * 0.8 + tBrake * 0.2;
    if (tBrake < this.inputs.brake && this.inputs.brake < 0.1) this.inputs.brake = 0;
  }

  /** `annotateSpeedLimit(i)`. */
  annotateSpeedLimit(i: RoadNode): void {
    const n = this.vc;
    const grip = -n.tuning.corneringFactor * GRAVITY * (1 - this.cautionFactor * 0.2);
    const max = n.tuning.topSpeed * this.topSpeedFactor;
    const step = 1.75 - this.cautionFactor * 0.5;
    const turn = i.da + (i.next?.da ?? 0);
    if (turn == 0) {
      i.maxSpeed = max;
      return;
    }
    const half = Math.abs(turn) / 2;
    const radius = (20 * Math.cos(half)) / Math.sin(half);
    const maxCornerSpeed = Math.sqrt(radius * grip);
    let slope = 1;
    if (i.prev) {
      const grade = (i.p.y - i.prev.p.y) / NODE_SPACING;
      slope = grade > 0 ? 1 + Math.min(0.2, grade) : 1 + Math.max(-0.2, grade);
    }
    i.maxSpeed = Math.min(max, maxCornerSpeed * slope);
    if (!i.prev || !i.prev.maxSpeed || i.prev.maxSpeed < i.maxSpeed) return;
    // The nodes before a slow corner are slowed too, by at most `step` each.
    let g: RoadNode = i;
    let f: RoadNode | null = i.prev;
    for (; f && f.maxSpeed; ) {
      const limit = (g.maxSpeed ?? 0) + step;
      if (f.maxSpeed > limit) {
        f.maxSpeed = limit;
        const prev: RoadNode | null = f.prev;
        if (prev) g = f;
        f = prev;
      } else {
        break;
      }
    }
  }

  /** `updateTarget(i = false)`. */
  updateTarget(initial = false): void {
    const n = this.vc;
    const lookup = this.midlineLookup;
    if (initial || !this.speedAnnotationNode || !this.bridgeLookaheadNode) {
      this.speedAnnotationNode = lookup.n;
      this.bridgeLookaheadNode = lookup.n;
    }
    // The `next` guards only matter at the tail of the road, where the
    // original's generator keeps the chain long enough for them never to fire.
    for (
      ;
      this.speedAnnotationNode.i < lookup.n.i + SPEED_ANNOTATION_LOOKAHEAD && this.speedAnnotationNode.next;
    ) {
      this.speedAnnotationNode = this.speedAnnotationNode.next;
      this.annotateSpeedLimit(this.speedAnnotationNode);
    }
    for (; this.bridgeLookaheadNode.i < lookup.n.i + BRIDGE_LOOKAHEAD && this.bridgeLookaheadNode.next; ) {
      this.bridgeLookaheadNode = this.bridgeLookaheadNode.next;
    }

    let node = lookup.n;
    let targetDist =
      n.metrics.wheelBase + 1 + n.speed * (1 - this.cautionFactor) * n.tuning.targetDistFactor;
    if (!n.onRoad) targetDist += this.offroadFactor * 10;
    if (this.bridgeLookaheadNode.bridge && !lookup.n.bridge) {
      if (this.nextBridgeIndex < lookup.n.i) this.nextBridgeIndex = this.bridgeLookaheadNode.i;
      let bridgeFactor = (this.nextBridgeIndex - lookup.n.i) / BRIDGE_LOOKAHEAD;
      bridgeFactor = Math.max(bridgeFactor, 0.2);
      targetDist *= bridgeFactor;
      targetDist = Math.max(n.metrics.wheelBase + 1, targetDist);
    }

    let targetNodeLerp = lookup.t + targetDist / NODE_SPACING;
    if (targetNodeLerp > 1) {
      for (; targetNodeLerp > 1 && node.next; ) {
        node = node.next;
        targetNodeLerp -= 1;
      }
    }
    const fineSegs = node.fs > 0 ? node.fs : 1;
    let fineIndex = Math.floor(targetNodeLerp / (1 / fineSegs));
    const fineLerp = (targetNodeLerp - fineIndex / fineSegs) * fineSegs;
    let nf = node;
    for (; fineIndex > 0 && nf.nextFine; ) {
      nf = nf.nextFine;
      fineIndex--;
    }
    const nfNext = nf.nextFine ?? nf.next;
    this.targetPos.copy(nf.p);
    if (nfNext) this.targetPos.lerp(nfNext.p, fineLerp);
    const nx = nf.n.x * (1 - fineLerp) + (nfNext?.n.x ?? nf.n.x) * fineLerp;
    const nz = nf.n.z * (1 - fineLerp) + (nfNext?.n.z ?? nf.n.z) * fineLerp;

    const next = node.next;
    const nextNext = next?.next;
    let cornerCaution = (next?.da ?? 0) * (1 - targetNodeLerp) + (nextNext?.da ?? 0) * targetNodeLerp;
    if (n.speedLerp < 0.1) cornerCaution *= n.speedLerp * 10;
    this.driveLaneOffsetTarget = this.nominalDriveLaneOffset + cornerCaution * n.tuning.corneringCaution;
    this.driveLaneCorrection = this.driveLaneCorrection * 0.99;
    this.driveLaneOffsetTarget += this.driveLaneCorrection;
    this.driveLaneOffset = this.driveLaneOffset * 0.9 + this.driveLaneOffsetTarget * 0.1;
    this.targetPos.x += nx * this.driveLaneOffset;
    this.targetPos.z += nz * this.driveLaneOffset;

    let da = (next?.a ?? node.a) - node.a;
    if (da > 3) da -= TAU;
    else if (da < -3) da += TAU;
    this.targetHeading = node.a + targetNodeLerp * da;
    this.targetHeading *= -1;

    const speedNode = lookup.n.next?.next ?? lookup.n;
    const speedNodeNext = speedNode.next;
    const max = n.tuning.topSpeed * this.topSpeedFactor;
    let targetSpeed =
      (speedNode.maxSpeed ?? max) * (1 - lookup.t) + (speedNodeNext?.maxSpeed ?? speedNode.maxSpeed ?? max) * lookup.t;
    targetSpeed *= this.autodriveSpeedFactor;
    this.targetSpeed = this.targetSpeed * 0.9 + targetSpeed * 0.1;
  }
}
