import { Group } from "three";
import { fineLookup, createFineLookup } from "../../road/RoadLookups";
import type { RoadNode } from "../../road/RoadNode";
import { TILE_KEY_OFFSET, TileStatus, createTerrainConfig, reportTerrainIssue } from "./TerrainShared";
import type { TerrainConfig, TerrainOptions, TileMap } from "./TerrainShared";
import { TerrainChunk } from "./TerrainChunk";
import type { ChunkPrev, GroundSample } from "./TerrainChunk";
import { TerrainTile } from "./TerrainTile";
import { TileGeometry } from "./TileGeometry";

/**
 * Streamed terrain — the recovered `L9` (`LodTileTerrain`,
 * `SettingsManager.a31845d6.js:7087-7817`).
 *
 * The terrain is a grid of tiles that follows the road's lookahead node:
 *
 * - `init()` creates the 5x5 tiles around the vehicle and the first chunk, then
 *   queues a blocking `load` job that advances the lookahead;
 * - `update()` advances the lookahead one midline node per call. When the
 *   lookahead crosses a tile boundary a schedule entry spawns the new row or
 *   column of tiles, upgrades the tiles that became inner, downgrades the ones
 *   that became outer and retires the ones left behind; when it crosses a
 *   10 m cell boundary it adds that column of cells to the current chunk.
 *   Tiles and chunks then move through their own stage/display/upgrade/
 *   downgrade/retire queues as the vehicle index passes their schedule index.
 *
 * Road-corridor chunks are five cells deep on each side of the road; their
 * cells are registered on the tiles as `overlap` so the tile vertices sink
 * beneath them.
 */

/** One tile-centre change and the tiles it affects. */
interface TileScheduleEntry {
  cx: number;
  cz: number;
  stageIndex: number;
  spawnIndex: number;
  spawn: TerrainTile[];
  upgrade: (TerrainTile | undefined)[];
  downgrade: (TerrainTile | undefined)[];
  retire: (TerrainTile | undefined)[];
}

interface LoadState {
  init?: boolean;
  tiles?: boolean;
  ti?: number;
  tj?: number;
  chunks?: boolean;
  ci?: number;
  cj?: number;
  lookahead?: boolean;
}

/** Stand-in previous chunk for the terrain's first chunk. */
const EMPTY_PREV_CHUNK: ChunkPrev = {
  cellMap: {},
  getCell: () => undefined,
  hasCell: () => undefined,
  nextChunk: null,
  innerCount: 0,
};

export interface TileTerrainClasses {
  /** Tile class; the Dev scene supplies the subclass with its extra attributes. */
  createTile?: (cfg: TerrainConfig) => TerrainTile;
  /** Chunk class; the Dev scene supplies the subclass with its extra attributes. */
  createChunk?: (cfg: TerrainConfig) => TerrainChunk;
}

export class TileTerrain {
  readonly container = new Group();
  readonly cfg: TerrainConfig;
  readonly tileSize: number;
  seenIndex = 0;
  lookaheadNode!: RoadNode;
  lastStagedIndex = -100;
  tiles: TileMap<TerrainTile> = {};
  overlaps: Record<number, Record<number, Record<number, Record<number, boolean>>>> = {};
  tilesPendingOverlapUpdate: TerrainTile[] = [];
  stageSchedule: TileScheduleEntry[] = [];
  spawnSchedule: TileScheduleEntry[] = [];
  chunks: {
    center: { x: number; z: number };
    prevCenter: { x: number; z: number };
    current: TerrainChunk;
    prev: TerrainChunk | null;
    stage: TerrainChunk[];
    display: TerrainChunk[];
    stageUpgrade: TerrainChunk[];
    upgrade: TerrainChunk[];
    downgrade: TerrainChunk[];
    retire: TerrainChunk[];
    prevTile: { x: number; z: number };
  };
  center = { x: 0, z: 0 };
  prevCenter = { x: 0, z: 0 };
  loadState: LoadState = {};
  overlapLookahead: RoadNode | null = null;
  prioChunks = 2;
  /** Recovered `Nt` — retired chunks waiting for reuse. */
  readonly chunkPool: TerrainChunk[] = [];
  /** Recovered `o2` — repooled tiles waiting for reuse. */
  readonly tilePool: TerrainTile[] = [];
  private cdx = 0;
  private cdz = 0;
  private centerChanged = false;
  private readonly createTile: (cfg: TerrainConfig) => TerrainTile;
  private readonly createChunk: (cfg: TerrainConfig) => TerrainChunk;
  /**
   * How many LOD 0 normals rows of the first inner tile run before the centre
   * tile's first one; 0 leaves the centre tile first. See
   * `prerollFirstInnerTile`.
   */
  protected innerPrerollNormalsRows = 1;
  /** The first inner (blocking) tile of the current init; see `prerollFirstInnerTile`. */
  private firstInnerTile: TerrainTile | null = null;
  /** Whether the first inner tile has been run up to its first normals row in this init. */
  private firstInnerPrerolled = false;
  private readonly lookup = createFineLookup();

  constructor(options: TerrainOptions & TileTerrainClasses) {
    this.cfg = createTerrainConfig(options);
    this.tileSize = this.cfg.tileSize;
    this.createTile = options.createTile ?? ((cfg) => new TerrainTile(cfg));
    this.createChunk = options.createChunk ?? ((cfg) => new TerrainChunk(cfg));
    this.container.matrixAutoUpdate = false;
    this.lastStagedIndex = -100;
    TileGeometry.reset();
    const first = this.createChunk(this.cfg);
    this.chunks = {
      center: { x: 0, z: 0 },
      prevCenter: { x: 0, z: 0 },
      current: first,
      prev: null,
      stage: [],
      display: [],
      stageUpgrade: [],
      upgrade: [],
      downgrade: [],
      retire: [],
      prevTile: { x: 0, z: 0 },
    };
  }

  /**
   * Recovered `init()`: staged so a job can drive it across frames — the 5x5
   * tiles, the first chunk's cells, then the blocking `load` job.
   */
  init(): boolean {
    const cfg = this.cfg;
    const I = cfg.path;
    const q = TILE_KEY_OFFSET;
    if (!this.loadState.init) {
      this.loadState = { init: true, tiles: false, ti: -2, tj: -2, chunks: false, ci: -1, cj: -1, lookahead: false };
      this.firstInnerTile = null;
      this.firstInnerPrerolled = false;
      this.lookaheadNode = I.vehicleNode;
      for (let t = cfg.retireLead + 1; t < 0 && this.lookaheadNode.prev; t++) {
        this.lookaheadNode = this.lookaheadNode.prev;
      }
      this.center.x = Math.floor(this.lookaheadNode.p.x / this.tileSize);
      this.center.z = Math.floor(this.lookaheadNode.p.z / this.tileSize);
      this.prevCenter.x = this.center.x;
      this.prevCenter.z = this.center.z;
      this.chunks.current.init(this.lookaheadNode.i, EMPTY_PREV_CHUNK, this.tiles, true);
      this.container.add(this.chunks.current.mesh);
      this.chunks.center.x = Math.floor(this.lookaheadNode.p.x / cfg.cellSize);
      this.chunks.center.z = Math.floor(this.lookaheadNode.p.z / cfg.cellSize);
      this.chunks.prevCenter.x = this.chunks.center.x;
      this.chunks.prevCenter.z = this.chunks.center.z;
    }
    if (!this.loadState.tiles) {
      const t = this.loadState.ti!;
      const e = this.loadState.tj!;
      const sx = this.center.x + t;
      const sz = this.center.z + e;
      this.tiles[sx + q] ||= {};
      const tile = this.createTile(this.cfg);
      tile.init(sx, sz, 1, this.overlaps[sx + q]?.[sz + q]);
      const inner = t > -2 && t < 2 && e > -2 && e < 2;
      tile.initGeneration(true, inner, inner, t == 0 && e == 0);
      if (t == 0 && e == 0 && this.innerPrerollNormalsRows > 0) {
        tile.beforeNormals0 = () => this.prerollFirstInnerTile();
      }
      this.container.add(tile.container);
      this.tiles[sx + q]![sz + q] = tile;
      const cellX = this.chunks.center.x + t;
      const cellZ = this.chunks.center.z + e;
      this.chunks.current.addCell(cellX, cellZ, this.lookaheadNode);
      if (inner) {
        this.chunks.current.registerInnerCell(cellX, cellZ);
        this.firstInnerTile ??= tile;
      }
      this.loadState.tj!++;
      if (this.loadState.tj == 3) {
        this.loadState.ti!++;
        if (this.loadState.ti == 3) {
          this.loadState.tiles = true;
          return false;
        }
        this.loadState.tj = -2;
      }
      return false;
    }
    if (!this.loadState.chunks) {
      const t = this.loadState.ci!;
      const e = this.loadState.cj!;
      const cellX = this.chunks.center.x + t;
      const cellZ = this.chunks.center.z + e;
      this.chunks.current.registerInnerCell(cellX, cellZ);
      this.registerOverlapCell(cellX, cellZ);
      this.loadState.cj!++;
      if (this.loadState.cj == 2) {
        this.loadState.ci!++;
        if (this.loadState.ci == 2) {
          this.loadState.chunks = true;
          return false;
        }
        this.loadState.cj = -1;
      }
      return false;
    }
    this.lookaheadNode.chunk = this.chunks.current;
    cfg.loadQueue.addJob(this.load.bind(this), 0, "LodTileTerrain.load", "Environment", true);
    this.stageCurrentChunk();
    while (this.lookaheadNode.next && this.lookaheadNode.i < I.vehicleIndex + 20) this.update();
    this.prerollFirstInnerTile();
    cfg.loadQueue.yieldFrame();
    this.loadState.init = false;
    return true;
  }

  /**
   * Runs the first inner tile up to its first normals row, once per init.
   *
   * The original's frame budget lets that tile finish its heights and, on
   * some loads, one normals row in the frame the terrain init ends in; the
   * urgent centre tile then runs from the next frame. The tree streams are
   * order-dependent, so the port pins that boundary instead of leaving the
   * number of steps to the frame time: the same trees stand on every load.
   * How many rows run is `innerPrerollNormalsRows`, which each terrain sets
   * from the original's own frames (`ReferenceTileOrder` for Hills, 0 in
   * Driftmas).
   *
   * `init()` does this when it ends, and ends the frame's lane slice so that
   * the tile gets no further steps before the centre tile runs. The centre
   * tile asks for it again before its own first normals row, which covers the
   * one case the init cannot: when the frame budget runs out between creating
   * the centre tile and the end of the init, the queue runs the urgent centre
   * tile before the init's last steps.
   *
   * A world whose `innerPrerollNormalsRows` is 0 skips all of it: its centre
   * tile is the first to draw from the tree streams.
   */
  private prerollFirstInnerTile(): void {
    if (this.firstInnerPrerolled || this.innerPrerollNormalsRows <= 0) return;
    this.firstInnerPrerolled = true;
    this.firstInnerTile?.loadToFirstNormalsRow();
  }

  /**
   * Recovered `loadOverlapMap()`. The original defines it but the scene never
   * calls it, so `overlaps` stays empty and tiles receive no cell map.
   */
  loadOverlapMap(limit = 650): void {
    const G = this.cfg.cellSize;
    const Z = this.tileSize;
    this.overlapLookahead = this.cfg.path.head;
    this.prevCenter.x = Math.floor(this.overlapLookahead.p.x / G);
    this.prevCenter.z = Math.floor(this.overlapLookahead.p.z / G);
    while (this.overlapLookahead && this.overlapLookahead.i < limit) {
      this.center.x = Math.floor(this.overlapLookahead.p.x / G);
      this.center.z = Math.floor(this.overlapLookahead.p.z / G);
      const cdx = this.center.x - this.prevCenter.x;
      const cdz = this.center.z - this.prevCenter.z;
      if (cdx != 0 || cdz != 0) {
        for (let i = -2; i <= 2; i++) {
          if (cdx != 0) {
            const sx = this.center.x + cdx * 2;
            const sz = this.center.z + i;
            const tx = Math.floor((sx * G) / Z);
            const tz = Math.floor((sz * G) / Z);
            const bx = tx + TILE_KEY_OFFSET;
            const bz = tz + TILE_KEY_OFFSET;
            this.overlaps[bx] ||= {};
            this.overlaps[bx]![bz] ||= {};
            const cx = sx - (tx * Z) / G;
            const cz = sz - (tz * Z) / G;
            this.overlaps[bx]![bz]![cx] ||= {};
            this.overlaps[bx]![bz]![cx]![cz] = true;
          }
          if (cdz != 0) {
            const sx = this.center.x + i;
            const sz = this.center.z + cdz * 2;
            const tx = Math.floor((sx * G) / Z);
            const tz = Math.floor((sz * G) / Z);
            const bx = tx + TILE_KEY_OFFSET;
            const bz = tz + TILE_KEY_OFFSET;
            this.overlaps[bx] ||= {};
            this.overlaps[bx]![bz] ||= {};
            const cx = sx - (tx * Z) / G;
            const cz = sz - (tz * Z) / G;
            this.overlaps[bx]![bz]![cx] ||= {};
            this.overlaps[bx]![bz]![cx]![cz] = true;
          }
        }
      }
      this.prevCenter.x = this.center.x;
      this.prevCenter.z = this.center.z;
      this.overlapLookahead = this.overlapLookahead.next;
    }
  }

  /** The blocking init job: one lookahead step per call. */
  load(): boolean {
    this.update();
    return !this.lookaheadNode.next || this.lookaheadNode.i >= this.cfg.path.vehicleIndex + this.cfg.lookahead;
  }

  /**
   * Recovered `getXZ(x, z, node)`: the road height inside the road width,
   * otherwise the chunk height where a chunk covers the point, otherwise the
   * tile's bilinear height.
   */
  getXZ(x: number, z: number, node: RoadNode | null = null): number {
    if (node) {
      const m = fineLookup(x, z, node, this.lookup);
      if (m.d < this.cfg.roadWidth) return m.y;
      if (node.chunk) {
        let c: TerrainChunk | null = null;
        if (node.chunk.getCell(x, z)) c = node.chunk;
        // The first chunk's stand-in `prevChunk` never has a cell, so a hit is
        // always a real chunk.
        if (!c && node.chunk.prevChunk.getCell(x, z)) c = node.chunk.prevChunk as TerrainChunk;
        if (!c) {
          if (!node.chunk.nextChunk?.getCell(x, z)) return this.lookupHeightFromTile(x, z);
          c = node.chunk.nextChunk;
        }
        return c.lookupHeight(x, z);
      }
    }
    return this.lookupHeightFromTile(x, z);
  }

  /** Recovered `getGroundState(x, z, node, out)`. */
  getGroundState(x: number, z: number, node: RoadNode, out: GroundSample): void {
    if (!node.chunk) {
      this.lookupHeightAndNormalFromTile(x, z, out);
      return;
    }
    let c: TerrainChunk | null = null;
    if (node.chunk.getCell(x, z)) c = node.chunk;
    if (!c && node.chunk.prevChunk.getCell(x, z)) c = node.chunk.prevChunk as TerrainChunk;
    if (!c) {
      if (!node.chunk.nextChunk?.getCell(x, z)) {
        this.lookupHeightAndNormalFromTile(x, z, out);
        return;
      }
      c = node.chunk.nextChunk;
    }
    out.c = true;
    c.lookupHeightAndNormal(x, z, out);
  }

  lookupHeightFromTile(x: number, z: number): number {
    const tileX = Math.floor(x / this.tileSize) + TILE_KEY_OFFSET;
    const tileZ = Math.floor(z / this.tileSize) + TILE_KEY_OFFSET;
    const tile = this.tiles[tileX]?.[tileZ];
    return !tile || tile.status < TileStatus.Staged ? this.cfg.heightmap.getXZ(x, z) : tile.lookupHeight(x, z);
  }

  lookupHeightAndNormalFromTile(x: number, z: number, out: GroundSample): void {
    const tileX = Math.floor(x / this.tileSize) + TILE_KEY_OFFSET;
    const tileZ = Math.floor(z / this.tileSize) + TILE_KEY_OFFSET;
    const tile = this.tiles[tileX]?.[tileZ];
    if (!tile) {
      out.h = this.cfg.heightmap.getXZ(x, z);
      out.n.x = 0;
      out.n.y = 1;
      out.n.z = 0;
      return;
    }
    tile.lookupHeightAndNormal(x, z, out);
  }

  /** Recovered `stageCurrentChunk`: the current chunk becomes `prev`, a new one starts. */
  stageCurrentChunk(): void {
    if (this.chunks.prev) this.chunks.stage.push(this.chunks.prev);
    this.chunks.prev = this.chunks.current;
    const pooled = this.chunkPool.pop();
    if (pooled) {
      this.chunks.current = pooled;
    } else {
      this.chunks.current = this.createChunk(this.cfg);
      this.container.add(this.chunks.current.mesh);
    }
    this.chunks.current.init(this.lookaheadNode.i, this.chunks.prev, this.tiles, this.prioChunks-- > 0);
  }

  initSchedule(): void {}

  /** Recovered `update()`: one lookahead step plus the schedule state machines. */
  update(): void {
    const cfg = this.cfg;
    const I = cfg.path;
    const q = TILE_KEY_OFFSET;
    const Z = this.tileSize;
    const G = cfg.cellSize;

    if (this.lookaheadNode.next && this.lookaheadNode.i < I.vehicleIndex + cfg.lookahead) {
      this.lookaheadNode = this.lookaheadNode.next;
      this.center.x = Math.floor(this.lookaheadNode.p.x / Z);
      this.center.z = Math.floor(this.lookaheadNode.p.z / Z);
      this.cdx = this.center.x - this.prevCenter.x;
      this.cdz = this.center.z - this.prevCenter.z;
      this.centerChanged = this.cdx != 0 || this.cdz != 0;
      if (
        this.centerChanged &&
        this.lookaheadNode.i - this.lastStagedIndex < cfg.minStageSpacing &&
        this.stageSchedule.length
      ) {
        // The lookahead doubled back onto the previous tile centre: drop the
        // schedule entry it created and rebase on the one before it.
        const e = this.stageSchedule[this.stageSchedule.length - 1]!;
        if (e.cx == this.center.x && e.cz == this.center.z) {
          this.stageSchedule.pop();
          if (this.stageSchedule.length) {
            const n = this.stageSchedule[this.stageSchedule.length - 1]!;
            this.prevCenter.x = n.cx;
            this.prevCenter.z = n.cz;
            this.cdx = this.center.x - this.prevCenter.x;
            this.cdz = this.center.z - this.prevCenter.z;
            this.lastStagedIndex = n.spawnIndex;
          }
        }
      }
      if (this.centerChanged) {
        const e: TileScheduleEntry = {
          cx: this.center.x,
          cz: this.center.z,
          stageIndex: this.lookaheadNode.i - cfg.stageLead,
          spawnIndex: this.lookaheadNode.i - 1,
          spawn: [],
          upgrade: [],
          downgrade: [],
          retire: [],
        };
        this.lastStagedIndex = this.lookaheadNode.i;
        for (let n = -2; n <= 2; n++) {
          if (this.cdx != 0) {
            const sx = this.center.x + this.cdx * 2;
            const sz = this.center.z + n;
            const bx = sx + q;
            const bz = sz + q;
            this.tiles[bx] ||= {};
            let tile = this.tiles[bx]![bz];
            if (!tile) {
              tile = this.takeTile();
              this.tiles[bx]![bz] = tile;
              tile.init(sx, sz, this.lookaheadNode.i, this.overlaps[bx]?.[bz]);
            }
            tile.lastSeenIndex = this.lookaheadNode.i;
            e.spawn.push(tile);
            e.retire.push(this.tiles[this.prevCenter.x - this.cdx * 2 + q]?.[this.prevCenter.z + n + q]);
            if (n > -2 && n < 2) {
              e.upgrade.push(this.tiles[this.center.x + this.cdx + q]?.[this.center.z + n + q]);
              e.downgrade.push(this.tiles[this.prevCenter.x - this.cdx + q]?.[this.prevCenter.z + n + q]);
            }
          }
          if (this.cdz != 0) {
            const sx = this.center.x + n;
            const sz = this.center.z + this.cdz * 2;
            const bx = sx + q;
            const bz = sz + q;
            this.tiles[bx] ||= {};
            let tile = this.tiles[bx]![bz];
            if (!tile) {
              tile = this.takeTile();
              this.tiles[bx]![bz] = tile;
              tile.init(sx, sz, this.lookaheadNode.i, this.overlaps[bx]?.[bz]);
            }
            tile.lastSeenIndex = this.lookaheadNode.i;
            e.spawn.push(tile);
            e.retire.push(this.tiles[this.prevCenter.x + n + q]?.[this.prevCenter.z - this.cdz * 2 + q]);
            if (n > -2 && n < 2) {
              e.upgrade.push(this.tiles[this.center.x + n + q]?.[this.center.z + this.cdz + q]);
              e.downgrade.push(this.tiles[this.prevCenter.x + n + q]?.[this.prevCenter.z - this.cdz + q]);
            }
          }
        }
        this.stageSchedule.push(e);
      }

      this.prevCenter.x = this.center.x;
      this.prevCenter.z = this.center.z;
      this.chunks.center.x = Math.floor(this.lookaheadNode.p.x / G);
      this.chunks.center.z = Math.floor(this.lookaheadNode.p.z / G);
      this.cdx = this.chunks.center.x - this.chunks.prevCenter.x;
      this.cdz = this.chunks.center.z - this.chunks.prevCenter.z;
      if (this.cdx != 0 && this.cdz != 0 && cfg.chunkSize - this.chunks.current.cellCount < 5) {
        this.stageCurrentChunk();
      }
      if (this.chunks.current.hasCell(this.chunks.center.x, this.chunks.center.z)) {
        this.lookaheadNode.chunk = this.chunks.current;
      } else if (this.chunks.prev?.hasCell(this.chunks.center.x, this.chunks.center.z)) {
        this.lookaheadNode.chunk = this.chunks.prev;
      }
      if (this.cdx != 0 || this.cdz != 0) {
        for (let e = -2; e <= 2; e++) {
          if (this.cdx != 0) {
            let sx = this.chunks.center.x + this.cdx * 2;
            const sz = this.chunks.center.z + e;
            this.chunks.current.addCell(sx, sz, this.lookaheadNode.next ?? this.lookaheadNode);
            if (e > -2 && e < 2) {
              sx -= this.cdx;
              this.chunks.current.registerInnerCell(sx, sz);
              this.registerOverlapCell(sx, sz);
            }
            if (this.chunks.current.isFull) this.stageCurrentChunk();
          }
          if (this.cdz != 0) {
            const sx = this.chunks.center.x + e;
            let sz = this.chunks.center.z + this.cdz * 2;
            this.chunks.current.addCell(sx, sz, this.lookaheadNode.next ?? this.lookaheadNode);
            if (e > -2 && e < 2) {
              sz -= this.cdz;
              this.chunks.current.registerInnerCell(sx, sz);
              this.registerOverlapCell(sx, sz);
            }
            if (this.chunks.current.isFull) this.stageCurrentChunk();
          }
        }
      }
      if (this.tilesPendingOverlapUpdate.length) {
        for (let oi = this.tilesPendingOverlapUpdate.length - 1; oi >= 0; oi--) {
          const tile = this.tilesPendingOverlapUpdate[oi]!;
          if (
            tile.lastOverlapIndex < this.lookaheadNode.i - 2 ||
            (tile.nextVisibleOverlapIndex ?? 0) - I.vehicleIndex < cfg.lookahead / 2
          ) {
            if (tile.pendingOverlaps) tile.updateOverlap();
            tile.overlapUpdateScheduled = false;
            this.tilesPendingOverlapUpdate.splice(oi, 1);
          }
        }
      }
      this.chunks.prevCenter.x = this.chunks.center.x;
      this.chunks.prevCenter.z = this.chunks.center.z;
    }

    if (I.vehicleIndex > this.seenIndex) {
      if (this.stageSchedule.length && this.stageSchedule[0]!.stageIndex <= I.vehicleIndex) {
        const e = this.stageSchedule.shift()!;
        for (const n of e.spawn) n.initGeneration();
        for (const n of e.upgrade) n?.initUpgrade();
        this.spawnSchedule.push(e);
      }
      if (this.spawnSchedule.length && this.spawnSchedule[0]!.spawnIndex <= I.vehicleIndex) {
        const e = this.spawnSchedule.shift()!;
        for (const n of e.spawn) {
          n.display();
          this.container.add(n.container);
        }
        for (const n of e.upgrade) n?.upgrade();
        for (const n of e.downgrade) n?.downgrade();
        for (const n of e.retire) {
          if (!n || n.status == TileStatus.Dead || n.status == TileStatus.Repooling) continue;
          this.container.remove(n.container);
          if (
            n.lastSeenIndex > I.vehicleIndex ||
            (cfg.tileIndex.getLastSeenIndexForTile(n.tileX, n.tileZ) ?? -Infinity) > I.vehicleIndex
          ) {
            n.retire();
          } else {
            const column = this.tiles[n.tileX + q];
            if (column) {
              delete column[n.tileZ + q];
              if (Object.keys(column).length == 0) delete this.tiles[n.tileX + q];
            }
            n.repool();
            this.tilePool.push(n);
          }
        }
      }
      this.seenIndex++;
    }

    // Chunk pipeline: at most one transition per call.
    const stage = this.chunks.stage[0];
    if (stage && stage.stageIndex <= I.vehicleIndex && stage.parentTilesHaveStaged()) {
      const chunk = this.chunks.stage.shift()!;
      chunk.initGeneration();
      this.chunks.display.push(chunk);
    } else if (this.chunks.display.length && this.chunks.display[0]!.displayIndex <= I.vehicleIndex) {
      const chunk = this.chunks.display.shift()!;
      chunk.display();
      this.chunks.stageUpgrade.push(chunk);
    } else if (this.chunks.stageUpgrade.length && this.chunks.stageUpgrade[0]!.stageUpgradeIndex <= I.vehicleIndex) {
      const chunk = this.chunks.stageUpgrade.shift();
      if (chunk) {
        chunk.initUpgrade();
        this.chunks.upgrade.push(chunk);
      } else {
        reportTerrainIssue("LODTILETERRAIN: Upgrade-staged chunk is undefined at index " + I.vehicleIndex);
      }
    } else if (this.chunks.upgrade.length && this.chunks.upgrade[0]!.upgradeIndex <= I.vehicleIndex) {
      const chunk = this.chunks.upgrade.shift()!;
      chunk.upgrade();
      this.chunks.downgrade.push(chunk);
    } else if (this.chunks.downgrade.length && this.chunks.downgrade[0]!.downgradeIndex <= I.vehicleIndex) {
      const chunk = this.chunks.downgrade.shift()!;
      chunk.downgrade();
      this.chunks.retire.push(chunk);
    } else if (this.chunks.retire.length && this.chunks.retire[0]!.retireIndex <= I.vehicleIndex) {
      const chunk = this.chunks.retire.shift()!;
      chunk.retire();
      this.chunkPool.push(chunk);
    }
  }

  private takeTile(): TerrainTile {
    if (this.tilePool.length && this.tilePool[0]!.status == TileStatus.Dead) return this.tilePool.shift()!;
    return this.createTile(this.cfg);
  }

  /** Recovered `registerOverlapCell(cellX, cellZ)`. */
  registerOverlapCell(cellX: number, cellZ: number): void {
    const cfg = this.cfg;
    const q = TILE_KEY_OFFSET;
    const K = cfg.res1;
    const p1 = cfg.res1m1;
    const tx = Math.floor((cellX * cfg.cellSize) / this.tileSize);
    const tz = Math.floor((cellZ * cfg.cellSize) / this.tileSize);
    const bx = tx + q;
    const bz = tz + q;
    const tile = this.tiles[bx]?.[bz];
    if (!tile) {
      reportTerrainIssue("SCENE: Missing tile: ", bx, bz);
      return;
    }
    const index = this.lookaheadNode.i;
    tile.registerOverlap(cellX, cellZ, index);
    tile.lastOverlapIndex = index;
    if (!tile.nextVisibleOverlapIndex) tile.nextVisibleOverlapIndex = index;
    if (tile.pendingOverlaps && !tile.overlapUpdateScheduled) {
      this.tilesPendingOverlapUpdate.push(tile);
      tile.overlapUpdateScheduled = true;
    }
    const cx = cellX - tile.oxCell;
    const cz = cellZ - tile.ozCell;
    if (cx == 0 || cz == 0 || cx == p1 || cz == p1) {
      if (cx == 0) {
        this.handleEdgeOverlap(bx - 1, bz, cx, cz, 2, index);
        if (cz == 0) this.handleEdgeOverlap(bx - 1, bz - 1, cx, cz, 3, index);
        else if (cz == K) this.handleEdgeOverlap(bx - 1, bz + 1, cx, cz, 1, index);
      } else if (cx == p1) {
        this.handleEdgeOverlap(bx + 1, bz, cx, cz, 6, index);
        if (cz == 0) this.handleEdgeOverlap(bx + 1, bz - 1, cx, cz, 5, index);
        else if (cz == p1) this.handleEdgeOverlap(bx + 1, bz + 1, cx, cz, 7, index);
      }
      if (cz == 0) this.handleEdgeOverlap(bx, bz - 1, cx, cz, 4, index);
      else if (cz == p1) this.handleEdgeOverlap(bx, bz + 1, cx, cz, 0, index);
    }
    if (this.chunks.prevTile.x != tx || this.chunks.prevTile.z != tz) {
      const prevTile = this.tiles[this.chunks.prevTile.x + q]?.[this.chunks.prevTile.z + q];
      if (prevTile && !prevTile.overlapUpdateScheduled) {
        this.tilesPendingOverlapUpdate.push(prevTile);
        prevTile.overlapUpdateScheduled = true;
      }
    }
    this.chunks.prevTile.x = tx;
    this.chunks.prevTile.z = tz;
  }

  private handleEdgeOverlap(bx: number, bz: number, cx: number, cz: number, edge: number, index: number): void {
    const tile = this.tiles[bx]?.[bz];
    if (!tile) return;
    tile.registerEdgeOverlap(cx, cz, edge, index);
    tile.lastOverlapIndex = index;
    if (tile.pendingOverlaps && !tile.overlapUpdateScheduled) {
      this.tilesPendingOverlapUpdate.push(tile);
      tile.overlapUpdateScheduled = true;
    }
  }

  /**
   * The "very slow" listener the original registers per upgraded tile: LOD 1
   * while the camera is within `lodDistance * visibilityFactor` of the tile.
   */
  updateLod(cameraX: number, cameraZ: number, onRoad: boolean, visibilityFactor = 1): void {
    for (const tx in this.tiles) {
      const column = this.tiles[Number(tx)]!;
      for (const tz in column) {
        const tile = column[Number(tz)]!;
        if (tile.isUpgraded) tile.updateLod(cameraX, cameraZ, onRoad, visibilityFactor);
      }
    }
  }

  /** Number of tiles currently in the map (the HUD's tile count). */
  get tileCount(): number {
    let count = 0;
    for (const tx in this.tiles) count += Object.keys(this.tiles[Number(tx)]!).length;
    return count;
  }

  reset(): void {
    this.loadState = {};
  }

  destroy(): void {
    this.loadState = {};
    for (const chunk of this.chunkPool) chunk.destroy();
    this.chunkPool.length = 0;
    this.chunks.current.destroy();
    this.chunks.prev?.destroy();
    for (const list of [
      this.chunks.stage,
      this.chunks.display,
      this.chunks.stageUpgrade,
      this.chunks.upgrade,
      this.chunks.downgrade,
      this.chunks.retire,
    ]) {
      for (const chunk of list) chunk.destroy();
      list.length = 0;
    }
    for (const tx of Object.keys(this.tiles)) {
      const column = this.tiles[Number(tx)]!;
      for (const tz of Object.keys(column)) {
        column[Number(tz)]!.destroy();
        delete column[Number(tz)];
      }
      delete this.tiles[Number(tx)];
    }
    for (const tile of this.tilePool) tile.destroy();
    this.tilePool.length = 0;
    this.container.clear();
  }
}
