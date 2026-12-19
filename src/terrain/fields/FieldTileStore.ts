import type { CoarseLookup } from "../../road/RoadLookups";

/**
 * Field tile store — the recovered `vn` (`n9`) and its `yn` tiles
 * (`SettingsManager.a31845d6.js:7935-8015`).
 *
 * The authored layout repeats every field tile (`i2`, 1000 m). A terrain tile
 * (`B0`, 480 m) usually overlaps two field tiles per axis, so several terrain
 * tiles share one field tile and with it the record of what has already been
 * drawn: `drawnFields`, `drawnWalls` (the id of the field manager that drew
 * each wall), the node heights and tree densities, and the cached midline
 * lookups. Tiles are reference counted (`members`) and dropped when the last
 * terrain tile that touched them is retired.
 */

/** Recovered `y2`: the key offset that keeps negative tile coordinates positive. */
const KEY_OFFSET = 1000;

/** A midline lookup cached on a field tile; `drawn` marks a road-edge attachment. */
export interface MidlineLookup extends CoarseLookup {
  drawn?: boolean;
}

/** Recovered `yn`. */
export interface FieldTile {
  /** Terrain tiles currently holding this field tile. */
  members: number;
  /** Field tile coordinates (without the key offset). */
  tx: number;
  tz: number;
  /** World origin of the field tile. */
  wx: number;
  wz: number;
  drawnFields: boolean[];
  drawnWalls: number[];
  nodeHeights: number[];
  nodeTreeDensities: number[];
  nodeMidlineLookup: MidlineLookup[];
}

export class FieldTileStore {
  liveTiles: Record<number, Record<number, FieldTile>> = {};
  liveTileCount = 0;
  /** Recovered `i2`: the field tile edge length. */
  tileSize: number;
  /** Recovered `B0`: the terrain tile edge length. */
  terrainTileSize: number;

  constructor(tileSize = 1000, terrainTileSize: number) {
    this.tileSize = tileSize;
    this.terrainTileSize = terrainTileSize;
  }

  /** Recovered `reset(size)`: drops every live tile and resizes the layout. */
  reset(size = 1000): void {
    this.liveTiles = {};
    this.tileSize = size;
  }

  /** Recovered `getTile(i, t)` with offset keys. */
  getTile(i: number, t: number): FieldTile {
    const column = (this.liveTiles[i] ??= {});
    let tile = column[t];
    if (!tile) {
      tile = newFieldTile(i - KEY_OFFSET, t - KEY_OFFSET, this.tileSize);
      column[t] = tile;
      this.liveTileCount++;
    }
    tile.members++;
    return tile;
  }

  /**
   * Recovered `getFieldTilesForTile(wx, wz)`: every field tile the terrain
   * tile at `wx, wz` overlaps. A tile edge within 10 m of a field tile edge
   * counts as overlapping the tile before it.
   */
  getFieldTilesForTile(wx: number, wz: number): FieldTile[] {
    const tiles: FieldTile[] = [];
    const size = this.tileSize;
    const tx1 = Math.floor(wx / size) + KEY_OFFSET;
    const tz1 = Math.floor(wz / size) + KEY_OFFSET;
    let tx22 = Math.floor((wx + this.terrainTileSize) / size);
    let tz22 = Math.floor((wz + this.terrainTileSize) / size);
    if ((wx + this.terrainTileSize) / size - tx22 < 10 / size) tx22--;
    if ((wz + this.terrainTileSize) / size - tz22 < 10 / size) tz22--;
    const tx2 = tx22 + KEY_OFFSET;
    const tz2 = tz22 + KEY_OFFSET;
    if (tx1 != tx2) {
      for (let xi = tx1; xi <= tx2; xi++) {
        if (tz1 == tz2) {
          tiles.push(this.getTile(xi, tz1));
        } else {
          for (let zi = tz1; zi <= tz2; zi++) tiles.push(this.getTile(xi, zi));
        }
      }
    } else if (tz1 != tz2) {
      for (let zi = tz1; zi <= tz2; zi++) tiles.push(this.getTile(tx1, zi));
    } else {
      tiles.push(this.getTile(tx1, tz1));
    }
    return tiles;
  }

  /** Recovered `untouchFieldTiles(tiles)`: releases one reference per tile. */
  untouchFieldTiles(tiles: FieldTile[]): void {
    for (const tile of tiles) {
      const tx = tile.tx + KEY_OFFSET;
      const tz = tile.tz + KEY_OFFSET;
      const live = this.liveTiles[tx]?.[tz];
      if (!live) return;
      live.members--;
      if (live.members <= 0) {
        delete this.liveTiles[tx]![tz];
        this.liveTileCount--;
        if (Object.keys(this.liveTiles[tx]!).length == 0) delete this.liveTiles[tx];
      }
    }
  }
}

function newFieldTile(tx: number, tz: number, size: number): FieldTile {
  return {
    members: 0,
    tx,
    tz,
    wx: tx * size,
    wz: tz * size,
    drawnFields: [],
    drawnWalls: [],
    nodeHeights: [],
    nodeTreeDensities: [],
    nodeMidlineLookup: [],
  };
}
