import type { VehicleAssets } from "../assets/vehicleAssets";
import type { AudioManager } from "../audio/AudioManager";
import type { RoadPath } from "../road/RoadPath";
import type { GroundSurface } from "../terrain/TerrainSurface";
import { DRIFT_SPEC } from "./specs";
import { VehicleBase } from "./VehicleBase";

/**
 * The DriftCoupe: the vehicle class `ft` of the original
 * (`DevMidlineGenerator.7013ef99.js:13559-13725`) on the shared node, with the
 * drift physics `ua` (11694-13558) instead of `Oi`.
 *
 * It has the same public API as the Coupe (`Vehicle`) and the Coach: the class
 * adds nothing to `VehicleBase`, so any of the three can be used wherever
 * another is.
 *
 * Evidence: `ua` (`DevMidlineGenerator.7013ef99.js:11694-13558`; metrics
 * 11698-11708, tuning 11710-11753, layout 11754-11760, `hasSnow` 11891),
 * `ft` (13559-13725; geometry 13563-13570, `maps` 13570, layout 13571-13576,
 * loader 13599-13690, `setDriverSide` 13712-13722, `updateVisuals`
 * 13710-13724), its statics (13727-13862; `Ki` 13545-13558) and the node's
 * `setVehicle` (13996-14031), which forces this class in the Driftmas scene
 * (14002). The class's data is in `specs.ts`.
 */
export class Drift extends VehicleBase {
  constructor(surface: GroundSurface, road: RoadPath, assets: VehicleAssets | null = null, audio: AudioManager | null = null) {
    super(surface, road, assets, DRIFT_SPEC, audio);
  }
}
