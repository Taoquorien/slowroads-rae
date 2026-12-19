import { beforeEach, describe, expect, it } from "vitest";
import { loaded } from "./loadRoad";
import { MeshLambertMaterial } from "three";
import { TreeImposterManager, TreeImposterMesh, DriftmasTreeImposterMesh } from "../src/terrain/vegetation/ImposterManager";
import { BushManager, GrassManager } from "../src/terrain/vegetation/SpriteManager";
import { TreeManager } from "../src/terrain/vegetation/TreeManager";
import { RoadCorridor } from "../src/road/RoadCorridor";
import { coarseLookup, createCoarseLookup } from "../src/road/RoadLookups";
import { RoadPath } from "../src/road/RoadPath";
import { RoadTileIndex } from "../src/road/TileIndex";
import { HeightField } from "../src/terrain/HeightField";
import { HeightmapLayerState } from "../src/terrain/HeightmapLayerState";
import { SeaMaterial } from "../src/terrain/SeaMaterial";
import { TreeDistribution } from "../src/terrain/TreeDistribution";
import { FieldManager, resetFieldWorld } from "../src/terrain/fields/FieldManager";
import type { FieldContext } from "../src/terrain/fields/FieldManager";
import { DevTile } from "../src/terrain/tiles/DevTile";
import { DevTileTerrain } from "../src/terrain/tiles/DevTileTerrain";
import { DriftmasTile } from "../src/terrain/tiles/DriftmasTile";
import { DriftmasTileTerrain } from "../src/terrain/tiles/DriftmasTileTerrain";
import { LoadQueue } from "../src/terrain/tiles/LoadQueue";
import { TILE_KEY_OFFSET, TileStatus } from "../src/terrain/tiles/TerrainShared";
import { DriftmasHeightmap } from "../src/terrain/DriftmasHeightmap";
import { DriftmasTreeDistribution } from "../src/terrain/DriftmasTreeDistribution";
import { DriftmasConfig } from "../src/config/DriftmasConfig";
import { driftmasSettings, SceneId, RoadStyleId, worldSettings } from "../src/config/WorldSettings";
import type { DriftmasLookup } from "../src/config/DriftmasConfig";
import { DRIFTMAS_GRAPHICS_PRESETS, deriveGraphicsConstants } from "../src/config/GraphicsSettings";
import { DriftmasRoadPath } from "../src/road/DriftmasRoadPath";
import { CycleFloat } from "../src/core/Random";

const TILE_SIZE = 420;
const ROAD_WIDTH = 3.2;

/**
 * Builds the Hills-style tile terrain and drains its blocking load jobs with
 * the given per-frame budget. `onTreeSample` is called for every tree cell a
 * tile draws from the order-dependent tree streams.
 */
function makeTerrain(budget = 17, onTreeSample?: (x: number, z: number) => void) {
  const field = new HeightField();
  const layers = new HeightmapLayerState([0, 0]);
  const road = loaded(new RoadPath(field, layers, {}));
  const queue = new LoadQueue();
  const tileIndex = new RoadTileIndex(road, TILE_SIZE, queue);
  tileIndex.initialise(120);
  const corridor = new RoadCorridor(ROAD_WIDTH);
  const seaMaterial = new SeaMaterial({
    waves: null,
    base: 0x4a7f8c,
    body: 0x1d4650,
    highlight: 0xffffff,
    depth: true,
    wavesEnabled: true,
  });
  const treeDistribution = new TreeDistribution("test", 1, layers);
  if (onTreeSample) {
    const sampleCell = treeDistribution.sampleCell.bind(treeDistribution);
    treeDistribution.sampleCell = (x, z) => {
      onTreeSample(x, z);
      return sampleCell(x, z);
    };
  }
  resetFieldWorld(TILE_SIZE);
  const fieldContext: FieldContext = {
    tileSize: TILE_SIZE,
    roadWidth: ROAD_WIDTH,
    detail: 1,
    treeTypeCount: 2,
    enabled: true,
    coloursEnabled: true,
    treeDistribution,
    tileIndex,
    loadQueue: queue,
    terrain: {
      getXZ: (x, z) => field.getXZ(x, z),
      getRoadsideHeight: (x, z, node) => {
        const m = coarseLookup(x, z, node, createCoarseLookup());
        if (m.d < ROAD_WIDTH) return m.y;
        return corridor.blend(field.getXZ(x, z), m, x, z);
      },
    },
    road,
    materials: { lod1: new MeshLambertMaterial(), lod0: new MeshLambertMaterial() },
  };
  // The sprite managers are what the corridor chunks fill as they upgrade.
  const grass = new GrassManager(road, new MeshLambertMaterial(), 3, "grass");
  const bushes = new BushManager(road, new MeshLambertMaterial(), 3, "bush");
  grass.reset();
  grass.init(240);
  bushes.reset();
  bushes.init(48);
  const imposterMaterial = new MeshLambertMaterial();
  const terrain = new DevTileTerrain({
    tileSize: TILE_SIZE,
    cellSize: 20,
    cellRes: 2,
    seaRes: 21,
    lod1Horizon: 16,
    levels: 2,
    heightmap: field,
    material: new MeshLambertMaterial(),
    roadWidth: ROAD_WIDTH,
    getRoadBlendedHeight: (h, m, x, z) => corridor.blend(h, m, x, z),
    loadQueue: queue,
    path: road,
    tileIndex,
    dev: {
      treeDistribution,
      detail: 1,
      seaMaterial,
      createImposterManager: () =>
        new TreeImposterManager(() => new TreeImposterMesh(64, imposterMaterial), "tree"),
      createFieldManager: (setFieldColour, imposters, fieldCol) =>
        new FieldManager(fieldContext, setFieldColour, imposters, fieldCol),
      trees: new TreeManager(),
      grass,
      bushes,
      trees3D: false,
      grassMargin: 20,
      grassDensity: 1,
      lowestDetail: false,
    },
  });
  queue.addJob(terrain.init.bind(terrain), 1, "TileTerrain", "Environment", true);
  let guard = 1e6;
  while (!queue.updateInitialise(budget)) {
    if (--guard <= 0) throw new Error("the blocking load jobs did not drain");
  }
  queue.distribute = true;
  return { field, road, queue, tileIndex, terrain };
}

/**
 * Builds the Driftmas tile terrain (view distance 1, detail 1, seed "a" — the
 * world the matched captures use) and drains its blocking load jobs with the
 * given per-frame budget. `onTreeSample` is called for every tree cell a tile
 * draws from the order-dependent tree streams.
 */
function makeDriftmasTerrain(budget: number, onTreeSample?: (x: number, z: number) => void) {
  const seed = "a";
  const config = new DriftmasConfig();
  config.loadGraphicsSettings(deriveGraphicsConstants({ viewDistance: 1, detail: 1 }, DRIFTMAS_GRAPHICS_PRESETS));
  config.loadWorldSettings();
  config.loadRoadWidth(null);
  const layers = new HeightmapLayerState();
  const heightmap = new DriftmasHeightmap({ seed, ...config.heightmap, maxCached: config.heightmapMaxCached });
  const treeDistribution = new DriftmasTreeDistribution(layers, 1);
  treeDistribution.init(seed, { ...config.treemap, maxCached: config.heightmapMaxCached });
  if (onTreeSample) {
    const getTreesAt = treeDistribution.getTreesAt.bind(treeDistribution);
    treeDistribution.getTreesAt = (x, z) => {
      onTreeSample(x, z);
      return getTreesAt(x, z);
    };
  }
  const road = loaded(
    new DriftmasRoadPath(
      heightmap,
      layers,
      { ...config.midline, startNode: 1, halfWidth: config.roadWidth, smoothLag: 11, markings: false },
      (x, z) => treeDistribution.getShadowDensityAt(x, z),
    ),
  );
  const queue = new LoadQueue();
  const tileIndex = new RoadTileIndex(road, config.tileSize, queue);
  tileIndex.initialise(config.midlineIndexMargin);
  const imposterMaterial = new MeshLambertMaterial();
  const terrain = new DriftmasTileTerrain({
    tileSize: config.tileSize,
    cellSize: config.cellSize,
    cellRes: config.cellRes,
    seaRes: config.seaRes,
    lod1Horizon: config.lod1Horizon,
    levels: 2,
    heightmap,
    material: new MeshLambertMaterial(),
    roadWidth: config.roadWidth,
    getRoadBlendedHeight: (h, m, x, z) => config.getRoadBlendedHeight(h, m as DriftmasLookup, x, z),
    loadQueue: queue,
    path: road,
    tileIndex,
    driftmas: {
      treeDistribution,
      seaMaterial: new MeshLambertMaterial(),
      createImposterManager: () =>
        new TreeImposterManager(
          () => new DriftmasTreeImposterMesh(config.treeSpriteInstanceSize, imposterMaterial),
          "tree",
        ),
      getSnowDepth: (height, m, x, z) => config.getSnowDepth(height, m, x, z),
      trees: new TreeManager(),
      grass: { addGrass: () => {}, update: () => {} },
      bushes: { addBush: () => {}, update: () => {} },
      rand: new CycleFloat(seed, 251),
      trees3D: config.treeHas3D,
      grassMargin: config.grassSpriteMargin,
      grassDensity: config.grassSpriteDensity,
      lowestDetail: config.skipFoliage,
    },
  });
  queue.addJob(terrain.init.bind(terrain), 1, "TileTerrain", "Environment", true);
  let guard = 1e6;
  while (!queue.updateInitialise(budget)) {
    if (--guard <= 0) throw new Error("the blocking load jobs did not drain");
  }
  queue.distribute = true;
  return { road, queue, tileIndex, terrain };
}

function tileAt(terrain: DevTileTerrain, x: number, z: number) {
  return terrain.tiles[Math.floor(x / TILE_SIZE) + TILE_KEY_OFFSET]?.[Math.floor(z / TILE_SIZE) + TILE_KEY_OFFSET];
}

describe("DevTileTerrain", () => {
  const { field, road, queue, tileIndex, terrain } = makeTerrain();

  it("stages a 5x5 tile set around the vehicle before the scene is shown", () => {
    expect(terrain.tileCount).toBeGreaterThanOrEqual(25);
    const node = road.vehicleNode;
    const tile = tileAt(terrain, node.p.x, node.p.z);
    expect(tile).toBeDefined();
    expect(tile?.status).toBe(TileStatus.Live);
    expect(tile?.container.parent).toBe(terrain.container);
    expect(terrain.chunks.current.cellCount).toBeGreaterThan(0);
  });

  it("returns the road height on the carriageway and tile heights beside it", () => {
    const node = road.vehicleNode;
    expect(terrain.getXZ(node.p.x, node.p.z, node)).toBeCloseTo(node.p.y, 6);
    for (const offset of [-60, -25, 25, 60]) {
      const x = node.p.x + node.n.x * offset;
      const z = node.p.z + node.n.z * offset;
      const h = terrain.getXZ(x, z);
      expect(Number.isFinite(h)).toBe(true);
      expect(Math.abs(h - field.getXZ(x, z))).toBeLessThan(4);
    }
  });

  it("streams tiles and chunks along the road and recycles the ones left behind", () => {
    const start = road.vehicleIndex;
    for (let i = 0; i < 260; i++) {
      const ahead = road.vehicleNode.next?.next;
      if (!ahead) break;
      road.advanceVehicleNode(ahead.p, { onRoad: true, heading: ahead.a, direction: 1, speed: 0 });
      if (road.update()) tileIndex.update();
      terrain.update();
      queue.updateLive(16, road.vehicleIndex);
    }
    expect(road.vehicleIndex).toBeGreaterThan(start + 200);
    const node = road.vehicleNode;
    const tile = tileAt(terrain, node.p.x, node.p.z);
    expect(tile).toBeDefined();
    expect(tile?.status).toBeGreaterThanOrEqual(TileStatus.Staged);
    expect(Number.isFinite(terrain.getXZ(node.p.x, node.p.z, node))).toBe(true);
    // The set stays bounded: retired tiles go back to the pool and are reused.
    expect(terrain.tileCount).toBeLessThan(60);
    expect(terrain.chunks.current.cellCount).toBeGreaterThan(0);
  });

  it("tears down without leaving tiles behind", () => {
    terrain.destroy();
    expect(terrain.tileCount).toBe(0);
    expect(terrain.container.children.length).toBe(0);
  });
});

describe("tree imposter proto geometry", () => {
  it("is 11 m tall for the Dev/Hills mesh (`se`, e5 = 11) and 10 m for Driftmas (`ae`, o5 = 10)", () => {
    const height = (geometry: { computeBoundingBox(): void; boundingBox: { max: { y: number }; min: { y: number } } | null }) => {
      geometry.computeBoundingBox();
      return geometry.boundingBox!.max.y - geometry.boundingBox!.min.y;
    };
    expect(height(TreeImposterMesh.protoGeo)).toBeCloseTo(11, 6);
    expect(height(DriftmasTreeImposterMesh.protoGeo)).toBeCloseTo(10, 6);
    // Both proto quads cover one 1/16-wide atlas column and a 1/4 row inset by 0.002.
    for (const geometry of [TreeImposterMesh.protoGeo, DriftmasTreeImposterMesh.protoGeo]) {
      const uv = geometry.getAttribute("uv");
      expect(uv.getX(0)).toBeCloseTo(0.0625, 7);
      expect(uv.getY(1)).toBeCloseTo(0.25 - 0.002, 7);
      expect(uv.getY(2)).toBeCloseTo(0.25 - 0.002, 7);
    }
    // The Driftmas mesh is still a `"tree"`-label billboard: same instance buffers.
    const material = new MeshLambertMaterial();
    const mesh = new DriftmasTreeImposterMesh(4, material);
    expect(mesh.maxCount).toBe(4);
    expect(mesh.treeMesh.geometry.getAttribute("position").count).toBe(4);
  });
});

describe("pinned tile generation order", () => {
  // A world the table of reference frames does not name, so the pin is the default.
  beforeEach(() => {
    worldSettings.load({ seed: "test", scene: SceneId.Hills, roadStyle: RoadStyleId.Normal, startNode: 0 });
  });

  it("ends the frame's lane slice after a job that asked for it", () => {
    const queue = new LoadQueue();
    const order: string[] = [];
    queue.addJob(
      () => {
        order.push("first");
        queue.yieldFrame();
        return true;
      },
      0,
      "first",
      "Test",
      true,
      true,
    );
    queue.addJob(
      () => {
        order.push("second");
        return true;
      },
      0,
      "second",
      "Test",
      true,
      true,
    );
    // `updateInitialise` reports the lanes empty only on a call that found them empty.
    expect(queue.updateInitialise(17)).toBe(false);
    expect(order).toEqual(["first"]);
    expect(queue.updateInitialise(17)).toBe(false);
    expect(order).toEqual(["first", "second"]);
    expect(queue.updateInitialise(17)).toBe(true);
  });

  it("gives the centre tile the same tree stream position for any frame budget", () => {
    // The tree streams are order-dependent: the terrain pins how far the first inner tile gets
    // before the centre tile draws from them (every height row, then one normals row). The frame
    // budget must not change that, whatever it is: 0 runs one job step per frame, 17 is the
    // queue's own maximum.
    const normals = DevTile.prototype.customGenNormals0;
    const initGeneration = DevTile.prototype.initGeneration;
    let current: DevTile | null = null;
    let centre: DevTile | null = null;
    let firstInner: DevTile | null = null;
    DevTile.prototype.customGenNormals0 = function (this: DevTile, ...args: Parameters<typeof normals>) {
      const outer = current;
      current = this;
      try {
        return normals.apply(this, args);
      } finally {
        current = outer;
      }
    };
    DevTile.prototype.initGeneration = function (this: DevTile, ...args: Parameters<typeof initGeneration>) {
      if (args[3]) centre = this;
      else if (args[1] && !firstInner) firstInner = this;
      return initGeneration.apply(this, args);
    };
    const runs: { budget: number; before: number; inner: number; other: number; trees: string; innerTrees: string }[] = [];
    try {
      for (const budget of [0, 1, 17, 1000]) {
        centre = null;
        firstInner = null;
        let calls = 0;
        let before = -1;
        let inner = 0;
        let other = 0;
        const { terrain } = makeTerrain(budget, () => {
          if (before < 0) {
            if (current === centre) before = calls;
            else if (current === firstInner) inner++;
            else other++;
          }
          calls++;
        });
        const tile = terrain.tiles[terrain.center.x + TILE_KEY_OFFSET]![terrain.center.z + TILE_KEY_OFFSET]!;
        runs.push({
          budget,
          before,
          inner,
          other,
          trees: JSON.stringify((tile as DevTile).treeMap),
          innerTrees: JSON.stringify(firstInner!.treeMap),
        });
        terrain.destroy();
      }
    } finally {
      DevTile.prototype.customGenNormals0 = normals;
      DevTile.prototype.initGeneration = initGeneration;
    }
    for (const run of runs) {
      // Every cell drawn before the centre tile's first one is the first inner tile's first
      // normals row, and that row is not empty.
      expect(run.other, `budget ${run.budget}`).toBe(0);
      expect(run.inner, `budget ${run.budget}`).toBe(run.before);
      expect(run.before, `budget ${run.budget}`).toBeGreaterThan(0);
    }
    for (const run of runs.slice(1)) {
      expect(run.before, `budget ${run.budget}`).toBe(runs[0]!.before);
      expect(run.trees, `budget ${run.budget}`).toBe(runs[0]!.trees);
      expect(run.innerTrees, `budget ${run.budget}`).toBe(runs[0]!.innerTrees);
    }
    // The first inner tile really did draw trees, so the comparison above is not between empty maps.
    expect(runs[0]!.innerTrees.length).toBeGreaterThan(2);
  });

  it("puts the centre tile first for a share code whose reference frames do", () => {
    // `A0-a@0.40` (Hills, straight road, 0.4 km): in every load of the original the first
    // inner tile gets no normals row before the centre tile draws from the tree streams. The
    // pin follows the table of reference frames. The Driftmas unlock flag, which earlier
    // captures suggested decided the order, does not change it, and neither does the budget.
    const normals = DevTile.prototype.customGenNormals0;
    const initGeneration = DevTile.prototype.initGeneration;
    let current: DevTile | null = null;
    let centre: DevTile | null = null;
    const innerTiles = new Set<DevTile>();
    DevTile.prototype.customGenNormals0 = function (this: DevTile, ...args: Parameters<typeof normals>) {
      const outer = current;
      current = this;
      try {
        return normals.apply(this, args);
      } finally {
        current = outer;
      }
    };
    DevTile.prototype.initGeneration = function (this: DevTile, ...args: Parameters<typeof initGeneration>) {
      if (args[3]) centre = this;
      else if (args[1]) innerTiles.add(this);
      return initGeneration.apply(this, args);
    };
    const runs: { unlocked: boolean; budget: number; before: number; inner: number; other: number; centre: number }[] =
      [];
    try {
      worldSettings.load({ seed: "a", scene: SceneId.Hills, roadStyle: RoadStyleId.Straight, startNode: 40 });
      for (const unlocked of [false, true]) {
        driftmasSettings.set("unlocked", unlocked);
        for (const budget of [0, 1, 17, 1000]) {
          centre = null;
          innerTiles.clear();
          let calls = 0;
          let before = -1;
          let inner = 0;
          let other = 0;
          let centreDraws = 0;
          const { terrain } = makeTerrain(budget, () => {
            if (current === centre) {
              if (before < 0) before = calls;
              centreDraws++;
            } else if (current !== null && innerTiles.has(current)) {
              if (before < 0) inner++;
            } else if (before < 0) other++;
            calls++;
          });
          runs.push({ unlocked, budget, before, inner, other, centre: centreDraws });
          terrain.destroy();
        }
      }
    } finally {
      worldSettings.load({});
      driftmasSettings.set("unlocked", false);
      DevTile.prototype.customGenNormals0 = normals;
      DevTile.prototype.initGeneration = initGeneration;
    }
    for (const run of runs) {
      const label = `unlocked ${run.unlocked}, budget ${run.budget}`;
      // The centre tile's first cell is the first one drawn from the streams.
      expect(run.before, label).toBe(0);
      expect(run.inner, label).toBe(0);
      expect(run.other, label).toBe(0);
      // The centre tile really does draw trees, so the order above is not between empty sets.
      expect(run.centre, label).toBeGreaterThan(0);
    }
  });

  it(
    "keeps the centre tile first in Driftmas for any frame budget",
    () => {
      // Driftmas draws its trees from module-level streams, so the first tile to
      // reach a normals row decides every tree in the world. The original's
      // Driftmas frames show the centre tile's clumps drawn first, and the first
      // inner tile must not draw before it, whatever the frame budget.
      const normals = DriftmasTile.prototype.customGenNormals0;
      const initGeneration = DriftmasTile.prototype.initGeneration;
      let current: DriftmasTile | null = null;
      let centre: DriftmasTile | null = null;
      let firstInner: DriftmasTile | null = null;
      DriftmasTile.prototype.customGenNormals0 = function (this: DriftmasTile, ...args: Parameters<typeof normals>) {
        const outer = current;
        current = this;
        try {
          return normals.apply(this, args);
        } finally {
          current = outer;
        }
      };
      DriftmasTile.prototype.initGeneration = function (this: DriftmasTile, ...args: Parameters<typeof initGeneration>) {
        if (args[3]) centre = this;
        else if (args[1] && !firstInner) firstInner = this;
        return initGeneration.apply(this, args);
      };
      const runs: { budget: number; before: number; inner: number; other: number; centre: number; innerTotal: number }[] =
        [];
      try {
        for (const budget of [0, 1, 17, 1000]) {
          centre = null;
          firstInner = null;
          let calls = 0;
          let before = -1;
          let inner = 0;
          let other = 0;
          let centreDraws = 0;
          let innerDraws = 0;
          const { terrain } = makeDriftmasTerrain(budget, () => {
            if (current === centre) {
              if (before < 0) before = calls;
              centreDraws++;
            } else if (current === firstInner) {
              if (before < 0) inner++;
              innerDraws++;
            } else if (before < 0) other++;
            calls++;
          });
          runs.push({ budget, before, inner, other, centre: centreDraws, innerTotal: innerDraws });
          terrain.destroy();
        }
      } finally {
        DriftmasTile.prototype.customGenNormals0 = normals;
        DriftmasTile.prototype.initGeneration = initGeneration;
      }
      for (const run of runs) {
        // The centre tile's first cell is the first one drawn from the streams.
        expect(run.before, `budget ${run.budget}`).toBe(0);
        expect(run.inner, `budget ${run.budget}`).toBe(0);
        expect(run.other, `budget ${run.budget}`).toBe(0);
        // Both tiles really do draw trees, so the order above is not between empty sets.
        expect(run.centre, `budget ${run.budget}`).toBeGreaterThan(0);
        expect(run.innerTotal, `budget ${run.budget}`).toBeGreaterThan(0);
      }
    },
    180_000,
  );
});
