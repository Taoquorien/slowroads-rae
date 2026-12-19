import { afterEach, describe, expect, it, vi } from "vitest";
import { loaded } from "./loadRoad";
import { COUPE_CAMERA_MODES } from "../src/camera/CameraModes";
import { vehicleSettings } from "../src/config/VehicleSettings";
import { SEASON_FRICTION } from "../src/environment/Seasons";
import { RoadCorridor } from "../src/road/RoadCorridor";
import { RoadPath } from "../src/road/RoadPath";
import { HeightField } from "../src/terrain/HeightField";
import { HeightmapLayerState } from "../src/terrain/HeightmapLayerState";
import { TerrainSurface, applyGroundFriction } from "../src/terrain/TerrainSurface";
import { Coach } from "../src/vehicle/Coach";
import { IDLE_INPUT, METRICS, TUNING, Vehicle } from "../src/vehicle/Vehicle";
import type { VehicleInput } from "../src/vehicle/Vehicle";
import { VehicleBase } from "../src/vehicle/VehicleBase";
import { createVehicle, installCameraModes, resolveVehicleType, switchVehicleType } from "../src/vehicle/registry";
import { BIKE_SPEC, COACH_MERGED_TUNING, COACH_SPEC, COUPE_SPEC } from "../src/vehicle/specs";

const DT = 1 / 60;
const THROTTLE: VehicleInput = { throttle: 1, steer: 0, brake: false, handbrake: false, boost: false };
const BRAKE: VehicleInput = { throttle: 0, steer: 0, brake: true, handbrake: false, boost: false };
const REVERSE: VehicleInput = { throttle: -1, steer: 0, brake: false, handbrake: false, boost: false };

interface Rig {
  vehicle: Vehicle;
  road: RoadPath;
}

/**
 * A car on the default Hills road, in the left lane, with the summer friction
 * table the app applies, and the autodriver's road-style inputs set the way
 * the app sets them — the rig of `vehicle.test.ts`, with either class.
 */
function makeRig(type: 0 | 1 = 1): Rig {
  applyGroundFriction(SEASON_FRICTION.summer);
  const field = new HeightField();
  const road = loaded(new RoadPath(field, new HeightmapLayerState(), {}));
  const surface = new TerrainSurface(field, road, new RoadCorridor(3.2), true);
  const vehicle: Vehicle = type === 1 ? new Coach(surface, road) : new Vehicle(surface, road);
  const auto = vehicle.physics.autodriver;
  auto.roadWidth = 3.2;
  auto.roadLanes = 2;
  auto.roadFriction = SEASON_FRICTION.summer.road;
  vehicle.placeAt(5);
  return { vehicle, road };
}

/** One frame of the app's loop: the car, then the road's vehicle-node advance. */
function frame(rig: Rig, input: VehicleInput): void {
  rig.vehicle.update(DT, input);
  rig.road.advanceVehicleNode(rig.vehicle.position, rig.vehicle);
  rig.road.update();
}

afterEach(() => {
  installCameraModes(COUPE_SPEC);
  vehicleSettings.set("type", 0);
});

describe("Coach", () => {
  it("has the same public API as the Coupe", () => {
    // Both classes add nothing to the node, so either can stand in for the
    // other (the assignment above already proves it at compile time).
    expect(Object.getPrototypeOf(Coach.prototype)).toBe(VehicleBase.prototype);
    expect(Object.getPrototypeOf(Vehicle.prototype)).toBe(VehicleBase.prototype);
    expect(Object.getOwnPropertyNames(Coach.prototype)).toEqual(["constructor"]);
    expect(Object.getOwnPropertyNames(Vehicle.prototype)).toEqual(["constructor"]);
    const vehicle = makeRig().vehicle;
    expect(vehicle).toBeInstanceOf(Coach);
    expect(vehicle.spec).toBe(COACH_SPEC);
    expect(vehicle.spec.key).toBe("coach");
    expect(vehicle.spec.name).toBe("Coach");
    expect(vehicle.spec.icon).toBe("/img/ico_veh_coach.svg");
  });

  it("drives with the class's metrics and its tuningConfig merged over its tuning", () => {
    const vehicle = makeRig().vehicle;
    const { metrics, tuning } = vehicle.physics;
    // `ut.metrics` (7940-7950).
    expect(metrics.axleWidth).toBe(2.2);
    expect(metrics.wheelBase).toBe(5.47);
    expect(metrics.wheelWidth).toBe(0.2);
    expect(metrics.wheelRadius).toBe(0.42);
    expect(metrics.wheelMass).toBe(50);
    expect(metrics.collisionMargin).toBe(0.1);
    expect(metrics.comHeight).toBe(1);
    expect(metrics.boxWidth).toBe(2.24);
    expect(metrics.boxLength).toBe(5.47);
    expect(metrics.wheelCircumference).toBeCloseTo(0.42 * 2 * Math.PI, 12);
    expect(vehicle.physics.wheels).toHaveLength(4);
    // `ut.tuning` (7951-7992) where `It` (7915-7927) has no entry.
    expect(tuning).toEqual(COACH_MERGED_TUNING);
    expect(tuning.accel).toBe(8);
    expect(tuning.topSpeed).toBe(32);
    expect(tuning.reverse).toBe(5);
    expect(tuning.brake).toBe(12);
    expect(tuning.maxSteer).toBe(0.65);
    expect(tuning.steerInterval).toBe(3.5);
    expect(tuning.corneringFactor).toBe(0.16);
    expect(tuning.weightFactor).toBe(0.5);
    expect(tuning.lonFrictionFactor).toBeUndefined();
    // The config's values win (`onTuningConfig`, 8007-8010, fires at 8056).
    expect(tuning.steerAssist).toBe(0.6);
    expect(tuning.counterSteerAssist).toBe(0);
    expect(tuning.rearStability).toBe(0.4);
    expect(tuning.tyreFriction).toBe(1.2);
    expect(tuning.kineticFrictionFactor).toBe(0.6);
    expect(tuning.tyreStiffness).toBe(0.7);
    expect(tuning.lockDiff).toBe(false);
    expect(tuning.shockTravel).toBe(0.2);
    expect(tuning.shockForce).toBe(3);
    expect(tuning.damping).toBe(5);
    // The merged tuning's peak slip angle over the grip factor, which is 1 by
    // default (`updatePeakSlipAngle`, 7724-7728; `onReady` runs it, 6296).
    expect(vehicle.physics.peakSlipAngle).toBeCloseTo(0.1, 12);
  });

  it("carries the class's layout, camera table and tuning menu", () => {
    const { layout, cameras, tuningConfigMeta } = COACH_SPEC;
    // `ut.layout` (7993-8000).
    expect(layout.headlightPos).toEqual({ x: 7, y: 0.7, z: 0.84 });
    expect(layout.headlightTarget).toEqual({ x: 8, y: 0.6, z: 0.84 });
    expect(layout.steeringWheelPos).toEqual({ x: 6.58, y: 1.28, z: 0.683 });
    expect(layout.steeringWheelAngle).toBe(0.8);
    expect(layout.dashPos).toEqual({ x: 0, y: 0, z: 0.683 });
    expect(layout.cockpitLerp).toBe(1.25);
    // `ut.cameras` (8561-8612): the same five modes, the Coach's numbers.
    expect(Object.keys(cameras).sort()).toEqual(["Bonnet", "Bumper", "Chase", "ChaseFar", "FirstPerson"]);
    expect(cameras.Chase?.range).toEqual({ min: -2, near: 8, far: 10, max: 40 });
    expect(cameras.Chase?.farSpeed).toBe(32);
    expect(cameras.ChaseFar?.range).toEqual({ min: -10, near: 16, far: 19, max: 31 });
    expect(cameras.Bonnet?.posOffset).toEqual([7.2, 0.45, 0]);
    expect(cameras.Bonnet?.hideVehicle).toBe(true);
    expect(cameras.Bumper?.posOffset).toEqual([7.2, 0.4, 0]);
    expect(cameras.FirstPerson?.posOffset).toEqual([6.25, 1.52, 0.683]);
    expect(cameras.FirstPerson?.isInterior).toBe(true);
    expect(cameras.FirstPerson?.seatOffsets).toEqual([
      [1.9, 2.1, 0.85],
      [-1.4, 2.1, 0],
      [5.5, 2.1, -0.85],
    ]);
    // `ut.tuningConfigMeta` (8481-8559): eight rows, steerAssist first.
    expect(Object.keys(tuningConfigMeta)).toEqual([
      "steerAssist",
      "counterSteerAssist",
      "weightFactor",
      "rearStability",
      "tyreFriction",
      "kineticFrictionFactor",
      "tyreStiffness",
      "lockDiff",
    ]);
  });

  it("starts on the road surface at rest", () => {
    const vehicle = makeRig().vehicle;
    expect(vehicle.onRoad).toBe(true);
    vehicle.update(0.01, IDLE_INPUT);
    expect(vehicle.onRoad).toBe(true);
    expect(vehicle.speed).toBeLessThan(0.01);
    expect(vehicle.roadDistance).toBeLessThan(1);
    expect(Number.isFinite(vehicle.position.y)).toBe(true);
  });

  it("accelerates under throttle, slower than the Coupe, and stays under its top speed", () => {
    const vehicle = makeRig().vehicle;
    const startX = vehicle.position.x;
    const startZ = vehicle.position.z;
    for (let i = 0; i < 200; i++) vehicle.update(0.01, THROTTLE);
    // `accel` 8 against the Coupe's 13.3: about 5.6 m/s after two seconds.
    expect(vehicle.speed).toBeGreaterThan(4.5);
    expect(vehicle.speed).toBeLessThan(7);
    expect(Math.hypot(vehicle.position.x - startX, vehicle.position.z - startZ)).toBeGreaterThan(4);
    let top = 0;
    for (let i = 0; i < 3000; i++) {
      vehicle.update(0.01, THROTTLE);
      top = Math.max(top, vehicle.speed);
    }
    // `topSpeed` 32, the drag-limited speed a little below it.
    expect(top).toBeGreaterThan(28);
    expect(top).toBeLessThanOrEqual(32);
  });

  it("brakes to a stop", () => {
    const vehicle = makeRig().vehicle;
    for (let i = 0; i < 150; i++) vehicle.update(0.01, THROTTLE);
    expect(vehicle.speed).toBeGreaterThan(3);
    for (let i = 0; i < 200; i++) vehicle.update(0.01, BRAKE);
    expect(Math.abs(vehicle.speed)).toBeLessThan(0.5);
  });

  it("reverses under back throttle", () => {
    const vehicle = makeRig().vehicle;
    const startX = vehicle.position.x;
    const startZ = vehicle.position.z;
    for (let i = 0; i < 300; i++) vehicle.update(0.01, REVERSE);
    expect(vehicle.direction).toBe(-1);
    expect(vehicle.speed).toBeGreaterThan(0.5);
    expect(vehicle.speed).toBeLessThanOrEqual(5);
    expect(Math.hypot(vehicle.position.x - startX, vehicle.position.z - startZ)).toBeGreaterThan(1);
  });

  it("steers in opposite directions", () => {
    const left = makeRig().vehicle;
    const right = makeRig().vehicle;
    const base = left.heading;
    const goLeft: VehicleInput = { throttle: 1, steer: -1, brake: false, handbrake: false, boost: false };
    const goRight: VehicleInput = { throttle: 1, steer: 1, brake: false, handbrake: false, boost: false };
    for (let i = 0; i < 100; i++) {
      left.update(0.01, goLeft);
      right.update(0.01, goRight);
    }
    expect(left.heading).toBeLessThan(base);
    expect(right.heading).toBeGreaterThan(base);
  });

  it("stays out of the water", () => {
    const vehicle = makeRig().vehicle;
    const input: VehicleInput = { throttle: 1, steer: 0.4, brake: false, handbrake: false, boost: false };
    for (let i = 0; i < 600; i++) {
      vehicle.update(0.01, input);
      expect(vehicle.position.y).toBeGreaterThan(1.9);
    }
  });

  it("follows the road on autodrive at the recovered speed", () => {
    const rig = makeRig();
    const auto = rig.vehicle.physics.autodriver;
    const input: VehicleInput = { ...IDLE_INPUT, autodrive: true, autodriveMode: "full" };
    let offRoadSeconds = 0;
    let minSpeed = Infinity;
    let maxSpeed = 0;
    for (let i = 0; i < 60 * 60; i++) {
      frame(rig, input);
      if (i > 120 && !rig.vehicle.onRoad) offRoadSeconds += DT;
      if (i > 600) {
        minSpeed = Math.min(minSpeed, rig.vehicle.speed);
        maxSpeed = Math.max(maxSpeed, rig.vehicle.speed);
      }
    }
    // `updateCautionParameters`: the Coach is 2.2 m wide on a 3.2 m lane, so
    // its lane clearance is smaller than the Coupe's (0.539) and it is more
    // cautious: 0.816.
    expect(auto.cautionFactor).toBeCloseTo(0.816, 3);
    expect(auto.topSpeedFactor).toBeCloseTo(0.8 - 0.816 * 0.3, 3);
    // `onDriveLaneChanged`: the left lane's centre, times 0.97.
    expect(auto.nominalDriveLaneOffset).toBeCloseTo(-1.6 * 0.97, 5);
    expect(auto.driveLaneOffset).toBeGreaterThan(-1.8);
    expect(auto.driveLaneOffset).toBeLessThan(-1.3);
    // Straight-line target: topSpeed * topSpeedFactor * autodriveSpeedFactor.
    expect(auto.targetSpeed).toBeLessThanOrEqual(32 * auto.topSpeedFactor * 0.8 + 0.01);
    expect(offRoadSeconds).toBe(0);
    expect(minSpeed).toBeGreaterThan(8);
    expect(maxSpeed).toBeLessThan(32 * auto.topSpeedFactor);
    expect(rig.road.vehicleIndex).toBeGreaterThan(50);
  });

  it("hands the car back when autodrive is switched off", () => {
    const rig = makeRig();
    const on: VehicleInput = { ...IDLE_INPUT, autodrive: true, autodriveMode: "full" };
    for (let i = 0; i < 600; i++) frame(rig, on);
    expect(rig.vehicle.speed).toBeGreaterThan(10);
    for (let i = 0; i < 120; i++) frame(rig, IDLE_INPUT);
    expect(rig.vehicle.physics.autodrive).toBe(false);
    expect(rig.vehicle.speed).toBeGreaterThan(2);
    expect(rig.vehicle.speed).toBeLessThan(22);
  });
});

describe("Vehicle registry", () => {
  it("resolves the original's type indices", () => {
    // `rn` (13874) and `Bi` (13875-13880): coupe 0, coach 1, bike 2.
    expect(resolveVehicleType(0)).toBe(COUPE_SPEC);
    expect(resolveVehicleType(1)).toBe(COACH_SPEC);
    expect(resolveVehicleType(2)).toBe(BIKE_SPEC);
    // An index the row does not offer falls back to the Coupe and is written
    // back as 0 (13997-14000).
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vehicleSettings.set("type", 1);
    expect(resolveVehicleType(3)).toBe(COUPE_SPEC);
    expect(vehicleSettings.get("type")).toBe(0);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("creates the class the type asks for, with its camera table", () => {
    applyGroundFriction(SEASON_FRICTION.summer);
    const field = new HeightField();
    const road = loaded(new RoadPath(field, new HeightmapLayerState(), {}));
    const surface = new TerrainSurface(field, road, new RoadCorridor(3.2), true);
    const coach = createVehicle(1, surface, road, null);
    expect(coach).toBeInstanceOf(Coach);
    expect(coach.spec.key).toBe("coach");
    expect(COUPE_CAMERA_MODES.Chase?.range.near).toBe(8);
    expect(COUPE_CAMERA_MODES.FirstPerson?.posOffset).toEqual([6.25, 1.52, 0.683]);
    const coupe = createVehicle(0, surface, road, null);
    expect(coupe).toBeInstanceOf(Vehicle);
    expect(coupe).not.toBeInstanceOf(Coach);
    // The Coupe's own table is a separate copy, so it comes back intact.
    expect(COUPE_SPEC.cameras).not.toBe(COUPE_CAMERA_MODES);
    expect(COUPE_CAMERA_MODES.Chase?.range.near).toBe(4);
    expect(COUPE_CAMERA_MODES.FirstPerson?.posOffset).toEqual([1.36, 1.07, 0.32]);
  });

  it("switches the class in place and back", () => {
    const { vehicle } = makeRig(0);
    const group = vehicle.group;
    const physics = vehicle.physics;
    expect(vehicle.spec.key).toBe("coupe");
    expect(vehicle.physics.metrics.wheelBase).toBe(METRICS.wheelBase);
    for (let i = 0; i < 300; i++) vehicle.update(0.01, THROTTLE);
    expect(vehicle.speed).toBeGreaterThan(8);
    let resets = 0;
    vehicle.addResetListener(() => resets++);

    // Coupe -> Coach: the same node, the Coach's class.
    expect(switchVehicleType(vehicle, 1, null)).toBe(COACH_SPEC);
    expect(vehicle.spec.key).toBe("coach");
    expect(vehicle.group).toBe(group);
    expect(vehicle.physics).toBe(physics);
    expect(vehicle.physics.metrics.wheelBase).toBe(5.47);
    expect(vehicle.physics.tuning.topSpeed).toBe(32);
    expect(vehicle.physics.wheels).toHaveLength(4);
    // `speedControlTarget` is clamped to the new class's top speed (14023-14026).
    expect(vehicleSettings.get("speedControlTarget")).toBeLessThanOrEqual(32 * 3.6);
    // The new controller's `onReady` puts the car back on the road, at rest.
    expect(vehicle.speed).toBe(0);
    expect(vehicle.onRoad).toBe(true);
    expect(resets).toBe(1);
    // The node's listeners survived the swap.
    vehicle.reset();
    expect(resets).toBe(2);
    for (let i = 0; i < 200; i++) vehicle.update(0.01, THROTTLE);
    expect(vehicle.speed).toBeGreaterThan(4.5);
    expect(vehicle.speed).toBeLessThan(7);
    expect(COUPE_CAMERA_MODES.Chase?.range.near).toBe(8);
    // The same type again is a no-op (14002).
    expect(switchVehicleType(vehicle, 1, null)).toBeNull();

    // Coach -> Coupe: the Coupe's numbers are back.
    expect(switchVehicleType(vehicle, 0, null)).toBe(COUPE_SPEC);
    expect(vehicle.spec.key).toBe("coupe");
    expect(vehicle.physics.metrics.wheelBase).toBe(METRICS.wheelBase);
    expect(vehicle.physics.tuning.topSpeed).toBe(TUNING.topSpeed);
    expect(vehicle.physics.tuning.steerAssist).toBe(TUNING.steerAssist);
    expect(vehicle.speed).toBe(0);
    expect(vehicle.onRoad).toBe(true);
    expect(resets).toBe(3);
    expect(COUPE_CAMERA_MODES.Chase?.range.near).toBe(4);
    expect(COUPE_CAMERA_MODES.FirstPerson?.posOffset).toEqual([1.36, 1.07, 0.32]);
    for (let i = 0; i < 200; i++) vehicle.update(0.01, THROTTLE);
    expect(vehicle.speed).toBeGreaterThan(7.5);
    expect(vehicle.speed).toBeLessThan(9);
  });

  it("keeps autodrive across a switch", () => {
    const rig = makeRig(0);
    const on: VehicleInput = { ...IDLE_INPUT, autodrive: true, autodriveMode: "full" };
    for (let i = 0; i < 300; i++) frame(rig, on);
    expect(rig.vehicle.inAutodrive).toBe(true);
    switchVehicleType(rig.vehicle, 1, null);
    // `Oi.onReady` (6300): the new controller takes the node's flag.
    expect(rig.vehicle.inAutodrive).toBe(true);
    expect(rig.vehicle.physics.autodrive).toBe(true);
    for (let i = 0; i < 600; i++) frame(rig, on);
    expect(rig.vehicle.speed).toBeGreaterThan(5);
    expect(rig.vehicle.onRoad).toBe(true);
  });
});
