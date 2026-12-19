import { afterEach, describe, expect, it, vi } from "vitest";
import { loaded } from "./loadRoad";
import { BoxGeometry, Group, Mesh, Texture } from "three";
import type { MeshLambertMaterial, MeshPhongMaterial } from "three";
import type { CockpitAssets, VehicleAssets } from "../src/assets/vehicleAssets";
import { COUPE_CAMERA_MODES } from "../src/camera/CameraModes";
import { DriverSide, cameraState } from "../src/config/ControlSettings";
import { VEHICLE_OPTIONS, offerDriftVehicle, vehicleSettings } from "../src/config/VehicleSettings";
import { driftmasSettings } from "../src/config/WorldSettings";
import { SEASON_FRICTION } from "../src/environment/Seasons";
import { RoadCorridor } from "../src/road/RoadCorridor";
import { RoadPath } from "../src/road/RoadPath";
import type { RoadNode } from "../src/road/RoadNode";
import type { FineLookup } from "../src/road/RoadLookups";
import { HeightField } from "../src/terrain/HeightField";
import { HeightmapLayerState } from "../src/terrain/HeightmapLayerState";
import { TerrainSurface, applyGroundFriction } from "../src/terrain/TerrainSurface";
import type { GroundState, GroundSurface } from "../src/terrain/TerrainSurface";
import type { ClassicWheel, SnowGroundState } from "../src/vehicle/ClassicVehicle";
import { Drift } from "../src/vehicle/Drift";
import { IDLE_INPUT, METRICS, TUNING, Vehicle } from "../src/vehicle/Vehicle";
import type { VehicleInput } from "../src/vehicle/Vehicle";
import { VehicleBase } from "../src/vehicle/VehicleBase";
import { VehicleMaterials } from "../src/vehicle/VehicleMaterials";
import { createVehicle, installCameraModes, resolveVehicleType, sceneForcesDrift, switchVehicleType } from "../src/vehicle/registry";
import { BIKE_SPEC, COACH_SPEC, COUPE_SPEC, DRIFT_MERGED_TUNING, DRIFT_SPEC } from "../src/vehicle/specs";

const DT = 1 / 60;
const THROTTLE: VehicleInput = { throttle: 1, steer: 0, brake: false, handbrake: false, boost: false };
const BRAKE: VehicleInput = { throttle: 0, steer: 0, brake: true, handbrake: false, boost: false };

interface Rig {
  vehicle: Vehicle;
  road: RoadPath;
  surface: TerrainSurface;
}

/**
 * A car on the default Hills road, in the left lane, with the summer friction
 * table the app applies, and the autodriver's road-style inputs set the way
 * the app sets them — the rig of `vehicle.test.ts` and `coach.test.ts`.
 */
function makeRig(): Rig {
  applyGroundFriction(SEASON_FRICTION.summer);
  const field = new HeightField();
  const road = loaded(new RoadPath(field, new HeightmapLayerState(), {}));
  const surface = new TerrainSurface(field, road, new RoadCorridor(3.2), true);
  const vehicle: Vehicle = new Drift(surface, road);
  const auto = vehicle.physics.autodriver;
  auto.roadWidth = 3.2;
  auto.roadLanes = 2;
  auto.roadFriction = SEASON_FRICTION.summer.road;
  vehicle.placeAt(5);
  return { vehicle, road, surface };
}

/** One of the four wheels: 0 front-left, 1 front-right, 2 rear-left, 3 rear-right. */
function wheel(vehicle: Vehicle, i: number): ClassicWheel {
  const found = vehicle.physics.wheels[i];
  if (!found) throw new Error(`no wheel ${i}`);
  return found;
}

/** The Coupe on the same road, for the comparisons with the classic physics. */
function makeCoupe(): Vehicle {
  applyGroundFriction(SEASON_FRICTION.summer);
  const field = new HeightField();
  const road = loaded(new RoadPath(field, new HeightmapLayerState(), {}));
  const surface = new TerrainSurface(field, road, new RoadCorridor(3.2), true);
  const vehicle = new Vehicle(surface, road);
  vehicle.placeAt(5);
  return vehicle;
}

/** One frame of the app's loop: the car, then the road's vehicle-node advance. */
function frame(rig: Rig, input: VehicleInput): void {
  rig.vehicle.update(DT, input);
  rig.road.advanceVehicleNode(rig.vehicle.position, rig.vehicle);
  rig.road.update();
}

/**
 * A ground with snow, as the drift physics calls it: the Hills surface with
 * the three fields `Ed.getGroundState` writes in the Driftmas scene
 * (`SettingsManager.a31845d6.js:34289-34356`) filled in, and the seven
 * parameters of every call recorded. `rs` may be one value for every wheel or
 * one value per wheel (the contact sample of wheel `k` is call `3k`).
 */
class SnowSurface implements GroundSurface {
  readonly calls: Array<{ corridor: boolean; skipWalls: boolean; snowScale: number }> = [];
  constructor(
    private readonly inner: TerrainSurface,
    private readonly sf: number,
    private readonly sd: number | undefined,
    private readonly rs: number | number[],
  ) {}

  heightAt(x: number, z: number): number {
    return this.inner.heightAt(x, z);
  }
  roadsideHeight(x: number, z: number, node: RoadNode, fine?: boolean): number {
    return this.inner.roadsideHeight(x, z, node, fine);
  }
  get roadWidth(): number {
    return this.inner.roadWidth;
  }
  fineLookupAt(x: number, z: number, node?: RoadNode): FineLookup {
    return this.inner.fineLookupAt(x, z, node);
  }
  getGroundState(
    x: number,
    z: number,
    node: RoadNode,
    out: GroundState,
    corridor = false,
    skipWalls = false,
    snowScale = 1,
  ): GroundState {
    const index = this.calls.length;
    this.calls.push({ corridor, skipWalls, snowScale });
    const state = this.inner.getGroundState(x, z, node, out, corridor) as SnowGroundState;
    state.sf = this.sf;
    state.sd = this.sd;
    state.rs = Array.isArray(this.rs) ? (this.rs[Math.floor(index / 3) % this.rs.length] ?? 0) : this.rs;
    return state;
  }
}

function makeSnowRig(sf: number, sd: number | undefined, rs: number | number[]): { vehicle: Vehicle; surface: SnowSurface } {
  const base = makeRig();
  const surface = new SnowSurface(base.surface, sf, sd, rs);
  const vehicle: Vehicle = new Drift(surface, base.road);
  vehicle.placeAt(5);
  return { vehicle, surface };
}

/** The drift's parts under the names the original's meshes carry, without the files. */
function fakeAssets(): VehicleAssets {
  const mesh = (name: string): Mesh => {
    const part = new Mesh(new BoxGeometry(1, 1, 1));
    part.name = name;
    return part;
  };
  const group = (name: string, ...parts: string[]): Group => {
    const object = new Group();
    object.name = name;
    for (const part of parts) object.add(mesh(part));
    return object;
  };
  const cockpit: CockpitAssets = {
    interior: group("drift-interior", "coupe-interior_black", "coupe-interior_grey", "coupe-interior_map", "coupe-interior_windscreen"),
    dash: group("drift-dash", "z_dashboard_Cube009"),
    steer: group("drift-steer", "zs_black_Circle", "zs_grey_Circle003"),
    dashMap: null,
    icons: null,
  };
  return {
    body: group("drift-body", "z_shadow", "z_redlight", "z_rearlight", "z_headlight", "z_map"),
    wheel: group("drift-wheel", "dmwheel_shadow", "dmwheel_tiremap", "dmwheel_metal"),
    paintMap: new Texture(),
    wheelMap: new Texture(),
    windowMap: new Texture(),
    interiorMap: null,
    cockpit,
  };
}

afterEach(() => {
  installCameraModes(COUPE_SPEC);
  vehicleSettings.set("type", 0);
  cameraState.set("isInterior", false);
});

describe("DriftCoupe", () => {
  it("has the same public API as the Coupe and the Coach", () => {
    // The class adds nothing to the node, so it can stand in for either
    // (the assignment in `makeRig` already proves it at compile time).
    expect(Object.getPrototypeOf(Drift.prototype)).toBe(VehicleBase.prototype);
    expect(Object.getOwnPropertyNames(Drift.prototype)).toEqual(["constructor"]);
    const vehicle = makeRig().vehicle;
    expect(vehicle).toBeInstanceOf(Drift);
    expect(vehicle.spec).toBe(DRIFT_SPEC);
    // `o(ft, "key", "drift")`, `o(ft, "name", "DriftCoupe")`, `o(ft, "icon", …)` (13728-13730).
    expect(vehicle.spec.key).toBe("drift");
    expect(vehicle.spec.name).toBe("DriftCoupe");
    expect(vehicle.spec.icon).toBe("/img/ico_veh_drift.svg");
    // The TYPE row does not offer it: `rn` (13874) has no `drift` entry.
    expect(resolveVehicleType(0)).toBe(COUPE_SPEC);
    expect(resolveVehicleType(1)).toBe(COACH_SPEC);
  });

  it("drives with the drift physics, its metrics and its tuningConfig merged over its tuning", () => {
    const vehicle = makeRig().vehicle;
    const p = vehicle.physics;
    expect(p.variant).toBe("drift");
    const { metrics, tuning } = p;
    // `ua.metrics` (11698-11708).
    expect(metrics.axleWidth).toBe(1.54);
    expect(metrics.wheelBase).toBe(2.75);
    expect(metrics.wheelWidth).toBe(0.16);
    expect(metrics.wheelRadius).toBe(0.342665);
    expect(metrics.wheelMass).toBe(20);
    expect(metrics.collisionMargin).toBe(0.16);
    expect(metrics.comHeight).toBe(0.5);
    expect(metrics.boxWidth).toBe(1.42);
    expect(metrics.boxLength).toBe(2.75);
    expect(metrics.wheelCircumference).toBeCloseTo(0.342665 * 2 * Math.PI, 12);
    expect(p.wheels).toHaveLength(4);
    // `ua.tuning` (11710-11753) where `Ki` (13545-13558) has no entry.
    expect(tuning).toEqual(DRIFT_MERGED_TUNING);
    expect(tuning.accel).toBe(8);
    expect(tuning.topSpeed).toBe(40);
    expect(tuning.reverse).toBe(5);
    expect(tuning.brake).toBe(7);
    expect(tuning.jerk).toBe(200);
    expect(tuning.maxSteer).toBe(0.72);
    expect(tuning.steerInterval).toBe(1.1);
    expect(tuning.corneringFactor).toBe(0.35);
    expect(tuning.corneringCaution).toBe(0);
    expect(tuning.lonFrictionFactor).toBe(0.5);
    expect(tuning.lockDiffOnlyRear).toBe(true);
    expect(tuning.cautionFactor).toBe(1);
    expect(tuning.minCautionFactor).toBe(0.2);
    // The config's values win (`onTuningConfig`, 13585-13588, fires at 13592).
    expect(tuning.steerAssist).toBe(0.8);
    expect(tuning.counterSteerAssist).toBe(0);
    expect(tuning.rearStability).toBe(0.5);
    expect(tuning.tyreFriction).toBe(1.4);
    expect(tuning.kineticFrictionFactor).toBe(0.9);
    expect(tuning.tyreStiffness).toBe(1);
    expect(tuning.lockDiff).toBe(false);
    expect(tuning.shockTravel).toBe(0.16);
    expect(tuning.shockForce).toBe(3.2);
    expect(tuning.damping).toBe(10);
    expect(tuning.weightFactor).toBe(0.1);
    expect(tuning.wheelMassFactor).toBe(0.2);
    // The merged tuning's peak slip angle over the grip factor, which is 1 by
    // default (`updatePeakSlipAngle`, 7724-7728; `onReady` runs it, 6296).
    expect(p.peakSlipAngle).toBeCloseTo(0.1, 12);
    // `this.autodriver.hasSnow = !0` (11891): the off-road reset never fires.
    expect(p.autodriver.hasSnow).toBe(true);
    expect(makeCoupe().physics.autodriver.hasSnow).toBe(false);
  });

  it("carries the class's layout, camera table and tuning menu", () => {
    const { layout, cameras, tuningConfigMeta } = DRIFT_SPEC;
    // `ft.layout` (13571-13576); `ft` calls `prepMetrics` again (13584), so the
    // headlights take these and not `ua`'s (11754-11755).
    expect(layout.headlightPos).toEqual({ x: 3.1, y: 0.75, z: 0.64 });
    expect(layout.headlightTarget).toEqual({ x: 4.1, y: 0.6, z: 0.74 });
    expect(layout.steeringWheelPos).toEqual({ x: 1.75, y: 0.92, z: 0.32 });
    expect(layout.steeringWheelAngle).toBe(0.3);
    // `s.position.copy(this.layout.steeringPos)` on the dash (13647).
    expect(layout.dashPos).toEqual({ x: 1.75, y: 0.92, z: 0.32 });
    // `ua.resolveChassisTransformNew` lerps the cockpit by a fixed 0.4 (12728).
    expect(layout.cockpitLerp).toBe(0.4);
    // `ft.cameras` (13853-13862): the five base modes with the drift's offsets.
    expect(Object.keys(cameras).sort()).toEqual(["Bonnet", "Bumper", "Chase", "ChaseFar", "FirstPerson"]);
    expect(cameras.Chase?.posOffset).toEqual([1.4, 0, 0]);
    expect(cameras.ChaseFar?.posOffset).toEqual([1.4, 0, 0]);
    expect(cameras.FirstPerson?.posOffset).toEqual([1.38, 1.16, 0.32]);
    expect(cameras.Bonnet?.posOffset).toEqual([3.2, 0.6, 0]);
    expect(cameras.Bumper?.posOffset).toEqual([3.4, 0.25, 0]);
    // `ft.tuningConfigMeta` (13730-13850): twelve rows, steerAssist first.
    expect(Object.keys(tuningConfigMeta)).toEqual([
      "steerAssist",
      "counterSteerAssist",
      "weightFactor",
      "wheelMassFactor",
      "rearStability",
      "tyreFriction",
      "kineticFrictionFactor",
      "tyreStiffness",
      "damping",
      "shockTravel",
      "shockForce",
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

  it("accelerates under throttle, faster than the Coach, and stays under its top speed", () => {
    const vehicle = makeRig().vehicle;
    const startX = vehicle.position.x;
    const startZ = vehicle.position.z;
    for (let i = 0; i < 200; i++) vehicle.update(0.01, THROTTLE);
    // `accel` 8, doubled at low speed (`handleInput`), on the lighter chassis
    // (`weightFactor` 0.1): about 9 m/s after two seconds, against the
    // Coach's 5.6.
    expect(vehicle.speed).toBeGreaterThan(7);
    expect(vehicle.speed).toBeLessThan(12);
    expect(Math.hypot(vehicle.position.x - startX, vehicle.position.z - startZ)).toBeGreaterThan(7);
    // Six seconds of straight throttle are still on the road; the speed is
    // drag-limited well under `topSpeed` 40.
    for (let i = 0; i < 400; i++) vehicle.update(0.01, THROTTLE);
    expect(vehicle.onRoad).toBe(true);
    expect(vehicle.speed).toBeGreaterThan(18);
    expect(vehicle.speed).toBeLessThan(30);
  });

  it("brakes to a stop and steers in opposite directions", () => {
    const vehicle = makeRig().vehicle;
    for (let i = 0; i < 150; i++) vehicle.update(0.01, THROTTLE);
    const cruising = vehicle.speed;
    expect(cruising).toBeGreaterThan(3);
    // The screen brake presses Backward (`updateScreen`, 3691-3700), which
    // brakes while the car is rolling forward and backs up once it has
    // stopped: `brake` 7 at half strength at this speed (3.5 m/s²) stops it
    // in about three seconds.
    let stopped = false;
    for (let i = 0; i < 400 && !stopped; i++) {
      vehicle.update(0.01, BRAKE);
      stopped = Math.abs(vehicle.speed) < 0.3;
    }
    expect(stopped).toBe(true);
    const left = makeRig().vehicle;
    const right = makeRig().vehicle;
    const base = left.heading;
    const goLeft: VehicleInput = { ...THROTTLE, steer: -1 };
    const goRight: VehicleInput = { ...THROTTLE, steer: 1 };
    for (let i = 0; i < 100; i++) {
      left.update(0.01, goLeft);
      right.update(0.01, goRight);
    }
    expect(left.heading).toBeLessThan(base);
    expect(right.heading).toBeGreaterThan(base);
  });

  it("steps the physics by 40 ms while a frame is longer than that", () => {
    // `ua.updateLive` (12225-12233): `for (; s > 0.042;) updatePhysics(0.04)`.
    const drift = makeRig().vehicle;
    drift.update(0.1, THROTTLE); // leaves the stationed state
    drift.update(0.1, THROTTLE);
    expect(drift.physics.pdT).toBeCloseTo(0.02, 9);
    const coupe = makeCoupe();
    coupe.update(0.1, THROTTLE);
    coupe.update(0.1, THROTTLE);
    // `Oi.updateLive` (6584-6592): 10 ms steps.
    expect(coupe.physics.pdT).toBeCloseTo(0.01, 9);
  });

  it("takes the drive keys even while autodrive is in full control", () => {
    // `ua.handleInput` (13209-13365) has no `allowDrive`.
    const input: VehicleInput = { ...THROTTLE, autodrive: true, autodriveMode: "full" };
    const drift = makeRig().vehicle;
    drift.setAutodrive(true);
    drift.update(DT, input);
    expect(drift.physics.hasManualAccel).toBe(true);
    expect(drift.physics.inputs.accel).toBeGreaterThan(0);
    const coupe = makeCoupe();
    coupe.setAutodrive(true);
    coupe.update(DT, input);
    expect(coupe.physics.hasManualAccel).toBe(false);
  });

  it("shares the drive per wheel by drive mode", () => {
    // `ua.setDriveMode` (13388-13415): every wheel starts at 0.5; FWD zeroes
    // the rear pair, RWD the front pair.
    const p = makeRig().vehicle.physics;
    const factors = (): number[] => p.wheels.map((wheel) => wheel.driveModeFactor);
    const driven = (): boolean[] => p.wheels.map((wheel) => wheel.hasDrive);
    p.setDriveMode("AWD");
    expect(factors()).toEqual([0.5, 0.5, 0.5, 0.5]);
    expect(driven()).toEqual([true, true, true, true]);
    p.setDriveMode("FWD");
    expect(factors()).toEqual([0.5, 0.5, 0, 0]);
    expect(driven()).toEqual([true, true, false, false]);
    p.setDriveMode("RWD");
    expect(factors()).toEqual([0, 0, 0.5, 0.5]);
    expect(driven()).toEqual([false, false, true, true]);

    // The driven pair is the one that gets the drive (12402-12403).
    const fwd = makeRig().vehicle;
    fwd.physics.setDriveMode("FWD");
    for (let i = 0; i < 20; i++) fwd.update(0.02, THROTTLE);
    expect(wheel(fwd, 0).drive).toBeGreaterThan(0);
    expect(wheel(fwd, 2).drive).toBe(0);
    const rwd = makeRig().vehicle;
    rwd.physics.setDriveMode("RWD");
    for (let i = 0; i < 20; i++) rwd.update(0.02, THROTTLE);
    expect(wheel(rwd, 0).drive).toBe(0);
    expect(wheel(rwd, 2).drive).toBeGreaterThan(0);
    // Half the node's factor per wheel, against the Coupe's whole.
    expect(wheel(rwd, 2).drive).toBeCloseTo(wheel(rwd, 3).drive, 12);
  });

  it("exposes the per-wheel data the snow spray reads", () => {
    // `rd` (`SettingsManager.a31845d6.js:33576-33688`) reads `i`, `dS`,
    // `downforce`, `worldPos`, `snowDepth`, `accel`, `speed`, `slip`,
    // `velocityDir` and `locked`.
    const vehicle = makeRig().vehicle;
    for (let i = 0; i < 100; i++) vehicle.update(0.02, THROTTLE);
    const front = wheel(vehicle, 0);
    expect(front.i).toBe(0);
    expect(front.dS).toBeGreaterThan(0);
    expect(front.downforce).toBeGreaterThan(0);
    expect(front.worldPos.y).toBeGreaterThan(0);
    expect(Number.isFinite(front.accel.x)).toBe(true);
    expect(front.speed).toBeGreaterThan(0);
    expect(front.slip).toBeGreaterThanOrEqual(0);
    expect(front.velocityDir.length()).toBeCloseTo(1, 6);
    expect(front.locked).toBe(false);
    // No snow on the Hills surface: the defaults of `resetWheelState` (12060-12065).
    expect(front.snowDepth).toBe(0);
    expect(front.snowFactor).toBe(1);
    expect(front.snowDrag).toBe(1);
    // `t.accelDir.copy(t.accel).normalize()` (12475).
    expect(front.accelDir.length()).toBeCloseTo(1, 6);
    // The handbrake locks the rear wheels only.
    for (let i = 0; i < 5; i++) vehicle.update(0.02, { ...THROTTLE, handbrake: true });
    expect(wheel(vehicle, 2).locked).toBe(true);
    expect(wheel(vehicle, 0).locked).toBe(false);
  });
});

describe("DriftCoupe on snow", () => {
  it("reads the snow and the road side from the ground state", () => {
    // `ua.updateWheelContact` (12957-12968).
    const { vehicle, surface } = makeSnowRig(0.5, 0.4, -1);
    vehicle.update(0.02, IDLE_INPUT);
    // `n.roadSide = this.wheels[0].roadSide` (12497) reads the first wheel
    // before this frame's contact, so the node's value is one frame behind.
    expect(vehicle.physics.roadSide).toBe(0);
    surface.calls.length = 0;
    vehicle.update(0.02, IDLE_INPUT);
    for (const part of vehicle.physics.wheels) {
      expect(part.snowFactor).toBe(0.5);
      expect(part.snowDepth).toBe(0.4);
      expect(part.roadSide).toBe(-1);
      // (1 - 0.5) ** 2 * 220 = 55, times 0.4 ** 2 (the depth is under 1 m), plus 1.
      expect(part.snowDrag).toBeCloseTo(9.8, 9);
    }
    // `n.roadSide = this.wheels[0].roadSide` (12497): the wheels agree.
    expect(vehicle.physics.roadSide).toBe(-1);
    // A reset clears the node's road side (`Ec.onReset`, 14080).
    vehicle.reset();
    expect(vehicle.physics.roadSide).toBe(0);

    // Three queries per wheel (12951-13000): the contact point, then the two
    // side samples, which skip the walls; the lateral one takes more of the
    // cleared snow off the height the faster the wheel moves that way.
    expect(surface.calls).toHaveLength(12);
    for (let k = 0; k < 4; k++) {
      expect(surface.calls[3 * k]).toEqual({ corridor: true, skipWalls: false, snowScale: 1 });
      expect(surface.calls[3 * k + 1]!.corridor).toBe(false);
      expect(surface.calls[3 * k + 1]!.skipWalls).toBe(true);
      expect(surface.calls[3 * k + 1]!.snowScale).toBeGreaterThanOrEqual(1);
      expect(surface.calls[3 * k + 2]).toEqual({ corridor: false, skipWalls: true, snowScale: 1 });
    }
  });

  it("reports no road side when the wheels are on different sides", () => {
    // `n.roadSide !== t.roadSide && (n.roadSide = 0)` (12502).
    const { vehicle } = makeSnowRig(1, undefined, [1, 1, -1, -1]);
    vehicle.update(0.02, IDLE_INPUT);
    vehicle.update(0.02, IDLE_INPUT);
    expect(vehicle.physics.wheels.map((part) => part.roadSide)).toEqual([1, 1, -1, -1]);
    expect(vehicle.physics.roadSide).toBe(0);
    // Without the snow fields the wheel keeps the defaults.
    expect(wheel(vehicle, 0).snowDrag).toBe(1);
    expect(wheel(vehicle, 0).snowDepth).toBe(0);
  });

  it("drags the car in ploughed snow", () => {
    // `t.snowDrag` multiplies the drag (12447).
    const deep = makeSnowRig(1, 2, 0);
    const ploughed = makeSnowRig(0.5, 2, 0);
    for (let i = 0; i < 250; i++) {
      deep.vehicle.update(0.02, THROTTLE);
      ploughed.vehicle.update(0.02, THROTTLE);
    }
    expect(wheel(ploughed.vehicle, 0).snowDrag).toBeCloseTo(56, 9);
    expect(wheel(deep.vehicle, 0).snowDrag).toBe(1);
    expect(deep.vehicle.speed).toBeGreaterThan(12);
    expect(ploughed.vehicle.speed).toBeLessThan(deep.vehicle.speed * 0.6);
  });
});

describe("DriftCoupe model", () => {
  it("writes the class's colours and maps into the material table", () => {
    const assets = fakeAssets();
    const materials = new VehicleMaterials(assets, DRIFT_SPEC.model);
    // `ft.init` (13596-13598).
    expect(materials.windscreen.color.getHex()).toBe(0xeeeeee);
    expect(materials.metal.color.getHex()).toBe(0x3b3b3b);
    expect(materials.metal.specular.getHex()).toBe(0x555555);
    expect(materials.map.specular.getHex()).toBe(0x444444);
    // `maps` (13570): paint, tyre and windscreen; no interior map.
    expect(materials.map.map).toBe(assets.paintMap);
    expect(materials.tiremap.map).toBe(assets.wheelMap);
    expect(materials.windscreen.map).toBe(assets.windowMap);
    expect(materials.interior.map).toBeNull();
    // `getMaterialByName` (2607-2612) on the names the drift's parts carry.
    expect(materials.getMaterialByName("z_map")).toBe(materials.map);
    expect(materials.getMaterialByName("z_shadow")).toBe(materials.shadow);
    expect(materials.getMaterialByName("z_redlight")).toBe(materials.redlight);
    expect(materials.getMaterialByName("z_rearlight")).toBe(materials.rearlight);
    expect(materials.getMaterialByName("z_headlight")).toBe(materials.headlight);
    expect(materials.getMaterialByName("dmwheel_tiremap")).toBe(materials.tiremap);
    expect(materials.getMaterialByName("dmwheel_metal")).toBe(materials.metal);
    expect(materials.getMaterialByName("coupe-interior_black")).toBe(materials.black);
    expect(materials.getMaterialByName("coupe-interior_grey")).toBe(materials.grey);
    expect(materials.getMaterialByName("coupe-interior_map")).toBe(materials.map);
    expect(materials.getMaterialByName("coupe-interior_windscreen")).toBe(materials.windscreen);
    expect(materials.getMaterialByName("zs_black_Circle")).toBe(materials.black);
    expect(materials.getMaterialByName("zs_grey_Circle003")).toBe(materials.grey);
    // No material is called `dashboard`: the dash takes the table's default.
    expect(materials.getMaterialByName("z_dashboard_Cube009")).toBe(materials.default);
  });

  it("matches the shared table's light, glass and windscreen colours", () => {
    const materials = new VehicleMaterials(fakeAssets(), DRIFT_SPEC.model);
    // `ed` (`DevMidlineGenerator.7013ef99.js:2527-2553`).
    expect(materials.redlight.color.getHex()).toBe(0x664444);
    expect(materials.rearlight.color.getHex()).toBe(0x664444);
    expect(materials.reverselight.color.getHex()).toBe(0x666644);
    expect(materials.reverselight.emissive.getHex()).toBe(0xffff88);
    expect(materials.headlight.color.getHex()).toBe(0x666666);
    expect(materials.headlight.emissive.getHex()).toBe(0xffffdd);
    expect(materials.window.color.getHex()).toBe(0x666b77);
    expect(materials.window.specular.getHex()).toBe(0x88bbff);
    // The Coupe, Coach and Bike all write 5596791 (0x556677) into `windscreen`
    // (8081, 8777, 11299); the Drift writes 0xeeeeee (13596).
    expect(COUPE_SPEC.model.materials.windscreen).toBe(0x556677);
    expect(COACH_SPEC.model.materials.windscreen).toBe(0x556677);
    expect(BIKE_SPEC.model.materials.windscreen).toBe(0x556677);
    expect(new VehicleMaterials(fakeAssets(), COUPE_SPEC.model).windscreen.color.getHex()).toBe(0x556677);
    expect(materials.windscreen.color.getHex()).toBe(0xeeeeee);
  });

  it("mounts the model and the cockpit without a dash screen", () => {
    const rig = makeRig();
    const assets = fakeAssets();
    const vehicle: Vehicle = new Drift(rig.surface, rig.road, assets);
    vehicle.placeAt(5);
    expect(vehicle.hasOriginalModel).toBe(true);
    const find = (name: string): Mesh => vehicle.group.getObjectByName(name) as Mesh;
    // `s.position.y += 0.02` (13614) and the table's materials (13608-13612).
    const body = vehicle.group.getObjectByName("drift-body") as Group;
    expect(body.position.y).toBe(0.02);
    expect((find("z_map").material as MeshPhongMaterial).map).toBe(assets.paintMap);
    expect(find("z_shadow").castShadow).toBe(true);
    // `a.position.z -= wheelWidth / 2` and the radius scale (13627-13633).
    const tyre = find("dmwheel_tiremap");
    expect(tyre.position.z).toBeCloseTo(-0.08, 12);
    expect(tyre.scale.x).toBeCloseTo(0.342665, 12);
    expect((tyre.material as MeshLambertMaterial).map).toBe(assets.wheelMap);
    // The dash sits at the steering position (13647) and takes the table's
    // material; there is no screen (13599-13690).
    const dash = vehicle.group.getObjectByName("drift-dash") as Group;
    expect(dash.position.toArray()).toEqual([1.75, 0.92, 0.32]);
    expect((find("z_dashboard_Cube009").material as MeshPhongMaterial).color.getHex()).toBe(0x888888);
    // The steering wheel (13664-13670).
    const steer = vehicle.group.getObjectByName("drift-steer") as Group;
    expect(steer.position.toArray()).toEqual([1.75, 0.92, 0.32]);
    expect(steer.rotation.order).toBe("YZX");
    expect(steer.rotation.z).toBeCloseTo(-0.3, 12);
    // `updateInteriorVisibility` (13703-13709): outside the car only the body shows.
    const interior = vehicle.group.getObjectByName("drift-interior") as Group;
    expect(body.visible).toBe(true);
    expect(interior.visible).toBe(false);
    expect(dash.visible).toBe(false);
    expect(steer.visible).toBe(false);
    cameraState.set("isInterior", true);
    vehicle.updateInteriorVisibility();
    expect(body.visible).toBe(false);
    expect(interior.visible).toBe(true);
    expect(dash.visible).toBe(true);
    expect(steer.visible).toBe(true);
    // The drift's `updateInteriorVisibility` does not switch the fog off on
    // the plain body materials, as the classes with a dash screen do.
    expect((find("coupe-interior_black").material as MeshLambertMaterial).fog).toBe(true);
    // `setDriverSide` (13712-13722): the cockpit mirrors in z.
    vehicle.setDriverSide(DriverSide.Left);
    expect(interior.scale.z).toBe(-1);
    expect(steer.position.z).toBeCloseTo(-0.32, 12);
    expect(dash.position.z).toBeCloseTo(-0.32, 12);
    vehicle.setDriverSide(DriverSide.Right);
    expect(interior.scale.z).toBe(1);
    expect(steer.position.z).toBeCloseTo(0.32, 12);
    expect(dash.position.z).toBeCloseTo(0.32, 12);
  });
});

describe("Vehicle registry: the Driftmas scene", () => {
  // The flag is only ever set (13881-13885), so the tile is taken off again
  // by hand between the tests that unlock it (it is pushed after the bike, at index 3).
  const removeDriftOption = (): void => {
    const index = VEHICLE_OPTIONS.findIndex((option) => option.key === "drift");
    if (index >= 0) VEHICLE_OPTIONS.splice(index, 1);
  };
  afterEach(removeDriftOption);

  it("forces the drift vehicle in scene 2 whatever the type setting says", () => {
    // `Le.scene == 2 && (s = "drift")` (14002); `Pd.Driftmas` is 2 (5432).
    expect(sceneForcesDrift(0)).toBe(false);
    expect(sceneForcesDrift(1)).toBe(false);
    expect(sceneForcesDrift(2)).toBe(true);
    expect(resolveVehicleType(0, 0)).toBe(COUPE_SPEC);
    expect(resolveVehicleType(1, 1)).toBe(COACH_SPEC);
    expect(resolveVehicleType(2, 0)).toBe(BIKE_SPEC);
    expect(resolveVehicleType(0, 2)).toBe(DRIFT_SPEC);
    expect(resolveVehicleType(1, 2)).toBe(DRIFT_SPEC);
    expect(resolveVehicleType(2, 2)).toBe(DRIFT_SPEC);
    // An index the row does not offer (without the unlock it holds three
    // vehicles) still falls back to the Coupe and is written back as 0
    // (13997-14000), and then the scene has its word.
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vehicleSettings.set("type", 1);
    expect(resolveVehicleType(3, 2)).toBe(DRIFT_SPEC);
    expect(vehicleSettings.get("type")).toBe(0);
    expect(warn).toHaveBeenCalled();
    expect(resolveVehicleType(3)).toBe(COUPE_SPEC);
    warn.mockRestore();
  });

  it("creates the drift class with its camera table", () => {
    const rig = makeRig();
    const drift = createVehicle(1, rig.surface, rig.road, null, 2);
    expect(drift).toBeInstanceOf(Drift);
    expect(drift.spec.key).toBe("drift");
    expect(COUPE_CAMERA_MODES.Chase?.posOffset).toEqual([1.4, 0, 0]);
    expect(COUPE_CAMERA_MODES.ChaseFar?.posOffset).toEqual([1.4, 0, 0]);
    expect(COUPE_CAMERA_MODES.FirstPerson?.posOffset).toEqual([1.38, 1.16, 0.32]);
    expect(COUPE_CAMERA_MODES.Bonnet?.posOffset).toEqual([3.2, 0.6, 0]);
    expect(COUPE_CAMERA_MODES.Bumper?.posOffset).toEqual([3.4, 0.25, 0]);
    const coupe = createVehicle(0, rig.surface, rig.road, null, 0);
    expect(coupe).toBeInstanceOf(Vehicle);
    expect(coupe).not.toBeInstanceOf(Drift);
    expect(COUPE_CAMERA_MODES.FirstPerson?.posOffset).toEqual([1.36, 1.07, 0.32]);
    expect(COUPE_CAMERA_MODES.Bumper?.posOffset).toEqual([3.4, 0.2, 0]);
  });

  it("switches to the drift class in place and back", () => {
    const rig = makeRig();
    const vehicle: Vehicle = new Vehicle(rig.surface, rig.road);
    vehicle.placeAt(5);
    const group = vehicle.group;
    const physics = vehicle.physics;
    expect(vehicle.spec.key).toBe("coupe");
    expect(vehicle.physics.variant).toBe("classic");
    for (let i = 0; i < 300; i++) vehicle.update(0.01, THROTTLE);
    expect(vehicle.speed).toBeGreaterThan(8);
    let resets = 0;
    vehicle.addResetListener(() => resets++);

    // Hills -> Driftmas: the same node, the drift's class.
    expect(switchVehicleType(vehicle, 0, null, 2)).toBe(DRIFT_SPEC);
    expect(vehicle.spec.key).toBe("drift");
    expect(vehicle.group).toBe(group);
    expect(vehicle.physics).toBe(physics);
    expect(vehicle.physics.variant).toBe("drift");
    expect(vehicle.physics.metrics.wheelBase).toBe(2.75);
    expect(vehicle.physics.tuning.topSpeed).toBe(40);
    expect(vehicle.physics.autodriver.hasSnow).toBe(true);
    expect(vehicle.physics.wheels).toHaveLength(4);
    // `speedControlTarget` is clamped to the new class's top speed (14023-14026).
    expect(vehicleSettings.get("speedControlTarget")).toBeLessThanOrEqual(40 * 3.6);
    // The new controller's `onReady` puts the car back on the road, at rest.
    expect(vehicle.speed).toBe(0);
    expect(vehicle.onRoad).toBe(true);
    expect(resets).toBe(1);
    expect(COUPE_CAMERA_MODES.FirstPerson?.posOffset).toEqual([1.38, 1.16, 0.32]);
    // The scene keeps forcing the class: another type is a no-op (14002).
    expect(switchVehicleType(vehicle, 0, null, 2)).toBeNull();
    expect(switchVehicleType(vehicle, 1, null, 2)).toBeNull();
    expect(vehicle.spec.key).toBe("drift");
    for (let i = 0; i < 200; i++) vehicle.update(0.01, THROTTLE);
    expect(vehicle.speed).toBeGreaterThan(7);
    expect(vehicle.speed).toBeLessThan(12);

    // Driftmas -> Hills: the Coupe's numbers are back.
    expect(switchVehicleType(vehicle, 0, null, 0)).toBe(COUPE_SPEC);
    expect(vehicle.spec.key).toBe("coupe");
    expect(vehicle.physics.variant).toBe("classic");
    expect(vehicle.physics.autodriver.hasSnow).toBe(false);
    expect(vehicle.physics.metrics.wheelBase).toBe(METRICS.wheelBase);
    expect(vehicle.physics.tuning.topSpeed).toBe(TUNING.topSpeed);
    expect(vehicle.physics.tuning.steerAssist).toBe(TUNING.steerAssist);
    expect(vehicle.speed).toBe(0);
    expect(vehicle.onRoad).toBe(true);
    expect(resets).toBe(2);
    expect(COUPE_CAMERA_MODES.FirstPerson?.posOffset).toEqual([1.36, 1.07, 0.32]);
    expect(COUPE_CAMERA_MODES.Bumper?.posOffset).toEqual([3.4, 0.2, 0]);
    for (let i = 0; i < 200; i++) vehicle.update(0.01, THROTTLE);
    expect(vehicle.speed).toBeGreaterThan(7.5);
    expect(vehicle.speed).toBeLessThan(9);
  });

  it("keeps autodrive across a switch into the Driftmas scene", () => {
    const rig = makeRig();
    const vehicle: Vehicle = new Vehicle(rig.surface, rig.road);
    vehicle.placeAt(5);
    const on: VehicleInput = { ...IDLE_INPUT, autodrive: true, autodriveMode: "full" };
    for (let i = 0; i < 300; i++) {
      vehicle.update(DT, on);
      rig.road.advanceVehicleNode(vehicle.position, vehicle);
      rig.road.update();
    }
    expect(vehicle.inAutodrive).toBe(true);
    switchVehicleType(vehicle, 0, null, 2);
    // `Oi.onReady` (6300): the new controller takes the node's flag.
    expect(vehicle.inAutodrive).toBe(true);
    expect(vehicle.physics.autodrive).toBe(true);
    for (let i = 0; i < 600; i++) {
      vehicle.update(DT, on);
      rig.road.advanceVehicleNode(vehicle.position, vehicle);
      rig.road.update();
    }
    expect(vehicle.speed).toBeGreaterThan(5);
    expect(vehicle.onRoad).toBe(true);
  });

  it("offers the drift vehicle in the TYPE row once the Driftmas unlock is given", () => {
    // `Ja.subscribe(…)` (13881-13885): `rn.drift` and a fourth entry in `Bi`,
    // the list `ad.type.options` already points at (13880), after the Coupe,
    // the Coach and the Bike.
    expect(VEHICLE_OPTIONS.map((option) => option.key)).toEqual(["coupe", "coach", "bike"]);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vehicleSettings.set("type", 0);
    expect(resolveVehicleType(3, 0)).toBe(COUPE_SPEC);
    expect(vehicleSettings.get("type")).toBe(0);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();

    driftmasSettings.set("unlocked", true);
    expect(VEHICLE_OPTIONS[3]).toEqual({ key: "drift", readable: "DriftCoupe", icon: "/img/ico_veh_drift.svg" });
    expect(offerDriftVehicle()).toBe(false);
    expect(VEHICLE_OPTIONS).toHaveLength(4);

    // `Bi[e].key` -> `fa[s]` in any scene, and the scene still has its word.
    expect(resolveVehicleType(3, 0)).toBe(DRIFT_SPEC);
    expect(resolveVehicleType(3, 2)).toBe(DRIFT_SPEC);
    expect(resolveVehicleType(0, 2)).toBe(DRIFT_SPEC);
    expect(resolveVehicleType(0, 0)).toBe(COUPE_SPEC);
    expect(resolveVehicleType(1, 0)).toBe(COACH_SPEC);
    expect(resolveVehicleType(2, 0)).toBe(BIKE_SPEC);
    const rig = makeRig();
    expect(createVehicle(3, rig.surface, rig.road, null, 0)).toBeInstanceOf(Drift);
    const vehicle: Vehicle = new Vehicle(rig.surface, rig.road);
    vehicle.placeAt(5);
    expect(switchVehicleType(vehicle, 3, null, 0)).toBe(DRIFT_SPEC);
    expect(vehicle.spec.key).toBe("drift");
    expect(switchVehicleType(vehicle, 3, null, 0)).toBeNull();
    expect(switchVehicleType(vehicle, 0, null, 0)).toBe(COUPE_SPEC);

    // Without the tile the index falls back to the Coupe again.
    removeDriftOption();
    const warnAgain = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(resolveVehicleType(3, 0)).toBe(COUPE_SPEC);
    expect(vehicleSettings.get("type")).toBe(0);
    warnAgain.mockRestore();
  });
});
