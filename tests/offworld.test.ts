import { describe, expect, it } from "vitest";
import { loaded } from "./loadRoad";
import { BufferAttribute, MeshBasicMaterial, Vector3 } from "three";
import { Alea, CycleFloat } from "../src/core/Random";
import { HeightmapLayerState } from "../src/terrain/HeightmapLayerState";
import { OffWorldHeightmap, OFFWORLD_HEIGHTMAP_DEFAULTS } from "../src/terrain/OffWorldHeightmap";
import type { OffWorldCrater } from "../src/terrain/OffWorldHeightmap";
import { OffWorldRoadPath } from "../src/road/OffWorldRoadPath";
import { createFineLookup, fineLookup } from "../src/road/RoadLookups";
import { OffWorldConfig, createOffWorldLookup } from "../src/config/OffWorldConfig";
import { RoadNode } from "../src/road/RoadNode";
import { OffWorldChunk } from "../src/terrain/tiles/OffWorldChunk";
import type { OffWorldRubbleSink } from "../src/terrain/tiles/OffWorldChunk";
import { TerrainCell } from "../src/terrain/tiles/TerrainCell";
import { createTerrainConfig } from "../src/terrain/tiles/TerrainShared";
import type { TerrainOptions } from "../src/terrain/tiles/TerrainShared";
import { OffWorldTileTerrain } from "../src/terrain/tiles/OffWorldTileTerrain";

/** One layer of plain Perlin noise: no craters, no compounding, no squaring. */
const LINEAR = {
  seed: "offworld-test",
  resolution: 2,
  depth: 1,
  scale: 1,
  offset: 0,
  initialHeight: 0,
  squared: false,
  compound: false,
  craterLayers: 0,
} as const;

function craterList(layer: Record<number, Record<number, OffWorldCrater>>): OffWorldCrater[] {
  const list: OffWorldCrater[] = [];
  for (const cx in layer) for (const cz in layer[cx]!) list.push(layer[cx]![cz]!);
  return list;
}

describe("OffWorldHeightmap", () => {
  const seed = "offworld-test";

  it("generates unit gradients from the tile's seeded stream", () => {
    const map = new OffWorldHeightmap({ seed, resolution: 2, depth: 3 });
    const tile = map.generateTile(0, 0);
    // `getNextDepthResolution`: 2 -> 6 -> 18.
    expect(tile.map((layer) => layer.length)).toEqual([2, 6, 18]);
    expect(tile[1]!.every((row) => row.length === 6)).toBe(true);
    const rand = new Alea(`${seed}#0#0#0`);
    for (const layer of tile) {
      for (const row of layer) {
        for (const grad of row) {
          const angle = rand.next() * Math.PI * 2;
          expect(grad.x).toBeCloseTo(Math.cos(angle), 12);
          expect(grad.y).toBeCloseTo(Math.sin(angle), 12);
        }
      }
    }
  });

  it("matches hand-computed heights", () => {
    const map = new OffWorldHeightmap(LINEAR);
    // At a lattice point every gradient dot product is zero.
    expect(map.getXZ(0, 0)).toBe(0);
    expect(map.getXZ(1500, 0)).toBe(0);
    expect(map.getXZ(3000, 4500)).toBe(0);

    const layer = map.generateTile(0, 0)[0]!;
    const dot = (ix: number, iz: number, sx: number, sz: number): number =>
      (sx - ix) * layer[ix]![iz]!.x + (sz - iz) * layer[ix]![iz]!.y;
    // (750, 750) is half way along both axes of the first lattice cell, where
    // the smootherstep weight is exactly 0.5: the mean of the four dots.
    const cell = (dot(0, 0, 0.5, 0.5) + dot(1, 0, 0.5, 0.5) + dot(0, 1, 0.5, 0.5) + dot(1, 1, 0.5, 0.5)) / 4;
    expect(map.getXZ(750, 750)).toBeCloseTo(cell, 10);

    // (2250, 750) straddles the tile's right edge: the second lattice column
    // is the next tile's first one, sampled at sx - 2 = -0.5.
    const next = map.generateTile(1, 0)[0]!;
    const dotNext = (ix: number, iz: number, sx: number, sz: number): number =>
      (sx - ix) * next[ix]![iz]!.x + (sz - iz) * next[ix]![iz]!.y;
    const edge = (dot(1, 0, 1.5, 0.5) + dotNext(0, 0, -0.5, 0.5) + dot(1, 1, 1.5, 0.5) + dotNext(0, 1, -0.5, 0.5)) / 4;
    expect(map.getXZ(2250, 750)).toBeCloseTo(edge, 10);

    // The class defaults square the initial height: 1^2 * 70 + 0.
    expect(new OffWorldHeightmap({ seed, craterLayers: 0 }).getXZ(0, 0)).toBe(70);
    // Style 4's heightmap (`scale: 0, offset: 150`) is a flat plain.
    expect(new OffWorldHeightmap({ seed, scale: 0, offset: 150 }).getXZ(1234.5, -6789)).toBe(150);
  });

  it("is deterministic for a seed and continuous across space and tiles", () => {
    const a = new OffWorldHeightmap({ seed });
    const b = new OffWorldHeightmap({ seed });
    let maxStep = 0;
    for (let i = -8; i <= 8; i++) {
      const x = i * 173.3 + 40;
      const z = i * -91.7 + 12;
      const ha = a.getXZ(x, z);
      expect(b.getXZ(x, z)).toBe(ha);
      expect(Number.isFinite(ha)).toBe(true);
      maxStep = Math.max(maxStep, Math.abs(a.getXZ(x + 1, z) - ha), Math.abs(a.getXZ(x, z + 1) - ha));
      // Either side of a tile edge (the 3000 m grid, offset so the edge is not a lattice line).
      const ex = 3000 * (i + 0.37);
      const ez = 3000 * (i - 0.21);
      expect(Math.abs(a.getXZ(ex - 1e-4, ez) - a.getXZ(ex + 1e-4, ez))).toBeLessThan(0.01);
      expect(Math.abs(a.getXZ(ex, ez - 1e-4) - a.getXZ(ex, ez + 1e-4))).toBeLessThan(0.01);
    }
    // A 1 m step moves the height by about a metre at most (crater walls): no cliffs.
    expect(maxStep).toBeLessThan(1.5);
  });

  it("stays continuous at the north edge of a tile and where the edge lookup starts", () => {
    // The gradient lookup switches to `getTile(ox, oz + 1)[depth]` once
    // `iz1 == sq` (the last lattice cell of a row), for any column `ix1 < sq`
    // it reads the neighbour tile's bottom row at the unshifted `sx`. A
    // shifted `sx - sq` blows the height up to hundreds of metres here.
    const map = new OffWorldHeightmap({ seed: "abc", scale: 200, resolution: 2, depth: 4, squared: false,
      craterDepth: 0.5, craterProb: 0.5, maxCached: 15 });
    // depth 2 has sq = 18: the edge lookup starts at pz = 17 / 18 (z = 2833.33). x = 2610 has px = 0.87,
    // so sx = 15.66 at depth 2 (ix1 = 16 < 18) and 140.94 at depth 4 (ix1 = 141 < 162).
    const x = 2610;
    // Every layer's lookup switch, and the tile boundary z = 3000 itself.
    for (const z of [1500, 2500, 3000 * (17 / 18), 3000 * (53 / 54), 3000]) {
      expect(Math.abs(map.getXZ(x, z - 1e-4) - map.getXZ(x, z + 1e-4))).toBeLessThan(0.01);
    }
    // A 1 m step never jumps by more than a couple of metres on the north strip.
    let maxStep = 0;
    for (let z = 2800; z < 3000; z += 1.7) maxStep = Math.max(maxStep, Math.abs(map.getXZ(x, z + 1) - map.getXZ(x, z)));
    expect(maxStep).toBeLessThan(2);
    // No cliff anywhere in the dune field around the start (heights stay in the dune range).
    let max = -Infinity;
    let min = Infinity;
    for (let gx = -1200; gx <= 1200; gx += 60) {
      for (let gz = 7800; gz <= 10200; gz += 60) {
        const h = map.getXZ(gx, gz);
        max = Math.max(max, h);
        min = Math.min(min, h);
      }
    }
    expect(max).toBeLessThan(500);
    expect(min).toBeGreaterThan(0);
  });

  it("caches one crater per cell of every crater layer", () => {
    const map = new OffWorldHeightmap({ seed });
    expect(OFFWORLD_HEIGHTMAP_DEFAULTS.craterLayers).toBe(2);
    const layers = map.cacheTileCraters(0, 0);
    expect(layers).toHaveLength(2);
    // `craterProb` 1: 2x2 cells in layer 0, 4x4 in layer 1 (a cell can be drawn twice).
    expect(craterList(layers[0]!).length).toBeGreaterThan(0);
    expect(craterList(layers[0]!).length).toBeLessThanOrEqual(4);
    expect(craterList(layers[1]!).length).toBeGreaterThan(0);
    expect(craterList(layers[1]!).length).toBeLessThanOrEqual(16);
    layers.forEach((layer, l) => {
      const cells = (l + 1) * 2;
      const cellSize = 1 / cells / 2;
      for (const cx in layer) {
        for (const cz in layer[cx]!) {
          const c = layer[cx]![cz]!;
          expect(Number(cx)).toBeGreaterThanOrEqual(0);
          expect(Number(cx)).toBeLessThan(cells);
          expect(Number(cz)).toBeGreaterThanOrEqual(0);
          expect(Number(cz)).toBeLessThan(cells);
          // The crater sits inside its own cell, so `checkTileCrater` finds it.
          expect(c.x).toBeGreaterThanOrEqual(Number(cx) / cells);
          expect(c.x).toBeLessThan((Number(cx) + 1) / cells);
          expect(c.z).toBeGreaterThanOrEqual(Number(cz) / cells);
          expect(c.z).toBeLessThan((Number(cz) + 1) / cells);
          expect(c.r).toBeGreaterThanOrEqual(cellSize / 2);
          expect(c.r).toBeLessThan(cellSize);
          expect(c.y).toBeGreaterThanOrEqual(-2 * OFFWORLD_HEIGHTMAP_DEFAULTS.craterDepth);
          expect(c.y).toBeLessThan(-OFFWORLD_HEIGHTMAP_DEFAULTS.craterDepth);
          expect(c.r2).toBe(c.r * c.r);
          expect(c.r3).toBe(c.r * c.r * c.r * 0.512);
          expect(map.checkTileCrater(0, 0, c.x, c.z, l)).toBe(c);
        }
      }
    });
  });

  it("digs the pit in, raises a rim and leaves the ground outside a crater alone", () => {
    const craterMap = new OffWorldHeightmap({ ...LINEAR, craterLayers: 1 });
    const plain = new OffWorldHeightmap(LINEAR);
    const craters = craterList(craterMap.cacheTileCraters(0, 0)[0]!);
    for (const c of craters) {
      // At the centre the layer's noise is flattened (`cl` = 0) and the crater
      // term is `-y * 0.5 * 0.5 + y * 0.5` = `0.25 y`.
      expect(craterMap.getXZ(c.x * 3000, c.z * 3000)).toBeCloseTo(0.25 * c.y, 9);
      // Half way out the central peak outweighs the bowl: the ground is lower.
      const half = craterMap.getXZ((c.x + c.r / 2) * 3000, c.z * 3000);
      expect(half).toBeLessThan(plain.getXZ((c.x + c.r / 2) * 3000, c.z * 3000));
      // At 0.8 r the peak ends and the bowl is all that is left: a raised rim.
      const rim = craterMap.getXZ((c.x + c.r * 0.8) * 3000, c.z * 3000);
      expect(rim).toBeGreaterThan(plain.getXZ((c.x + c.r * 0.8) * 3000, c.z * 3000));
    }
    let untouched = 0;
    for (let i = 0; i < 400; i++) {
      const px = ((i % 20) + 0.31) / 20;
      const pz = (Math.floor(i / 20) + 0.67) / 20;
      if (craterMap.checkTileCrater(0, 0, px, pz, 0)) continue;
      expect(craterMap.getXZ(px * 3000, pz * 3000)).toBe(plain.getXZ(px * 3000, pz * 3000));
      untouched++;
    }
    expect(untouched).toBeGreaterThan(0);
  });

  it("ignores layer changes unless forced, and a forced change prunes the cache", () => {
    const map = new OffWorldHeightmap({ seed });
    const before = map.getXZ(100, 200);
    map.setLayers([1, 1]);
    expect(map.getXZ(100, 200)).toBe(before);
    expect(map.generateTile(3, 4)).toEqual(new OffWorldHeightmap({ seed }).generateTile(3, 4));
    // A tile generated after the switch would differ, but the cached one was kept.
    // The crater cache is keyed by the raw tile coordinates and the gradient
    // cache by `tx + 100`, so pruning never removes a crater tile: it stays
    // the one generated at layer 0.
    const crater = craterList(map.cacheTileCraters(0, 0)[0]!)[0]!;
    map.setLayers([1, 1], true);
    expect(map.checkTileCrater(0, 0, crater.x, crater.z, 0)).toBe(crater);
    const switched = new OffWorldHeightmap({ seed });
    switched.getXZ(100, 200);
    switched.setLayers([1, 1], true);
    expect(map.getXZ(100, 200)).toBe(switched.getXZ(100, 200));
    expect(map.getXZ(100, 200)).not.toBe(before);
  });

  it("keeps at most maxCached tiles", () => {
    const map = new OffWorldHeightmap({ ...LINEAR, maxCached: 4 });
    const cacheCount = (): number => (map as unknown as { cacheCount: number }).cacheCount;
    for (let i = 0; i < 40; i++) map.getXZ(i * 3000 + 100, 50);
    expect(cacheCount()).toBeLessThanOrEqual(4);
    expect(cacheCount()).toBeGreaterThan(0);
    // A forced layer change drops every tile of another layer.
    map.setLayers([1, 1], true);
    expect(cacheCount()).toBe(0);
    // Tiles are regenerated on demand, at the new layer.
    const switched = new OffWorldHeightmap(LINEAR);
    switched.setLayers([1, 1], true);
    expect(map.getXZ(100, 50)).toBe(switched.getXZ(100, 50));
  });

  it("measures curvature from the first layer against the full depth", () => {
    const map = new OffWorldHeightmap({ seed });
    const points: [number, number][] = [[10, 20], [-4500.5, 3100.25], [2999, 3001]];
    for (const [x, z] of points) {
      const avg =
        (map.getXZ(x + 5, z, 1) + map.getXZ(x - 5, z, 1) + map.getXZ(x, z + 5, 1) + map.getXZ(x, z - 5, 1)) / 4;
      expect(map.getCurvature(x, z)).toBeCloseTo((avg - map.getXZ(x, z)) * 0.005, 12);
      expect(map.getMidlineXZ(x, z)).toBe(map.getXZ(x, z));
    }
  });

  it("drops its cache tables on destroy", () => {
    const map = new OffWorldHeightmap({ seed });
    map.getXZ(0, 0);
    map.destroy();
    const tables = map as unknown as { cache?: unknown; cacheAccess?: unknown; cacheLayer?: unknown };
    expect(tables.cache).toBeUndefined();
    expect(tables.cacheAccess).toBeUndefined();
    expect(tables.cacheLayer).toBeUndefined();
  });
});

// The scene's shared midline defaults (`qe`) plus road style 1.
const STYLE_1 = {
  minElev: -1e4,
  maxBridgeNodes: 0,
  minStartElev: -1e3,
  maxStartElev: 1e3,
  maxGrad: 0.18,
  smoothFactor: 0.5,
  startNode: 1,
};
const STYLE_1_HEIGHTMAP = { scale: 200, offset: 0, resolution: 2, depth: 3, squared: false, craterDepth: 0.5, craterProb: 0.5 };

function spiralRoad(seed: string): OffWorldRoadPath {
  return loaded(new OffWorldRoadPath(new OffWorldHeightmap({ seed, ...STYLE_1_HEIGHTMAP }), new HeightmapLayerState(), STYLE_1));
}

const road = spiralRoad("a");
const otherRoad = spiralRoad("b");

describe("OffWorldRoadPath", () => {
  it("starts on the generation circle, steered by the scene's own seed", () => {
    // The styles carry no seed, so the start-pose stream keeps `DA`'s default of 1 ...
    expect(road.config.seed).toBe(1);
    // ... and a spiralising road starts on the generation circle (x = 0,
    // z = genRadius plus a whole number of restart margins) whatever the seed.
    const start = road.midNodes[0]!;
    const otherStart = otherRoad.midNodes[0]!;
    expect(start.p.x).toBe(0);
    expect(Math.abs(start.p.z - 9000) % 200).toBe(0);
    expect(otherStart.p.x).toBe(0);
    expect(Math.abs(otherStart.p.z - 9000) % 200).toBe(0);
    // The generator's private heightmap is built from the scene heightmap's
    // config, seed included, so the two worlds differ from the first node on.
    expect(start.p.y).not.toBe(otherStart.p.y);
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
      expect(Math.abs(cur.da)).toBeLessThan(Math.PI);
    }
  });

  it("annotates bank on the smoothed nodes", () => {
    let banked = 0;
    for (const node of road.midNodes) {
      // 0.6 times a heading change of at most pi, averaged with the previous node's bank.
      expect(Math.abs(node.bank)).toBeLessThanOrEqual(Math.PI * 0.6 + 1e-9);
      if (node.bank !== 0) banked++;
    }
    expect(banked).toBeGreaterThan(100);
  });

  it("blends the corridor on the tail nodes only", () => {
    // The Hills generator's head default of 0 is not applied here.
    expect(road.midNodes[0]!.blend).toBeUndefined();
    for (let i = 1; i < road.midNodes.length; i++) {
      const blend = road.midNodes[i]!.blend;
      expect(blend).toBeGreaterThanOrEqual(0);
      expect(blend).toBeLessThanOrEqual(1);
    }
  });

  it("leaves road markings and tree shadows alone", () => {
    expect(road.fineNodes.length).toBeGreaterThan(500);
    for (const node of road.fineNodes) {
      expect(node.paintSolidLeftWeight).toBe(0);
      expect(node.paintSolidRightWeight).toBe(0);
      expect(node.paintSolid).toBe(false);
      expect(node.shadowLeft).toBe(0);
      expect(node.shadowRight).toBe(0);
    }
  });

  it("runs a straight road from a random start near the origin", () => {
    const straight = loaded(new OffWorldRoadPath(
      new OffWorldHeightmap({ seed: "a", scale: 160, offset: 0, resolution: 2, depth: 4, squared: false, craterDepth: 0.5, craterProb: 0.5 }),
      new HeightmapLayerState(),
      { ...STYLE_1, isStraight: true, maxGrad: 0.2, genRadius: 100, genMinRadius: 100 },
    ));
    // `spiralise` follows `isStraight` when the config has no `spiralise` key.
    expect(straight.config.spiralise).toBe(false);
    const start = straight.midNodes[0]!;
    expect(Math.hypot(start.p.x, start.p.z)).toBeLessThan(200);
    const heading = start.a;
    for (const node of straight.midNodes) {
      // `smoothCurves` recomputes `da` from the smoothed headings: zero up to rounding.
      expect(node.da).toBeCloseTo(0, 9);
      expect(node.a).toBeCloseTo(heading, 9);
    }
  });
});

interface Rock {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
  scale: number;
  retireIndex: number;
}

class RecordingRubble implements OffWorldRubbleSink {
  geoHasLoaded = true;
  rocks: Rock[] = [];
  updates = 0;
  addInstance(x: number, y: number, z: number, rx: number, ry: number, rz: number, scale: number, retireIndex: number): void {
    this.rocks.push({ x, y, z, rx, ry, rz, scale, retireIndex });
  }
  update(): void {
    this.updates++;
  }
}

const TERRAIN_OPTIONS = {
  tileSize: 3000,
  cellSize: 20,
  cellRes: 10,
  seaRes: 2,
  lod1Horizon: 20,
  levels: 2,
  heightmap: { getXZ: () => 0, getCurvature: () => 0 },
  material: new MeshBasicMaterial(),
  roadWidth: 4,
  loadQueue: { addJob: () => {} },
  path: {},
  tileIndex: {},
} as unknown as TerrainOptions;

function makeChunk(): { chunk: OffWorldChunk; rubble: RecordingRubble; cell: TerrainCell } {
  const cfg = createTerrainConfig(TERRAIN_OPTIONS);
  const rubble = new RecordingRubble();
  const chunk = new OffWorldChunk(cfg, { rubble });
  const node = new RoadNode(true, 0, new Vector3(), { x: 0, z: 1 });
  const cell = new TerrainCell();
  cell.init(0, 0, node);
  cell.bufferIndexEntry = 0;
  return { chunk, rubble, cell };
}

/** Fills the chunk's first cell: `roadProximity` 3 m, flat, slightly convex, height `10 + x + z`. */
function fillCell(chunk: OffWorldChunk, cell: TerrainCell, overrides: { rp?: number; ny?: number; cv?: number } = {}): void {
  const { cellRes, cellRowSize } = chunk["cfg"];
  for (let x = 0; x <= cellRes; x++) {
    for (let z = 0; z <= cellRes; z++) {
      const i = x * cellRowSize + z;
      chunk.roadArr[i] = overrides.rp ?? 3;
      chunk.curvArr[i] = overrides.cv ?? 0.001;
      chunk.normArr[i * 3 + 1] = overrides.ny ?? 1;
      chunk.posArr[i * 3 + 1] = 10 + x + z;
    }
  }
  chunk.cellList = [cell];
  chunk.genCell = cell;
  chunk.genCellIndex = 0;
  cell.genRow = 0;
  chunk.downgradeIndex = -3;
}

describe("OffWorldChunk", () => {
  // The module-level streams are shared by every chunk, so this has to be the
  // first test that accepts a rock: it checks them from the start of their cycle.
  it("scatters rubble in the recovered stream order", () => {
    const { chunk, rubble, cell } = makeChunk();
    fillCell(chunk, cell);

    const thin = new CycleFloat("offworld", 101);
    const scale = new CycleFloat("offword", 47, 0.5, -0.4);
    const pos = new CycleFloat("offworld", 101, 1, 0.5);
    const rot = new CycleFloat("offworld", 59, Math.PI * 2);
    const expected: Rock[] = [];
    for (let x = 0; x < 10; x += 2) {
      for (let z = 0; z < 10; z += 2) {
        if (thin.next() > 0.25) continue;
        if (thin.next() < 3 / 20) continue;
        const s = scale.next() * (0.5 + (3 / 4) * 0.5);
        expected.push({
          x: x + pos.next(),
          y: 10 + x + z - 0.15 * s,
          z: z + pos.next(),
          rx: rot.next(),
          ry: rot.next(),
          rz: rot.next(),
          scale: s,
          retireIndex: -3,
        });
      }
    }
    expect(expected.length).toBeGreaterThan(5);

    // Five rows (0, 2, 4, 6, 8) per cell; the fifth call finishes the cell list.
    for (let call = 0; call < 4; call++) expect(chunk.loadCustom1()).toBe(false);
    expect(chunk.loadCustom1()).toBe(true);
    expect(rubble.rocks).toEqual(expected);
    for (const rock of rubble.rocks) {
      expect(rock.scale).toBeGreaterThanOrEqual(0.35);
      expect(rock.scale).toBeLessThan(0.7875);
      expect(Math.abs(rock.x - Math.round(rock.x))).toBeLessThanOrEqual(0.5);
      expect(Math.abs(rock.z - Math.round(rock.z))).toBeLessThanOrEqual(0.5);
    }
  });

  it("waits for the rock model before it scatters anything", () => {
    const { chunk, rubble, cell } = makeChunk();
    fillCell(chunk, cell);
    rubble.geoHasLoaded = false;
    expect(chunk.loadCustom1()).toBe(false);
    expect(rubble.rocks).toHaveLength(0);
    expect(cell.genRow).toBe(0);
  });

  it("keeps rocks off the road, out of the far field, off slopes and off concave ground", () => {
    for (const overrides of [{ rp: 0.4 }, { rp: 21 }, { ny: 0.8 }, { cv: -1 }]) {
      const { chunk, rubble, cell } = makeChunk();
      fillCell(chunk, cell, overrides);
      for (let call = 0; call < 5; call++) chunk.loadCustom1();
      expect(rubble.rocks).toHaveLength(0);
    }
    // Convex ground of the same curvature is fine.
    const { chunk, rubble, cell } = makeChunk();
    fillCell(chunk, cell, { cv: 1 });
    for (let call = 0; call < 5; call++) chunk.loadCustom1();
    expect(rubble.rocks.length).toBeGreaterThan(0);
  });

  it("sinks rocks further from the road", () => {
    const { chunk, rubble, cell } = makeChunk();
    fillCell(chunk, cell, { rp: 12 });
    for (let call = 0; call < 5; call++) chunk.loadCustom1();
    expect(rubble.rocks.length).toBeGreaterThan(0);
    for (const rock of rubble.rocks) {
      const vx = Math.round(rock.x);
      const vz = Math.round(rock.z);
      // sink = (0.15 + (12 - 4) / 30 * 0.3) * scale, and the scale is not reduced beyond 4 m.
      expect(rock.scale).toBeGreaterThanOrEqual(0.4);
      expect(rock.scale).toBeLessThan(0.9);
      expect(rock.y).toBeCloseTo(10 + vx + vz - (0.15 + (8 / 30) * 0.3) * rock.scale, 10);
    }
  });

  it("writes the road texture coordinates", () => {
    const { chunk, cell } = makeChunk();
    const node = new RoadNode(true, 7, new Vector3(), { x: 0, z: 1 });
    const m = createFineLookup();
    m.n = node;
    m.t = 0.25;
    // On the road, 1 m left of the centreline of a 4 m road.
    m.d = 1;
    m.s = -1;
    chunk.customCellLoad(cell, 3, 1, 2, 0, 0, m, 10);
    expect(chunk.uvArr[6]).toBeCloseTo(0.5 - ((1 / 4) * -1) / 2, 10);
    expect(chunk.uvArr[7]).toBe(7.25);
    // On the road, 2 m right of the centreline.
    m.d = 2;
    m.s = 1;
    chunk.customCellLoad(cell, 4, 1, 2, 0, 0, m, 10);
    expect(chunk.uvArr[8]).toBeCloseTo(0.25, 10);
    expect(chunk.uvArr[9]).toBe(7.25);
    // Off the road (the road width is the limit).
    m.d = 4;
    chunk.customCellLoad(cell, 5, 1, 2, 0, 0, m, 10);
    expect(chunk.uvArr[10]).toBe(0);
    expect(chunk.uvArr[11]).toBe(0);
  });

  it("uploads roadUv on finalise and refreshes the rubble on upgrade", () => {
    const { chunk, rubble } = makeChunk();
    const roadUv = chunk.geo.attributes.roadUv as BufferAttribute;
    expect(roadUv.itemSize).toBe(2);
    expect(roadUv.array).toHaveLength(chunk["cfg"].cellRowSize ** 2 * chunk["cfg"].chunkSize * 2);
    const version = roadUv.version;
    chunk.customFinalise();
    expect(roadUv.version).toBe(version + 1);
    chunk.customUpgrade();
    expect(rubble.updates).toBe(1);
  });
});

describe("OffWorldTileTerrain", () => {
  it("builds Off-World chunks on the base tile pipeline", () => {
    const rubble = new RecordingRubble();
    const terrain = new OffWorldTileTerrain({ ...TERRAIN_OPTIONS, offworld: { rubble } });
    expect(terrain.chunks.current).toBeInstanceOf(OffWorldChunk);
    expect(terrain.prioChunks).toBe(2);
    expect(terrain.cfg.roadWidth).toBe(4);
    // 20 m LOD 0 spacing: 10 m chunk cells cut into 10, so the chunk vertex spacing is 1 m.
    expect(terrain.cfg.cellSize).toBe(10);
    expect(terrain.cfg.cellStep).toBe(1);
  });
});

describe("OffWorldConfig.getRoadBlendedHeight", () => {
  const config = new OffWorldConfig();
  config.loadWorldSettings(2);
  config.loadRoadWidth(null);
  const head = road.midNodes[0]!;
  const second = road.midNodes[1]!;
  const m = createOffWorldLookup();
  const beside = (node: RoadNode, along: number, lateral: number) => {
    const next = node.next!;
    const dx = next.p.x - node.p.x;
    const dz = next.p.z - node.p.z;
    const len = Math.hypot(dx, dz);
    return { x: node.p.x + (dx / len) * along + node.n.x * lateral, z: node.p.z + (dz / len) * along + node.n.z * lateral };
  };

  it("leaves the terrain alone on the segment that starts at the head", () => {
    // The generator gives the head no blend, and `x9` interpolates the two
    // nodes' blends with no default: NaN, so the corridor test fails and the
    // terrain height is returned untouched (`SettingsManager` 17554-17595).
    expect(head.blend).toBeUndefined();
    const p = beside(head, 3, 1);
    fineLookup(p.x, p.z, head, m);
    expect(m.n).toBe(head);
    expect(m.d).toBeLessThan(config.roadWidth);
    const y = m.y;
    expect(config.getRoadBlendedHeight(y + 5, m, p.x, p.z)).toBe(y + 5);
    expect(Number.isNaN(m.blend)).toBe(true);
    expect(m.y).toBe(y);
  });

  it("blends the road in on the segments that follow", () => {
    const p = beside(second, 3, 1);
    fineLookup(p.x, p.z, head, m);
    expect(m.n).toBe(second);
    const y = m.y;
    const h = config.getRoadBlendedHeight(y + 5, m, p.x, p.z);
    expect(m.blend).toBeGreaterThan(0);
    expect(m.blend).toBeLessThanOrEqual(1);
    expect(h).toBeGreaterThan(y - 1);
    expect(h).toBeLessThan(y + 1);
  });
});
