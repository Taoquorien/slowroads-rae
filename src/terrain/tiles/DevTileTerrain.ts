import type { TerrainConfig, TerrainOptions } from "./TerrainShared";
import { TILE_KEY_OFFSET } from "./TerrainShared";
import { TileTerrain } from "./TileTerrain";
import { DevChunk } from "./DevChunk";
import { DevTile } from "./DevTile";
import type { DevContext } from "./DevTile";
import { getFieldWorld } from "../fields/FieldManager";
import { ImposterManagerBase } from "../vegetation/ImposterManager";
import { currentReferencePrerollRows } from "./ReferenceTileOrder";

/**
 * Dev terrain — the recovered `Zr`
 * (`SettingsManager.a31845d6.js:14996-15202`): the tile terrain built from the
 * Dev tile and chunk classes, plus the tree-density and extra-tree lookups
 * the road, field and vegetation systems call on it.
 */
export class DevTileTerrain extends TileTerrain {
  constructor(options: TerrainOptions & { dev: DevContext }) {
    const dev = options.dev;
    super({
      ...options,
      createTile: (cfg: TerrainConfig) => new DevTile(cfg, dev),
      createChunk: (cfg: TerrainConfig) => new DevChunk(cfg, dev),
    });
    // Recovered `S3.reset()`: the chunk's sprite streams are rebuilt for this
    // terrain's vertex spacing.
    DevChunk.reset(this.cfg.cellStep);
    // Recovered `Zr` constructor: the density map's extra-tree hooks become
    // this terrain's own, so the field manager's trees reach the tiles.
    const fieldWorld = getFieldWorld();
    fieldWorld.addExtraTree = (x, y, z, r, s, t, v, d) => this.addExtraTree(x, y, z, r, s, t, v, d);
    fieldWorld.removeExtraTree = (x, z, index) => {
      this.removeExtraTree(x, z, index);
    };
    // Port-only: the Dev tree streams are sequential, so the tile that draws
    // from them first decides every tree in the world, and the original leaves
    // that to its frame budget. The port pins the number of normals rows the
    // first inner tile gets before the centre tile to a value the original's
    // own frames show: one by default, none for the codes and vehicles
    // `ReferenceTileOrder` names.
    this.innerPrerollNormalsRows = currentReferencePrerollRows();
  }

  private tileAt(x: number, z: number): DevTile | undefined {
    const tx = Math.floor(x / this.tileSize) + TILE_KEY_OFFSET;
    const tz = Math.floor(z / this.tileSize) + TILE_KEY_OFFSET;
    return this.tiles[tx]?.[tz] as DevTile | undefined;
  }

  /** Recovered `lookupTreeDensity`: 0 where no tile covers the point. */
  lookupTreeDensity(x: number, z: number): number {
    return this.tileAt(x, z)?.lookupTreeDensity(x, z) ?? 0;
  }

  /** Recovered `addExtraTree`: `-1` where no tile covers the point. */
  addExtraTree(x: number, y: number, z: number, r: number, s: number, t: number, v: number, d = 0): number {
    return this.tileAt(x, z)?.addExtraTree(x, y, z, r, s, t, v, d) ?? -1;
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
