import { BufferAttribute, DynamicDrawUsage, Mesh, PlaneGeometry } from "three";
import type { Material } from "three";
import { TREE_MIN_ELEVATION, TREE_MIN_FLATNESS, TREE_MODEL_OFFSET } from "../TreeDistribution";
import type { DriftmasTreeDistribution } from "../DriftmasTreeDistribution";
import type { CellTreeMap, ExtraTree } from "./TerrainCell";
import type { ImposterManager } from "./DevManagers";
import type { TerrainConfig } from "./TerrainShared";
import { TerrainTile } from "./TerrainTile";
import { TileGeometry } from "./TileGeometry";

/**
 * Driftmas terrain tile — the recovered `vo`
 * (`SettingsManager.a31845d6.js:19546-19770`).
 *
 * A Dev tile without the field system: `treeMask` and `treeMap` are the same,
 * the sea plane is the same, but there is no `fieldCol` attribute and no field
 * manager. The tree clumps are also simpler — every conifer clump scales by
 * `type * 0.5 + 1 + (trees - 1) / 12`, carries no fake-shadow density, and
 * every imposter goes into the LOD 0 bucket.
 *
 * `showCellTree` is left out: the original calls `imposterManager.showImposter`,
 * a method no imposter manager has, and nothing calls `showCellTree`.
 */

export interface DriftmasTileContext {
  /** Recovered `y1` (`ge`) — the tree density map. */
  treeDistribution: DriftmasTreeDistribution;
  /**
   * Recovered `e9` — the shared sea material. The Driftmas scene's own sea
   * material (`DriftmasMaterials.sea`), which the scene updates itself; the
   * tile only draws with it.
   */
  seaMaterial: Material;
  /** Recovered `new zo(m9, "tree")`. */
  createImposterManager(): ImposterManager;
}

export class DriftmasTile extends TerrainTile {
  seaMesh!: Mesh<PlaneGeometry, Material>;
  seaDepth!: Float32Array;
  seaGenX = 0;
  seaGenZ = 0;
  hasSea = false;
  /** Recovered `hasTreeMaps`: reset by `customInit` and never read. */
  hasTreeMaps = false;
  /** `[cellX][cellZ]` within the tile, 0..`res1 - 1`. */
  treeMap: Record<number, Record<number, CellTreeMap>> = {};
  readonly treeArr: Float32Array;
  readonly imposterManager: ImposterManager;
  /** Recovered `D4` — sea grid segments per tile edge. */
  private readonly seaRes: number;
  /** Recovered `De` — sea grid vertices per row (`D4 + 1`). */
  private readonly seaResPlusOne: number;

  constructor(cfg: TerrainConfig, private readonly driftmas: DriftmasTileContext) {
    super(cfg);
    this.seaRes = cfg.seaRes;
    this.seaResPlusOne = cfg.seaResPlusOne;
    this.makeSea();
    const treeMask = new BufferAttribute(new Float32Array(TileGeometry.verts!.length / 3), 1);
    treeMask.setUsage(DynamicDrawUsage);
    this.geo.setAttribute("treeMask", treeMask);
    this.treeArr = treeMask.array as Float32Array;
    this.imposterManager = driftmas.createImposterManager();
    this.container.add(this.imposterManager.container);
  }

  /** Recovered `makeSea()`: a `D4 x D4` plane centred on the tile at sea level. */
  private makeSea(): void {
    const Z = this.cfg.tileSize;
    const geometry = new PlaneGeometry(Z, Z, this.seaRes, this.seaRes);
    const depth = new BufferAttribute(new Float32Array(this.seaResPlusOne * this.seaResPlusOne), 1);
    depth.setUsage(DynamicDrawUsage);
    geometry.setAttribute("depth", depth);
    this.seaDepth = depth.array as Float32Array;
    this.seaMesh = new Mesh(geometry, this.driftmas.seaMaterial);
    this.seaMesh.position.x = Z / 2;
    this.seaMesh.position.z = Z / 2;
    this.seaMesh.rotation.x = -Math.PI / 2;
    this.seaMesh.updateMatrix();
    this.seaMesh.matrixAutoUpdate = false;
  }

  override customInit(): void {
    this.hasSea = false;
    this.container.remove(this.seaMesh);
    this.seaGenX = 0;
    this.seaGenZ = 0;
    this.imposterManager.init();
    this.hasTreeMaps = false;
    this.treeMap = {};
  }

  override customGenHeights0(_row: number, _z: number, _wx: number, _wz: number, _index: number, h: number): void {
    if (h < 0) this.hasSea = true;
  }

  /**
   * Recovered `customGenNormals0`: writes `treeMask`, and on every even vertex
   * that is not on the tile's last row or column creates the tree clumps of
   * two 10 m cells — the vertex's own cell and the one diagonally beyond it —
   * so that together the even vertices cover every cell exactly once.
   */
  override customGenNormals0(
    row: number,
    col: number,
    wx: number,
    wz: number,
    index: number,
    _nx: number,
    ny: number,
    _nz: number,
  ): void {
    if (ny < TREE_MIN_FLATNESS) {
      this.treeArr[index] = 0;
      return;
    }
    const trees = this.driftmas.treeDistribution;
    this.treeArr[index] = trees.getShadowDensityAt(wx, wz);
    const K = this.cfg.res1;
    if (row == K || col == K || row % 2 == 1 || col % 2 == 1) return;
    for (let xi = 0, xx = 0; xx < 11; xx += 10) {
      for (let zi = 0, zz = 0; zz < 11; zz += 10) {
        const arrangement = trees.getTreesAt(wx + xx, wz + zz);
        if (arrangement.c > 0) {
          const tm: CellTreeMap = {
            a: arrangement.i,
            c: arrangement.c,
            y: arrangement.y,
            s: arrangement.y * 0.5 + 1 + (arrangement.c - 1) / 12,
            v: arrangement.v,
            i: [],
            x: [],
          };
          for (let ti = 0; ti < arrangement.c; ti++) {
            const t = arrangement.a.t[ti]!;
            const p = arrangement.a.p[ti]!;
            const v = arrangement.v[ti]!;
            const th = this.cfg.heightmap.getXZ(wx + t[0] + xx, wz + t[1] + zz) - 2;
            if (th > TREE_MIN_ELEVATION) {
              tm.i.push(this.imposterManager.count);
              this.imposterManager.addImposter(
                wx - this.ox + t[0] + xx,
                th,
                wz - this.oz + t[1] + zz,
                p[1] * tm.s,
                v,
                p[0],
                arrangement.y,
              );
            } else {
              tm.i.push(null);
            }
          }
          const cx = row + xi;
          const cz = col + zi;
          const column = (this.treeMap[cx] ||= {});
          const existing = column[cz];
          column[cz] = existing ? { ...tm, ...existing } : tm;
        }
        zi++;
      }
      xi++;
    }
  }

  /** Recovered `addExtraTree(x, y, z, r, s, t, v)`: returns the imposter index. */
  addExtraTree(x: number, y: number, z: number, r: number, s: number, t: number, v: number): number {
    const Z = this.cfg.tileSize;
    const K = this.cfg.res1;
    const tx = Math.floor(x / Z);
    const tz = Math.floor(z / Z);
    if (tx != this.tileX || tz != this.tileZ) return -1;
    const cx = Math.floor((x / Z - tx) * K);
    const cz = Math.floor((z / Z - tz) * K);
    const column = (this.treeMap[cx] ||= {});
    const cell = (column[cz] ||= { x: [] } as unknown as CellTreeMap);
    const tree: ExtraTree = { x, y, z, r, s, t, v, i: this.imposterManager.count };
    this.imposterManager.addImposter(x - this.ox, y, z - this.oz, s, v, r, t);
    cell.x.push(tree);
    return tree.i;
  }

  /** Recovered `addCellTree(x, y, z, scale, variant, rotation)`: always a conifer. */
  addCellTree(x: number, y: number, z: number, scale: number, variant: number, rotation: number): void {
    this.imposterManager.addImposter(x - this.ox, y + TREE_MODEL_OFFSET, z - this.oz, scale, variant, rotation, 1);
  }

  /** Recovered `hideCellTree(index)`: parks the imposter far below the world. */
  hideCellTree(index: number): void {
    this.imposterManager.hideImposter(index);
  }

  /** Recovered `prepCellTree(index, y, show = true, finalise = false)`. */
  prepCellTree(index: number, y: number, show = true, finalise = false): void {
    this.imposterManager.prepCellTree(index, y, show, finalise);
  }

  /** Recovered `removeExtraTree(x, z, index)`. */
  removeExtraTree(x: number, z: number, index: number): void {
    const Z = this.cfg.tileSize;
    const K = this.cfg.res1;
    const tx = Math.floor(x / Z);
    const tz = Math.floor(z / Z);
    const cx = Math.floor((x / Z - tx) * K);
    const cz = Math.floor((z / Z - tz) * K);
    const cell = this.treeMap[cx]?.[cz];
    if (cell?.x) {
      let i = 0;
      for (const tree of cell.x) {
        if (tree.i == index) {
          cell.x.splice(i, 1);
          break;
        }
        i++;
      }
    }
    this.imposterManager.hideImposter(index);
  }

  override customGenNormals1(
    _row: number,
    _col: number,
    wx: number,
    wz: number,
    index: number,
    _nx: number,
    ny: number,
    _nz: number,
  ): void {
    if (ny < TREE_MIN_FLATNESS) {
      this.treeArr[index] = 0;
      return;
    }
    this.treeArr[index] = this.driftmas.treeDistribution.getShadowDensityAt(wx, wz);
  }

  /** Recovered `genCustom0`: the sea depth grid is filled one column per call. */
  override genCustom0(): boolean {
    if (this.hasSea) {
      const Z = this.cfg.tileSize;
      const D4 = this.seaRes;
      const Ie = this.seaResPlusOne;
      for (this.seaGenZ = 0; this.seaGenZ < Ie; this.seaGenZ++) {
        const i = this.seaGenZ * Ie + this.seaGenX;
        this.seaDepth[i] =
          D4 <= 1 ? 0 : this.lookupHeight(this.ox + (this.seaGenX / D4) * Z, this.oz + (this.seaGenZ / D4) * Z);
      }
      if (this.seaGenX < D4) {
        this.seaGenX++;
        return false;
      }
    }
    return true;
  }

  override customAttributeUpdate(): void {
    if (this.hasSea) this.seaMesh.geometry.attributes.depth!.needsUpdate = true;
    this.geo.attributes.treeMask!.needsUpdate = true;
    this.imposterManager.setBoundingSphere(this.geo.boundingSphere);
    this.imposterManager.finalise();
  }

  override customFinalise(): void {
    if (this.hasSea) this.container.add(this.seaMesh);
  }

  /**
   * Recovered `customRetire`. The Driftmas tile does not override
   * `customDowngrade`, so this calls the base tile's (which does nothing).
   */
  override customRetire(): void {
    this.customDowngrade();
  }

  override customRepool(): void {
    this.imposterManager.retire();
    this.cfg.tileIndex.retireTile(this.tileX, this.tileZ);
  }

  override customDestroy(): void {
    // Recovered: `delete this.treeArr; delete this.seaDepth`. The tile is
    // discarded after this, so the references are simply dropped.
    const self = this as { treeArr?: Float32Array; seaDepth?: Float32Array };
    delete self.treeArr;
    delete self.seaDepth;
    this.imposterManager.destroy();
  }

  /**
   * Recovered `lookupTreeDensity`: bilinear over the tile's `treeMask` once
   * the tile is upgraded, otherwise the density map itself.
   */
  lookupTreeDensity(x: number, z: number): number {
    if (!this.hasLod1) return this.driftmas.treeDistribution.getShadowDensityAt(x, z);
    const { tileSize: Z, res1: K, rowSize: r0 } = this.cfg;
    const rx = (x - this.ox) / Z;
    const rz = (z - this.oz) / Z;
    let dx = rx * K;
    let dz = rz * K;
    let xi = Math.floor(dx);
    if (xi == K) {
      xi -= 1;
      dx = 1;
    } else {
      dx -= xi;
    }
    let zi = Math.floor(dz);
    if (zi == K) {
      zi -= 1;
      dz = 1;
    } else {
      dz -= zi;
    }
    const tl = xi * r0 + zi;
    const tr = tl + 1;
    const bl = tl + r0;
    const br = bl + 1;
    const b1 = this.treeArr[tl]! * (1 - dz) + this.treeArr[tr]! * dz;
    const b2 = this.treeArr[bl]! * (1 - dz) + this.treeArr[br]! * dz;
    return b1 * (1 - dx) + b2 * dx;
  }
}
