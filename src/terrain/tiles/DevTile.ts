import { BufferAttribute, DynamicDrawUsage, Mesh, PlaneGeometry } from "three";
import { TREE_MODEL_OFFSET, TreeDistribution } from "../TreeDistribution";
import type { SeaMaterial } from "../SeaMaterial";
import type { BushManager, GrassManager } from "../vegetation/SpriteManager";
import type { TreeManager } from "../vegetation/TreeManager";
import type { CellTreeMap, ExtraTree } from "./TerrainCell";
import type { FieldManagerFactory, FieldManagerLike, ImposterManager } from "./DevManagers";
import type { TerrainConfig } from "./TerrainShared";
import { TerrainTile } from "./TerrainTile";
import { TileGeometry } from "./TileGeometry";

/**
 * Dev terrain tile — the recovered `Xn`
 * (`SettingsManager.a31845d6.js:9666-9958`).
 *
 * Adds to the base tile what the Dev scene needs:
 *
 * - `treeMask`, the fake tree-shadow density the ground shader reads. It is
 *   `getShadowDensityAt` on flat enough vertices and 0 on steep ones;
 * - `fieldCol`, the per-vertex field colour the field manager paints through
 *   `setFieldColour`;
 * - `treeMap`, the tree clumps of every 10 m cell of the tile, with the
 *   imposter index of each tree. Corridor chunks read it to find the trees
 *   that stand in their cells, and the field system adds its own trees to it;
 * - the sea plane, shown on tiles that reach below sea level; its `depth`
 *   attribute is the terrain height under each sea vertex.
 */

/** Recovered `h6` (`Yf`): steeper vertices carry no trees. */
const TREE_MIN_FLATNESS = 0.7;
/** Recovered `L8` (`Zf`): the lowest height an imposter may stand at. */
const TREE_MIN_ELEVATION = 2;

export interface DevContext {
  /** Recovered `P0` — the tree density map. */
  treeDistribution: TreeDistribution;
  /** Recovered `X.detail` — the selected detail level. */
  detail: number;
  /** Recovered `q5` — the shared sea material. */
  seaMaterial: SeaMaterial;
  createImposterManager(): ImposterManager;
  createFieldManager: FieldManagerFactory;
  /** Recovered `s2` — the near (3D) tree manager. */
  trees: TreeManager;
  /** Recovered `st` — the grass sprite manager. */
  grass: GrassManager;
  /** Recovered `at` — the bush sprite manager. */
  bushes: BushManager;
  /** Recovered `b5` — whether near 3D trees are drawn (`detail.trees.has3D`). */
  trees3D: boolean;
  /** Recovered `bd` — `GRASS_SPRITE_MARGIN`: the grass sprite range in metres. */
  grassMargin: number;
  /** Recovered `bc` — `GRASS_SPRITE_DENSITY`: the chance a vertex grows grass. */
  grassDensity: number;
  /** Recovered `b8` — `detail == 0`: no grass or bushes at all. */
  lowestDetail: boolean;
}

export class DevTile extends TerrainTile {
  seaMesh!: Mesh<PlaneGeometry, SeaMaterial>;
  seaDepth!: Float32Array;
  seaGenX = 0;
  seaGenZ = 0;
  hasSea = false;
  /** `[cellX][cellZ]` within the tile, 0..`res1 - 1`. */
  treeMap: Record<number, Record<number, CellTreeMap>> = {};
  readonly treeArr: Float32Array;
  readonly fieldArr: Float32Array;
  readonly imposterManager: ImposterManager;
  readonly fieldManager: FieldManagerLike;
  fieldsReady = false;
  /** Recovered `D4` — sea grid segments per tile edge. */
  private readonly seaRes: number;
  /** Recovered `Ie` — sea grid vertices per row (`D4 + 1`). */
  private readonly seaResPlusOne: number;

  constructor(cfg: TerrainConfig, private readonly dev: DevContext) {
    super(cfg);
    this.seaRes = cfg.seaRes;
    this.seaResPlusOne = cfg.seaResPlusOne;
    this.makeSea();
    const treeMask = new BufferAttribute(new Float32Array(TileGeometry.verts!.length / 3), 1);
    treeMask.setUsage(DynamicDrawUsage);
    this.geo.setAttribute("treeMask", treeMask);
    this.treeArr = treeMask.array as Float32Array;
    const fieldCol = new BufferAttribute(new Float32Array(cfg.rowSize * cfg.rowSize), 1);
    fieldCol.setUsage(DynamicDrawUsage);
    this.geo.setAttribute("fieldCol", fieldCol);
    this.fieldArr = fieldCol.array as Float32Array;
    this.imposterManager = dev.createImposterManager();
    this.container.add(this.imposterManager.container);
    this.fieldManager = dev.createFieldManager(
      this.setFieldColour.bind(this),
      this.imposterManager,
      this.geo.attributes.fieldCol as BufferAttribute,
    );
    this.container.add(this.fieldManager.container);
  }

  /** Recovered `makeSea()`: a `D4 x D4` plane centred on the tile at sea level. */
  private makeSea(): void {
    const Z = this.cfg.tileSize;
    const geometry = new PlaneGeometry(Z, Z, this.seaRes, this.seaRes);
    const depth = new BufferAttribute(new Float32Array(this.seaResPlusOne * this.seaResPlusOne), 1);
    depth.setUsage(DynamicDrawUsage);
    geometry.setAttribute("depth", depth);
    this.seaDepth = depth.array as Float32Array;
    this.seaMesh = new Mesh(geometry, this.dev.seaMaterial);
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
    this.treeMap = {};
    this.fieldManager.init(this.tileX, this.tileZ);
    this.fieldsReady = false;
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
    const trees = this.dev.treeDistribution;
    this.treeArr[index] = trees.shadowDensityAt(wx, wz);
    const K = this.cfg.res1;
    if (row == K || col == K || row % 2 == 1 || col % 2 == 1) return;
    for (let xi = 0, xx = 0; xx < 11; xx += 10) {
      for (let zi = 0, zz = 0; zz < 11; zz += 10) {
        const arrangement = trees.sampleCell(wx + xx, wz + zz);
        if (arrangement && arrangement.count > 0) {
          const tm: CellTreeMap = {
            a: arrangement.arrangement,
            c: arrangement.count,
            y: arrangement.type,
            s: arrangement.type * 0.5 + 1.08,
            v: arrangement.trees.map((tree) => tree.variant),
            i: [],
            x: [],
            d: 0,
          };
          if (arrangement.count == 3) tm.s += 0.08;
          for (let ti = 0; ti < arrangement.count; ti++) {
            const tree = arrangement.trees[ti]!;
            const tx = tree.x - (wx + xx);
            const tz = tree.z - (wz + zz);
            let th = this.cfg.heightmap.getXZ(wx + tx + xx, wz + tz + zz) - 2;
            // `tm.d` is first the raw density, then its square root; the tree
            // is lowered by the raw value.
            const density = this.dev.detail < 3 ? arrangement.count / 3 : arrangement.nd;
            th -= this.dev.detail < 3 ? 1 - density : (1 - density) * 3;
            tm.d = Math.sqrt(density);
            if (th > TREE_MIN_ELEVATION) {
              tm.i.push(this.imposterManager.count);
              const lod = trees.nextImposterLod(arrangement.count);
              this.imposterManager.addImposter(
                wx - this.ox + tx + xx,
                th,
                wz - this.oz + tz + zz,
                tree.scaleMultiplier * tm.s,
                tree.variant,
                tree.rotation,
                arrangement.type,
                0,
                lod,
              );
            } else {
              tm.i.push(null);
            }
          }
          const cx = row + xi;
          const cz = col + zi;
          const column = (this.treeMap[cx] ||= {});
          const existing = column[cz];
          // A clump the field system already registered wins on conflicts.
          column[cz] = existing ? { ...tm, ...existing } : tm;
        }
        zi++;
      }
      xi++;
    }
  }

  /** Recovered `addExtraTree(x, y, z, r, s, t, v, d)`: returns the imposter index. */
  addExtraTree(x: number, y: number, z: number, r: number, s: number, t: number, v: number, d = 0): number {
    const Z = this.cfg.tileSize;
    const K = this.cfg.res1;
    const tx = Math.floor(x / Z);
    const tz = Math.floor(z / Z);
    if (tx != this.tileX || tz != this.tileZ) return -1;
    const cx = Math.floor((x / Z - tx) * K);
    const cz = Math.floor((z / Z - tz) * K);
    const column = (this.treeMap[cx] ||= {});
    const cell = (column[cz] ||= { x: [] } as unknown as CellTreeMap);
    const tree: ExtraTree = { x, y, z, r, s, t, v, i: this.imposterManager.count, d };
    this.imposterManager.addImposter(x - this.ox, y, z - this.oz, s, v, r, t, 0, 0);
    cell.x.push(tree);
    return tree.i;
  }

  /** Recovered `addCellTree(x, y, z, scale, variant, rotation, type)`. */
  addCellTree(x: number, y: number, z: number, scale: number, variant: number, rotation: number, type: number): void {
    this.imposterManager.addImposter(x - this.ox, y + TREE_MODEL_OFFSET, z - this.oz, scale, variant, rotation, type);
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

  /** Recovered `setFieldColour(x, z, value)`: paints the nearest tile vertex. */
  setFieldColour(x: number, z: number, value: number): void {
    const Z = this.cfg.tileSize;
    const K = this.cfg.res1;
    const cx = Math.round(((x - this.ox) / Z) * K);
    const cz = Math.round(((z - this.oz) / Z) * K);
    this.fieldArr[cx * this.cfg.rowSize + cz] = value;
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
    this.treeArr[index] = this.dev.treeDistribution.shadowDensityAt(wx, wz);
  }

  override customUpgrade(): void {
    this.imposterManager.upgrade();
    this.fieldManager.upgrade();
  }

  /**
   * Recovered `genCustom0`: the field manager generates this tile's fields
   * first, then the sea depth grid is filled one column per call.
   */
  override genCustom0(): boolean {
    if (!this.fieldManager.ready) {
      this.fieldManager.load();
      return false;
    }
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

  override customDisplay(): void {
    this.fieldManager.display();
  }

  override customAttributeUpdate(): void {
    if (this.hasSea) this.seaMesh.geometry.attributes.depth!.needsUpdate = true;
    this.geo.attributes.treeMask!.needsUpdate = true;
    this.geo.attributes.fieldCol!.needsUpdate = true;
    this.imposterManager.setBoundingSphere(this.geo.boundingSphere);
    this.imposterManager.finalise();
  }

  override customFinalise(): void {
    if (this.hasSea) this.container.add(this.seaMesh);
  }

  override customDowngrade(): void {
    this.imposterManager.downgrade();
    this.fieldManager.downgrade();
  }

  override customRetire(): void {
    this.customDowngrade();
  }

  override customRepool(): void {
    this.fieldManager.retire();
    this.imposterManager.retire();
    this.cfg.tileIndex.retireTile(this.tileX, this.tileZ);
  }

  override customDestroy(): void {
    this.imposterManager.destroy();
    this.fieldManager.destroy();
  }

  override customBufferReset(index: number): void {
    this.fieldArr[index] = 0;
  }

  /**
   * Recovered `lookupTreeDensity`: bilinear over the tile's `treeMask` once
   * the tile is upgraded, otherwise the density map itself.
   */
  lookupTreeDensity(x: number, z: number): number {
    if (!this.hasLod1) return this.dev.treeDistribution.shadowDensityAt(x, z);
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
