import type { VehicleAssets } from "../assets/vehicleAssets";
import type { AudioManager } from "../audio/AudioManager";
import type { RoadPath } from "../road/RoadPath";
import type { GroundSurface } from "../terrain/TerrainSurface";
import { COACH_SPEC } from "./specs";
import { VehicleBase } from "./VehicleBase";

/**
 * The Coach: the vehicle class `ut` of the original
 * (`DevMidlineGenerator.7013ef99.js:7928-8612`) on the shared node and
 * physics of `VehicleBase`.
 *
 * It has the same public API as the Coupe (`Vehicle`): both classes add
 * nothing to `VehicleBase`, so either can be used wherever the other is, and
 * `VehicleBase` itself can be assigned to a `Vehicle`.
 *
 * Evidence: `Oi` (`DevMidlineGenerator.7013ef99.js:6058-7875`), `ut`
 * (7928-8612; metrics 7940-7950, tuning 7951-7992 with `It` 7915-7927, layout
 * 7993-8000, loader 8075-8242, cockpit 8243-8293, dash screen 8294-8476,
 * statics 8478-8612) and the node's `setVehicle` (13996-14031). The class's
 * data is in `specs.ts`.
 */
export class Coach extends VehicleBase {
  constructor(surface: GroundSurface, road: RoadPath, assets: VehicleAssets | null = null, audio: AudioManager | null = null) {
    super(surface, road, assets, COACH_SPEC, audio);
  }
}
