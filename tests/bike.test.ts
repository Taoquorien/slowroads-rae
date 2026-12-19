import { afterEach, describe, expect, it } from "vitest";
import { loaded } from "./loadRoad";
import { COUPE_CAMERA_MODES } from "../src/camera/CameraModes";
import { vehicleSettings } from "../src/config/VehicleSettings";
import { SEASON_FRICTION } from "../src/environment/Seasons";
import { RoadCorridor } from "../src/road/RoadCorridor";
import { RoadPath } from "../src/road/RoadPath";
import { HeightField } from "../src/terrain/HeightField";
import { HeightmapLayerState } from "../src/terrain/HeightmapLayerState";
import { TerrainSurface, applyGroundFriction } from "../src/terrain/TerrainSurface";
import { Bike } from "../src/vehicle/Bike";
import { BikePhysics } from "../src/vehicle/BikePhysics";
import { SpeedControl } from "../src/vehicle/SpeedControl";
import { IDLE_INPUT } from "../src/vehicle/Vehicle";
import type { VehicleInput } from "../src/vehicle/Vehicle";
import { VehicleBase } from "../src/vehicle/VehicleBase";
import { createVehicle, installCameraModes, resolveVehicleType, switchVehicleType } from "../src/vehicle/registry";
import { BIKE_SPEC, COUPE_SPEC } from "../src/vehicle/specs";

const DT = 1 / 60;
const THROTTLE: VehicleInput = { throttle: 1, steer: 0, brake: false, handbrake: false, boost: false };
const BRAKE: VehicleInput = { throttle: 0, steer: 0, brake: true, handbrake: false, boost: false };
const REVERSE: VehicleInput = { throttle: -1, steer: 0, brake: false, handbrake: false, boost: false };

interface Rig {
  vehicle: VehicleBase;
  physics: BikePhysics;
  road: RoadPath;
  surface: TerrainSurface;
}

/** The bike on the default Hills road, in the left lane, set up like `vehicle.test.ts`. */
function makeRig(useRegistry = false): Rig {
  applyGroundFriction(SEASON_FRICTION.summer);
  const field = new HeightField();
  const road = loaded(new RoadPath(field, new HeightmapLayerState(), {}));
  const surface = new TerrainSurface(field, road, new RoadCorridor(3.2), true);
  const vehicle = useRegistry ? createVehicle(2, surface, road, null) : new Bike(surface, road);
  const physics = vehicle.physics as unknown as BikePhysics;
  const auto = physics.autodriver;
  auto.roadWidth = 3.2;
  auto.roadLanes = 2;
  auto.roadFriction = SEASON_FRICTION.summer.road;
  vehicle.placeAt(5);
  return { vehicle, physics, road, surface };
}

function frame(rig: Rig, input: VehicleInput): void {
  rig.vehicle.update(DT, input);
  rig.road.advanceVehicleNode(rig.vehicle.position, rig.vehicle);
  rig.road.update();
}

afterEach(() => {
  installCameraModes(COUPE_SPEC);
  vehicleSettings.set("type", 0);
  vehicleSettings.set("speedControl", false);
});

describe("Bike", () => {
  it("is the registered type 2 vehicle with the original's statics", () => {
    const rig = makeRig(true);
    expect(rig.vehicle).toBeInstanceOf(Bike);
    expect(Object.getPrototypeOf(Bike.prototype)).toBe(VehicleBase.prototype);
    expect(Object.getOwnPropertyNames(Bike.prototype)).toEqual(["constructor"]);
    expect(rig.vehicle.spec).toBe(BIKE_SPEC);
    expect(rig.vehicle.spec.key).toBe("bike");
    expect(rig.vehicle.spec.name).toBe("Bike");
    expect(rig.vehicle.spec.icon).toBe("/img/ico_veh_ebike.svg");
    expect(resolveVehicleType(2)).toBe(BIKE_SPEC);
    expect(BIKE_SPEC.tuningConfig).toBeNull();
    expect(BIKE_SPEC.tuningConfigMeta).toEqual({});
    // `Fi.cameras` (10672-10714) installed by the registry.
    expect(COUPE_CAMERA_MODES.FirstPerson?.posOffset).toEqual([1.25, 1.12, 0]);
    expect(COUPE_CAMERA_MODES.FirstPerson?.isInterior).toBe(true);
    expect(COUPE_CAMERA_MODES.Bonnet?.hideVehicle).toBe(true);
    expect(COUPE_CAMERA_MODES.Chase?.range).toEqual({ min: -1, near: 3, far: 4, max: 21 });
    expect(COUPE_CAMERA_MODES.ChaseFar?.range).toEqual({ min: -3, near: 6, far: 9, max: 16 });
  });

  it("drives two wheels with the class's metrics, tuning and layout", () => {
    const { physics } = makeRig();
    expect(physics.wheels).toHaveLength(2);
    expect(physics.wheelF.front).toBe(true);
    expect(physics.wheelR.front).toBe(false);
    expect(physics.wheelF.relPos.x).toBeCloseTo(1.9, 12);
    expect(physics.wheelR.relPos.x).toBe(0);
    // `di.metrics` (11157-11168) + `prepMetrics`.
    expect(physics.metrics.wheelBase).toBe(1.9);
    expect(physics.metrics.wheelRadius).toBe(0.32);
    expect(physics.metrics.maxLean).toBe(1.05);
    expect(physics.metrics.wheelMass).toBe(40);
    expect(physics.metrics.wheelCircumference).toBeCloseTo(0.32 * 2 * Math.PI, 12);
    expect(physics.metrics.shadowMapSize).toBeCloseTo(1.9 * 1.5, 12);
    // `di.tuning` (11170-11208).
    expect(physics.tuning).toEqual(BIKE_SPEC.tuning);
    expect(physics.tuning.accel).toBe(10);
    expect(physics.tuning.topSpeed).toBeCloseTo(240 / 3.6, 12);
    expect(physics.tuning.maxSteer).toBe(0.68);
    expect(physics.tuning.shockForce).toBe(8);
    expect(physics.tuning.tyreFriction).toBe(1);
    // `di.layout` (11209-11214) plus the two wheel positions.
    expect(physics.layout.headlightPos).toEqual({ x: 2.1, y: 0.5, z: 0.1 });
    expect(physics.layout.headlightTarget).toEqual({ x: 3.1, y: 0.45, z: 0.1 });
    expect(physics.layout.steeringWheelPos).toEqual({ x: 1.65, y: 0.74, z: 0 });
    expect(physics.layout.steeringWheelAngle).toBe(-0.3);
    expect(BIKE_SPEC.layout.wheels).toEqual([
      { x: 1.9, z: 0 },
      { x: 0, z: 0 },
    ]);
  });

  it("starts planted on the road surface", () => {
    const { vehicle, physics } = makeRig();
    expect(vehicle.onRoad).toBe(true);
    vehicle.update(0.01, IDLE_INPUT);
    expect(vehicle.onRoad).toBe(true);
    expect(vehicle.roadDistance).toBeLessThan(1);
    expect(Number.isFinite(vehicle.position.y)).toBe(true);
    expect(physics.wheelF.onRoad || physics.wheelR.onRoad).toBe(true);
  });

  it("accelerates under throttle and travels forward", () => {
    const { vehicle } = makeRig();
    const startX = vehicle.position.x;
    const startZ = vehicle.position.z;
    for (let i = 0; i < 200; i++) vehicle.update(0.01, THROTTLE);
    expect(vehicle.speed).toBeGreaterThan(5);
    expect(vehicle.speed).toBeLessThan(30);
    expect(Math.hypot(vehicle.position.x - startX, vehicle.position.z - startZ)).toBeGreaterThan(5);
  });

  it("brakes to a stop", () => {
    const { vehicle } = makeRig();
    for (let i = 0; i < 150; i++) vehicle.update(0.01, THROTTLE);
    for (let i = 0; i < 250; i++) vehicle.update(0.01, BRAKE);
    expect(Math.abs(vehicle.speed)).toBeLessThan(0.5);
  });

  it("reverses under back throttle", () => {
    const { vehicle } = makeRig();
    const startX = vehicle.position.x;
    const startZ = vehicle.position.z;
    for (let i = 0; i < 300; i++) vehicle.update(0.01, REVERSE);
    expect(vehicle.direction).toBe(-1);
    expect(vehicle.speed).toBeGreaterThan(0.5);
    expect(Math.hypot(vehicle.position.x - startX, vehicle.position.z - startZ)).toBeGreaterThan(1);
  });

  it("steers and leans into turns on the two wheels", () => {
    const left = makeRig();
    const right = makeRig();
    const base = left.vehicle.heading;
    const goLeft: VehicleInput = { throttle: 1, steer: -1, brake: false, handbrake: false, boost: false };
    const goRight: VehicleInput = { throttle: 1, steer: 1, brake: false, handbrake: false, boost: false };
    let maxLeanLeft = 0;
    let maxLeanRight = 0;
    for (let i = 0; i < 100; i++) {
      left.vehicle.update(0.01, goLeft);
      right.vehicle.update(0.01, goRight);
      maxLeanLeft = Math.max(maxLeanLeft, Math.abs(left.physics.roll));
      maxLeanRight = Math.max(maxLeanRight, Math.abs(right.physics.roll));
    }
    const leftDelta = left.vehicle.heading - base;
    const rightDelta = right.vehicle.heading - base;
    expect(leftDelta).not.toBe(0);
    expect(rightDelta).not.toBe(0);
    expect(Math.sign(leftDelta)).toBe(-Math.sign(rightDelta));
    expect(maxLeanLeft).toBeGreaterThan(0.02);
    expect(maxLeanRight).toBeGreaterThan(0.02);
    expect(Math.sign(left.physics.roll)).not.toBe(Math.sign(right.physics.roll));
  });

  it("stays upright on a straight road", () => {
    const { vehicle, physics } = makeRig();
    for (let i = 0; i < 240; i++) vehicle.update(0.01, THROTTLE);
    expect(vehicle.onRoad).toBe(true);
    expect(Math.abs(physics.roll)).toBeLessThan(0.35);
    expect(Math.abs(physics.tiltX)).toBeLessThan(0.45);
    expect(Number.isFinite(vehicle.position.y)).toBe(true);
  });

  it("switches between the bike and the car classes in place", () => {
    const rig = makeRig(true);
    const { vehicle, road, surface } = rig;
    vehicle.placeAt(5);
    const auto = rig.physics.autodriver;
    auto.roadWidth = 3.2;
    auto.roadLanes = 2;
    auto.roadFriction = 0.9;
    auto.driveLane = "right";
    const laneOffset = rig.physics.driveLaneOffset;
    const speedControl = new SpeedControl(vehicle.physics);
    vehicleSettings.set("speedControl", true);
    expect(rig.physics.hasSpeedControl).toBe(true);
    // Bike -> Coupe (`Ec.setVehicle`): the controller is replaced, the node stays.
    const coupe = switchVehicleType(vehicle, 0, null);
    expect(coupe).toBe(COUPE_SPEC);
    expect(vehicle.spec).toBe(COUPE_SPEC);
    expect(vehicle.physics).not.toBeInstanceOf(BikePhysics);
    expect(vehicle.physics.autodriver.driveLane).toBe("right");
    expect(vehicle.physics.autodriver.roadFriction).toBe(0.9);
    expect(vehicle.physics.driveLaneOffset).toBe(laneOffset);
    // The node keeps the speed-control flags and the live SpeedControl follows
    // the new physics.
    expect(vehicle.physics.hasSpeedControl).toBe(true);
    vehicleSettings.set("speedControl", false);
    expect(vehicle.physics.hasSpeedControl).toBe(false);
    speedControl.dispose();
    // Coupe -> Bike: back to `Fi`, carrying the node state.
    const bike = switchVehicleType(vehicle, 2, null);
    expect(bike).toBe(BIKE_SPEC);
    expect(vehicle.spec).toBe(BIKE_SPEC);
    expect(vehicle.physics).toBeInstanceOf(BikePhysics);
    const physics = vehicle.physics as unknown as BikePhysics;
    expect(physics.metrics.wheelBase).toBe(1.9);
    expect(physics.autodriver.roadFriction).toBe(0.9);
    expect(vehicle.onRoad).toBe(true);
    expect(vehicle.position).toBe(physics.position);
    // The replanted bike still drives.
    const startX = vehicle.position.x;
    const startZ = vehicle.position.z;
    for (let i = 0; i < 150; i++) vehicle.update(0.01, THROTTLE);
    expect(vehicle.speed).toBeGreaterThan(2);
    expect(Math.hypot(vehicle.position.x - startX, vehicle.position.z - startZ)).toBeGreaterThan(1);
    // The surface reference was carried into the swapped physics (`rebind`).
    vehicle.rebind(surface, road);
    vehicle.placeAt(5);
    expect(vehicle.onRoad).toBe(true);
  });

  it("autodrives along the road", () => {
    const rig = makeRig();
    const input: VehicleInput = { ...IDLE_INPUT, autodrive: true, autodriveMode: "full" };
    let offRoadSeconds = 0;
    for (let i = 0; i < 60 * 20; i++) {
      frame(rig, input);
      if (i > 120 && !rig.vehicle.onRoad) offRoadSeconds += DT;
    }
    expect(offRoadSeconds).toBe(0);
    expect(rig.vehicle.speed).toBeGreaterThan(4);
    expect(rig.physics.autodrive).toBe(true);
    expect(Number.isFinite(rig.vehicle.position.x)).toBe(true);
  });
});
