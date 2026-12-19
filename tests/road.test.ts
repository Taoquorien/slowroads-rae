import { describe, expect, it } from "vitest";
import { loaded } from "./loadRoad";
import { RoadPath } from "../src/road/RoadPath";
import { HeightField } from "../src/terrain/HeightField";
import { HeightmapLayerState } from "../src/terrain/HeightmapLayerState";

describe("RoadPath", () => {
  const heightField = new HeightField();
  const road = loaded(new RoadPath(heightField, new HeightmapLayerState(), {}));

  it("generates mid nodes on the configured spacing", () => {
    expect(road.midNodes.length).toBeGreaterThan(2000);
    for (let i = 1; i < road.midNodes.length; i++) {
      const prev = road.midNodes[i - 1];
      const cur = road.midNodes[i];
      if (!prev || !cur) continue;
      const horizontal = Math.hypot(cur.position.x - prev.position.x, cur.position.z - prev.position.z);
      expect(Math.abs(horizontal - road.config.nodeSpacing)).toBeLessThan(0.5);
      expect(Number.isFinite(cur.position.y)).toBe(true);
      expect(cur.position.y).toBeGreaterThanOrEqual(road.config.minElev - road.config.roadSink - 1e-6);
    }
  });

  it("keeps per-node turns inside the style limit", () => {
    for (let i = 1; i < road.midNodes.length; i++) {
      const prev = road.midNodes[i - 1];
      const cur = road.midNodes[i];
      if (!prev || !cur) continue;
      expect(Math.abs(cur.delta)).toBeLessThanOrEqual(road.config.feelAng + 1e-9);
    }
  });

  it("builds interpolated fine nodes between mid nodes", () => {
    expect(road.fineNodes.length).toBeGreaterThan(500);
    const first = road.fineNodes[20];
    const second = road.fineNodes[21];
    expect(first?.index).toBe(20);
    expect(second?.index).toBe(21);
    if (first && second) {
      const step = first.position.distanceTo(second.position);
      expect(step).toBeGreaterThan(0.1);
      expect(step).toBeLessThan(10);
    }
  });

  it("nearest() locates a node around its hint", () => {
    const probe = road.fineNodes[120];
    expect(probe).toBeDefined();
    if (!probe) return;
    const result = road.nearest(probe.position, 118, 10);
    expect(Math.abs(result.index - 120)).toBeLessThanOrEqual(2);
    expect(result.distance).toBeLessThan(1);
  });

  it("steers continuously instead of zig-zagging node to node", () => {
    let flips = 0;
    let prevTurn = 0;
    for (let i = 1; i < road.midNodes.length; i++) {
      const cur = road.midNodes[i];
      if (!cur) continue;
      if (prevTurn * cur.delta < 0) flips++;
      prevTurn = cur.delta;
    }
    expect(flips / road.midNodes.length).toBeLessThan(0.3);
  });

  it("extends on demand and drops what falls behind the head", () => {
    const beforeMid = road.midNodes.length;
    const beforeTail = road.tail.i;
    const beforeFineTail = road.fineTail?.i ?? road.head.i;
    for (let i = 0; i < 100; i++) {
      // Sitting on the node two ahead makes the vehicle node advance once.
      const target = road.vehicleNode.next?.next;
      expect(target).toBeDefined();
      if (!target) break;
      road.advanceVehicleNode(target.p, { onRoad: true, heading: target.a, direction: 1, speed: 0 });
      road.update();
    }
    expect(road.tail.i).toBeGreaterThan(beforeTail);
    expect(road.midNodes.length).toBeGreaterThan(beforeMid);
    expect(road.fineTail?.i ?? 0).toBeGreaterThan(beforeFineTail);
    // The original keeps nothing behind the head: both views start at it.
    expect(road.head.i).toBeGreaterThan(-5);
    expect(road.midNodes[0]).toBe(road.head);
    expect(road.fineNodes[0]).toBe(road.head);
    // Absolute indices survive the pruning.
    const sample = road.fineNodes[10];
    expect(sample).toBeDefined();
    if (sample) expect(road.fineAt(sample.index)).toBe(sample);
  });
});
