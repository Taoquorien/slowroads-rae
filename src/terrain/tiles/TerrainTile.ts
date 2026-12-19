import { Group, Mesh, Vector3 } from "three";
import type { Material } from "three";
import { TileStatus } from "./TerrainShared";
import type { TileStatusValue } from "./TerrainShared";
import type { TerrainConfig } from "./TerrainShared";
import { TileGeometry } from "./TileGeometry";

/**
 * Terrain tile — the recovered `C9`
 * (`SettingsManager.a31845d6.js:5321-5912`).
 *
 * A tile is a `(res1 + 1)^2` grid at `cellSize` (10 m) spacing. LOD 0
 * generates the even rows/columns only (`genHeights0`, `genNormals0`); the
 * upgrade fills in the rest (`genHeights1`, `genNormals1`). Both stages run as
 * load-queue jobs, a few rows per call, so the work spreads across frames.
 *
 * `overlap` marks the vertices covered by road-corridor chunks with the
 * midline index at which they were registered; the ground shader sinks those
 * vertices below the chunk so the chunk's finer surface shows through.
 */

const vecH = new Vector3();
const vecV = new Vector3();

/** Shared scratch of the tile lookups (`R`). */
const lookup = { rx: 0, rz: 0, dx: 0, dz: 0, xi: 0, zi: 0, tl: 0, tr: 0, bl: 0, br: 0, b1: 0, b2: 0, tx: 0, tz: 0 };

let nextTileId = 1;

export class TerrainTile {
  readonly id: number;
  readonly container = new Group();
  readonly mesh: Mesh<TileGeometry, Material>;
  readonly geo: TileGeometry;
  readonly res1: number;
  lastSeenIndex = 0;
  readonly worldCenter = new Vector3();
  status: TileStatusValue = TileStatus.Dead;
  heights: number[] = [];
  normArr: Float32Array;
  hasInit = false;
  hasHeights = false;
  hasNormals = false;
  hasLod1 = false;
  curLod = 0;
  ox = 0;
  oz = 0;
  oxCell = 0;
  ozCell = 0;
  genRow = 0;
  pendingOverlaps = false;
  overlapUpdateScheduled = false;
  lastOverlapIndex = 0;
  nextVisibleOverlapIndex: number | null = null;
  isUpgraded = false;
  overlapRow = 0;
  tileX = 0;
  tileZ = 0;
  spawnIndex = 0;
  overlaps!: Float32Array;
  urgent = false;
  doDisplay = false;
  doUpgrade = false;
  hasLod0 = false;
  hasHeights0 = false;
  hasNormals0 = false;
  hasCustom0 = false;
  hasInitUpgrade = false;
  hasHeights1 = false;
  hasNormals1 = false;
  hasCustom1 = false;
  /**
   * Called once, just before the tile's first LOD 0 normals row is generated.
   * The terrain uses it to pin the order in which tiles draw from the
   * order-dependent tree streams (see `TileTerrain.init`).
   */
  beforeNormals0: (() => void) | null = null;

  constructor(protected readonly cfg: TerrainConfig) {
    this.container.matrixAutoUpdate = false;
    this.container.renderOrder = 2;
    this.id = nextTileId++;
    if (nextTileId > 1e3) nextTileId = 1;
    this.mesh = new Mesh(new TileGeometry(cfg.tileRes, cfg.tileSize), cfg.material);
    this.mesh.matrixAutoUpdate = false;
    this.geo = this.mesh.geometry;
    this.mesh.renderOrder = 2;
    this.container.add(this.mesh);
    this.res1 = cfg.res1;
    this.normArr = this.geo.attributes.normal!.array as Float32Array;
  }

  customInit(): void {}

  /** Recovered `init(tileX, tileZ, lastSeenIndex, overlaps)`. */
  init(tileX: number, tileZ: number, lastSeenIndex: number, _overlaps: unknown = {}): void {
    if (this.status !== TileStatus.Dead) {
      console.error(
        "Trying to initialise non-dead tile " + tileX + ", " + tileZ + ", " + this.tileX + ", " + this.tileZ,
      );
      return;
    }
    this.overlaps = this.geo.attributes.overlap!.array as Float32Array;
    this.pendingOverlaps = false;
    this.lastOverlapIndex = lastSeenIndex;
    this.overlapUpdateScheduled = false;
    this.tileX = tileX;
    this.tileZ = tileZ;
    this.ox = tileX * this.cfg.tileSize;
    this.oz = tileZ * this.cfg.tileSize;
    this.oxCell = this.ox / this.cfg.cellSize;
    this.ozCell = this.oz / this.cfg.cellSize;
    this.spawnIndex = lastSeenIndex;
    this.lastSeenIndex = lastSeenIndex;
    this.worldCenter.set(this.ox + this.cfg.tileSize / 2, 0, this.oz + this.cfg.tileSize / 2);
    this.container.position.set(this.ox, 0, this.oz);
    this.customInit();
  }

  /** Recovered `initGeneration(doDisplay, doUpgrade, blocking, urgent)`. */
  initGeneration(doDisplay = false, doUpgrade = false, blocking = false, urgent = false): void {
    if (this.status > TileStatus.Dead) return;
    this.status = TileStatus.Staging;
    this.doDisplay = doDisplay;
    this.doUpgrade = doUpgrade;
    this.hasLod0 = false;
    this.hasHeights0 = false;
    this.hasNormals0 = false;
    this.hasCustom0 = false;
    this.hasInitUpgrade = false;
    this.hasLod1 = false;
    this.hasHeights1 = false;
    this.hasNormals1 = false;
    this.hasCustom1 = false;
    this.beforeNormals0 = null;
    this.genRow = 0;
    this.heights.length = 0;
    this.curLod = 0;
    this.urgent = urgent;
    this.cfg.loadQueue.addJob(
      this.load.bind(this),
      this.spawnIndex,
      "LodTile." + this.id + ".load",
      "Environment",
      blocking,
      urgent,
    );
  }

  /** Recovered `initUpgrade`: queues `loadUpgrade` once LOD 0 exists. */
  initUpgrade(): void {
    if (this.hasLod1) return;
    if (!this.hasLod0) {
      this.doUpgrade = true;
      return;
    }
    this.hasInitUpgrade = true;
    this.hasHeights1 = false;
    this.hasNormals1 = false;
    this.hasCustom1 = false;
    this.genRow = 0;
    this.cfg.loadQueue.addJob(
      this.loadUpgrade.bind(this),
      this.cfg.path.vehicleIndex + this.cfg.stageLead,
      "LodTile." + this.id + ".loadUpgrade",
      "Environment",
      this.urgent,
    );
  }

  /** Recovered `load`: heights -> normals -> custom, one step per call. */
  load(): boolean {
    if (!this.hasLod0) {
      if (this.hasHeights0) {
        if (this.hasNormals0) {
          if (!this.hasCustom0) {
            this.hasCustom0 = this.genCustom0();
            return false;
          }
        } else {
          if (this.genRow === 0) this.beforeNormals0?.();
          this.hasNormals0 = this.genNormals0();
          if (this.hasNormals0) this.genRow = 0;
          return false;
        }
      } else {
        this.hasHeights0 = this.genHeights0();
        if (this.hasHeights0) this.genRow = 0;
        return false;
      }
      this.geo.attributes.normal!.needsUpdate = true;
      this.geo.attributes.position!.needsUpdate = true;
      this.geo.attributes.curvature!.needsUpdate = true;
      this.geo.attributes.overlap!.needsUpdate = true;
      this.geo.computeBoundingSphere();
      this.customAttributeUpdate();
      this.hasLod0 = true;
      this.finalise();
    }
    return true;
  }

  /**
   * Runs `load` on a freshly initialised tile until its first LOD 0 normals row
   * is written: every height row, then one normals row. The terrain uses it to
   * pin the order in which tiles draw from the shared, order-dependent tree
   * streams (see `TileTerrain.init`).
   */
  loadToFirstNormalsRow(): void {
    if (this.hasNormals0 || this.hasLod0) return;
    while (!this.hasHeights0) this.load();
    this.load();
  }

  genCustom0(): boolean {
    return true;
  }

  genCustom1(): boolean {
    return true;
  }

  customAttributeUpdate(): void {}

  /** Recovered `loadUpgrade`: LOD 1 heights -> LOD 1 normals -> custom. */
  loadUpgrade(): boolean {
    if (!this.hasLod0) {
      console.warn("Attempting to upgrade uninitialised tile ", this.tileX, this.tileZ);
      return true;
    }
    if (!this.hasLod1) {
      if (this.hasHeights1) {
        if (this.hasNormals1) {
          if (!this.hasCustom1) {
            this.hasCustom1 = this.genCustom1();
            return false;
          }
        } else {
          this.hasNormals1 = this.genNormals1();
          if (this.hasNormals1) this.genRow = 0;
          return false;
        }
      } else {
        this.hasHeights1 = this.genHeights1();
        if (this.hasHeights1) this.genRow = 0;
        return false;
      }
    }
    this.hasLod1 = true;
    this.geo.attributes.position!.needsUpdate = true;
    this.geo.attributes.normal!.needsUpdate = true;
    this.geo.attributes.curvature!.needsUpdate = true;
    this.geo.attributes.overlap!.needsUpdate = true;
    this.customAttributeUpdate();
    if (this.doUpgrade) this.upgrade();
    return true;
  }

  /** Marks the four vertices of cell `(cellX, cellZ)` as covered by a chunk. */
  registerOverlap(cellX: number, cellZ: number, index: number): void {
    const r0 = this.cfg.rowSize;
    if (!this.geo) console.warn("No geo?", this.status);
    if (this.status >= TileStatus.Staging) this.pendingOverlaps = true;
    const x = cellX - this.oxCell;
    const z = cellZ - this.ozCell;
    if (index < 1) index = 1;
    this.overlaps[x * r0 + z] = index;
    this.overlaps[x * r0 + (z + 1)] = index;
    this.overlaps[(x + 1) * r0 + z] = index;
    this.overlaps[(x + 1) * r0 + (z + 1)] = index;
  }

  /**
   * Recovered `registerEdgeOverlap(i, t, edge, index)`: registers the shared
   * edge/corner vertices on a neighbouring tile. `i` is the row (for the
   * horizontal edges) and `t` the column (for the vertical edges).
   */
  registerEdgeOverlap(i: number, t: number, edge: number, index: number): void {
    const r0 = this.cfg.rowSize;
    const p1 = this.cfg.res1m1;
    if (this.status >= TileStatus.Staging) this.pendingOverlaps = true;
    if (index < 1) index = 1;
    switch (edge) {
      case 0:
        this.overlaps[i * r0] = index;
        this.overlaps[(i + 1) * r0] = index;
        break;
      case 1:
        this.overlaps[(p1 + 1) * r0] = index;
        break;
      case 2:
        this.overlaps[(p1 + 1) * r0 + t] = index;
        this.overlaps[(p1 + 1) * r0 + (t + 1)] = index;
        break;
      case 3:
        this.overlaps[(p1 + 1) * r0 + (p1 + 1)] = index;
        break;
      case 4:
        this.overlaps[i * r0 + (p1 + 1)] = index;
        this.overlaps[(i + 1) * r0 + (p1 + 1)] = index;
        break;
      case 5:
        this.overlaps[p1 + 1] = index;
        break;
      case 6:
        this.overlaps[t] = index;
        this.overlaps[t + 1] = index;
        break;
      default:
        this.overlaps[0] = index;
        break;
    }
  }

  updateOverlap(): void {
    if (!this.pendingOverlaps) return;
    this.geo.attributes.overlap!.needsUpdate = true;
    this.pendingOverlaps = false;
    this.nextVisibleOverlapIndex = null;
  }

  customFinalise(): void {}

  finalise(): void {
    this.status = TileStatus.Staged;
    this.updateOverlap();
    this.customFinalise();
    if (this.doDisplay) this.display();
    if (this.doUpgrade) this.initUpgrade();
  }

  customDisplay(): void {}

  display(): void {
    if (this.status < TileStatus.Staged) {
      this.doDisplay = true;
      return;
    }
    this.customDisplay();
    this.status = TileStatus.Live;
    this.container.visible = true;
    this.container.updateMatrix();
  }

  customUpgrade(): void {}

  upgrade(): void {
    if (this.isUpgraded) return;
    if (!this.hasLod1) {
      this.doUpgrade = true;
      return;
    }
    this.isUpgraded = true;
  }

  setLod(lod: number): void {
    if (this.curLod == lod) return;
    if (lod == 0) {
      this.mesh.receiveShadow = false;
      this.geo.setDrawRange(0, TileGeometry.index0!.length);
      this.customDowngrade();
    } else {
      this.geo.setDrawRange(TileGeometry.index0!.length, TileGeometry.index1!.length);
      this.updateOverlap();
      this.customUpgrade();
    }
    this.curLod = lod;
  }

  /**
   * Recovered `updateLod` (a "very slow" app-loop listener): LOD 1 while the
   * camera is within `lodDistance * visibilityFactor` of the tile centre.
   */
  updateLod(cameraX: number, cameraZ: number, onRoad: boolean, visibilityFactor = 1): void {
    const dx = cameraX - this.worldCenter.x;
    const dz = cameraZ - this.worldCenter.z;
    if (dx * dx + dz * dz < this.cfg.lodDistanceSq * visibilityFactor * visibilityFactor) {
      this.mesh.receiveShadow = !onRoad;
      this.setLod(1);
    } else {
      this.mesh.receiveShadow = false;
      this.setLod(0);
    }
  }

  customDowngrade(): void {}

  downgrade(): void {
    this.doUpgrade = false;
    if (!this.isUpgraded) return;
    this.isUpgraded = false;
    this.setLod(0);
  }

  customOverlapUpdate(): void {}
  customGenHeights0(_row: number, _z: number, _wx: number, _wz: number, _index: number, _h: number): void {}

  /**
   * Recovered `genHeights0`: one row per call. Even rows fill every vertex,
   * odd interior rows every other vertex; the two edge vertices of the next
   * row are filled as well.
   */
  genHeights0(): boolean {
    const { rowSize: r0, res1: K, cellSize: G, heightmap: m0 } = this.cfg;
    const arr = this.geo.attributes.position!.array as Float32Array;
    let i = this.genRow * r0;
    const wx = this.ox + this.genRow * G;
    const genEveryOther = this.genRow > 0 && this.genRow < K;
    let z = 0;
    for (; z <= K; z++) {
      const wz = this.oz + z * G;
      const h = m0.getXZ(wx, wz);
      this.heights[i + z] = h;
      arr[(i + z) * 3 + 1] = h;
      this.customGenHeights0(this.genRow, z, wx, wz, i + z, h);
      if (genEveryOther) z++;
    }
    this.genRow++;
    if (this.genRow <= K) {
      for (i = this.genRow * r0, z = 0; z <= K; z += K) {
        const wz = this.oz + z * G;
        const rowWx = this.ox + this.genRow * G;
        const h = m0.getXZ(rowWx, wz);
        this.heights[i + z] = h;
        arr[(i + z) * 3 + 1] = h;
        this.customGenHeights0(this.genRow, z, rowWx, wz, i + z, h);
      }
    }
    this.genRow++;
    return this.genRow > K;
  }

  customGenHeights1(_row: number, _z: number, _wx: number, _wz: number, _index: number, _h: number): void {}

  /**
   * Recovered `genHeights1`: rows 1..K-1, every vertex.
   *
   * The original decides "even row" with `this.genRow & !1`, which is always
   * 0, so the odd-vertex skip never triggers and each row is refilled in full.
   * That is load-bearing: `genHeights0` writes only the two edge vertices of
   * odd rows, so this pass is the only one that fills their interior.
   */
  genHeights1(): boolean {
    const { rowSize: r0, res1: K, cellSize: G, heightmap: m0 } = this.cfg;
    if (this.genRow == 0) this.genRow++;
    if (this.genRow == K) {
      this.genRow++;
      return true;
    }
    const arr = this.geo.attributes.position!.array as Float32Array;
    const i = this.genRow * r0;
    const wx = this.ox + this.genRow * G;
    for (let z = 0; z <= K; z++) {
      const wz = this.oz + z * G;
      const h = m0.getXZ(wx, wz);
      this.heights[i + z] = h;
      arr[(i + z) * 3 + 1] = h;
      this.customGenHeights1(this.genRow, z, wx, wz, i + z, h);
    }
    this.genRow++;
    return this.genRow > K;
  }

  customGenNormals0(
    _row: number,
    _z: number,
    _wx: number,
    _wz: number,
    _index: number,
    _nx: number,
    _ny: number,
    _nz: number,
  ): void {}

  /**
   * Recovered `genNormals0`: central differences at LOD 0 spacing. Odd rows
   * only carry their two edge vertices, and the odd vertices of the first and
   * last row are sampled at half spacing so the border matches its neighbours.
   */
  genNormals0(): boolean {
    const { rowSize: r0, res1: K, res1m1: p1, cellSize: G, lod0Spacing: d, heightmap: m0 } = this.cfg;
    const normalAttribute = this.geo.attributes.normal!;
    const curvatureAttribute = this.geo.attributes.curvature!;
    const i = this.genRow;
    const dd2 = d / 2;
    const d2 = d * 2;
    const rowIndex = this.genRow * r0;
    const isEven = this.genRow % 2 == 0;
    let jEven = false;
    for (let j = 0; j <= K; j++) {
      jEven = !jEven;
      const isFine = (!isEven && (j == 0 || j == K)) || (!jEven && (this.genRow == 0 || this.genRow == K));
      let tX = i * G + this.ox;
      let tZ = j * G + this.oz;
      (curvatureAttribute.array as Float32Array)[rowIndex + j] = m0.getCurvature(tX, tZ);
      let left: number;
      let right: number;
      let up: number;
      let down: number;
      if (isFine) {
        left = m0.getXZ(tX, tZ - dd2);
        right = m0.getXZ(tX, tZ + dd2);
        up = m0.getXZ(tX - dd2, tZ);
        down = m0.getXZ(tX + dd2, tZ);
        vecV.set(d, down - up, 0);
        vecH.set(0, right - left, d);
      } else {
        if (j == 0) {
          tX = i * G + this.ox;
          tZ = this.oz - d;
          left = m0.getXZ(tX, tZ);
        } else {
          left = this.heights[rowIndex + (j - 2)]!;
        }
        if (j == K) {
          tX = i * G + this.ox;
          tZ = this.oz + (j + 2) * G;
          right = m0.getXZ(tX, tZ);
        } else {
          right = this.heights[rowIndex + (j + 2)]!;
        }
        if (i == 0) {
          tZ = j * G + this.oz;
          tX = this.ox - d;
          up = m0.getXZ(tX, tZ);
        } else {
          up = this.heights[(i - 2) * r0 + j]!;
        }
        if (i == K) {
          tX = (i + 2) * G + this.ox;
          tZ = j * G + this.oz;
          down = m0.getXZ(tX, tZ);
        } else {
          down = this.heights[(i + 2) * r0 + j]!;
        }
        vecV.set(d2, down - up, 0);
        vecH.set(0, right - left, d2);
      }
      vecV.cross(vecH).normalize().negate();
      normalAttribute.setXYZ(rowIndex + j, vecV.x, vecV.y, vecV.z);
      const wx = this.ox + this.genRow * G;
      const wz = this.oz + j * G;
      this.customGenNormals0(this.genRow, j, wx, wz, rowIndex + j, vecV.x, vecV.y, vecV.z);
      if (isEven) {
        if (this.genRow > 0 && this.genRow < K) j++;
      } else {
        j += p1;
      }
    }
    this.genRow++;
    return this.genRow > K;
  }

  customGenNormals1(
    _row: number,
    _z: number,
    _wx: number,
    _wz: number,
    _index: number,
    _nx: number,
    _ny: number,
    _nz: number,
  ): void {}

  /** Recovered `genNormals1`: full-spacing normals for every vertex LOD 0 left out. */
  genNormals1(): boolean {
    const { rowSize: r0, res1: K, cellSize: G, heightmap: m0 } = this.cfg;
    const normalAttribute = this.geo.attributes.normal!;
    const curvatureAttribute = this.geo.attributes.curvature!;
    const i = this.genRow;
    const d = G;
    const d2 = d * 2;
    const rowIndex = this.genRow * r0;
    const isEven = this.genRow % 2 == 0;
    let jEven = false;
    for (let j = 0; j <= K; j++) {
      jEven = !jEven;
      const isFine = (!isEven && (j == 0 || j == K)) || (!jEven && (this.genRow == 0 || this.genRow == K));
      if (isFine) continue;
      const tX = i * G + this.ox;
      const tZ = j * G + this.oz;
      (curvatureAttribute.array as Float32Array)[rowIndex + j] = m0.getCurvature(tX, tZ);
      let left: number;
      let right: number;
      let up: number;
      let down: number;
      if (j == 0) left = m0.getXZ(tX, this.oz - d);
      else left = this.heights[rowIndex + j - 1]!;
      if (j == K) right = m0.getXZ(tX, this.oz + r0 * G);
      else right = this.heights[rowIndex + j + 1]!;
      if (i == 0) up = m0.getXZ(this.ox - d, tZ);
      else up = this.heights[rowIndex - r0 + j]!;
      if (i == K) down = m0.getXZ(r0 * G + this.ox, tZ);
      else down = this.heights[rowIndex + r0 + j]!;
      vecV.set(d2, down - up, 0);
      vecH.set(0, right - left, d2);
      vecV.cross(vecH).normalize().negate();
      normalAttribute.setXYZ(rowIndex + j, vecV.x, vecV.y, vecV.z);
      const wx = this.ox + this.genRow * G;
      const wz = this.oz + j * G;
      this.customGenNormals1(this.genRow, j, wx, wz, rowIndex + j, vecV.x, vecV.y, vecV.z);
    }
    this.genRow++;
    return this.genRow > K;
  }

  /**
   * Recovered `lookupHeight`: bilinear height over the tile grid — the LOD 1
   * grid once the tile is upgraded, otherwise the LOD 0 (even-vertex) grid.
   */
  lookupHeight(x: number, z: number): number {
    if (!this.hasHeights0) return this.cfg.heightmap.getXZ(x, z);
    const { tileSize: Z, res1: K, rowSize: r0 } = this.cfg;
    lookup.rx = (x - this.ox) / Z;
    lookup.rz = (z - this.oz) / Z;
    lookup.dx = lookup.rx * K;
    lookup.dz = lookup.rz * K;
    lookup.xi = Math.floor(lookup.dx);
    if (lookup.xi == K) {
      lookup.xi -= 1;
      lookup.dx = 1;
    } else {
      lookup.dx -= lookup.xi;
    }
    lookup.zi = Math.floor(lookup.dz);
    if (lookup.zi == K) {
      lookup.zi -= 1;
      lookup.dz = 1;
    } else {
      lookup.dz -= lookup.zi;
    }
    if (this.hasHeights1) {
      lookup.tl = lookup.xi * r0 + lookup.zi;
      lookup.tr = lookup.tl + 1;
      lookup.bl = lookup.tl + r0;
      lookup.br = lookup.bl + 1;
    } else {
      lookup.dx /= 2;
      lookup.dz /= 2;
      if (lookup.xi % 2 == 1) {
        lookup.xi -= 1;
        lookup.dx += 0.5;
      }
      if (lookup.zi % 2 == 1) {
        lookup.zi -= 1;
        lookup.dz += 0.5;
      }
      lookup.tl = lookup.xi * r0 + lookup.zi;
      lookup.tr = lookup.tl + 2;
      lookup.bl = lookup.tl + r0 * 2;
      lookup.br = lookup.bl + 2;
    }
    lookup.b1 = this.heights[lookup.tl]! * (1 - lookup.dz) + this.heights[lookup.tr]! * lookup.dz;
    lookup.b2 = this.heights[lookup.bl]! * (1 - lookup.dz) + this.heights[lookup.br]! * lookup.dz;
    return lookup.b1 * (1 - lookup.dx) + lookup.b2 * lookup.dx;
  }

  /** Height and the normal of the nearest vertex. */
  lookupHeightAndNormal(x: number, z: number, out: { h: number; n: { x: number; y: number; z: number } }): void {
    if (!this.hasHeights0) {
      // The original falls through to the (empty) height grid here and yields
      // NaN; the heightmap is the only meaningful answer in this state.
      out.h = this.cfg.heightmap.getXZ(x, z);
      out.n.x = 0;
      out.n.y = 1;
      out.n.z = 0;
      return;
    }
    const { tileSize: Z, res1: K, rowSize: r0 } = this.cfg;
    // Tile origins are whole multiples of the tile size, so the world-space
    // fraction is the tile-local fraction.
    lookup.rx = x / Z;
    lookup.tx = Math.floor(lookup.rx);
    lookup.rx -= lookup.tx;
    lookup.rz = z / Z;
    lookup.tz = Math.floor(lookup.rz);
    lookup.rz -= lookup.tz;
    lookup.dx = lookup.rx * K;
    lookup.dz = lookup.rz * K;
    lookup.xi = Math.floor(lookup.dx);
    lookup.dx -= lookup.xi;
    lookup.zi = Math.floor(lookup.dz);
    lookup.dz -= lookup.zi;
    if (this.hasHeights1) {
      lookup.tl = lookup.xi * r0 + lookup.zi;
      lookup.tr = lookup.tl + 1;
      lookup.bl = lookup.tl + r0;
      lookup.br = lookup.bl + 1;
    } else {
      lookup.dx /= 2;
      lookup.dz /= 2;
      if (lookup.xi % 2 == 1) {
        lookup.xi -= 1;
        lookup.dx += 0.5;
      }
      if (lookup.zi % 2 == 1) {
        lookup.zi -= 1;
        lookup.dz += 0.5;
      }
      lookup.tl = lookup.xi * r0 + lookup.zi;
      lookup.tr = lookup.tl + 2;
      lookup.bl = lookup.tl + r0 * 2;
      lookup.br = lookup.bl + 2;
    }
    lookup.b1 = this.heights[lookup.tl]! * (1 - lookup.dz) + this.heights[lookup.tr]! * lookup.dz;
    lookup.b2 = this.heights[lookup.bl]! * (1 - lookup.dz) + this.heights[lookup.br]! * lookup.dz;
    out.h = lookup.b1 * (1 - lookup.dx) + lookup.b2 * lookup.dx;
    out.n.x = this.normArr[lookup.tl * 3]!;
    out.n.y = this.normArr[lookup.tl * 3 + 1]!;
    out.n.z = this.normArr[lookup.tl * 3 + 2]!;
  }

  customRetire(): void {}

  retire(): void {
    if (this.status == TileStatus.Dead) return;
    this.overlapRow = 0;
    this.status = TileStatus.Retired;
    this.container.visible = false;
    this.hasInit = false;
    this.pendingOverlaps = false;
    this.downgrade();
    this.customRetire();
  }

  customBufferReset(_index: number): void {}

  /** Recovered `resetOverlaps`: clears one row of the overlap buffer per call. */
  resetOverlaps(): boolean {
    const { rowSize: r0, res1: K } = this.cfg;
    const overlaps = this.geo.attributes.overlap!.array as Float32Array;
    for (let t = 0; t <= K; t++) {
      overlaps[this.overlapRow * r0 + t] = 0;
      this.customBufferReset(this.overlapRow * r0 + t);
      if (this.status != TileStatus.Repooling && this.overlapRow++ <= K) {
        t = -1;
        continue;
      }
    }
    this.overlapRow++;
    if (this.overlapRow > K) {
      this.status = TileStatus.Dead;
      return true;
    }
    return false;
  }

  customRepool(): void {}

  /** Recovered `repool`: retires the tile and queues the overlap reset. */
  repool(): void {
    if (this.status == TileStatus.Dead) return;
    this.retire();
    this.container.visible = false;
    this.cfg.loadQueue.addJob(this.resetOverlaps.bind(this));
    this.status = TileStatus.Repooling;
    this.customRepool();
  }

  customDestroy(): void {}

  destroy(): void {
    this.heights.length = 0;
    this.container.removeFromParent();
    this.downgrade();
    this.container.clear();
    this.customDestroy();
  }
}
