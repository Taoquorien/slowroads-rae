import { BufferAttribute, DynamicDrawUsage } from "three";
import { CycleFloat } from "../../core/Random";
import type { FineLookup } from "../../road/RoadLookups";
import type { RoadNode } from "../../road/RoadNode";
import { getFieldWorld } from "../fields/FieldManager";
import { ValueNoise } from "../PerlinNoise";
import { TREE_MIN_ELEVATION, TREE_MIN_FLATNESS, TREE_ROAD_MARGIN } from "../TreeDistribution";
import type { TerrainCell } from "./TerrainCell";
import { TILE_KEY_OFFSET, reportTerrainIssue } from "./TerrainShared";
import type { TerrainConfig } from "./TerrainShared";
import { TerrainChunk } from "./TerrainChunk";
import type { DevContext, DevTile } from "./DevTile";

/**
 * Dev road-corridor chunk — the recovered `I0` / `S3`
 * (`SettingsManager.a31845d6.js:11293-11661`).
 *
 * Adds `treeMask` to the base chunk. A cell's corner densities come from the
 * tree density map (`customCellInit` / `customGenCellInit`); every vertex then
 * blends them with the per-node shadow densities of the road on its side of
 * the centreline (`customCellLoad`):
 *
 * - under the road the mask is the interpolated left/right node shadow, split
 *   50/50 at the centreline and weighted towards the vertex's own side at the
 *   road edge;
 * - within 8 m of the road edge it fades from the node shadow to the cell's
 *   own tree density;
 * - beyond that it is the cell's tree density.
 *
 * `customCellLoad` also clamps the road proximity of vertices that sit more
 * than 0.2 m below the road, so the ground shader never paints road texture
 * there.
 *
 * The chunk also drives the three vegetation tiers as its cells are generated:
 *
 * - `loadTrees` (with `loadCustom0`, one cell per call) decides which of the
 *   tile's tree clumps stand in the corridor, moves their imposters onto the
 *   corridor mesh and lists the trees for the near tree manager;
 * - `customUpgrade` hands those trees to the near tree manager and the chunk
 *   takes them back in `customDowngrade` / `disposeTrees`;
 * - `loadCustom1` (with the LOD 1 normals, one row per call) scatters bushes
 *   and grass sprites over the cell's vertices.
 */

/** A tree registered by a chunk (`loadTrees`). */
export interface ChunkTree {
  x: number;
  y: number;
  z: number;
  /** Model rotation. */
  r: number;
  /** Model scale. */
  s: number;
  /** Arrangement type. */
  t: number;
  /** Model variant. */
  v: number;
  /** Imposter index. */
  i: number;
  /** Tile the imposter lives on (keyed with the tile offset). */
  tx: number;
  tz: number;
  /** Fake-shadow density; absent in the Driftmas scene. */
  d?: number;
  /** Name the near tree manager gives the tree. */
  name?: number | null;
}

/** Recovered `b9`: no grass or bushes below this height. */
const MIN_SPRITE_ELEVATION = 1.5;
/** Recovered `ba` (`FOLIAGE_SPRITE_MIN_FLATNESS`): steepest slope sprites grow on. */
const FOLIAGE_SPRITE_MIN_FLATNESS = 0.7;
/** Recovered `b2`: metres a grass sprite sinks per metre of `sink`. */
const GRASS_SPRITE_SINK_FACTOR = 0.8;

/** Recovered `bb`: which side of the node's centreline the point is on. */
function wallSide(x: number, z: number, node: RoadNode): number {
  return (node.p.x - x) * node.n.x + (node.p.z - z) * node.n.z < 0 ? -1 : 1;
}

/** Shared scratch of `loadTrees` and `loadCustom1`. */
const lookup = { h: 0, r: 0, n: 1 };
const norm = { x: 0, y: 1, z: 0 };

/** Recovered `C7 = new f0()`: the grass thinning stream. */
const grassRand = new CycleFloat("a");

export class DevChunk extends TerrainChunk {
  /** Recovered `I0.randStep`: the cell vertex spacing the streams were built for. */
  static randStep = 0;
  /** Recovered `I0.posRand`: sprite offset inside the vertex spacing. */
  static posRand: CycleFloat;
  /** Recovered `I0.rotRand`: sprite rotation. */
  static rotRand: CycleFloat;
  /** Recovered `I0.scaleRand`: bush scale. */
  static scaleRand: CycleFloat;
  /** Recovered `I0.grassScaleRand`: grass scale. */
  static grassScaleRand: CycleFloat;
  /** Recovered `I0.slopeRand`: slope jitter added to the normal's Y. */
  static slopeRand: CycleFloat;
  /** Recovered `I0.sinkRand`: grass sink jitter. */
  static sinkRand: CycleFloat;
  /** Recovered `I0.elevRand`: declared by the original and never read. */
  static elevRand: CycleFloat;
  /** Recovered `I0.bushPerlin = new r9(3, 9)`. */
  static bushPerlin: ValueNoise;
  /** Recovered `I0.bushPerlin2 = new r9(3, 3)`: declared by the original and never read. */
  static bushPerlin2: ValueNoise;

  /**
   * Recovered `I0.reset()`: rebuilds the sprite streams for a terrain with the
   * given chunk vertex spacing (`T0`). The Dev terrain calls it from its
   * constructor.
   */
  static reset(cellStep: number): void {
    DevChunk.posRand = new CycleFloat("slowroads", 101, cellStep, cellStep / 2);
    DevChunk.rotRand = new CycleFloat("slowroads", 59, Math.PI * 2);
    DevChunk.randStep = cellStep;
    DevChunk.scaleRand = new CycleFloat("slowroads", 101, 0.9, -0.3);
    DevChunk.grassScaleRand = new CycleFloat("slowroads", 101, 0.4, -0.8);
    DevChunk.slopeRand = new CycleFloat("slowroads", 59, 0.1, 0.05);
    DevChunk.sinkRand = new CycleFloat("slowroads", 101, 0.15, 0.05);
    DevChunk.elevRand = new CycleFloat("elev", 101, 25);
    DevChunk.bushPerlin = new ValueNoise(3, 9);
    DevChunk.bushPerlin2 = new ValueNoise(3, 3);
  }

  readonly treeArr: Float32Array;
  trees: ChunkTree[] = [];
  hasRegisteredTrees = false;
  hasDestroyedTrees = true;
  updateImposters: Record<number, Record<number, boolean>> = {};

  constructor(cfg: TerrainConfig, private readonly dev: DevContext) {
    super(cfg);
    const bufferSize = cfg.cellRowSize * cfg.cellRowSize * cfg.chunkSize;
    const treeMask = new BufferAttribute(new Float32Array(bufferSize), 1);
    treeMask.setUsage(DynamicDrawUsage);
    this.geo.setAttribute("treeMask", treeMask);
    this.treeArr = treeMask.array as Float32Array;
  }

  override customInit(): void {
    this.trees.length = 0;
    this.updateImposters = {};
    this.hasRegisteredTrees = false;
  }

  override customCellInit(cell: TerrainCell): void {
    const Z = this.cfg.tileSize;
    cell.hasTreeCorners = false;
    cell.tTL = this.dev.treeDistribution.shadowDensityAt(cell.worldX, cell.worldZ);
    cell.tileX = Math.floor(cell.worldX / Z) + TILE_KEY_OFFSET;
    cell.tileZ = Math.floor(cell.worldZ / Z) + TILE_KEY_OFFSET;
    const tile = this.tileMap[cell.tileX]?.[cell.tileZ] as DevTile | undefined;
    cell.tile = tile;
    cell.cellXTile = Math.round((cell.worldX - (tile?.ox ?? 0)) / this.cfg.cellSize);
    cell.cellZTile = Math.round((cell.worldZ - (tile?.oz ?? 0)) / this.cfg.cellSize);
    cell.trees = tile?.treeMap[cell.cellXTile]?.[cell.cellZTile] ?? null;
  }

  override customGenCellInit(cell: TerrainCell): void {
    const G = this.cfg.cellSize;
    const density = this.dev.treeDistribution;
    cell.tTR = cell.cellRight ? cell.cellRight.tTL : density.shadowDensityAt(cell.worldX + G, cell.worldZ);
    cell.tBL = cell.cellDown ? cell.cellDown.tTL : density.shadowDensityAt(cell.worldX, cell.worldZ + G);
    cell.tBR = cell.cellDownRight ? cell.cellDownRight.tTL : density.shadowDensityAt(cell.worldX + G, cell.worldZ + G);
    cell.hasTreeCorners = true;
  }

  override customCellLoad(
    cell: TerrainCell,
    i: number,
    x: number,
    z: number,
    _wx: number,
    _wz: number,
    m: FineLookup,
    h: number,
  ): void {
    const x1 = this.cfg.roadWidth;
    const rd = m.d - x1;
    let td = DevChunk.bilerpTreeDensity(cell, x / this.cfg.cellRes, z / this.cfg.cellRes);
    if (m.d < x1 && h - m.y < -0.2) this.roadArr[i] = Math.max(-0.001, rd);
    const nextFine = m.nf.nextFine ?? m.nf;
    const shadowLeft = nextFine.shadowLeft * m.t1 + m.nf.shadowLeft * (1 - m.t1);
    const shadowRight = nextFine.shadowRight * m.t1 + m.nf.shadowRight * (1 - m.t1);
    if (rd < 8) {
      if (rd < 0) {
        const tdl = (x1 + rd) / x1 / 2;
        td =
          m.s > 0
            ? shadowLeft * (0.5 + tdl) + shadowRight * (0.5 - tdl)
            : shadowRight * (0.5 + tdl) + shadowLeft * (0.5 - tdl);
      } else {
        const tdl = rd / 8;
        td = m.s > 0 ? td * tdl + shadowLeft * (1 - tdl) : td * tdl + shadowRight * (1 - tdl);
      }
    }
    this.treeArr[i] = td;
  }

  override customFinalise(): void {
    this.geo.attributes.treeMask!.needsUpdate = true;
  }

  getTreeDensityFromCell(cell: TerrainCell, x: number, z: number): number {
    return this.treeArr[cell.bufferIndexEntry! + x * this.cfg.cellRowSize + z]!;
  }

  static bilerpTreeDensity(cell: TerrainCell, t: number, n: number): number {
    const t1 = cell.tTL * (1 - t) + cell.tTR * t;
    const t2 = cell.tBL * (1 - t) + cell.tBR * t;
    return t1 * (1 - n) + t2 * n;
  }

  /** The Dev tile a cell's imposters live on. The original assumes it exists. */
  private tileAt(tx: number, tz: number): DevTile | undefined {
    const tile = this.tileMap[tx]?.[tz] as DevTile | undefined;
    if (!tile) reportTerrainIssue("DEVCHUNK: Missing tile for trees", tx, tz);
    return tile;
  }

  /**
   * Recovered `customUpgrade`: uploads the imposters this chunk moved, registers
   * the near trees and refreshes the sprite tiers.
   */
  override customUpgrade(): void {
    for (const tx in this.updateImposters) {
      const column = this.updateImposters[Number(tx)]!;
      for (const tz in column) {
        this.tileAt(Number(tx), Number(tz))?.imposterManager.finaliseChunk();
      }
    }
    if (this.hasLod1 && !this.hasRegisteredTrees && this.dev.trees3D) {
      for (const tree of this.trees) tree.name = this.dev.trees.addTree(tree, false);
      this.dev.trees.update();
      this.hasRegisteredTrees = true;
      this.hasDestroyedTrees = false;
      this.dev.trees.registerChunk(this);
    }
    this.dev.grass.update();
    this.dev.bushes.update();
  }

  /** Recovered `customDowngrade`: the near trees go back to imposters. */
  override customDowngrade(): void {
    this.disposeTrees();
    this.dev.trees.unregisterChunk(this);
  }

  /** Recovered `disposeTrees`. */
  disposeTrees(): void {
    if (this.hasDestroyedTrees || !this.dev.trees3D) return;
    this.updateImposters = {};
    for (const tree of this.trees) {
      this.dev.trees.removeTree(tree.name, tree.t, tree.v, false);
      this.tileAt(tree.tx, tree.tz)?.prepCellTree(tree.i, tree.y, false, true);
    }
    this.dev.trees.update();
    this.hasDestroyedTrees = true;
  }

  override customRetire(): void {
    if (this.curLod == 1) this.customDowngrade();
  }

  override customDestroy(): void {
    // Recovered: `delete this.treeArr; delete this.trees`. The chunk is
    // discarded after this, so the references are simply dropped.
    const self = this as { treeArr?: Float32Array; trees?: ChunkTree[] };
    delete self.treeArr;
    delete self.trees;
  }

  /**
   * Recovered `loadCustom0`: registers one cell's trees per call. The original
   * falls through with `undefined` while cells remain, which the caller treats
   * exactly like `false`.
   */
  override loadCustom0(): boolean {
    this.loadTrees();
    this.genCellIndex++;
    if (this.genCellIndex >= this.cellList.length) return true;
    this.genCell = this.cellList[this.genCellIndex]!;
    this.genCell.genRow = 0;
    return false;
  }

  /**
   * Recovered `loadTrees`: for the cell being generated, decides which trees of
   * the tile's clump stand in the corridor.
   *
   * A tree is dropped (its imposter is parked) when the ground under it is
   * lower than 2 m, closer than 1.8 m to the road edge or steeper than
   * `ny < 0.7`; a conifer that is not the type's variant 2 is dropped within
   * `1.8 + 2 * clumpScale` metres of the road edge. Trees further than 4 m
   * from the road edge sink `(r - 4) / 6` metres into the ground.
   */
  loadTrees(): void {
    const genCell = this.genCell!;
    const tx = genCell.tileX;
    const tz = genCell.tileZ;
    let hasTrees = false;
    lookup.h = 0;
    lookup.r = 0;
    lookup.n = 1;
    const trees = genCell.tile
      ? (genCell.tile as DevTile).treeMap[genCell.cellXTile]?.[genCell.cellZTile]
      : undefined;
    genCell.trees = trees ?? null;
    if (!trees) return;
    const arrangement = this.dev.treeDistribution.getArrangement(trees.a);
    trees.h = [];
    for (let ti = 0; ti < trees.c; ti++) {
      const imposter = trees.i[ti];
      if (imposter == null) continue;
      hasTrees = true;
      const t = arrangement.t[ti]!;
      this.lookupHeightAndRoadProx(genCell.worldX + t[0], genCell.worldZ + t[1], lookup);
      if (lookup.h < TREE_MIN_ELEVATION || lookup.r < TREE_ROAD_MARGIN || lookup.n < TREE_MIN_FLATNESS) {
        this.tileAt(tx, tz)?.hideCellTree(imposter);
        continue;
      }
      const p = arrangement.p[ti]!;
      const v = trees.v[ti]!;
      const y = trees.y;
      if (y == 1 && v != 2 && lookup.r < TREE_ROAD_MARGIN + 2 * trees.s) {
        this.tileAt(tx, tz)?.hideCellTree(imposter);
        continue;
      }
      if (lookup.r > 4) lookup.h -= (lookup.r - 4) / 6;
      this.tileAt(tx, tz)?.prepCellTree(imposter, lookup.h, this.dev.trees3D);
      trees.h[ti] = lookup.h;
      this.trees.push({
        x: t[0] + genCell.worldX,
        y: lookup.h,
        z: t[1] + genCell.worldZ,
        r: p[0],
        s: p[1] * trees.s,
        t: y,
        v,
        i: imposter,
        tx,
        tz,
        d: trees.d,
      });
    }
    for (const extraTree of trees.x) {
      hasTrees = true;
      this.tileAt(tx, tz)?.prepCellTree(extraTree.i, extraTree.y, this.dev.trees3D);
      this.trees.push({ ...extraTree, tx, tz });
    }
    if (hasTrees) {
      const column = (this.updateImposters[tx] ||= {});
      column[tz] = true;
    }
  }

  /**
   * Recovered `loadCustom1`: scatters bushes and grass over one row of the
   * current cell per call, alongside the LOD 1 normals. Inner cells walk every
   * vertex, outer cells every other one.
   *
   * The stream `x3` is the field world's `far` stream, shared with the field
   * manager; its draws are interleaved with the chunk's own streams in the
   * original order.
   */
  override loadCustom1(): boolean {
    if (this.dev.lowestDetail) return true;
    const genCell = this.genCell!;
    const { cellRes: h0, cellStep: T0 } = this.cfg;
    const margin = this.dev.grassMargin;
    const density = this.dev.grassDensity;
    // Recovered `x3`.
    const rand = getFieldWorld().streams.far;
    const x = genCell.genRow;
    const wx = genCell.worldX + x * T0;
    lookup.h = 0;
    lookup.r = 0;
    lookup.n = 1;
    norm.x = 0;
    norm.y = 1;
    norm.z = 0;
    for (let z = 0; z < h0; z++) {
      const wz = genCell.worldZ + z * T0;
      if (!genCell.isInner && z > 0) {
        z++;
        if (z >= h0) break;
      }
      let sink = 0;
      const rp = this.getRoadProxFromCell(genCell, x, z);
      if (rp < 0.1) continue;
      if (rp < -0.5 && rp > -1.6) continue;
      let wy = this.getHeightFromCell(genCell, x, z);
      if (wy < MIN_SPRITE_ELEVATION) continue;
      this.getNormalFromCell(genCell, x, z, norm);
      if (norm.y + DevChunk.slopeRand.next() < FOLIAGE_SPRITE_MIN_FLATNESS) continue;

      const tm = this.getTreeDensityFromCell(genCell, x, z);
      let checkForBush = true;
      let variant = 0;
      let scale = 1;
      sink = 0.2;
      let bushProb = 0;
      if (tm < 0.1 && rp > 1.5 && wy > 100) {
        // Gorse country: open ground above 100 m.
        bushProb = DevChunk.bushPerlin.get(wx / 200, wz / 200);
        const gorseProb = DevChunk.bushPerlin.get(wx / 1000, wz / 1000) * 2;
        let gorseFactor = (wy - 100) / 100;
        if (gorseFactor > 0.5) gorseFactor = 0.5;
        if (bushProb < gorseFactor && gorseProb < gorseFactor) {
          scale = 1.25 + gorseFactor - bushProb;
          bushProb = wy > 200 ? 1 : 0.5 + (wy - 100) / 200;
          bushProb *= 0.8;
          sink = 0.1 + rand.next() * 0.4;
          checkForBush = false;
          variant = 3;
        } else {
          bushProb = 0;
        }
      }
      if (checkForBush) {
        const node = genCell.closestNode;
        const bushPerlin = DevChunk.bushPerlin.get(wx / 1000, wz / 1000);
        if (
          rp > 0.5 &&
          rp < 1.5 &&
          (node.lWallDist || node.rWallDist) &&
          (node.wallSide == 0 || wallSide(wx, wz, node) == node.wallSide)
        ) {
          // The strip between the road edge and a wall.
          bushProb = Math.max(tm, 0.75) * bushPerlin;
        } else if (tm > 0.1) {
          bushProb = tm * 0.65;
        } else {
          bushProb = 0.4;
          if (wy < 5) {
            bushProb *= wy / 5;
          } else if (wy > 205) {
            bushProb = 0.1;
          } else {
            bushProb = 0.1 + (0.3 * (205 - wy)) / 200;
          }
          if (rp > 2) {
            if (rp > 5) {
              bushProb = 0;
            } else {
              bushProb *= (7 - rp) / 5;
            }
          }
          bushProb *= bushPerlin;
        }
        if (bushProb > 0) {
          scale = DevChunk.scaleRand.next() + tm / 2 + variant / 6;
          scale *= 1.25;
        }
      }
      bushProb *= bushProb;
      if (rp < 1) {
        if (rp < 0.5) {
          bushProb = 0;
        } else {
          bushProb *= (rp - 0.5) * 2;
        }
      } else if (rp > 2) {
        bushProb *= 1 - (rp - 2) / 13;
        if (bushProb < 0) bushProb = 0;
      }
      if (rand.next() < bushProb * density * density) {
        const ox = DevChunk.posRand.next() * Math.min(rp + 0.3, 1);
        const oz = DevChunk.posRand.next() * Math.min(rp + 0.3, 1);
        if (rp > 2) sink += (rp - 2) * 0.05;
        wy -= sink * scale;
        this.dev.bushes.addBush(
          wx + ox,
          wy - ox * norm.x - oz * norm.z,
          wz + oz,
          norm.x,
          norm.y,
          norm.z,
          DevChunk.rotRand.next(),
          scale,
          tm,
          this.downgradeIndex,
          variant,
        );
        continue;
      }
      if (rp > margin || rand.next() > density) continue;
      scale = 1.5;
      scale *= DevChunk.grassScaleRand.next();
      if (rp < 2) {
        sink = (2 - rp) * 0.1;
      } else {
        // Thinning: the two draws of `C7` happen in the original's order.
        sink = 0;
        let thin: boolean;
        if (rp > 4) {
          const rpl = (rp - 4) / (margin - 4);
          scale += rpl * (1 - tm);
          sink = rpl * scale * 0.4;
          thin = 0.2 + 0.8 * rpl > grassRand.next() || tm * Math.min(1, (rp - 2) / 5) > grassRand.next();
        } else {
          thin = tm * Math.min(1, (rp - 2) / 5) > grassRand.next();
        }
        if (thin) continue;
      }
      wy -= sink * GRASS_SPRITE_SINK_FACTOR + DevChunk.sinkRand.next();
      const ox = DevChunk.posRand.next() * Math.min(rp + 0.3, 1);
      const oz = DevChunk.posRand.next() * Math.min(rp + 0.3, 1);
      this.dev.grass.addGrass(
        wx + ox,
        wy - ox * norm.x - oz * norm.z,
        wz + oz,
        norm.x,
        norm.y,
        norm.z,
        DevChunk.rotRand.next(),
        scale,
        tm,
        rp,
        this.downgradeIndex,
      );
    }
    genCell.genRow++;
    if (!genCell.isInner) genCell.genRow++;
    if (genCell.genRow < h0) return false;
    this.genCellIndex++;
    if (this.genCellIndex >= this.cellList.length) return true;
    this.genCell = this.cellList[this.genCellIndex]!;
    this.genCell.genRow = 0;
    return false;
  }
}
