import type { VehicleAssetSet } from "../assets/vehicleAssets";
import type { AudioManager } from "../audio/AudioManager";
import { COUPE_CAMERA_MODES } from "../camera/CameraModes";
import { debugLog } from "../config/DebugLog";
import { VEHICLE_OPTIONS, offerDriftVehicle, setVehicleLoading, vehicleSettings } from "../config/VehicleSettings";
import { driftmasSettings } from "../config/WorldSettings";
import type { RoadPath } from "../road/RoadPath";
import type { GroundSurface } from "../terrain/TerrainSurface";
import { Bike } from "./Bike";
import { Coach } from "./Coach";
import { Drift } from "./Drift";
import { Vehicle } from "./Vehicle";
import type { VehicleBase } from "./VehicleBase";
import { VEHICLE_SPECS } from "./specs";
import type { AnyVehicleSpec, VehicleKey } from "./specs";

/**
 * The vehicle registry: which class the node drives, by the original's keys.
 *
 * Evidence (`DevMidlineGenerator.7013ef99.js`):
 * - `fa` (13866-13873) maps a key to its class, `rn` (13874) is the order the
 *   TYPE row offers them in (`coupe` 0, `coach` 1, `bike` 2) and `Bi`
 *   (13875-13880) is the row's option list;
 * - `Ec.setVehicle` (13996-14031): an index outside the list falls back to the
 *   Coupe and writes `type = 0`; an option whose key has no class is refused
 *   and the current vehicle stays; the same type is a no-op; otherwise the
 *   node takes the class's `cameras`, `tuning` and `metrics`, announces the
 *   change, clamps `speedControlTarget` to `topSpeed * 3.6` and stores the
 *   class's `tuningConfig` / `tuningConfigMeta`;
 * - `Ye.addListener("type", H.setVehicle.bind(H))` and `onSceneReady` ->
 *   `H.setVehicle(Ye.type)` (`nodes/3.da2ad8c8.js:977, 983`).
 *
 * The drift class is in `fa` from the start, but `rn` and `Bi` only gain it
 * from the unlock subscription (13881-13885): until the seed field has been
 * given `unlockdriftmas` the TYPE row has no drift tile and an index past
 * the end of the list falls back to the Coupe; afterwards the drift is the
 * row's last tile (the original's fourth, index 3) and can be driven in any
 * scene. The Driftmas scene forces it whatever the `type` setting says:
 * `Le.scene == 2` (the Driftmas scene, `Pd` 5432) replaces the key with
 * `drift` before anything else is looked at (14002).
 */

// `Ja.subscribe(…)` (13881-13885): the unlock adds the drift vehicle to the
// row's option list. The store calls back at once, so a flag that was already
// set when the page loaded adds the tile before any vehicle is resolved.
driftmasSettings.addListener("unlocked", (unlocked) => {
  if (unlocked) offerDriftVehicle();
});

/**
 * `Le.scene == 2 && (s = "drift")` (14002): whether a scene index forces the
 * drift vehicle, whatever the `type` setting says. 2 is `Pd.Driftmas`; the
 * reconstruction's `SceneId.Driftmas`.
 */
export function sceneForcesDrift(scene: number): boolean {
  return scene === 2;
}

/**
 * `Bi[e].key` -> `fa[s]`. An index the TYPE row does not offer falls back to
 * the Coupe and the setting is written back as 0 (13997-14000). A key the
 * registry has no class for is reported and resolves to null, which leaves
 * the current vehicle alone (14003-14006). With `scene`, a scene that forces
 * the drift vehicle resolves to the drift class.
 */
export function resolveVehicleType(type: number, scene?: number): AnyVehicleSpec | null {
  const option = VEHICLE_OPTIONS[type];
  if (!option) {
    console.warn("VEHICLE: Unrecognised vehicle index", type);
    vehicleSettings.set("type", 0);
    return sceneForcesDrift(scene ?? -1) ? VEHICLE_SPECS.drift : VEHICLE_SPECS.coupe;
  }
  const key = sceneForcesDrift(scene ?? -1) ? "drift" : option.key;
  const spec = VEHICLE_SPECS[key as VehicleKey];
  if (!spec) {
    console.warn("VEHICLE: Failed to load unrecognised vehicle type ", key);
    return null;
  }
  return spec;
}

/**
 * `this.cameras = a.cameras` (14019). The reconstruction's camera controller
 * reads the exported `COUPE_CAMERA_MODES` record by mode name, so the
 * selected vehicle's table is written into that record; the caller then runs
 * the controller's `onVehicleChanged()` (the `ModelChanged` event, 14022).
 */
export function installCameraModes(spec: AnyVehicleSpec): void {
  for (const name of Object.keys(COUPE_CAMERA_MODES)) {
    if (!(name in spec.cameras)) delete COUPE_CAMERA_MODES[name];
  }
  Object.assign(COUPE_CAMERA_MODES, spec.cameras);
}

/** The vehicle the `type` setting asks for in a scene, with its camera table installed. */
export function createVehicle(
  type: number,
  surface: GroundSurface,
  road: RoadPath,
  assets: VehicleAssetSet | null,
  scene?: number,
  audio: AudioManager | null = null,
): VehicleBase {
  const spec = resolveVehicleType(type, scene) ?? VEHICLE_SPECS.coupe;
  installCameraModes(spec);
  if (spec.key === "coach") return new Coach(surface, road, assets?.coach ?? null, audio);
  if (spec.key === "bike") return new Bike(surface, road, assets?.bike ?? null, audio);
  if (spec.key === "drift") return new Drift(surface, road, assets?.drift ?? null, audio);
  return new Vehicle(surface, road, assets?.coupe ?? null, audio);
}

/**
 * A change of the `type` setting, or a scene that has become ready: the node
 * switches class in place. Returns the class it now drives, or null when
 * nothing changed.
 */
export function switchVehicleType(
  vehicle: VehicleBase,
  type: number,
  assets: VehicleAssetSet | null,
  scene?: number,
): AnyVehicleSpec | null {
  const spec = resolveVehicleType(type, scene);
  // `s == this.type` (14002).
  if (!spec || spec.key === vehicle.spec.key) return null;
  // `this.isLoading = !0` (14011): the store refuses another change meanwhile.
  setVehicleLoading(true);
  try {
    // `se.add("VEHICLE: Setting vehicle type " + a.name)` (14016).
    debugLog.add("VEHICLE: Setting vehicle type " + spec.name);
    // `V.set("speedControlTarget", Math.min(V.speedControlTarget, this.tuning.topSpeed * 3.6))` (14023-14026).
    vehicleSettings.set("speedControlTarget", Math.min(vehicleSettings.get("speedControlTarget"), spec.tuning.topSpeed * 3.6));
    vehicle.setSpec(spec, assets?.[spec.key] ?? null);
    installCameraModes(spec);
  } finally {
    setVehicleLoading(false);
  }
  return spec;
}
