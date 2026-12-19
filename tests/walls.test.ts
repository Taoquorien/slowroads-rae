import { describe, expect, it } from "vitest";
import { loaded } from "./loadRoad";
import { MeshLambertMaterial, Vector3 } from "three";
import { deriveRoadWidthConstants } from "../src/config/GraphicsSettings";
import { RoadNode } from "../src/road/RoadNode";
import { RoadPath } from "../src/road/RoadPath";
import { BarrierSegment } from "../src/road/walls/BarrierSegment";
import { DrystoneSegment } from "../src/road/walls/DrystoneSegment";
import { FenceSegment } from "../src/road/walls/FenceSegment";
import { ParapetSegment } from "../src/road/walls/ParapetSegment";
import {
  BarrierGenerator,
  BridgeWallGenerator,
  DrystoneGenerator,
  SeaWallGenerator,
} from "../src/road/walls/WallGenerators";
import { WallSegment, WallType } from "../src/road/walls/WallTypes";
import type { WallContext, WallSegmentObject } from "../src/road/walls/WallTypes";
import type { RoadsideObjectManager } from "../src/road/walls/RoadsideObjects";
import { HeightField } from "../src/terrain/HeightField";
import { HeightmapLayerState } from "../src/terrain/HeightmapLayerState";
import type { LoadQueue } from "../src/terrain/tiles/LoadQueue";

/**
 * Wall system checks. The segment tests draw every wall type on real road
 * nodes and verify the geometry they emit; the generator tests pin the run
 * rules recovered from `Or`, `Er`, `Nr` and `jr`.
 */

interface Placed {
  type: string;
  x: number;
  y: number;
  z: number;
  index: number;
}

const width = deriveRoadWidthConstants(3.5);

/** Midline nodes addressed by their own index (`i`), not by array position. */
function nodeIndex(road: RoadPath): (i: number) => RoadNode {
  const byIndex = new Map<number, RoadNode>();
  for (const node of road.midNodes) byIndex.set(node.i, node);
  return (i) => {
    const node = byIndex.get(i);
    if (!node) throw new Error(`no midline node ${i}`);
    return node;
  };
}

function context(road: RoadPath, detail: number, placed: Placed[]): WallContext {
  return {
    road,
    loadQueue: {} as LoadQueue,
    detail,
    roadWidth: width,
    terrain: { getRoadsideHeight: () => 0 },
    materials: {
      barrier: new MeshLambertMaterial(),
      parapet: new MeshLambertMaterial(),
      fence: new MeshLambertMaterial(),
      drystone: new MeshLambertMaterial(),
    },
    objects: {
      addObject: (type: string, position: Vector3, _rotationY: number, nodeIndex: number) => {
        placed.push({ type, x: position.x, y: position.y, z: position.z, index: nodeIndex });
        return null;
      },
    } as unknown as RoadsideObjectManager,
  };
}

describe("wall segments", () => {
  const road = loaded(new RoadPath(new HeightField(), new HeightmapLayerState(), {}));
  const node = nodeIndex(road);

  function segment(start: number, end: number, type: WallType, distance: number): WallSegment {
    return new WallSegment(node(start), node(end), type, distance);
  }

  function drawToEnd(object: WallSegmentObject, seg: WallSegment): void {
    let guard = 0;
    let done = object.drawSegment(seg);
    while (!done) {
      done = object.drawNextNode();
      guard++;
      expect(guard).toBeLessThan(200);
    }
  }

  /** Every triangle in the draw range must reference a written, finite vertex. */
  function expectSaneGeometry(object: WallSegmentObject): void {
    const geometry = object.mesh.geometry;
    const count = geometry.drawRange.count;
    expect(count).toBeGreaterThan(0);
    expect(count % 3).toBe(0);
    const index = geometry.index!.array;
    const position = geometry.attributes.position!.array as Float32Array;
    const uv = geometry.attributes.uv!.array as Float32Array;
    let maxIndex = 0;
    for (let i = 0; i < count; i++) {
      const v = index[i]!;
      if (v > maxIndex) maxIndex = v;
      const x = position[v * 3]!;
      const y = position[v * 3 + 1]!;
      const z = position[v * 3 + 2]!;
      expect(Number.isFinite(x + y + z)).toBe(true);
      // An unwritten vertex would still read as the zero-initialised origin.
      expect(x !== 0 || y !== 0 || z !== 0).toBe(true);
      expect(Number.isFinite(uv[v * 2]! + uv[v * 2 + 1]!)).toBe(true);
    }
    expect(maxIndex).toBeLessThan(position.length / 3);
    const sphere = geometry.boundingSphere!;
    expect(Number.isFinite(sphere.radius)).toBe(true);
    expect(sphere.radius).toBeGreaterThan(0);
    expect(object.mesh.visible).toBe(true);
  }

  function expectMarkerAtStart(placed: Placed[], start: number): void {
    expect(placed.map((p) => p.type)).toEqual(["VergeMarker"]);
    const first = node(start);
    expect(placed[0]!.index).toBe(start);
    expect(Math.hypot(placed[0]!.x - first.p.x, placed[0]!.z - first.p.z)).toBeLessThan(10);
  }

  it("draws a bridge parapet with a verge marker at its free start", () => {
    const placed: Placed[] = [];
    const object = new ParapetSegment(context(road, 2, placed));
    drawToEnd(object, segment(40, 52, WallType.BridgeWall, -width.roadWidth));
    expectSaneGeometry(object);
    expectMarkerAtStart(placed, 40);
  });

  it("draws a sea wall without a verge marker", () => {
    const placed: Placed[] = [];
    const object = new ParapetSegment(context(road, 2, placed));
    drawToEnd(object, segment(60, 72, WallType.SeaWall, -(width.roadWidth + width.barrierClearance)));
    expectSaneGeometry(object);
    expect(placed).toEqual([]);
  });

  it("draws a barrier with a verge marker", () => {
    const placed: Placed[] = [];
    const object = new BarrierSegment(context(road, 2, placed));
    drawToEnd(object, segment(80, 92, WallType.Barrier, -(width.roadWidth + width.barrierDist)));
    expectSaneGeometry(object);
    expectMarkerAtStart(placed, 80);
  });

  it("draws a fence with a verge marker", () => {
    const placed: Placed[] = [];
    const object = new FenceSegment(context(road, 2, placed));
    drawToEnd(object, segment(100, 112, WallType.Fence, -(width.roadWidth + width.barrierDist)));
    expectSaneGeometry(object);
    expectMarkerAtStart(placed, 100);
  });

  it("draws a drystone wall on the terrain height beside the road", () => {
    const placed: Placed[] = [];
    const object = new DrystoneSegment(context(road, 2, placed));
    drawToEnd(object, segment(120, 132, WallType.Drystone, -8));
    expectSaneGeometry(object);
    expect(placed).toEqual([]);
  });

  it("omits the marker and the end ramp on a contiguous parapet", () => {
    const placed: Placed[] = [];
    const object = new ParapetSegment(context(road, 2, placed));
    const seg = segment(140, 152, WallType.BridgeWall, width.roadWidth);
    seg.contiguousStart = true;
    seg.contiguousEnd = true;
    drawToEnd(object, seg);
    expectSaneGeometry(object);
    expect(placed).toEqual([]);
  });

  it("retires a drawn segment back into its pool", () => {
    const object = new BarrierSegment(context(road, 2, []));
    drawToEnd(object, segment(160, 168, WallType.Barrier, width.roadWidth + width.barrierDist));
    object.retire();
    expect(object.mesh.visible).toBe(false);
  });
});

describe("wall generators", () => {
  const road = loaded(new RoadPath(new HeightField(), new HeightmapLayerState(), {}));
  const node = nodeIndex(road);

  function flag(from: number, to: number, apply: (n: RoadNode) => void): void {
    for (let i = from; i <= to; i++) apply(node(i));
  }

  function spans(segments: WallSegment[]): Array<[number, number]> {
    return segments.map((s) => [s.startNode.i, s.endNode.i]);
  }

  it("runs bridge parapets along the deck and joins the runs", () => {
    flag(60, 120, (n) => (n.bridge = true));
    const generator = new BridgeWallGenerator(context(road, 1, []), node(0));
    const segments: WallSegment[] = [];
    for (let i = 60; i <= 125; i++) {
      const seg = generator.generateLeft(node(i));
      if (seg) segments.push(seg);
    }
    // The first run starts one node before the deck; later runs continue it.
    expect(spans(segments)).toEqual([
      [59, 89],
      [89, 119],
      [119, 121],
    ]);
    for (const seg of segments) {
      expect(seg.type).toBe(WallType.BridgeWall);
      expect(seg.distance).toBe(-width.roadWidth);
    }
    expect(segments[0]!.contiguousStart).toBe(false);
    expect(segments[0]!.contiguousEnd).toBe(true);
    expect(segments[1]!.contiguousStart).toBe(true);
    expect(segments[1]!.contiguousEnd).toBe(true);
    expect(segments[2]!.contiguousStart).toBe(true);
    expect(segments[2]!.contiguousEnd).toBe(false);
    // Nothing is generated past the deck.
    expect(generator.generateLeft(node(122))).toBeNull();
    flag(60, 120, (n) => (n.bridge = false));
  });

  it("runs sea walls along low, steep nodes and stops where the slope ends", () => {
    flag(99, 141, (n) => {
      n.p.y = 20;
      n.g = 0;
      n.bridge = false;
    });
    flag(100, 140, (n) => {
      n.p.y = 2;
      n.g = -0.5;
    });
    const generator = new SeaWallGenerator(context(road, 1, []), node(0));
    const segments: WallSegment[] = [];
    for (let i = 100; i <= 145; i++) {
      const seg = generator.generateLeft(node(i));
      if (seg) segments.push(seg);
    }
    expect(spans(segments)).toEqual([
      [99, 129],
      [129, 141],
    ]);
    for (const seg of segments) {
      expect(seg.type).toBe(WallType.SeaWall);
      expect(seg.distance).toBe(-(width.roadWidth + width.barrierClearance));
    }
    expect(segments[0]!.contiguousEnd).toBe(true);
    expect(segments[1]!.contiguousStart).toBe(true);
    flag(100, 140, (n) => {
      n.g = 0;
    });
  });

  it("lays barriers on steep cross slopes, and fences in their place at detail 2", () => {
    flag(199, 262, (n) => {
      n.p.y = 20;
      n.g = 0;
      n.da = 0;
      n.h = 0;
      n.bridge = false;
    });
    flag(201, 260, (n) => (n.g = -3));
    const low = new BarrierGenerator(context(road, 1, []), node(0));
    const high = new BarrierGenerator(context(road, 2, []), node(0));
    const lowSegments: WallSegment[] = [];
    const highSegments: WallSegment[] = [];
    for (let i = 201; i <= 265; i++) {
      const a = low.generateLeft(node(i));
      if (a) lowSegments.push(a);
      const b = high.generateLeft(node(i));
      if (b) highSegments.push(b);
    }
    // Runs are cut at the maximum length and continue from the cut node.
    expect(spans(lowSegments)).toEqual([
      [200, 230],
      [230, 260],
    ]);
    expect(spans(highSegments)).toEqual(spans(lowSegments));
    expect(lowSegments.map((s) => s.type)).toEqual([WallType.Barrier, WallType.Barrier]);
    // Both runs start on an even node, so detail 2 fences them.
    expect(highSegments.map((s) => s.type)).toEqual([WallType.Fence, WallType.Fence]);
    expect(lowSegments[1]!.contiguousStart).toBe(true);
    expect(highSegments[1]!.contiguousStart).toBe(true);
    expect(lowSegments[0]!.distance).toBe(-(width.roadWidth + width.barrierDist));
    flag(201, 260, (n) => (n.g = 0));

    // A run that starts on an odd node stays a barrier at detail 2.
    flag(202, 220, (n) => (n.g = -3));
    const odd = new BarrierGenerator(context(road, 2, []), node(0));
    const oddSegments: WallSegment[] = [];
    for (let i = 202; i <= 225; i++) {
      const seg = odd.generateLeft(node(i));
      if (seg) oddSegments.push(seg);
    }
    expect(spans(oddSegments)).toEqual([[201, 221]]);
    expect(oddSegments.map((s) => s.type)).toEqual([WallType.Barrier]);
    flag(202, 220, (n) => (n.g = 0));
  });

  it("follows the field system's drystone flags and cuts long runs", () => {
    flag(299, 347, (n) => {
      n.dswl = 0;
      n.dswr = 0;
      n.bridge = false;
    });
    flag(300, 345, (n) => (n.dswl = -8));
    const generator = new DrystoneGenerator(context(road, 1, []), node(0));
    const segments: WallSegment[] = [];
    for (let i = 300; i <= 350; i++) {
      const seg = generator.generateLeft(node(i));
      if (seg) segments.push(seg);
    }
    expect(spans(segments)).toEqual([
      [300, 330],
      [330, 346],
    ]);
    for (const seg of segments) {
      expect(seg.type).toBe(WallType.Drystone);
      expect(seg.distance).toBe(-8);
      expect(seg.length).toBeLessThanOrEqual(30);
    }
    expect(segments[1]!.contiguousStart).toBe(true);
    // The node after a cut is remembered so the next run continues there.
    expect(generator.lastExceededIndexLeft).toBe(330);
    flag(300, 345, (n) => (n.dswl = 0));
  });
});
