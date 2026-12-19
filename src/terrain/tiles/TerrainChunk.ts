import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Mesh, Sphere, Vector3 } from "three";
import type { Material } from "three";
import { coarseLookup, createCoarseLookup, createFineLookup, fineLookup } from "../../road/RoadLookups";
import type { CoarseLookup, FineLookup } from "../../road/RoadLookups";
import type { RoadNode } from "../../road/RoadNode";
import { CELL_KEY_OFFSET, ChunkState, TileStatus } from "./TerrainShared";
import type { CellMap, ChunkStateValue, TerrainConfig, TileMap, TileStatusValue } from "./TerrainShared";
import { TerrainCell } from "./TerrainCell";
import { TileGeometry } from "./TileGeometry";
import type { TerrainTile } from "./TerrainTile";

/**
 * Road-corridor terrain chunk — the recovered `a0` / `G1`
 * (`SettingsManager.a31845d6.js:5984-6775`).
 *
 * A chunk holds up to `p2` 10 m cells in a five-cell band around the road. All
 * of its cells share one vertex buffer (`cellRowSize^2` vertices each) laid out
 * as `[inner LOD 0 | outer LOD 0 | inner LOD 1]` in the index buffer, so a
 * single draw call can render outer cells at LOD 0 and inner cells at LOD 1:
 *
 * - `load0` generates positions (road-blended, fine road lookups), LOD 0
 *   normals (stride by road proximity) and the custom attributes;
 * - `load1` refines the normals of the inner cells at full stride.
 *
 * Both run as jobs in the shared load queue, a few rows per call.
 */

/** Result of `getCompleteHeight`: the winning road lookup and the base height. */
export const completeHeightLookup: { m: FineLookup | CoarseLookup; h: number } = {
  m: createFineLookup(),
  h: 0,
};
const fineA = createFineLookup();
const fineB = createFineLookup();
const coarseA = createCoarseLookup();
const coarseB = createCoarseLookup();

/**
 * Shared scratch of `lookupHeight` (`Q`): the vertex indices of the last
 * lookup stay in it, for the `lookupHeightAndNormal` overrides to read.
 */
export const chunkLookup = { tx: 0, cx: 0, tz: 0, cz: 0, c: null as TerrainCell | null, xi: 0, dx: 0, zi: 0, dz: 0, tl: 0, tr: 0, bl: 0, br: 0, b1: 0, b2: 0 };

const vecX = new Vector3();
const vecZ = new Vector3();

/** Ground sample written by `lookupHeightAndNormal` / `getGroundState`. */
export interface GroundSample {
  h: number;
  n: { x: number; y: number; z: number };
  /** True when the sample came from a chunk cell rather than a tile. */
  c?: boolean;
}

/**
 * The previous chunk in the chain. The terrain's first chunk is created with
 * an empty stand-in (`{ cellMap: {}, getCell: () => false }`).
 */
export interface ChunkPrev {
  cellMap: CellMap;
  getCell(x: number, z: number): TerrainCell | undefined;
  hasCell(cellX: number, cellZ: number): TerrainCell | undefined;
  nextChunk: TerrainChunk | null;
  innerCount: number;
}

export class TerrainChunk implements ChunkPrev {
  // Shared index layout, rebuilt when the cell resolution or chunk size changes.
  static indexGenRes: number | null = null;
  static chunkSize: number | null = null;
  static initIndex: number[] | null = null;
  static index0Size = 0;
  static index1Size = 0;
  static index0: number[] = [];
  static index1: number[] = [];
  static bufferSize = 0;

  status: TileStatusValue = TileStatus.Dead;
  state: ChunkStateValue = ChunkState.Pending;
  mesh: Mesh<BufferGeometry, Material>;
  geo: BufferGeometry;
  bounds = { minX: 0, maxX: 0, minY: 0, maxY: 0, minZ: 0, maxZ: 0 };
  curLod = 0;
  cellPool: TerrainCell[] = [];
  cellMap: CellMap = {};
  cellList: TerrainCell[] = [];
  innerCellList: TerrainCell[] = [];
  cellCount = 0;
  innerCount = 0;
  genCell: TerrainCell | null = null;
  genCellIndex = 0;
  stageIndex = 0;
  displayIndex = 0;
  stageUpgradeIndex = 0;
  upgradeIndex = 0;
  downgradeIndex = 0;
  retireIndex = 0;
  prevChunk!: ChunkPrev;
  nextChunk: TerrainChunk | null = null;
  isFull = false;
  parentTiles: TerrainTile[] = [];
  parentTileMap: Record<number, Record<number, boolean>> = {};
  tileMap!: TileMap<TerrainTile>;
  hasLod0 = false;
  hasPositions0 = false;
  hasNormals0 = false;
  hasCustom0 = false;
  hasLod1 = false;
  hasPositions1 = false;
  hasNormals1 = false;
  hasCustom1 = false;
  ready = false;
  doDisplay = false;
  doUpgrade = false;
  doInitUpgrade = false;
  priority = false;
  lastSeenIndex = 0;
  worldX = 0;
  worldZ = 0;
  originCellX = 0;
  originCellZ = 0;
  index0End = 0;
  index1Start = 0;
  index1End = 0;
  parentPending: TerrainTile | null = null;
  wasDestroyed = false;
  readonly id: number;
  indexArr: Uint16Array | Uint32Array;
  posArr: Float32Array;
  normArr: Float32Array;
  roadArr: Float32Array;
  curvArr: Float32Array;
  private bufferIndex = 0;

  private static nextId = 0;

  constructor(protected readonly cfg: TerrainConfig) {
    const { cellRes, chunkSize, cellRowSize, material } = cfg;
    this.geo = new BufferGeometry();
    if (!TerrainChunk.initIndex || TerrainChunk.indexGenRes != cellRes || TerrainChunk.chunkSize != chunkSize) {
      TerrainChunk.indexGenRes = cellRes;
      TerrainChunk.chunkSize = chunkSize;
      const indexes = TileGeometry.getIndexesForRes(cellRes);
      TerrainChunk.index1Size = indexes.index1.length;
      TerrainChunk.index0Size = indexes.index0.length;
      const indexSize = (TerrainChunk.index1Size + TerrainChunk.index0Size) * chunkSize;
      TerrainChunk.initIndex = [];
      TerrainChunk.initIndex.length = indexSize;
      TerrainChunk.index0 = indexes.index0;
      TerrainChunk.index1 = indexes.index1;
      TerrainChunk.bufferSize = cellRowSize * cellRowSize * chunkSize;
    }
    this.geo.boundingSphere = new Sphere();
    this.geo.setIndex(TerrainChunk.initIndex!);
    this.indexArr = this.geo.index!.array as Uint16Array | Uint32Array;
    const bufferSize = cellRowSize * cellRowSize * chunkSize;
    const position = new BufferAttribute(new Float32Array(bufferSize * 3), 3);
    position.setUsage(DynamicDrawUsage);
    this.geo.setAttribute("position", position);
    this.posArr = position.array as Float32Array;
    const normal = new BufferAttribute(new Float32Array(bufferSize * 3), 3);
    normal.setUsage(DynamicDrawUsage);
    this.geo.setAttribute("normal", normal);
    this.normArr = normal.array as Float32Array;
    const roadProximity = new BufferAttribute(new Float32Array(bufferSize), 1);
    roadProximity.setUsage(DynamicDrawUsage);
    this.geo.setAttribute("roadProximity", roadProximity);
    this.roadArr = roadProximity.array as Float32Array;
    const curvature = new BufferAttribute(new Float32Array(bufferSize), 1);
    curvature.setUsage(DynamicDrawUsage);
    this.geo.setAttribute("curvature", curvature);
    this.curvArr = curvature.array as Float32Array;
    this.mesh = new Mesh(this.geo, material);
    this.mesh.receiveShadow = true;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 1;
    this.id = TerrainChunk.nextId++;
    if (TerrainChunk.nextId > 1e3) TerrainChunk.nextId = 0;
  }

  customInit(): void {}

  /** Recovered `init(lastSeenIndex, prevChunk, tileMap, priority)`. */
  init(lastSeenIndex: number, prevChunk: ChunkPrev, tileMap: TileMap<TerrainTile>, priority = false): void {
    const cfg = this.cfg;
    this.state = ChunkState.Pending;
    this.tileMap = tileMap;
    this.priority = priority;
    this.lastSeenIndex = lastSeenIndex;
    this.stageIndex = lastSeenIndex - cfg.stageUpgradeRange;
    this.displayIndex = lastSeenIndex - cfg.displayLead;
    this.stageUpgradeIndex = lastSeenIndex - cfg.stageUpgradeLead;
    this.upgradeIndex = lastSeenIndex - cfg.upgradeLead;
    this.downgradeIndex = lastSeenIndex - cfg.downgradeLead;
    this.retireIndex = lastSeenIndex - cfg.retireLead;
    this.prevChunk = prevChunk;
    this.nextChunk = null;
    this.prevChunk.nextChunk = this;
    this.isFull = false;
    this.curLod = 0;
    this.ready = false;
    this.hasLod0 = false;
    this.hasPositions0 = false;
    this.hasNormals0 = false;
    this.hasCustom0 = false;
    this.hasLod1 = false;
    this.hasPositions1 = false;
    this.hasNormals1 = false;
    this.hasCustom1 = false;
    this.doInitUpgrade = false;
    this.doDisplay = false;
    this.doUpgrade = false;
    this.cellCount = 0;
    this.innerCount = 0;
    this.cellMap = {};
    this.cellList.length = 0;
    this.innerCellList.length = 0;
    this.mesh.visible = false;
    this.genCellIndex = 0;
    this.genCell = null;
    this.parentTileMap = {};
    this.customInit();
  }

  /** True once every tile the chunk's cells sit on has been staged. */
  parentTilesHaveStaged(): boolean {
    if (this.parentPending && this.parentPending.status < TileStatus.Staged) return false;
    this.parentPending = null;
    for (const tx in this.parentTileMap) {
      const column = this.parentTileMap[Number(tx)]!;
      for (const tz in column) {
        const tile = this.tileMap[Number(tx)]![Number(tz)]!;
        if (tile.status < TileStatus.Staged) {
          this.parentPending = tile;
          return false;
        }
        delete column[Number(tz)];
      }
      delete this.parentTileMap[Number(tx)];
    }
    return true;
  }

  /**
   * Recovered `addCell(cellX, cellZ, node)`. A node that lands in a cell this
   * chunk (or the previous one) already has is appended to that cell's
   * `closeNodes`; otherwise the cell is created with the node as its
   * `closestNode`.
   */
  addCell(cellX: number, cellZ: number, node: RoadNode): void {
    const bx = cellX + CELL_KEY_OFFSET;
    const bz = cellZ + CELL_KEY_OFFSET;
    const tx = Math.floor((cellX * 10) / this.cfg.tileSize) + 1000;
    const tz = Math.floor((cellZ * 10) / this.cfg.tileSize) + 1000;
    this.parentTileMap[tx] ||= {};
    this.parentTileMap[tx]![tz] = true;
    if (node.i > this.lastSeenIndex) this.lastSeenIndex = node.i;
    this.cellMap[bx] ||= {};
    const existing = this.cellMap[bx]![bz];
    if (existing) {
      existing.closeNodes.push(node);
      return;
    }
    const inPrev = this.prevChunk.cellMap[bx]?.[bz];
    if (inPrev) {
      inPrev.closeNodes.push(node);
      return;
    }
    this.cellMap[bx]![bz] = this.cellPool.length ? this.cellPool.pop()! : new TerrainCell();
    this.cellMap[bx]![bz]!.init(cellX, cellZ, node);
    if (cellX < this.bounds.minX || this.cellCount == 0) this.bounds.minX = cellX;
    if (cellX > this.bounds.maxX || this.cellCount == 0) this.bounds.maxX = cellX;
    if (cellZ < this.bounds.minZ || this.cellCount == 0) this.bounds.minZ = cellZ;
    if (cellZ > this.bounds.maxZ || this.cellCount == 0) this.bounds.maxZ = cellZ;
    this.cellCount++;
    this.isFull = this.cellCount >= this.cfg.chunkSize;
  }

  hasCell(cellX: number, cellZ: number): TerrainCell | undefined {
    return this.cellMap[cellX + CELL_KEY_OFFSET]?.[cellZ + CELL_KEY_OFFSET];
  }

  /** The cell containing world position `(x, z)`. */
  getCell(x: number, z: number): TerrainCell | undefined {
    return this.cellMap[Math.floor(x / 10) + CELL_KEY_OFFSET]?.[Math.floor(z / 10) + CELL_KEY_OFFSET];
  }

  /** Marks a cell (in this chunk or the previous one) as inner, i.e. LOD 1 capable. */
  registerInnerCell(cellX: number, cellZ: number): void {
    const bx = cellX + CELL_KEY_OFFSET;
    const bz = cellZ + CELL_KEY_OFFSET;
    const cell = this.cellMap[bx]?.[bz];
    if (cell) {
      if (!cell.isInner) {
        cell.isInner = true;
        this.innerCount++;
      }
      return;
    }
    const prevCell = this.prevChunk.cellMap[bx]?.[bz];
    if (prevCell && !prevCell.isInner) {
      prevCell.isInner = true;
      this.prevChunk.innerCount++;
    }
  }

  /**
   * Recovered `initGeneration()`: lays the cells out in the vertex and index
   * buffers and queues `load0`.
   */
  initGeneration(): void {
    const cfg = this.cfg;
    const { cellSize: G, cellRowSize: F0 } = cfg;
    this.state = ChunkState.Staging;
    this.cellList.length = 0;
    this.innerCellList.length = 0;
    this.originCellX = this.bounds.minX;
    this.originCellZ = this.bounds.minZ;
    this.bounds.minX *= G;
    this.bounds.maxX = this.bounds.maxX * G + G;
    this.bounds.minY = Number.MAX_SAFE_INTEGER;
    this.bounds.maxY = -Number.MAX_SAFE_INTEGER;
    this.bounds.minZ *= G;
    this.bounds.maxZ = this.bounds.maxZ * G + G;
    this.worldX = this.bounds.minX;
    this.worldZ = this.bounds.minZ;
    this.mesh.position.set(this.worldX, 0, this.worldZ);
    this.mesh.updateMatrix();
    this.mesh.visible = false;
    this.downgradeIndex = this.lastSeenIndex - cfg.downgradeLead;
    this.retireIndex = this.lastSeenIndex - cfg.retireLead;
    this.bufferIndex = 0;
    let innerIndex0 = 0;
    let outerIndex0 = this.innerCount * TerrainChunk.index0Size;
    let innerIndex1 = this.cellCount * TerrainChunk.index0Size;
    this.index0End = innerIndex1;
    this.index1Start = outerIndex0;
    this.index1End = innerIndex1 + this.innerCount * TerrainChunk.index1Size;

    for (const cxKey in this.cellMap) {
      const cx = Number(cxKey);
      const column = this.cellMap[cx]!;
      for (const czKey in column) {
        const cz = Number(czKey);
        const cell = column[cz]!;
        cell.offsetX = cell.worldX - this.worldX;
        cell.offsetZ = cell.worldZ - this.worldZ;
        cell.bufferIndexEntry = this.bufferIndex;
        this.bufferIndex += F0 * F0;
        if (cell.isInner) {
          cell.indexIndex0 = innerIndex0;
          innerIndex0 += TerrainChunk.index0Size;
          cell.indexIndex1 = innerIndex1;
          innerIndex1 += TerrainChunk.index1Size;
          this.innerCellList.push(cell);
        } else {
          cell.indexIndex0 = outerIndex0;
          outerIndex0 += TerrainChunk.index0Size;
        }
        // Recovered quirk (`SettingsManager.a31845d6.js:6217-6236`): `cx` is a
        // for-in string key there, so `cellMap["10000" + 1]` misses and only
        // `cellDown` is ever found. The +x corners therefore always come from
        // the heightmap in `generateCellCorners`, not from a neighbour's `hTL`.
        cell.setNeighbours(undefined, this.cellMap[cx]?.[cz + 1], undefined);
        cell.hTL = cfg.heightmap.getXZ(cell.worldX, cell.worldZ);
        cell.cTL = cfg.heightmap.getCurvature(cell.worldX, cell.worldZ);
        this.customCellInit(cell);
        this.cellList.push(cell);
      }
    }
    this.genCellIndex = 0;
    this.genCell = this.cellList[0]!;
    TerrainChunk.generateCellCorners(cfg, this.genCell);
    this.cellInit(this.genCell);
    this.customGenCellInit(this.genCell);
    cfg.loadQueue.addJob(
      this.load0.bind(this),
      this.displayIndex,
      "Chunk_" + this.id + ".load0",
      "Environment",
      this.priority,
      this.priority,
    );
  }

  cellInit(_cell: TerrainCell): void {}
  customCellInit(_cell: TerrainCell): void {}
  customGenCellInit(_cell: TerrainCell): void {}

  /** Bilinear height over the cell that contains world position `(x, z)`. */
  lookupHeight(x: number, z: number): number {
    const cfg = this.cfg;
    chunkLookup.tx = x / 10;
    chunkLookup.cx = Math.floor(chunkLookup.tx);
    chunkLookup.tx -= chunkLookup.cx;
    chunkLookup.tz = z / 10;
    chunkLookup.cz = Math.floor(chunkLookup.tz);
    chunkLookup.tz -= chunkLookup.cz;
    const c = this.cellMap[chunkLookup.cx + CELL_KEY_OFFSET]![chunkLookup.cz + CELL_KEY_OFFSET]!;
    chunkLookup.c = c;
    chunkLookup.tx *= cfg.cellRes;
    chunkLookup.xi = Math.floor(chunkLookup.tx);
    chunkLookup.dx = chunkLookup.tx - chunkLookup.xi;
    chunkLookup.tz *= cfg.cellRes;
    chunkLookup.zi = Math.floor(chunkLookup.tz);
    chunkLookup.dz = chunkLookup.tz - chunkLookup.zi;
    chunkLookup.tl = chunkLookup.xi * cfg.cellRowSize + chunkLookup.zi + c.bufferIndexEntry!;
    chunkLookup.tr = chunkLookup.tl + 1;
    chunkLookup.bl = chunkLookup.tl + cfg.cellRowSize;
    chunkLookup.br = chunkLookup.bl + 1;
    chunkLookup.b1 = this.posArr[chunkLookup.tl * 3 + 1]! * (1 - chunkLookup.dz) + this.posArr[chunkLookup.tr * 3 + 1]! * chunkLookup.dz;
    chunkLookup.b2 = this.posArr[chunkLookup.bl * 3 + 1]! * (1 - chunkLookup.dz) + this.posArr[chunkLookup.br * 3 + 1]! * chunkLookup.dz;
    return chunkLookup.b1 * (1 - chunkLookup.dx) + chunkLookup.b2 * chunkLookup.dx;
  }

  getHeightFromCell(cell: TerrainCell, x: number, z: number): number {
    return this.posArr[(cell.bufferIndexEntry! + (x * this.cfg.cellRowSize + z)) * 3 + 1]!;
  }

  getRoadProxFromCell(cell: TerrainCell, x: number, z: number): number {
    return this.roadArr[cell.bufferIndexEntry! + x * this.cfg.cellRowSize + z]!;
  }

  getCurvatureFromCell(cell: TerrainCell, x: number, z: number): number {
    return this.curvArr[cell.bufferIndexEntry! + x * this.cfg.cellRowSize + z]!;
  }

  getNormalFromCell(cell: TerrainCell, x: number, z: number, out: { x: number; y: number; z: number }): void {
    const i = (cell.bufferIndexEntry! + x * this.cfg.cellRowSize + z) * 3;
    out.x = this.normArr[i]!;
    out.y = this.normArr[i + 1]!;
    out.z = this.normArr[i + 2]!;
  }

  getSteepnessFromCell(cell: TerrainCell, x: number, z: number): number {
    return 1 - this.normArr[(cell.bufferIndexEntry! + x * this.cfg.cellRowSize + z) * 3 + 1]!;
  }

  /** Height, road proximity and normal Y of the nearest vertex. */
  lookupHeightAndRoadProx(x: number, z: number, out: { h: number; r: number; n: number }): void {
    out.h = this.lookupHeight(x, z);
    out.r = this.roadArr[chunkLookup.tl]!;
    out.n = this.normArr[chunkLookup.tl * 3 + 1]!;
    if (out.n == 0 && !this.hasNormals1) {
      out.n = this.normArr[chunkLookup.tr * 3 + 1]!;
      if (out.n == 0) {
        out.n = this.normArr[chunkLookup.bl * 3 + 1]!;
        if (out.n == 0) out.n = this.normArr[chunkLookup.br * 3 + 1]!;
      }
    }
  }

  lookupHeightAndNormal(x: number, z: number, out: GroundSample): GroundSample {
    out.h = this.lookupHeight(x, z);
    out.n.x = this.normArr[chunkLookup.tl * 3]!;
    out.n.y = this.normArr[chunkLookup.tl * 3 + 1]!;
    out.n.z = this.normArr[chunkLookup.tl * 3 + 2]!;
    return out;
  }

  /** Recovered `generateCellCorners`: fills the three corners the cell does not own. */
  static generateCellCorners(cfg: TerrainConfig, cell: TerrainCell): void {
    const G = cfg.cellSize;
    cell.hTR = cell.cellRight ? cell.cellRight.hTL : cfg.heightmap.getXZ(cell.worldX + G, cell.worldZ);
    cell.hBL = cell.cellDown ? cell.cellDown.hTL : cfg.heightmap.getXZ(cell.worldX, cell.worldZ + G);
    cell.hBR = cell.cellDownRight ? cell.cellDownRight.hTL : cfg.heightmap.getXZ(cell.worldX + G, cell.worldZ + G);
    cell.cTR = cell.cellRight ? cell.cellRight.cTL : cfg.heightmap.getCurvature(cell.worldX + G, cell.worldZ);
    cell.cBL = cell.cellDown ? cell.cellDown.cTL : cfg.heightmap.getCurvature(cell.worldX, cell.worldZ + G);
    cell.cBR = cell.cellDownRight ? cell.cellDownRight.cTL : cfg.heightmap.getCurvature(cell.worldX + G, cell.worldZ + G);
    cell.hasCorners = true;
  }

  static bilerpHeight(cell: TerrainCell, t: number, e: number): number {
    const h1 = cell.hTL * (1 - t) + cell.hTR * t;
    const h2 = cell.hBL * (1 - t) + cell.hBR * t;
    return h1 * (1 - e) + h2 * e;
  }

  static bilerpCurvature(cell: TerrainCell, t: number, e: number): number {
    const c1 = cell.cTL * (1 - t) + cell.cTR * t;
    const c2 = cell.cBL * (1 - t) + cell.cBR * t;
    return c1 * (1 - e) + c2 * e;
  }

  /**
   * Recovered `getCompleteHeight(cell, x, z, wx, wz, bilerp, fine)`: the road
   * corridor blend of the height at cell coordinates `(x, z)` / world position
   * `(wx, wz)`. The winning road lookup is left in `completeHeightLookup.m`.
   */
  static getCompleteHeight(
    cfg: TerrainConfig,
    cell: TerrainCell,
    x: number,
    z: number,
    wx: number,
    wz: number,
    bilerp = true,
    fine = false,
  ): number {
    let m: FineLookup | CoarseLookup;
    // The original's `H1`/`ut` return a fresh object per call, so the loop
    // keeps the true minimum over `closestNode` and every `closeNodes` entry.
    // The port reuses two scratch objects, which only gives the same answer
    // while the candidate and the current best never alias: swap them on a win.
    if (fine) {
      m = fineLookup(wx, wz, cell.closestNode, fineA);
      let scratch = fineB;
      if (cell.closeNodes.length) {
        for (const node of cell.closeNodes) {
          const m2 = fineLookup(wx, wz, node, scratch);
          if (m2.d < m.d) {
            scratch = m as FineLookup;
            m = m2;
          }
        }
      }
    } else {
      m = coarseLookup(wx, wz, cell.closestNode, coarseA);
      let scratch = coarseB;
      if (cell.closeNodes.length) {
        for (const node of cell.closeNodes) {
          const m2 = coarseLookup(wx, wz, node, scratch);
          if (m2.d < m.d) {
            scratch = m as CoarseLookup;
            m = m2;
          }
        }
      }
    }
    const h0 = cfg.cellRes;
    let h: number;
    if (bilerp) {
      h = TerrainChunk.bilerpHeight(cell, x / h0, z / h0);
    } else if (x == 0) {
      h = z == 0 ? cell.hTL : z == h0 ? cell.hBL : cfg.heightmap.getXZ(wx, wz);
    } else if (x == h0) {
      h = z == 0 ? cell.hTR : z == h0 ? cell.hBR : cfg.heightmap.getXZ(wx, wz);
    } else {
      h = cfg.heightmap.getXZ(wx, wz);
    }
    completeHeightLookup.m = m;
    completeHeightLookup.h = h;
    return cfg.getRoadBlendedHeight(h, m, wx, wz);
  }

  loadCustom0(): boolean {
    return true;
  }

  /** Recovered `load0`: positions -> normals -> custom, one step per call. */
  load0(): boolean {
    if (this.hasLod0 || this.state != ChunkState.Staging) return true;
    if (this.hasPositions0) {
      if (this.hasNormals0) {
        if (!this.hasCustom0) {
          this.hasCustom0 = this.loadCustom0();
          return false;
        }
      } else {
        this.hasNormals0 = this.loadNormals0();
        if (this.hasNormals0) {
          this.genCellIndex = 0;
          this.genCell = this.cellList[this.genCellIndex]!;
          this.genCell.genRow = 0;
        }
        return false;
      }
    } else {
      this.hasPositions0 = this.loadPositions();
      if (this.hasPositions0) {
        this.genCellIndex = 0;
        this.genCell = this.cellList[this.genCellIndex]!;
        this.genCell.genRow = 0;
      }
      return false;
    }
    this.finalise0();
    return true;
  }

  /** Hook for the Dev chunk: called per vertex with the winning road lookup. */
  customCellLoad(
    _cell: TerrainCell,
    _index: number,
    _x: number,
    _z: number,
    _wx: number,
    _wz: number,
    _m: FineLookup,
    _h: number,
  ): void {}

  /** Recovered `loadPositions`: one row of the current cell per call. */
  loadPositions(): boolean {
    const cfg = this.cfg;
    const { cellRes: h0, cellStep: T0, cellRowSize: F0, roadWidth: x1 } = cfg;
    const genCell = this.genCell!;
    const x = genCell.genRow;
    const ox = genCell.offsetX! + x * T0;
    const wx = ox + this.worldX;
    for (let z = 0; z <= h0; z++) {
      const oz = genCell.offsetZ! + z * T0;
      const wz = oz + this.worldZ;
      const h = TerrainChunk.getCompleteHeight(cfg, genCell, x, z, wx, wz, true, true);
      if ((z == 0 || z == h0) && (x == 0 || x == h0)) {
        if (h < this.bounds.minY) this.bounds.minY = h;
        else if (h > this.bounds.maxY) this.bounds.maxY = h;
      }
      let i = genCell.bufferIndexEntry! + x * F0 + z;
      this.roadArr[i] = completeHeightLookup.m.d - x1;
      this.curvArr[i] = TerrainChunk.bilerpCurvature(genCell, x / h0, z / h0);
      this.customCellLoad(genCell, i, x, z, wx, wz, completeHeightLookup.m as FineLookup, h);
      i *= 3;
      this.posArr[i] = ox;
      this.posArr[i + 1] = h;
      this.posArr[i + 2] = oz;
    }
    genCell.genRow++;
    if (genCell.genRow > h0) {
      const index0 = TerrainChunk.index0;
      let ii = genCell.indexIndex0!;
      for (let i = 0; i < index0.length; i++) this.indexArr[ii++] = genCell.bufferIndexEntry! + index0[i]!;
      // Outer cells have no LOD 1 block; the original writes to a `NaN` key here.
      if (genCell.indexIndex1 !== undefined) {
        const index1 = TerrainChunk.index1;
        ii = genCell.indexIndex1;
        for (let i = 0; i < index1.length; i++) this.indexArr[ii++] = genCell.bufferIndexEntry! + index1[i]!;
      }
      this.genCellIndex++;
      if (this.genCellIndex >= this.cellList.length) return true;
      this.genCell = this.cellList[this.genCellIndex]!;
      this.genCell.genRow = 0;
      TerrainChunk.generateCellCorners(cfg, this.genCell);
      this.cellInit(this.genCell);
      this.customGenCellInit(this.genCell);
    }
    return false;
  }

  /**
   * Recovered `loadNormals0`: central differences over the road-blended
   * height. The sampling stride grows with the distance from the road
   * (`roadProx` > 12 m starts to widen, > 24 m samples a whole cell away), and
   * interior rows only generate every other vertex.
   */
  loadNormals0(): boolean {
    const cfg = this.cfg;
    const { cellRes: h0, cellStep: T0, cellRowSize: F0 } = cfg;
    const genCell = this.genCell!;
    let x = genCell.genRow;
    let ix = genCell.bufferIndexEntry! + x * F0;
    let tx = genCell.worldX + x * T0;
    let genEveryOther = x > 0 && x < h0;
    let hasGenEdges = false;
    for (let z = 0; z <= h0; z++) {
      const tz = genCell.worldZ + z * T0;
      const roadProx = this.roadArr[ix + z]!;
      let stride = 1;
      if (roadProx > 12) {
        stride = roadProx > 24 ? h0 : 1 + ((roadProx - 12) / 24) * (h0 - 1);
      }
      const d = T0 * stride;
      const d2 = d * 2;
      const up = TerrainChunk.getCompleteHeight(cfg, genCell, x, z - stride, tx, tz - d, false);
      const down = TerrainChunk.getCompleteHeight(cfg, genCell, x, z + stride, tx, tz + d, false);
      const left = TerrainChunk.getCompleteHeight(cfg, genCell, x - stride, z, tx - d, tz, false);
      const right = TerrainChunk.getCompleteHeight(cfg, genCell, x + stride, z, tx + d, tz, false);
      vecX.set(d2, right - left, 0);
      vecZ.set(0, down - up, d2);
      vecX.cross(vecZ).normalize();
      const ix3 = (ix + z) * 3;
      this.normArr[ix3] = -vecX.x;
      this.normArr[ix3 + 1] = -vecX.y;
      this.normArr[ix3 + 2] = -vecX.z;
      if (z >= h0 && !hasGenEdges) {
        // The row is finished: generate the two edge vertices of the next row.
        genCell.genRow++;
        x = genCell.genRow;
        ix = genCell.bufferIndexEntry! + x * F0;
        tx = genCell.worldX + x * T0;
        genEveryOther = x > 0 && x < h0;
        z = -1;
        hasGenEdges = true;
      } else if (hasGenEdges) {
        z += h0 - 1;
      } else if (genEveryOther) {
        z++;
      }
    }
    genCell.genRow++;
    if (genCell.genRow > h0) {
      this.genCellIndex++;
      if (this.genCellIndex >= this.cellList.length) return true;
      this.genCell = this.cellList[this.genCellIndex]!;
      if (!this.genCell) {
        console.warn("NULL GEN CELL");
        console.log(this.cellList, this.genCellIndex);
      }
      this.genCell!.genRow = 0;
    }
    return false;
  }

  finalise0(): void {
    this.hasLod0 = true;
    this.geo.attributes.position!.needsUpdate = true;
    this.geo.attributes.normal!.needsUpdate = true;
    this.geo.attributes.roadProximity!.needsUpdate = true;
    this.geo.attributes.curvature!.needsUpdate = true;
    this.geo.index!.needsUpdate = true;
    this.geo.setDrawRange(0, this.index0End);
    this.customFinalise();
    this.computeBoundingSphere();
    this.ready = true;
    if (this.doDisplay) this.display();
    if (this.doInitUpgrade) this.initUpgrade();
  }

  customFinalise(): void {}

  /** Recovered `initUpgrade`: queues `load1` for the inner cells. */
  initUpgrade(): void {
    if (!this.hasLod0) {
      this.doInitUpgrade = true;
      return;
    }
    if (this.hasLod1) return;
    this.state = ChunkState.Upgrading;
    this.hasNormals1 = false;
    this.genCellIndex = 0;
    this.genCell = this.innerCellList[this.genCellIndex] ?? null;
    if (this.genCell) this.genCell.genRow = 0;
    this.cfg.loadQueue.addJob(
      this.load1.bind(this),
      this.upgradeIndex,
      "Chunk_" + this.id + ".load1",
      "Environment",
      this.priority,
    );
  }

  loadCustom1(): boolean {
    return true;
  }

  load1(): boolean {
    if (this.hasLod1 || this.state != ChunkState.Upgrading) return true;
    if (this.hasNormals1) {
      if (!this.hasCustom1) {
        this.hasCustom1 = this.loadCustom1();
        return false;
      }
    } else {
      this.hasNormals1 = this.loadNormals1();
      if (this.hasNormals1) {
        this.genCellIndex = 0;
        this.genCell = this.cellList[this.genCellIndex]!;
        this.genCell.genRow = 0;
      }
      return false;
    }
    this.finalise1();
    return true;
  }

  /** Recovered `loadNormals1`: full-stride normals with fine road lookups. */
  loadNormals1(): boolean {
    const cfg = this.cfg;
    const { cellRes: h0, cellStep: T0, cellRowSize: F0 } = cfg;
    const genCell = this.genCell!;
    const x = genCell.genRow;
    const ix = genCell.bufferIndexEntry! + x * F0;
    const tx = genCell.worldX + x * T0;
    const d = T0;
    const d2 = d * 2;
    for (let z = 0; z <= h0; z++) {
      const tz = genCell.worldZ + z * T0;
      const up = TerrainChunk.getCompleteHeight(cfg, genCell, x, z - 1, tx, tz - T0, false, true);
      const down = TerrainChunk.getCompleteHeight(cfg, genCell, x, z + 1, tx, tz + T0, false, true);
      const left = TerrainChunk.getCompleteHeight(cfg, genCell, x - 1, z, tx - T0, tz, false, true);
      const right = TerrainChunk.getCompleteHeight(cfg, genCell, x + 1, z, tx + T0, tz, false, true);
      vecX.set(d2, right - left, 0);
      vecZ.set(0, down - up, d2);
      vecX.cross(vecZ).normalize();
      const ix3 = (ix + z) * 3;
      this.normArr[ix3] = -vecX.x;
      this.normArr[ix3 + 1] = -vecX.y;
      this.normArr[ix3 + 2] = -vecX.z;
    }
    genCell.genRow++;
    if (genCell.genRow > h0) {
      this.genCellIndex++;
      if (this.genCellIndex >= this.innerCellList.length) return true;
      this.genCell = this.innerCellList[this.genCellIndex]!;
      this.genCell.genRow = 0;
    }
    return false;
  }

  finalise1(): void {
    this.hasLod1 = true;
    this.geo.attributes.normal!.needsUpdate = true;
    this.customFinalise();
    if (this.doUpgrade) this.upgrade();
  }

  display(): void {
    this.doDisplay = true;
    if (this.hasLod0) {
      this.state = ChunkState.Live;
      this.mesh.visible = true;
    }
  }

  customUpgrade(): void {}

  upgrade(): void {
    if (this.curLod == 1) return;
    if (this.hasLod1) {
      this.geo.setDrawRange(this.index1Start, this.index1End - this.index1Start);
      this.customUpgrade();
      this.curLod = 1;
      this.state = ChunkState.Upgraded;
    } else {
      this.doUpgrade = true;
    }
  }

  customDowngrade(): void {}

  downgrade(): void {
    this.doUpgrade = false;
    if (this.curLod != 0) {
      this.geo.setDrawRange(0, this.index0End);
      this.curLod = 0;
      this.customDowngrade();
      this.state = ChunkState.Downgraded;
    }
  }

  customRetire(): void {}

  retire(): void {
    this.state = ChunkState.Retired;
    this.mesh.visible = false;
    for (const cell of this.cellList) this.cellPool.push(cell);
    this.customRetire();
  }

  destroy(): void {
    if (this.wasDestroyed) return;
    this.cellList.length = 0;
    this.cellPool.length = 0;
    this.cellMap = {};
    this.mesh.removeFromParent();
    this.geo.dispose();
    this.nextChunk = null;
    this.customDestroy();
    this.wasDestroyed = true;
  }

  customDestroy(): void {}

  computeBoundingSphere(): void {
    const b = this.bounds;
    this.geo.boundingSphere!.center.set(
      (b.maxX + b.minX) / 2 - this.mesh.position.x,
      (b.maxY + b.minY) / 2 - this.mesh.position.y,
      (b.maxZ + b.minZ) / 2 - this.mesh.position.z,
    );
    this.geo.boundingSphere!.radius =
      Math.sqrt(
        (b.maxX - b.minX) * (b.maxX - b.minX) +
          (b.maxY - b.minY) * (b.maxY - b.minY) +
          (b.maxZ - b.minZ) * (b.maxZ - b.minZ),
      ) /
        2 +
      2;
  }
}
