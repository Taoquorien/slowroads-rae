import { describe, expect, it } from "vitest";
import { loaded } from "./loadRoad";
import { MeshBasicMaterial, Vector3 } from "three";
import { DriftmasHeightmap } from "../src/terrain/DriftmasHeightmap";
import { DriftmasTreeDistribution, DRIFTMAS_ARRANGEMENT_COUNT } from "../src/terrain/DriftmasTreeDistribution";
import { HeightmapLayerState } from "../src/terrain/HeightmapLayerState";
import { createDriftmasLookup, DriftmasConfig, DRIFTMAS_STATIC_CONFIG } from "../src/config/DriftmasConfig";
import { resolveDriftmasStyle, SURFACE } from "../src/config/DriftmasStyle";
import { DriftmasRoadPath } from "../src/road/DriftmasRoadPath";
import { RoadNode } from "../src/road/RoadNode";
import { DriftmasRoadSegment } from "../src/road/DriftmasRoadSegment";
import { DriftmasSurface, createDriftmasGroundState } from "../src/world/DriftmasSurface";
import type { DriftmasGroundState } from "../src/world/DriftmasSurface";
import type { DriftmasTileTerrain } from "../src/terrain/tiles/DriftmasTileTerrain";

describe("DriftmasHeightmap", () => {
  const config = { seed: "driftmas-a", ...DRIFTMAS_STATIC_CONFIG.heightmap };

  it("places the configured number of peaks per tile, spaced apart", () => {
    const map = new DriftmasHeightmap(config);
    const peaks = map.generateTile(11, 7);
    expect(peaks).toHaveLength(DRIFTMAS_STATIC_CONFIG.heightmap.peakCount);
    const spacing = (map.tileSize / (Math.sqrt(DRIFTMAS_STATIC_CONFIG.heightmap.peakCount) + 1)) * config.peakSpacingFactor;
    for (let i = 0; i < peaks.length; i++) {
      for (let j = i + 1; j < peaks.length; j++) {
        const d = Math.hypot(peaks[i]![0] - peaks[j]![0], peaks[i]![1] - peaks[j]![1]);
        expect(d).toBeGreaterThanOrEqual(spacing - 1e-6);
      }
      expect(peaks[i]![2]).toBeGreaterThanOrEqual(config.peakRadiusMin);
      expect(peaks[i]![4]).toBeCloseTo(peaks[i]![2] ** 2, 6);
    }
  });

  it("is deterministic for a seed and continuous across space", () => {
    const a = new DriftmasHeightmap(config);
    const b = new DriftmasHeightmap(config);
    for (let i = -6; i <= 6; i++) {
      const x = i * 173.3 + 40;
      const z = i * -91.7 + 12;
      const ha = a.getXZ(x, z);
      expect(b.getXZ(x, z)).toBe(ha);
      expect(Number.isFinite(ha)).toBe(true);
      // A 1 m step moves the height by a small amount: the terrain has no cliffs.
      expect(Math.abs(a.getXZ(x + 1, z) - ha)).toBeLessThan(8);
      expect(Math.abs(a.getXZ(x, z + 1) - ha)).toBeLessThan(8);
    }
  });

  it("steers the road by a reduced peak height with the low-ground rule", () => {
    // With the detail map zeroed the terrain is the bare peak field, so the
    // two heights are directly comparable.
    const map = new DriftmasHeightmap({ ...config, scale: 0, offset: 0 });
    let reduced = 0;
    let low = 0;
    for (let i = 0; i < 1600; i++) {
      const x = -4000 + (i % 40) * 211.5;
      const z = -4000 + Math.floor(i / 40) * 197.25;
      const h = map.getXZ(x, z);
      const m = map.getMidlineXZ(x, z);
      expect(Number.isFinite(m)).toBe(true);
      // On high ground the midline height is the 90 % field.
      if (h >= 10) {
        expect(m).toBeCloseTo(0.9 * h, 9);
        if (h > 30) reduced++;
      } else if (h > 0) {
        // Below 10 m the factor eases back to 1: the road follows more of the
        // peak height the lower the ground is.
        low++;
        expect(m).toBeGreaterThan(0.9 * h);
        expect(m).toBeLessThan(h);
      }
    }
    expect(reduced).toBeGreaterThan(0);
    expect(low).toBeGreaterThan(0);
  });

  it("shares the peak cache between instances, as the original does", () => {
    const a = new DriftmasHeightmap({ ...config, seed: "first" });
    const b = new DriftmasHeightmap({ ...config, seed: "second" });
    expect(b.generateTile(11, 7)).toBe(a.generateTile(11, 7));
    expect(b.generateTile(12, 7)).not.toBe(a.generateTile(11, 7));
  });

  it("ignores layer changes unless forced", () => {
    const map = new DriftmasHeightmap(config);
    const before = map.generateTile(-3, -3);
    map.setLayers([1, 1]);
    expect(map.generateTile(-3, -3)).toBe(before);
    map.setLayers([1, 1], true);
    expect(map.generateTile(-3, -3)).toBe(before);
  });
});

describe("DriftmasTreeDistribution", () => {
  it("decodes the 192 arrangements", () => {
    const trees = new DriftmasTreeDistribution(new HeightmapLayerState(), 2);
    expect(DRIFTMAS_ARRANGEMENT_COUNT).toBe(192);
    const first = trees.getArrangement(0, 1);
    expect(first.t[0]).toEqual([5.28, 8.81]);
    expect(first.p[0]).toEqual([0.97, 1.21]);
    expect(first.v).toEqual([1, 3, 0, 0]);
    const last = trees.getArrangement(191, 1);
    expect(last.t[0]).toEqual([7.25, 6.91]);
    expect(last.p[0]).toEqual([3.26, 1.16]);
    expect(last.v).toEqual([3, 3, 0, 1]);
  });

  it("fills the valleys and thins out up the peaks", () => {
    const trees = new DriftmasTreeDistribution(new HeightmapLayerState(), 2);
    trees.init("driftmas-trees", DRIFTMAS_STATIC_CONFIG.treemap);
    const heightmap = new DriftmasHeightmap({ seed: "driftmas-trees", ...DRIFTMAS_STATIC_CONFIG.heightmap });
    let dense = 0;
    let sparse = 0;
    let high = 0;
    for (let i = 0; i < 600; i++) {
      const x = -2000 + i * 9.1;
      const z = -1500 + i * 6.3;
      const d = trees.getDensityAt(x, z);
      expect(d).toBeGreaterThanOrEqual(0);
      expect(d).toBeLessThanOrEqual(1);
      if (heightmap.getXZ(x, z) > 400) {
        high++;
        if (d < 0.2) sparse++;
      } else if (d > 0.8) dense++;
    }
    expect(dense).toBeGreaterThan(0);
    expect(high).toBeGreaterThan(0);
    expect(sparse).toBeGreaterThan(0);
  });

  it("returns clumps of at most three conifers and a shared sample object", () => {
    const trees = new DriftmasTreeDistribution(new HeightmapLayerState(), 2);
    trees.init("driftmas-trees", DRIFTMAS_STATIC_CONFIG.treemap);
    const sample = trees.getTreesAt(12.5, -40.25);
    const again = trees.getTreesAt(12.5, -40.25);
    expect(again).toBe(sample);
    expect(sample.c).toBeGreaterThanOrEqual(0);
    expect(sample.c).toBeLessThanOrEqual(3);
    if (sample.c > 0) {
      expect(sample.y).toBe(1);
      expect(sample.a.t).toHaveLength(4);
      expect(sample.v).toHaveLength(4);
      // Conifers come in pairs at detail > 0.
      expect(sample.c).toBeGreaterThanOrEqual(2);
    }
    expect(trees.getShadowDensityAt(12.5, -40.25)).toBeLessThanOrEqual(1);
  });
});

describe("DriftmasConfig", () => {
  function lookup(d: number, y: number, g: number): ReturnType<typeof createDriftmasLookup> {
    const n = new RoadNode(true, 0, new Vector3(), { x: 0, z: 1 });
    const next = new RoadNode(true, 1, new Vector3(), { x: 0, z: 1 });
    n.next = next;
    next.prev = n;
    n.h = 0;
    next.h = 0;
    n.gfa = 0;
    next.gfa = 0;
    const m = createDriftmasLookup();
    m.d = d;
    m.y = y;
    m.s = 1;
    m.g = g;
    m.t = 0;
    m.n = n;
    m.nf = n;
    return m;
  }

  const config = new DriftmasConfig();
  config.loadWorldSettings();
  config.loadRoadWidth(null);

  it("always uses the 3.9 m road, which is not single-track", () => {
    expect(config.roadWidth).toBe(3.9);
    expect(config.roadWidthHalf).toBe(1.95);
    expect(config.roadIsSingleTrack).toBe(false);
    expect(config.roadMargin).toBeCloseTo(20.1, 10);
    expect(config.showCatsEyes).toBe(true);
    expect(config.barrierGradientThreshold).toBe(2);
    expect(config.barrierTurnThreshold).toBe(0.4);
    expect(config.seawallDist).toBe(1);
    expect(config.snowOffset).toBe(50);
    expect(config.snowMargin).toBe(40);
    for (const setting of [0, 1, 2, 3]) {
      config.loadRoadWidth(setting);
      expect(config.roadWidth).toBe(3.9);
    }
  });

  it("lays snow on the road and its verges only", () => {
    const onRoad = config.getSnowDepth(40, lookup(0, 40, 0), 10, 20);
    // Just inside the flat zone's edge the drift profile is at its full height.
    const onVerge = config.getSnowDepth(40, lookup(4.4, 40, 0), 10, 20);
    const far = config.getSnowDepth(40, lookup(40, 40, 0), 10, 20);
    expect(Number.isFinite(onRoad)).toBe(true);
    expect(onRoad).toBeGreaterThanOrEqual(0);
    expect(onVerge).toBeGreaterThan(0.3);
    expect(far).toBe(0);
  });

  it("banks the snow on the outside of a bend", () => {
    const m = lookup(1.2, 40, 0);
    m.n.bank = 0.4;
    m.n.next!.bank = 0.4;
    const banked = config.getSnowDepth(40, m, 10, 20);
    const straight = config.getSnowDepth(40, lookup(1.2, 40, 0), 10, 20);
    expect(banked).toBeGreaterThanOrEqual(straight);
  });

  it("blends the terrain into the road across the corridor", () => {
    const onRoad = config.getRoadBlendedHeight(80, lookup(1, 30, 0), 0, 0);
    expect(onRoad).toBeGreaterThanOrEqual(30);
    const far = config.getRoadBlendedHeight(80, lookup(60, 30, 0), 0, 0);
    expect(far).toBe(80);
    const edge = config.getRoadBlendedHeight(80, lookup(4.5, 30, 0), 0, 0);
    expect(edge).toBeGreaterThanOrEqual(30);
    expect(edge).toBeLessThanOrEqual(80 + 4);
    // A vehicle above the ground scales the snow down.
    const bare = config.getRoadBlendedHeight(80, lookup(1, 30, 0), 0, 0, 0);
    expect(bare).toBe(30);
  });

  it("resolves the winter morning clear style to the original values", () => {
    const style = resolveDriftmasStyle("winter", "morning", "clear");
    expect(style.lights.sun).toEqual({ col: 8295876, intensity: 1.9 });
    expect(style.lights.ambient).toEqual({ col: 4803147, intensity: 1.9 });
    expect(style.lights.fresnelFactor).toBe(1.25);
    expect(style.lights.radiance).toBe(1.08);
    expect(style.fog).toEqual({
      colA: 16639161,
      colB: 5666463,
      colC: 13222064,
      near: 0,
      far: 1,
      hazeHeight: 0,
      hazeIntensity: 0,
    });
    expect(style.water).toEqual({ underwater: 5730446, body: 12359828 });
    expect(style.clouds.hasClouds).toBe(false);
    expect(style.lights.headlights.on).toBe(false);
    expect(style.lights.headlights.intensity).toBe(20);
    expect(style.snow).toEqual({ density: 0, col: 8031416, speed: 1.75 });
    expect(style.friction).toEqual({ road: 0.8, grass: 0.6, gravel: 0.6 });
    expect(style.surfaces).toEqual({ road: SURFACE.Ice, offroad: SURFACE.Gravel });
    expect(style.effects.frozenWater).toBe(true);
    expect(style.colours.clear).toBe(12316415);
    expect(style.audio.wind.src).toBe("audio/wind_01.95bb0ace.mp3");
  });
});

// A seed whose road loads quickly; some seeds make the generator revert for
// seconds, and the original's load watchdog rejects those.
const seed = "a";
const heightmap = new DriftmasHeightmap({ seed, ...DRIFTMAS_STATIC_CONFIG.heightmap });
const trees = new DriftmasTreeDistribution(new HeightmapLayerState(), 2);
trees.init(seed, DRIFTMAS_STATIC_CONFIG.treemap);
const driftmasRoad = loaded(new DriftmasRoadPath(
  heightmap,
  new HeightmapLayerState(),
  {
    ...DRIFTMAS_STATIC_CONFIG.midline,
    seed,
    fineHorizon: 400,
    startNode: 1,
    halfWidth: 3.9,
    minFineSegs: 1,
    smoothLag: 11,
    markings: false,
  },
  (x, z) => trees.getShadowDensityAt(x, z),
));

describe("DriftmasRoadPath", () => {
  const road = driftmasRoad;

  it("starts within the restart margin of the origin", () => {
    expect(Math.hypot(road.head.p.x, road.head.p.z)).toBeLessThan(DRIFTMAS_STATIC_CONFIG.midline.restartMargin);
  });

  it("generates a continuous chain of 10 m nodes", () => {
    expect(road.midNodes.length).toBeGreaterThan(2000);
    for (let i = 1; i < road.midNodes.length; i++) {
      const prev = road.midNodes[i - 1]!;
      const cur = road.midNodes[i]!;
      const horizontal = Math.hypot(cur.p.x - prev.p.x, cur.p.z - prev.p.z);
      // `smoothCurves` pulls each node towards the midpoint of its neighbours,
      // so sharp bends shorten the spacing a little.
      expect(horizontal).toBeGreaterThan(road.config.nodeSpacing - 2);
      expect(horizontal).toBeLessThan(road.config.nodeSpacing + 0.01);
      expect(Number.isFinite(cur.p.y)).toBe(true);
      // `smoothCurves` rewrites `da` from the smoothed headings.
      expect(Math.abs(cur.da)).toBeLessThan(Math.PI);
    }
  });

  it("annotates bank on the smoothed nodes", () => {
    let banked = 0;
    for (const node of road.midNodes) {
      expect(Math.abs(node.bank)).toBeLessThanOrEqual(Math.PI);
      if (node.bank !== 0) banked++;
    }
    expect(banked).toBeGreaterThan(100);
  });

  it("leaves road markings and the corridor blend alone", () => {
    for (const node of road.fineNodes) {
      expect(node.paintSolidLeftWeight).toBe(0);
      expect(node.paintSolidRightWeight).toBe(0);
      expect(node.paintSolid).toBe(false);
    }
    for (const node of road.midNodes) expect(node.blend).toBeUndefined();
  });

  it("builds fine samples and tree shadows", () => {
    expect(road.fineNodes.length).toBeGreaterThan(500);
    let shadowed = 0;
    for (const node of road.fineNodes) {
      expect(node.shadowLeft).toBeGreaterThanOrEqual(0);
      expect(node.shadowRight).toBeGreaterThanOrEqual(0);
      if (node.shadowLeft > 0 || node.shadowRight > 0) shadowed++;
    }
    expect(shadowed).toBeGreaterThan(0);
  });
});

describe("DriftmasRoadSegment", () => {
  /** A straight chain of `spans` 10 m spans, each cut into `fineSegs` fine segments. */
  function chain(spans: number, fineSegs: number, bridgeAt: number[] = [], firstIndex = 0): RoadNode[] {
    const mids: RoadNode[] = [];
    for (let i = 0; i <= spans; i++) {
      const node = new RoadNode(true, firstIndex + i, new Vector3(0, 10 + i, i * 10), { x: 1, z: 0 });
      node.bridge = bridgeAt.includes(i);
      mids.push(node);
    }
    for (let i = 0; i < spans; i++) {
      const a = mids[i]!;
      const b = mids[i + 1]!;
      a.next = b;
      b.prev = a;
      let prev = a;
      for (let f = 1; f < fineSegs; f++) {
        const fine = new RoadNode(false, a.i, a.p.clone().lerp(b.p, f / fineSegs), { x: 1, z: 0 });
        fine.next = b;
        fine.prev = a;
        prev.nextFine = fine;
        fine.prevFine = prev;
        prev = fine;
      }
      prev.nextFine = b;
      b.prevFine = prev;
    }
    return mids;
  }

  function attribute(segment: DriftmasRoadSegment, name: string): Float32Array {
    return segment.geo.attributes[name]!.array as Float32Array;
  }

  it("interpolates the bridge weight across a span and writes each node's shadows", () => {
    const mids = chain(3, 2, [1]);
    mids[0]!.shadowLeft = 0.1;
    mids[0]!.shadowRight = 0.2;
    mids[0]!.nextFine!.shadowLeft = 0.3;
    mids[0]!.nextFine!.shadowRight = 0.4;
    mids[1]!.shadowLeft = 0.5;
    mids[1]!.shadowRight = 0.6;
    const segment = new DriftmasRoadSegment(2, new MeshBasicMaterial(), 3.9);
    segment.initGeneration(mids[0]!);
    expect(segment.genNext()).toBe(false);

    // The span starts off the bridge and ends on it: 0, then 0.5 at the fine node.
    expect(Array.from(attribute(segment, "bridge").subarray(0, 6))).toEqual([0, 0, 0, 0, 0.5, 0.5]);
    expect(Array.from(attribute(segment, "shadow").subarray(0, 6))).toEqual([0.1, 0.2, 0.3, 0.4, 0.5, 0.6].map(Math.fround));

    // The buffers are Float32Array, so the comparisons stop at five decimals.
    const pos = attribute(segment, "position");
    expect(pos[0]).toBeCloseTo(-3.9, 5);
    expect(pos[1]).toBeCloseTo(10.02, 5);
    expect(pos[2]).toBeCloseTo(0, 5);
    expect(pos[3]).toBeCloseTo(3.9, 5);
    expect(pos[6]).toBeCloseTo(-3.9, 5);
    expect(pos[7]).toBeCloseTo(10.52, 5);
    expect(pos[8]).toBeCloseTo(5, 5);

    // The V coordinate advances by `10 / (2 * 3.9)` over the span, half per fine node.
    const uv = attribute(segment, "uv");
    expect(uv[1]).toBe(0);
    expect(uv[3]).toBe(0);
    expect(uv[5]).toBeCloseTo(10 / 7.8 / 2, 5);
    expect(uv[9]).toBeCloseTo(10 / 7.8, 5);

    const index = segment.geo.index!.array;
    expect(segment.lod1IndexStart).toBe((2 - 1) * 6 + 6);
    // The coarse quad joins the span's first and last vertex pairs; the fine
    // range holds one quad per fine segment.
    expect(Array.from(index.subarray(0, 6))).toEqual([0, 1, 4, 1, 5, 4]);
    expect(Array.from(index.subarray(segment.lod1IndexStart, segment.lod1IndexStart + 12))).toEqual([
      0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4,
    ]);

    // The vehicle is within half a segment of the head: the fine index range is drawn.
    segment.finalise(0);
    expect(segment.geo.drawRange.start).toBe(segment.lod1IndexStart);
    expect(segment.geo.drawRange.count).toBe(12);
    segment.downgrade();
    expect(segment.geo.drawRange.start).toBe(0);
    expect(segment.geo.drawRange.count).toBe(6);
    // The second span reaches the segment's tail.
    expect(segment.genNext()).toBe(true);
  });

  it("starts on the coarse index range when the vehicle is far behind", () => {
    const mids = chain(3, 2, [], 100);
    const segment = new DriftmasRoadSegment(2, new MeshBasicMaterial(), 3.9);
    segment.initGeneration(mids[0]!);
    segment.genNext();
    segment.finalise(0);
    expect(segment.geo.drawRange.start).toBe(0);
    expect(segment.geo.drawRange.count).toBe(6);
  });
});

describe("DriftmasSurface", () => {
  const config = new DriftmasConfig();
  config.loadWorldSettings();
  config.loadRoadWidth(null);
  config.loadAestheticSettings(resolveDriftmasStyle("winter", "morning", "clear"));
  const surface = new DriftmasSurface(config, driftmasRoad);
  const node = driftmasRoad.vehicleNode;
  /** A point `offset` metres to the right of the vehicle's node. */
  const at = (offset: number) => ({ x: node.p.x + node.n.x * offset, z: node.p.z + node.n.z * offset });

  function stubTerrain(height: number, snowDepth?: number): DriftmasTileTerrain {
    return {
      getXZ: () => height,
      getGroundState: (_x: number, _z: number, _node: RoadNode, out: DriftmasGroundState) => {
        out.h = height;
        out.c = true;
        out.sd = snowDepth;
        out.n.set(0, 1, 0);
      },
    } as unknown as DriftmasTileTerrain;
  }

  it("is the style's ice road on the carriageway", () => {
    const p = at(1);
    const out = surface.getGroundState(p.x, p.z, node, createDriftmasGroundState());
    expect(out.r).toBe(true);
    expect(out.f).toBe(0.8);
    expect(out.b).toBe(1);
    expect(out.s).toBe(SURFACE.Ice);
    expect(out.h).toBeCloseTo(surface.fineLookupAt(p.x, p.z, node).y, 10);
    expect(out.rs).toBe(-1);
    expect(out.sf).toBeCloseTo(0.95, 10);
  });

  it("clears the snow off the road, and a scaled snow depth takes none of it", () => {
    surface.attachTerrain(stubTerrain(12, 0.5));
    const p = at(0.2);
    const cleared = surface.getGroundState(p.x, p.z, node, createDriftmasGroundState(), false, false, 1);
    expect(cleared.sf).toBeCloseTo(0.96, 10);
    expect(cleared.sd).toBe(0.5);
    const scaled = surface.getGroundState(p.x, p.z, node, createDriftmasGroundState(), false, false, 2);
    expect(scaled.h).toBeGreaterThanOrEqual(cleared.h);
    // Four metres beyond the ploughed strip the full depth is back.
    const far = at(config.roadWidth * 0.45 + 4.5);
    expect(surface.getGroundState(far.x, far.z, node, createDriftmasGroundState()).sf).toBe(1);
  });

  it("uses gravel on the shoulder and ice under the water line", () => {
    surface.attachTerrain(stubTerrain(12));
    const shoulder = at(config.roadWidth + 0.25);
    const onShoulder = surface.getGroundState(shoulder.x, shoulder.z, node, createDriftmasGroundState());
    expect(onShoulder.r).toBe(false);
    expect(onShoulder.f).toBe(0.6);
    expect(onShoulder.b).toBe(0.9);
    const verge = at(8);
    const onVerge = surface.getGroundState(verge.x, verge.z, node, createDriftmasGroundState());
    expect(onVerge.f).toBe(0.6);
    expect(onVerge.s).toBe(SURFACE.Gravel);

    surface.attachTerrain(stubTerrain(-3));
    const under = surface.getGroundState(verge.x, verge.z, node, createDriftmasGroundState());
    expect(under.h).toBe(0);
    expect(under.f).toBe(0.5);
    expect(under.b).toBe(1);
    expect(under.n.y).toBe(1);
  });

  it("reports the wall beside the point", () => {
    surface.attachTerrain(stubTerrain(12));
    const fine = driftmasRoad.fineNodes;
    for (const n of fine) {
      n.lWallDist = 2.5;
      n.rWallDist = 3.5;
    }
    try {
      const right = at(1);
      const out = surface.getGroundState(right.x, right.z, node, createDriftmasGroundState());
      expect(out.w).toBe(true);
      expect(out.wi).toBe(-350);
      expect(out.ws).toBe(-1);
      expect(out.wd).toBeCloseTo(surface.fineLookupAt(right.x, right.z, node).d - 3.5, 10);
      out.insideWall = true;
      surface.getGroundState(right.x, right.z, node, out);
      expect(out.wd).toBeCloseTo(surface.fineLookupAt(right.x, right.z, node).d - 3.3, 10);
      const left = at(-1);
      const onLeft = surface.getGroundState(left.x, left.z, node, createDriftmasGroundState());
      expect(onLeft.wi).toBe(250);
      expect(onLeft.ws).toBe(1);
      surface.getGroundState(right.x, right.z, node, out, false, true);
      expect(out.w).toBe(false);
    } finally {
      for (const n of fine) {
        n.lWallDist = 0;
        n.rWallDist = 0;
      }
    }
  });

  it("returns the road height with snow inside the corridor and the terrain height outside", () => {
    surface.attachTerrain(stubTerrain(12));
    const p = at(1);
    const m = surface.fineLookupAt(p.x, p.z, node);
    expect(surface.roadsideHeight(p.x, p.z, node)).toBeGreaterThanOrEqual(m.y);
    const far = at(60);
    expect(surface.roadsideHeight(far.x, far.z, node)).toBe(12);
    expect(surface.heightAt(far.x, far.z)).toBe(12);
    // Frozen water: below sea level the ground is flat.
    surface.attachTerrain(stubTerrain(-5));
    expect(surface.roadsideHeight(far.x, far.z, node)).toBe(0);
  });
});
