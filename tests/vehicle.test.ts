import { describe, expect, it } from "vitest";
import { loaded } from "./loadRoad";
import { RoadCorridor } from "../src/road/RoadCorridor";
import { RoadPath } from "../src/road/RoadPath";
import { HeightField } from "../src/terrain/HeightField";
import { HeightmapLayerState } from "../src/terrain/HeightmapLayerState";
import { TerrainSurface, applyGroundFriction } from "../src/terrain/TerrainSurface";
import { SEASON_FRICTION } from "../src/environment/Seasons";
import { IDLE_INPUT, Vehicle } from "../src/vehicle/Vehicle";
import type { VehicleInput } from "../src/vehicle/Vehicle";

const DT = 1 / 60;
const THROTTLE: VehicleInput = { throttle: 1, steer: 0, brake: false, handbrake: false, boost: false };

interface Rig {
  vehicle: Vehicle;
  road: RoadPath;
}

/**
 * The car on the default Hills road, in the left lane, with the summer
 * friction table the app applies (`Cp`). The autodriver's road-style inputs
 * (`ze`) are set the way the app sets them; `Le.roadStyle` is the World
 * store's default, which the autodriver reads itself.
 */
function makeRig(): Rig {
  applyGroundFriction(SEASON_FRICTION.summer);
  const field = new HeightField();
  const road = loaded(new RoadPath(field, new HeightmapLayerState(), {}));
  const vehicle = new Vehicle(new TerrainSurface(field, road, new RoadCorridor(3.2), true), road);
  const auto = vehicle.physics.autodriver;
  auto.roadWidth = 3.2;
  auto.roadLanes = 2;
  auto.roadFriction = SEASON_FRICTION.summer.road;
  vehicle.placeAt(5);
  return { vehicle, road };
}

function makeVehicle(): Vehicle {
  return makeRig().vehicle;
}

/** One frame of the app's loop: the car, then the road's vehicle-node advance. */
function frame(rig: Rig, input: VehicleInput): void {
  rig.vehicle.update(DT, input);
  rig.road.advanceVehicleNode(rig.vehicle.position, rig.vehicle);
  rig.road.update();
}

describe("Vehicle", () => {
  it("starts on the road surface", () => {
    const vehicle = makeVehicle();
    // Recovered `Ec.onReset()`: placing the car marks it as on the road
    // (`onRoad = true`, `roadSide = 0`), it does not wait for a physics step.
    expect(vehicle.onRoad).toBe(true);
    vehicle.update(0.01, IDLE_INPUT);
    expect(vehicle.onRoad).toBe(true);
    expect(vehicle.roadDistance).toBeLessThan(1);
    expect(Number.isFinite(vehicle.position.y)).toBe(true);
  });

  it("accelerates under throttle and travels forward", () => {
    const vehicle = makeVehicle();
    const startX = vehicle.position.x;
    const startZ = vehicle.position.z;
    for (let i = 0; i < 200; i++) vehicle.update(0.01, THROTTLE);
    // The recovered model: the key is scaled by `accelFactor` (0.8), so two
    // seconds from rest reach about 8 m/s on this stretch of road.
    expect(vehicle.speed).toBeGreaterThan(7.5);
    expect(vehicle.speed).toBeLessThan(9);
    expect(vehicle.speed).toBeLessThanOrEqual(40.5);
    expect(Math.hypot(vehicle.position.x - startX, vehicle.position.z - startZ)).toBeGreaterThan(7);
  });

  it("brakes to a stop", () => {
    const vehicle = makeVehicle();
    for (let i = 0; i < 150; i++) vehicle.update(0.01, THROTTLE);
    const brake: VehicleInput = { throttle: 0, steer: 0, brake: true, handbrake: false, boost: false };
    for (let i = 0; i < 200; i++) vehicle.update(0.01, brake);
    expect(Math.abs(vehicle.speed)).toBeLessThan(0.5);
  });

  it("reverses under back throttle", () => {
    const vehicle = makeVehicle();
    const startX = vehicle.position.x;
    const startZ = vehicle.position.z;
    const back: VehicleInput = { throttle: -1, steer: 0, brake: false, handbrake: false, boost: false };
    for (let i = 0; i < 300; i++) vehicle.update(0.01, back);
    expect(vehicle.direction).toBe(-1);
    expect(vehicle.speed).toBeGreaterThan(0.5);
    expect(Math.hypot(vehicle.position.x - startX, vehicle.position.z - startZ)).toBeGreaterThan(1);
  });

  it("steering changes heading in opposite directions", () => {
    const left = makeVehicle();
    const right = makeVehicle();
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
    const vehicle = makeVehicle();
    const input: VehicleInput = { throttle: 1, steer: 0.4, brake: false, handbrake: false, boost: false };
    for (let i = 0; i < 600; i++) {
      vehicle.update(0.01, input);
      expect(vehicle.position.y).toBeGreaterThan(1.9);
    }
  });
});

describe("Autodriver", () => {
  it("follows the road in the left lane at the recovered speed", () => {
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
    // `updateCautionParameters`: lane clearance 0.89 m, road friction 1.
    expect(auto.cautionFactor).toBeCloseTo(0.539, 3);
    expect(auto.topSpeedFactor).toBeCloseTo(0.8 - 0.539 * 0.3, 3);
    // `onDriveLaneChanged`: the left lane's centre, times 0.97.
    expect(auto.nominalDriveLaneOffset).toBeCloseTo(-1.6 * 0.97, 5);
    expect(auto.driveLaneOffset).toBeGreaterThan(-1.8);
    expect(auto.driveLaneOffset).toBeLessThan(-1.3);
    // Straight-line target: topSpeed * topSpeedFactor * autodriveSpeedFactor.
    expect(auto.targetSpeed).toBeLessThanOrEqual(40 * auto.topSpeedFactor * 0.8 + 0.01);
    expect(offRoadSeconds).toBe(0);
    expect(minSpeed).toBeGreaterThan(8);
    expect(maxSpeed).toBeLessThan(40 * auto.topSpeedFactor);
    expect(rig.road.vehicleIndex).toBeGreaterThan(50);
  });

  it("speed mode leaves the steering to the player", () => {
    const rig = makeRig();
    const input: VehicleInput = { ...IDLE_INPUT, autodrive: true, autodriveMode: "speed", steer: -1 };
    const start = rig.vehicle.heading;
    for (let i = 0; i < 240; i++) frame(rig, input);
    // The autodriver still manages the speed (the hard turn takes the car off
    // the road, which lowers its target)...
    expect(rig.vehicle.speed).toBeGreaterThan(2);
    // ...while the player's steering turns the car.
    expect(Math.abs(rig.vehicle.heading - start)).toBeGreaterThan(0.05);
  });

  it("steer mode leaves the throttle to the player", () => {
    const rig = makeRig();
    const input: VehicleInput = { ...IDLE_INPUT, autodrive: true, autodriveMode: "steer" };
    for (let i = 0; i < 120; i++) frame(rig, input);
    expect(rig.vehicle.speed).toBeLessThan(0.5);
    expect(rig.vehicle.physics.autodriver.inputs.steer).not.toBeNaN();
  });

  it("switching autodrive off hands the car back", () => {
    const rig = makeRig();
    const on: VehicleInput = { ...IDLE_INPUT, autodrive: true, autodriveMode: "full" };
    for (let i = 0; i < 600; i++) frame(rig, on);
    expect(rig.vehicle.speed).toBeGreaterThan(10);
    for (let i = 0; i < 120; i++) frame(rig, IDLE_INPUT);
    expect(rig.vehicle.physics.autodrive).toBe(false);
    // Coasting: the car slows down but keeps rolling.
    expect(rig.vehicle.speed).toBeLessThan(22);
    expect(rig.vehicle.speed).toBeGreaterThan(2);
  });
});
