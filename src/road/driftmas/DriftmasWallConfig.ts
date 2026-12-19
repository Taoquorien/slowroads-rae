import { DRIFTMAS_WALL_TYPE } from "../../config/DriftmasConfig";
import { WallType } from "../walls/WallTypes";
import type { WallConfig, WallGeneratorClass, WallSegmentClass } from "../walls/WallTypes";
import { DriftmasDrystoneSegment } from "./DriftmasDrystoneSegment";
import { DriftmasFenceSegment } from "./DriftmasFenceSegment";
import { DriftmasParapetSegment } from "./DriftmasParapetSegment";
import {
  DriftmasBarrierGenerator,
  DriftmasBridgeWallGenerator,
  DriftmasDrystoneGenerator,
  DriftmasSeaWallGenerator,
} from "./DriftmasWallGenerators";

/**
 * The wall configuration the Driftmas scene builds in `initWalls`
 * (`SettingsManager.a31845d6.js:34014-34044`). The class order is the pool
 * order, which the segment type ids index into; the generator order decides
 * which wall wins a node when several want it.
 *
 * The shared wall controller is typed for the Hills context and constructors,
 * so the Driftmas classes are adapted to its `WallConfig` here; the scene
 * passes its `DriftmasWallContext` as `WallContext` to the controller.
 */
export function createDriftmasWallConfig(): WallConfig {
  return {
    classes: [
      {
        id: DRIFTMAS_WALL_TYPE.BridgeWall as WallType,
        label: "BridgeWall",
        class: DriftmasParapetSegment as unknown as WallSegmentClass,
      },
      {
        id: DRIFTMAS_WALL_TYPE.SeaWall as WallType,
        label: "SeaWall",
        class: DriftmasParapetSegment as unknown as WallSegmentClass,
      },
      {
        id: DRIFTMAS_WALL_TYPE.Barrier as WallType,
        label: "Barrier",
        class: DriftmasFenceSegment as unknown as WallSegmentClass,
      },
      {
        id: DRIFTMAS_WALL_TYPE.Fence as WallType,
        label: "Fence",
        class: DriftmasFenceSegment as unknown as WallSegmentClass,
      },
      {
        id: DRIFTMAS_WALL_TYPE.Drystone as WallType,
        label: "Drystone",
        class: DriftmasDrystoneSegment as unknown as WallSegmentClass,
      },
    ],
    generators: [
      DriftmasBridgeWallGenerator,
      DriftmasSeaWallGenerator,
      DriftmasBarrierGenerator,
      DriftmasDrystoneGenerator,
    ] as unknown as WallGeneratorClass[],
  };
}
