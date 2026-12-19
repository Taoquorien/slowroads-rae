import { describe, expect, it } from "vitest";
import { MeshLambertMaterial } from "three";
import { deriveRoadWidthConstants } from "../src/config/GraphicsSettings";
import { RoadNode } from "../src/road/RoadNode";
import { RoadPath } from "../src/road/RoadPath";
import { createWallConfig } from "../src/road/walls/WallConfig";
import { DrystoneGenerator } from "../src/road/walls/WallGenerators";
import { WallController } from "../src/road/walls/WallController";
import { WallType } from "../src/road/walls/WallTypes";
import type { WallContext, WallSegment, WallSegmentObject } from "../src/road/walls/WallTypes";
import type { RoadsideObjectManager } from "../src/road/walls/RoadsideObjects";
import { HeightField } from "../src/terrain/HeightField";
import { HeightmapLayerState } from "../src/terrain/HeightmapLayerState";
import type { LoadQueue } from "../src/terrain/tiles/LoadQueue";
import { loaded } from "./loadRoad";

/**
 * Wall controller checks. The controller walks the road with the vehicle:
 * segments are generated 100 nodes ahead, drawn 20 nodes ahead and retired
 * once the vehicle is 20 nodes past their last node (`E9.update`).
 */
describe("wall controller", () => {
  it("retires the segments the vehicle has passed and stops when the list is empty", () => {
    const road = loaded(new RoadPath(new HeightField(), new HeightmapLayerState(), {}));
    const byIndex = new Map<number, RoadNode>();
    for (const node of road.midNodes) byIndex.set(node.i, node);
    // A drystone wall on the left from node 300 to 345: two runs, 300-330 and 330-346.
    for (let i = 300; i <= 345; i++) byIndex.get(i)!.dswl = -8;

    const ctx: WallContext = {
      road,
      loadQueue: { addJob: () => {} } as unknown as LoadQueue,
      detail: 1,
      roadWidth: deriveRoadWidthConstants(3.5),
      terrain: { getRoadsideHeight: () => 0 },
      materials: {
        barrier: new MeshLambertMaterial(),
        parapet: new MeshLambertMaterial(),
        fence: new MeshLambertMaterial(),
        drystone: new MeshLambertMaterial(),
      },
      objects: { addObject: () => null } as unknown as RoadsideObjectManager,
    };
    // The class order is the pool order the segment type ids index into, so
    // the game's own class list is used; only the drystone generator runs.
    const controller = new WallController(ctx, {
      classes: createWallConfig().classes,
      generators: [DrystoneGenerator],
    });
    expect(controller.initialise()).toBe(true);

    const internals = controller as unknown as {
      segments: WallSegment[];
      activeSegments: WallSegment[];
      stagedSegments: WallSegmentObject[];
      pools: WallSegmentObject[][];
    };
    const spans = (list: WallSegment[]): Array<[number, number]> =>
      list.map((s) => [s.startNode.i, s.endNode.i]);

    // 100 nodes ahead of node 290: both runs are generated, the first is drawn.
    road.vehicleIndex = 290;
    for (let i = 0; i < 400; i++) controller.update();
    expect(spans(internals.segments)).toEqual([[330, 346]]);
    expect(spans(internals.activeSegments)).toEqual([[300, 330]]);
    expect(internals.stagedSegments.length).toBe(0);

    // 20 nodes ahead of node 340: the second run is drawn, one node per call.
    road.vehicleIndex = 340;
    for (let i = 0; i < 40; i++) controller.update();
    expect(internals.segments).toEqual([]);
    expect(spans(internals.activeSegments)).toEqual([
      [300, 330],
      [330, 346],
    ]);
    expect(internals.stagedSegments.length).toBe(0);

    // Node 360 is 30 nodes past the first run's end and 14 past the second's.
    road.vehicleIndex = 360;
    expect(() => controller.update()).not.toThrow();
    expect(spans(internals.activeSegments)).toEqual([[330, 346]]);

    // Node 400 is past both. Retiring the last one empties the list, and the
    // loop has to end there instead of reading a segment that is gone.
    road.vehicleIndex = 400;
    expect(() => controller.update()).not.toThrow();
    expect(internals.activeSegments).toEqual([]);
    const pool = internals.pools[WallType.Drystone]!;
    // The pool starts with one object, which drew the first run; the second
    // run needed a new one. Both went back into the pool when retired.
    expect(pool.length).toBe(2);
    expect(pool.map((object) => object.mesh.visible)).toEqual([false, false]);
  });
});
