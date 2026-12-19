import { describe, expect, it } from "vitest";
import { loaded } from "./loadRoad";
import { RoadPath } from "../src/road/RoadPath";
import { HeightField } from "../src/terrain/HeightField";
import { HeightmapLayerState } from "../src/terrain/HeightmapLayerState";
import { ROAD_STYLES, resolveRoadStyle } from "../src/config/RoadStyles";

describe("road styles", () => {
  it("exposes the five recovered bH.roadStyle entries", () => {
    expect(ROAD_STYLES).toHaveLength(5);
    expect(new Set(ROAD_STYLES.map((style) => style.sourceIndex)).size).toBe(5);
    expect(ROAD_STYLES.map((style) => style.id)).toEqual(["straight", "rolling", "regular", "mountain", "wide"]);
  });

  it("resolves by name, index and falls back to regular", () => {
    expect(resolveRoadStyle("mountain").id).toBe("mountain");
    expect(resolveRoadStyle("3").id).toBe("mountain");
    expect(resolveRoadStyle("0").id).toBe("straight");
    expect(resolveRoadStyle(null).id).toBe("regular");
    expect(resolveRoadStyle("nonsense").id).toBe("regular");
  });

  it("keeps straight styles free of heading drift", () => {
    const style = resolveRoadStyle("straight");
    const field = new HeightField(style.heightmap);
    const road = loaded(new RoadPath(field, new HeightmapLayerState(), style.road));
    const base = road.midNodes[0]?.heading ?? 0;
    for (const node of road.midNodes) {
      expect(Math.abs(node.heading - base)).toBeLessThan(1e-9);
      expect(node.delta).toBeCloseTo(0, 12);
    }
  });

  it("produces a flat profile for the wide style", () => {
    const style = resolveRoadStyle("wide");
    const field = new HeightField(style.heightmap);
    const road = loaded(new RoadPath(field, new HeightmapLayerState(), style.road));
    const base = road.midNodes[1]?.position.y ?? 0;
    for (const node of road.midNodes.slice(1)) {
      expect(Math.abs(node.position.y - base)).toBeLessThan(0.2);
    }
  });

  it("sinks mountain and wide roads by roadSink", () => {
    for (const id of ["mountain", "wide"] as const) {
      const style = resolveRoadStyle(id);
      expect(style.road.roadSink).toBeCloseTo(0.4, 5);
      expect(style.road.halfWidth).toBeDefined();
    }
  });
});
