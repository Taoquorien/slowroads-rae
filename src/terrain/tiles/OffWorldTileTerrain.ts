import type { TerrainConfig, TerrainOptions } from "./TerrainShared";
import { TileTerrain } from "./TileTerrain";
import { OffWorldChunk } from "./OffWorldChunk";
import type { OffWorldChunkContext } from "./OffWorldChunk";

/**
 * Off-World terrain — the scene's `L9` built with the Off-World chunk class
 * (`SettingsManager.a31845d6.js:18970-18995`: `new L9({ ..., chunkClass: c9 })`).
 *
 * The scene passes no `tileClass`, so tiles are the base `TerrainTile`; the
 * chunk priority stays at the `L9` default of 2. The rubble manager the
 * chunks scatter into is the scene's, and is shared by every terrain the
 * scene creates, as the module-level `F2` is in the original.
 */

export class OffWorldTileTerrain extends TileTerrain {
  constructor(options: TerrainOptions & { offworld: OffWorldChunkContext }) {
    const offworld = options.offworld;
    super({
      ...options,
      createChunk: (cfg: TerrainConfig) => new OffWorldChunk(cfg, offworld),
    });
  }
}
