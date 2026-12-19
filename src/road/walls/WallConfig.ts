import { BarrierSegment } from "./BarrierSegment";
import { DrystoneSegment } from "./DrystoneSegment";
import { FenceSegment } from "./FenceSegment";
import { ParapetSegment } from "./ParapetSegment";
import { BarrierGenerator, BridgeWallGenerator, DrystoneGenerator, SeaWallGenerator } from "./WallGenerators";
import { WallType } from "./WallTypes";
import type { WallConfig } from "./WallTypes";

/**
 * The wall configuration the game builds in `initWalls`
 * (`SettingsManager.a31845d6.js:15781-15808`). The class order is the pool
 * order, which the segment type ids index into; the generator order decides
 * which wall wins a node when several want it.
 */
export function createWallConfig(): WallConfig {
  return {
    classes: [
      { id: WallType.BridgeWall, label: "BridgeWall", class: ParapetSegment },
      { id: WallType.SeaWall, label: "SeaWall", class: ParapetSegment },
      { id: WallType.Barrier, label: "Barrier", class: BarrierSegment },
      { id: WallType.Fence, label: "Fence", class: FenceSegment },
      { id: WallType.Drystone, label: "Drystone", class: DrystoneSegment },
    ],
    generators: [BridgeWallGenerator, SeaWallGenerator, BarrierGenerator, DrystoneGenerator],
  };
}
