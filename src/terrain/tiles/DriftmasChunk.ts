import { BufferAttribute, DynamicDrawUsage } from "three";
import { CycleFloat } from "../../core/Random";
import type { DriftmasLookup } from "../../config/DriftmasConfig";
import type { FineLookup } from "../../road/RoadLookups";
import type { RoadNode } from "../../road/RoadNode";
import type { DriftmasTreeDistribution } from "../DriftmasTreeDistribution";
import { ValueNoise } from "../PerlinNoise";
import type { TreeManager } from "../vegetation/TreeManager";
import type { TerrainCell } from "./TerrainCell";
import { TILE_KEY_OFFSET, reportTerrainIssue } from "./TerrainShared";
import type { TerrainConfig } from "./TerrainShared";
import { TerrainChunk, chunkLookup } from "./TerrainChunk";
import type { GroundSample } from "./TerrainChunk";
import type { DriftmasTile } from "./DriftmasTile";

/**
 * Driftmas road-corridor chunk — the recovered `C0` / `P3`
 * (`SettingsManager.a31845d6.js:20009-20428`).
 *
 * The Dev chunk plus what the winter scene needs:
 *
 * - `roadUv`, the road texture coordinates the ground shader paints with:
 *   `u` runs across the road (`0.5 - side * distance / width / 2`), `v` is the
 *   node index plus the fraction along the node;
 * - `snowDepth`, the depth of the drift at every vertex (`getSnowDepth`);
 * - grass that grows in patches (`grassPerlin` noise) and sinks into the
 *   snow, and bushes that sit a quarter of the snow depth in;
 * - its own random stream (`o8`, seeded with the world seed) for the bush and
 *   grass draws instead of the Dev field world's `far` stream, and every other
 *   row of a cell is scattered, not every row.
 *
 * The tree shadows are only blended into `treeMask` on nodes that have a next
 * fine node, and `disposeTrees` does not finalise the imposters it hands back.
 */

/** A tree registered by a chunk (`loadTrees`). */
export interface DriftmasChunkTree {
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
  /** Name the near tree manager gives the tree. */
  name?: number | null;
}

/** Ground sample of the Driftmas chunk: height, normal and snow depth. */
export interface DriftmasGroundSample extends GroundSample {
  /** Bilinear snow depth at the sample point (`sd`). */
  sd: number;
}

/** The Driftmas grass sprite manager (`ht`): what the chunk calls on it. */
export interface DriftmasGrassSink {
  addGrass(
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    rotation: number,
    scale: number,
    shadow: number,
    roadProx: number,
    retireIndex: number,
  ): void;
  update(): void;
}

/** The Driftmas bush sprite manager (`ot`): what the chunk calls on it. */
export interface DriftmasBushSink {
  addBush(
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    rotation: number,
    scale: number,
    shadow: number,
    retireIndex: number,
    variant: number,
  ): void;
  update(): void;
}

export interface DriftmasChunkContext {
  /** Recovered `y1` (`ge`) — the tree density map. */
  treeDistribution: DriftmasTreeDistribution;
  /** Recovered `Ks` (`ka`) — the snow depth of a point near the road. */
  getSnowDepth(height: number, m: DriftmasLookup, x: number, z: number): number;
  /** Recovered `a2` — the near (3D) tree manager. */
  trees: TreeManager;
  /** Recovered `ht` — the grass sprite manager. */
  grass: DriftmasGrassSink;
  /** Recovered `ot` — the bush sprite manager. */
  bushes: DriftmasBushSink;
  /** Recovered `o8 = new f0(w0.seed, 251)` — the bush and grass stream. */
  rand: CycleFloat;
  /** Recovered `Xt` (`da`) — `detail.trees.has3D`. */
  trees3D: boolean;
  /** Recovered `k6` (`Fe`) — `detail.grass.margin`. */
  grassMargin: number;
  /** Recovered `u3` (`ke`) — `detail.grass.density`. */
  grassDensity: number;
  /** Recovered `ta` (`fa`) — `detail == 0`: no grass or bushes at all. */
  lowestDetail: boolean;
}

/** Recovered `k8` (`Lo`): the lowest height a tree may stand at. */
const TREE_MIN_ELEVATION = 2;
/** Recovered `O6` (`wo`): the closest a tree may stand to the road edge. */
const TREE_ROAD_MARGIN = 1;
/** Recovered `qs` (`xo`): the flattest ground a tree may stand on. */
const TREE_MIN_FLATNESS = 0.7;
/** Recovered `Js` (`Io`): near trees are registered this far below the imposter. */
const TREE_Y_OFFSET = 2;
/** Recovered `ea` (`Ro`): no grass or bushes below this height. */
const MIN_SPRITE_ELEVATION = 1.5;
/** Recovered `ia` (`yo`): steepest slope sprites grow on. */
const FOLIAGE_SPRITE_MIN_FLATNESS = 0.7;
/** Recovered `U8` (`Uo`): scales every bush probability. */
const BUSH_PROBABILITY = 0.5;
/** Recovered `l3` (`Eo`): metres a grass sprite sinks per metre of `sink`. */
const GRASS_SPRITE_SINK_FACTOR = 0.8;

/** Recovered `T8`: which side of the node's centreline the point is on. */
function wallSide(x: number, z: number, node: RoadNode): number {
  return (node.p.x - x) * node.n.x + (node.p.z - z) * node.n.z < 0 ? -1 : 1;
}

/** Shared scratch of `loadTrees` and `loadCustom1`. */
const lookup = { h: 0, r: 0, n: 1 };
const norm = { x: 0, y: 1, z: 0 };

/** Recovered `l8 = new f0()`: the grass thinning stream. */
const grassRand = new CycleFloat("a");

export class DriftmasChunk extends TerrainChunk {
  /** Recovered `C0.randStep`: the cell vertex spacing the streams were built for. */
  static randStep = 0;
  /** Recovered `C0.posRand`: sprite offset inside the vertex spacing. */
  static posRand: CycleFloat;
  /** Recovered `C0.rotRand`: sprite rotation. */
  static rotRand: CycleFloat;
  /** Recovered `C0.scaleRand`: bush scale. */
  static scaleRand: CycleFloat;
  /** Recovered `C0.slopeRand`: slope jitter added to the normal's Y. */
  static slopeRand: CycleFloat;
  /** Recovered `C0.sinkRand`: grass sink jitter. */
  static sinkRand: CycleFloat;
  /** Recovered `C0.elevRand`: declared by the original and never read. */
  static elevRand: CycleFloat;
  /** Recovered `C0.bushPerlin = new E6(3, 9)`. */
  static bushPerlin: ValueNoise;
  /** Recovered `C0.grassPerlin = new E6(4, 5)`: the grass patches. */
  static grassPerlin: ValueNoise;

  /**
   * Recovered `C0.reset()`: rebuilds the sprite streams for a terrain with the
   * given chunk vertex spacing (`T0`). The Driftmas terrain calls it from its
   * constructor.
   */
  static reset(cellStep: number): void {
    DriftmasChunk.posRand = new CycleFloat("slowroads", 101, cellStep, cellStep / 2);
    DriftmasChunk.rotRand = new CycleFloat("slowroads", 59, Math.PI * 2);
    DriftmasChunk.randStep = cellStep;
    DriftmasChunk.scaleRand = new CycleFloat("slowroads", 101, 0.9, -0.3);
    DriftmasChunk.slopeRand = new CycleFloat("slowroads", 59, 0.1, 0.05);
    DriftmasChunk.sinkRand = new CycleFloat("slowroads", 101, 0.3, 0.15);
    DriftmasChunk.elevRand = new CycleFloat("elev", 101, 25);
    DriftmasChunk.bushPerlin = new ValueNoise(3, 9);
    DriftmasChunk.grassPerlin = new ValueNoise(4, 5);
  }

  readonly treeArr: Float32Array;
  readonly uvArr: Float32Array;
  readonly snowArr: Float32Array;
  trees: DriftmasChunkTree[] = [];
  hasRegisteredTrees = false;
  hasDestroyedTrees = true;
  updateImposters: Record<number, Record<number, boolean>> = {};

  constructor(cfg: TerrainConfig, private readonly driftmas: DriftmasChunkContext) {
    super(cfg);
    const bufferSize = cfg.cellRowSize * cfg.cellRowSize * cfg.chunkSize;
    const treeMask = new BufferAttribute(new Float32Array(bufferSize), 1);
    treeMask.setUsage(DynamicDrawUsage);
    this.geo.setAttribute("treeMask", treeMask);
    this.treeArr = treeMask.array as Float32Array;
    const roadUv = new BufferAttribute(new Float32Array(bufferSize * 2), 2);
    roadUv.setUsage(DynamicDrawUsage);
    this.geo.setAttribute("roadUv", roadUv);
    this.uvArr = roadUv.array as Float32Array;
    const snowDepth = new BufferAttribute(new Float32Array(bufferSize), 1);
    snowDepth.setUsage(DynamicDrawUsage);
    this.geo.setAttribute("snowDepth", snowDepth);
    this.snowArr = snowDepth.array as Float32Array;
  }

  override customInit(): void {
    this.trees.length = 0;
    this.updateImposters = {};
    this.hasRegisteredTrees = false;
  }

  override customCellInit(cell: TerrainCell): void {
    const Z = this.cfg.tileSize;
    cell.hasTreeCorners = false;
    cell.tTL = this.driftmas.treeDistribution.getShadowDensityAt(cell.worldX, cell.worldZ);
    cell.tileX = Math.floor(cell.worldX / Z) + TILE_KEY_OFFSET;
    cell.tileZ = Math.floor(cell.worldZ / Z) + TILE_KEY_OFFSET;
    const tile = this.tileMap[cell.tileX]?.[cell.tileZ] as DriftmasTile | undefined;
    cell.tile = tile;
    cell.cellXTile = Math.round((cell.worldX - (tile?.ox ?? 0)) / this.cfg.cellSize);
    cell.cellZTile = Math.round((cell.worldZ - (tile?.oz ?? 0)) / this.cfg.cellSize);
    cell.trees = tile?.treeMap[cell.cellXTile]?.[cell.cellZTile] ?? null;
  }

  override customGenCellInit(cell: TerrainCell): void {
    const G = this.cfg.cellSize;
    const density = this.driftmas.treeDistribution;
    cell.tTR = cell.cellRight ? cell.cellRight.tTL : density.getShadowDensityAt(cell.worldX + G, cell.worldZ);
    cell.tBL = cell.cellDown ? cell.cellDown.tTL : density.getShadowDensityAt(cell.worldX, cell.worldZ + G);
    cell.tBR = cell.cellDownRight ? cell.cellDownRight.tTL : density.getShadowDensityAt(cell.worldX + G, cell.worldZ + G);
    cell.hasTreeCorners = true;
  }

  override customCellLoad(
    cell: TerrainCell,
    i: number,
    x: number,
    z: number,
    wx: number,
    wz: number,
    m: FineLookup,
    h: number,
  ): void {
    const x1 = this.cfg.roadWidth;
    const rd = m.d - x1;
    let td = DriftmasChunk.bilerpTreeDensity(cell, x / this.cfg.cellRes, z / this.cfg.cellRes);
    if (m.d < x1 && h - m.y < -0.2) this.roadArr[i] = Math.max(-0.001, rd);
    if (m.d < x1) {
      this.uvArr[i * 2] = 0.5 - ((m.d / x1) * m.s) / 2;
      this.uvArr[i * 2 + 1] = m.n.i + m.t;
    } else {
      this.uvArr[i * 2] = 0;
      this.uvArr[i * 2 + 1] = 0;
    }
    this.snowArr[i] = this.driftmas.getSnowDepth(h, m as DriftmasLookup, wx, wz);
    const nextFine = m.nf.nextFine;
    if (nextFine) {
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
    }
    this.treeArr[i] = td;
  }

  override customFinalise(): void {
    this.geo.attributes.treeMask!.needsUpdate = true;
    this.geo.attributes.roadUv!.needsUpdate = true;
    this.geo.attributes.snowDepth!.needsUpdate = true;
  }

  getTreeDensityFromCell(cell: TerrainCell, x: number, z: number): number {
    return this.treeArr[cell.bufferIndexEntry! + x * this.cfg.cellRowSize + z]!;
  }

  /** Recovered `getSnowDepthFromCell`. */
  getSnowDepthFromCell(cell: TerrainCell, x: number, z: number): number {
    return this.snowArr[cell.bufferIndexEntry! + x * this.cfg.cellRowSize + z]!;
  }

  static bilerpTreeDensity(cell: TerrainCell, t: number, n: number): number {
    const t1 = cell.tTL * (1 - t) + cell.tTR * t;
    const t2 = cell.tBL * (1 - t) + cell.tBR * t;
    return t1 * (1 - n) + t2 * n;
  }

  /** The Driftmas tile a cell's imposters live on. The original assumes it exists. */
  private tileAt(tx: number, tz: number): DriftmasTile | undefined {
    const tile = this.tileMap[tx]?.[tz] as DriftmasTile | undefined;
    if (!tile) reportTerrainIssue("DRIFTMASCHUNK: Missing tile for trees", tx, tz);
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
    if (this.hasLod1 && !this.hasRegisteredTrees && this.driftmas.trees3D) {
      for (const tree of this.trees) tree.name = this.driftmas.trees.addTree(tree, false);
      this.driftmas.trees.update();
      this.hasRegisteredTrees = true;
      this.hasDestroyedTrees = false;
      this.driftmas.trees.registerChunk(this);
    }
    this.driftmas.grass.update();
    this.driftmas.bushes.update();
  }

  /** Recovered `customDowngrade`: the near trees go back to imposters. */
  override customDowngrade(): void {
    this.disposeTrees();
    this.driftmas.trees.unregisterChunk(this);
  }

  /** Recovered `disposeTrees`: unlike the Dev chunk's, it does not finalise the imposters. */
  disposeTrees(): void {
    if (this.hasDestroyedTrees || !this.driftmas.trees3D) return;
    this.updateImposters = {};
    for (const tree of this.trees) {
      this.driftmas.trees.removeTree(tree.name, tree.t, tree.v, false);
      this.tileAt(tree.tx, tree.tz)?.prepCellTree(tree.i, tree.y, false, false);
    }
    this.driftmas.trees.update();
    this.hasDestroyedTrees = true;
  }

  override customRetire(): void {
    if (this.curLod == 1) this.customDowngrade();
  }

  override customDestroy(): void {
    // Recovered: `delete this.treeArr; delete this.trees`. The chunk is
    // discarded after this, so the references are simply dropped.
    const self = this as { treeArr?: Float32Array; trees?: DriftmasChunkTree[] };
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
   * lower than 2 m, closer than 1 m to the road edge or steeper than
   * `ny < 0.7`; a conifer that is not the type's variant 2 is dropped within
   * `1 + 2 * clumpScale` metres of the road edge. Trees further than 5 m from
   * the road edge sink `(r - 5) / 8` metres into the ground.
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
      ? (genCell.tile as DriftmasTile).treeMap[genCell.cellXTile]?.[genCell.cellZTile]
      : undefined;
    genCell.trees = trees ?? null;
    if (!trees) return;
    const arrangement = this.driftmas.treeDistribution.getArrangement(trees.a);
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
      if (lookup.r > 5) lookup.h -= (lookup.r - 5) / 8;
      this.tileAt(tx, tz)?.prepCellTree(imposter, lookup.h, this.driftmas.trees3D);
      trees.h[ti] = lookup.h;
      this.trees.push({
        x: t[0] + genCell.worldX,
        y: lookup.h - TREE_Y_OFFSET,
        z: t[1] + genCell.worldZ,
        r: p[0],
        s: p[1] * trees.s,
        t: y,
        v,
        i: imposter,
        tx,
        tz,
      });
    }
    for (const extraTree of trees.x) {
      hasTrees = true;
      this.tileAt(tx, tz)?.prepCellTree(extraTree.i, extraTree.y, this.driftmas.trees3D);
      this.trees.push({ ...extraTree, tx, tz });
    }
    if (hasTrees) {
      const column = (this.updateImposters[tx] ||= {});
      column[tz] = true;
    }
  }

  /**
   * Recovered `loadCustom1`: scatters bushes and grass over one row of the
   * current cell per call, alongside the LOD 1 normals. It walks every other
   * vertex of inner cells and every fourth of outer cells.
   *
   * Bushes follow the Dev chunk's probabilities (without the gorse branch),
   * halved, and are drawn from the scene's own stream. Grass only grows where
   * the patch noise is above 0.75, keeps the Dev thinning and is sunk half the
   * snow depth into the drift.
   */
  override loadCustom1(): boolean {
    if (this.driftmas.lowestDetail) return true;
    const genCell = this.genCell!;
    const { cellRes: h0, cellStep: T0 } = this.cfg;
    const margin = this.driftmas.grassMargin;
    const density = this.driftmas.grassDensity;
    const rand = this.driftmas.rand;
    const x = genCell.genRow;
    const wx = genCell.worldX + x * T0;
    lookup.h = 0;
    lookup.r = 0;
    lookup.n = 1;
    norm.x = 0;
    norm.y = 1;
    norm.z = 0;
    for (let z = 0; z < h0 - 1; z += 2) {
      const wz = genCell.worldZ + z * T0;
      if (!genCell.isInner && z > 0) {
        z++;
        if (z >= h0) break;
      }
      let sink = 0;
      const rp = this.getRoadProxFromCell(genCell, x, z);
      if (rp < 0.1 || (rp < -0.5 && rp > -1.6)) continue;
      let wy = this.getHeightFromCell(genCell, x, z);
      if (wy < MIN_SPRITE_ELEVATION) continue;
      this.getNormalFromCell(genCell, x, z, norm);
      if (norm.y + DriftmasChunk.slopeRand.next() < FOLIAGE_SPRITE_MIN_FLATNESS) continue;

      const tm = this.getTreeDensityFromCell(genCell, x, z);
      const variant = 0;
      let scale = 1;
      sink = 0.2;
      const node = genCell.closestNode;
      const bushPerlin = DriftmasChunk.bushPerlin.get(wx / 1000, wz / 1000);
      let bushProb: number;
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
        scale = DriftmasChunk.scaleRand.next() + tm / 2 + variant / 6;
        scale *= 1.25;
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
      bushProb *= BUSH_PROBABILITY;
      if (rand.next() < bushProb * density * density) {
        const ox = DriftmasChunk.posRand.next() * Math.min(rp + 0.3, 1);
        const oz = DriftmasChunk.posRand.next() * Math.min(rp + 0.3, 1);
        if (rp > 2) sink += (rp - 2) * 0.05;
        const snowDepth = this.getSnowDepthFromCell(genCell, x, z);
        wy -= sink * scale + snowDepth * 0.25;
        this.driftmas.bushes.addBush(
          wx + ox,
          wy - ox * norm.x - oz * norm.z,
          wz + oz,
          norm.x,
          norm.y,
          norm.z,
          DriftmasChunk.rotRand.next(),
          scale,
          tm,
          this.downgradeIndex,
          variant,
        );
        continue;
      }
      const grassProb = DriftmasChunk.grassPerlin.get(wx / 200, wz / 200);
      if (grassProb < 0.75 || rp > margin || rand.next() > density) continue;
      scale = 1.5;
      if (rp < 2) {
        sink = (2 - rp) * 0.1;
      } else {
        // Thinning: the two draws of `l8` happen in the original's order.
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
      wy -= sink * GRASS_SPRITE_SINK_FACTOR + DriftmasChunk.sinkRand.next();
      wy -= this.getSnowDepthFromCell(genCell, x, z) * 0.5;
      const ox = DriftmasChunk.posRand.next() * Math.min(rp + 0.3, 1);
      const oz = DriftmasChunk.posRand.next() * Math.min(rp + 0.3, 1);
      this.driftmas.grass.addGrass(
        wx + ox,
        wy - ox * norm.x - oz * norm.z,
        wz + oz,
        norm.x,
        norm.y,
        norm.z,
        DriftmasChunk.rotRand.next(),
        scale,
        tm,
        rp,
        this.downgradeIndex,
      );
    }
    genCell.genRow += 2;
    if (!genCell.isInner) genCell.genRow++;
    if (genCell.genRow < h0) return false;
    this.genCellIndex++;
    if (this.genCellIndex >= this.cellList.length) return true;
    this.genCell = this.cellList[this.genCellIndex]!;
    this.genCell.genRow = 0;
    return false;
  }

  /**
   * Recovered `lookupHeightAndNormal`: the base sample plus the bilinear snow
   * depth of the same four vertices.
   */
  override lookupHeightAndNormal(x: number, z: number, out: DriftmasGroundSample): DriftmasGroundSample {
    out.h = this.lookupHeight(x, z);
    const b1 = this.snowArr[chunkLookup.tl]! * (1 - chunkLookup.dz) + this.snowArr[chunkLookup.tr]! * chunkLookup.dz;
    const b2 = this.snowArr[chunkLookup.bl]! * (1 - chunkLookup.dz) + this.snowArr[chunkLookup.br]! * chunkLookup.dz;
    out.sd = b1 * (1 - chunkLookup.dx) + b2 * chunkLookup.dx;
    out.n.x = this.normArr[chunkLookup.tl * 3]!;
    out.n.y = this.normArr[chunkLookup.tl * 3 + 1]!;
    out.n.z = this.normArr[chunkLookup.tl * 3 + 2]!;
    return out;
  }
}
