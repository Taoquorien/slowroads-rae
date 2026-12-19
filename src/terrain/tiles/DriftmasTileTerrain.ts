import type { TerrainConfig, TerrainOptions } from "./TerrainShared";
import { TILE_KEY_OFFSET } from "./TerrainShared";
import { TileTerrain } from "./TileTerrain";
import { DriftmasChunk } from "./DriftmasChunk";
import type { DriftmasChunkContext } from "./DriftmasChunk";
import { DriftmasTile } from "./DriftmasTile";
import type { DriftmasTileContext } from "./DriftmasTile";
import { ImposterManagerBase } from "../vegetation/ImposterManager";

/**
 * Driftmas terrain — the recovered `td`
 * (`SettingsManager.a31845d6.js:33410-33448`): the tile terrain built from the
 * Driftmas tile and chunk classes, plus the tree-density and extra-tree
 * lookups the road and vegetation systems call on it.
 *
 * `resetToRoot` is left out: the original defines it as an empty method, but no
 * terrain class it extends has one and nothing calls it.
 */

/** What the Driftmas tile and chunk need from the scene. */
export interface DriftmasTerrainContext extends DriftmasTileContext, DriftmasChunkContext {}

export class DriftmasTileTerrain extends TileTerrain {
  constructor(options: TerrainOptions & { driftmas: DriftmasTerrainContext }) {
    const driftmas = options.driftmas;
    super({
      ...options,
      createTile: (cfg: TerrainConfig) => new DriftmasTile(cfg, driftmas),
      createChunk: (cfg: TerrainConfig) => new DriftmasChunk(cfg, driftmas),
    });
    // Recovered `td` constructor: three chunks are given priority, the chunk's
    // sprite streams are rebuilt for this terrain's vertex spacing, and the
    // density map's extra-tree hooks become this terrain's own.
    this.prioChunks = 3;
    // Port-only: the Driftmas tree streams are module-level, so which tile
    // draws from them first decides every tree in the world, and the original
    // leaves that to its frame budget. In every Driftmas frame of the
    // reference machine the centre tile's clumps are drawn first (its first
    // inner tile gets no normals row before them), so the port pins that
    // instead of leaving the order to the frame time.
    this.innerPrerollNormalsRows = 0;
    DriftmasChunk.reset(this.cfg.cellStep);
    const trees = driftmas.treeDistribution;
    trees.addExtraTree = (x, y, z, r, s, t, v) => this.addExtraTree(x, y, z, r, s, t, v);
    trees.removeExtraTree = (x, z, index) => {
      this.removeExtraTree(x, z, index);
    };
  }

  private tileAt(x: number, z: number): DriftmasTile | undefined {
    const tx = Math.floor(x / this.tileSize) + TILE_KEY_OFFSET;
    const tz = Math.floor(z / this.tileSize) + TILE_KEY_OFFSET;
    return this.tiles[tx]?.[tz] as DriftmasTile | undefined;
  }

  /** Recovered `lookupTreeDensity`: 0 where no tile covers the point. */
  lookupTreeDensity(x: number, z: number): number {
    return this.tileAt(x, z)?.lookupTreeDensity(x, z) ?? 0;
  }

  /** Recovered `addExtraTree`: `-1` where no tile covers the point. */
  addExtraTree(x: number, y: number, z: number, r: number, s: number, t: number, v: number): number {
    return this.tileAt(x, z)?.addExtraTree(x, y, z, r, s, t, v) ?? -1;
  }

  /** Recovered `removeExtraTree`. */
  removeExtraTree(x: number, z: number, index: number): boolean {
    const tile = this.tileAt(x, z);
    if (!tile) return false;
    tile.removeExtraTree(x, z, index);
    return true;
  }

  /**
   * Recovered scene teardown: the pooled imposter meshes are destroyed
   * (`w2.reset()` in `initTerrain` / scene destroy).
   */
  override destroy(): void {
    super.destroy();
    ImposterManagerBase.reset();
  }
}
