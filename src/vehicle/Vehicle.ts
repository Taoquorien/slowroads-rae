import type { VehicleAssets } from "../assets/vehicleAssets";
import type { AudioManager } from "../audio/AudioManager";
import type { RoadPath } from "../road/RoadPath";
import type { GroundSurface } from "../terrain/TerrainSurface";
import { COUPE_SPEC } from "./specs";
import { VehicleBase } from "./VehicleBase";

export { METRICS, TUNING } from "./ClassicVehicle";
export { IDLE_INPUT } from "./VehicleBase";
export type { VehicleInput } from "./VehicleBase";

/**
 * The Coupe: the vehicle class `yt` of the original
 * (`DevMidlineGenerator.7013ef99.js:8677-9271`) on the shared node and
 * physics of `VehicleBase`.
 *
 * Evidence: `Oi` (`DevMidlineGenerator.7013ef99.js:6058-7875`), the input
 * manager's key mapping and steering smoother (3374-3700, 3880-3935) and
 * `updateVehicleState` (`nodes/3.da2ad8c8.js:1113-1128`). See docs/reference/vehicle.md.
 */
export class Vehicle extends VehicleBase {
  constructor(surface: GroundSurface, road: RoadPath, assets: VehicleAssets | null = null, audio: AudioManager | null = null) {
    super(surface, road, assets, COUPE_SPEC, audio);
  }
}
