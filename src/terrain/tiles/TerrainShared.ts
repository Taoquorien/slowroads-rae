import type { Material } from "three";
import type { CoarseLookup, FineLookup } from "../../road/RoadLookups";
import type { RoadPath } from "../../road/RoadPath";
import type { RoadTileIndex } from "../../road/TileIndex";
import type { LoadQueue } from "./LoadQueue";

/**
 * Shared configuration of the terrain tile system.
 *
 * The original (`SettingsManager.a31845d6.js`) keeps every derived terrain
 * constant in module-level `let`s that the `LodTileTerrain` constructor
 * (`L9`, 7087-7161) rewrites whenever a terrain is created:
 *
 * ```
 * Z = tileSize;  t = Z / 10;
 * o7 = max(1400, Z * 1.5);   G8 = o7^2;      h7 = 5 + Z / 100;
 * F8 = round(Z / cellSize);  K = F8 * 2;     p1 = K - 1;   r0 = K + 1;
 * s9 = cellSize;             G = s9 / 2;     h0 = cellRes; F0 = h0 + 1;  T0 = G / h0;
 * m0 = heightmap;            Wt = max(25, sqrt(Z));
 * p2 = min(100, 20 + t);     g3 = max(40, sqrt(Z) * 4);   p3 = lod1Horizon;
 * Vt = g3 * 1.25;            P8 = min(Vt - 10, 5 + p3 * 2);
 * a9 = min(-6, p3 * -0.4);   I3 = min(-12, g3 * -0.4);
 * je = Vt + p2 / 5 + 10;     Wt = max(Wt, Vt - t * 1.5 + 5);
 * x1 = roadWidth || 3;       H8 = getRoadBlendedHeight || identity;
 * ```
 *
 * The reconstruction passes the same values as one immutable object so the
 * tiles, chunks and cells stay independent of module state; the recovered
 * name of each constant is given next to the field.
 */

/** The subset of the scene heightmap the terrain reads (`m0`). */
export interface TerrainHeightmap {
  getXZ(x: number, z: number): number;
  getCurvature(x: number, z: number): number;
}

/** Recovered `H8` / scene `n5` (`_p`): the road corridor blend. */
export type RoadBlendedHeight = (
  naturalHeight: number,
  lookup: FineLookup | CoarseLookup,
  x: number,
  z: number,
) => number;

/** Scene options passed to the terrain (`initTerrain`, 15750-15779). */
export interface TerrainOptions {
  /** `B0` — terrain and field tile edge length. */
  tileSize: number;
  /** `fs` (`kf` = 20) — LOD 0 vertex spacing. */
  cellSize: number;
  /** `cs` (`rs`) — subdivisions of each 10 m chunk cell. */
  cellRes: number;
  /** `wa` (`D4`) — sea grid segments per tile edge. */
  seaRes: number;
  /** `ms` (`ki`) — node distance inside which chunks upgrade to LOD 1. */
  lod1Horizon: number;
  levels: number;
  heightmap: TerrainHeightmap;
  /** `a5` — the shared ground material. */
  material: Material;
  /** `g0` (`it`) — the road width. */
  roadWidth: number;
  /** `n5` (`_p`). */
  getRoadBlendedHeight?: RoadBlendedHeight;
  /** `V` — the job scheduler every terrain job is added to. */
  loadQueue: LoadQueue;
  /** `I` — the midline generator (`head`, `vehicleNode`, `vehicleIndex`). */
  path: RoadPath;
  /** `U1` — the per-tile midline index. */
  tileIndex: RoadTileIndex;
}

export interface TerrainConfig {
  /** `Z` — tile edge length. */
  readonly tileSize: number;
  /** `F8` — LOD 0 quads per tile edge. */
  readonly tileRes: number;
  /** `K` — LOD 1 quads per tile edge. */
  readonly res1: number;
  /** `p1` — `K - 1`. */
  readonly res1m1: number;
  /** `r0` — vertices per tile row (`K + 1`). */
  readonly rowSize: number;
  /** `s9` — LOD 0 vertex spacing (the `cellSize` option). */
  readonly lod0Spacing: number;
  /** `G` — chunk cell edge length (`lod0Spacing / 2`). */
  readonly cellSize: number;
  /** `h0` — subdivisions of a chunk cell. */
  readonly cellRes: number;
  /** `F0` — vertices per chunk cell row (`cellRes + 1`). */
  readonly cellRowSize: number;
  /** `T0` — chunk vertex spacing (`cellSize / cellRes`). */
  readonly cellStep: number;
  /** `D4` — sea grid segments per tile edge. */
  readonly seaRes: number;
  /** `Ie` — sea grid vertices per row (`seaRes + 1`). */
  readonly seaResPlusOne: number;
  /** `o7` — camera distance inside which a tile renders at LOD 1. */
  readonly lodDistance: number;
  /** `G8` — `lodDistance^2`. */
  readonly lodDistanceSq: number;
  /** `h7` — minimum node spacing between two tile-centre changes. */
  readonly minStageSpacing: number;
  /** `Wt` — nodes ahead of the vehicle at which a tile schedule stages. */
  readonly stageLead: number;
  /** `p2` — cells per chunk. */
  readonly chunkSize: number;
  /** `g3` — nodes ahead of the vehicle at which a chunk displays. */
  readonly displayLead: number;
  /** `Vt` — `displayLead * 1.25`: nodes ahead at which a chunk stages. */
  readonly stageUpgradeRange: number;
  /** `P8` — nodes ahead of the vehicle at which a chunk stages its upgrade. */
  readonly stageUpgradeLead: number;
  /** `p3` — the `lod1Horizon` option: nodes ahead at which a chunk upgrades. */
  readonly upgradeLead: number;
  /** `a9` — (negative) nodes behind at which a chunk downgrades. */
  readonly downgradeLead: number;
  /** `I3` — (negative) nodes behind at which a chunk retires. */
  readonly retireLead: number;
  /** `je` — nodes ahead of the vehicle the lookahead scans to. */
  readonly lookahead: number;
  readonly levels: number;
  /** `m0` — the scene heightmap. */
  readonly heightmap: TerrainHeightmap;
  /** `D9` — the shared ground material. */
  readonly material: Material;
  /** `x1` — the road width. */
  readonly roadWidth: number;
  /** `H8` — the road corridor blend. */
  readonly getRoadBlendedHeight: RoadBlendedHeight;
  /** `V` — the job scheduler. */
  readonly loadQueue: LoadQueue;
  /** `I` — the midline generator. */
  readonly path: RoadPath;
  /** `U1` — the per-tile midline index. */
  readonly tileIndex: RoadTileIndex;
}

/** Recovered `createTerrainConfig` (`L9` constructor, 7087-7161). */
export function createTerrainConfig(options: TerrainOptions): TerrainConfig {
  const Z = options.tileSize;
  const t = Z / 10;
  const lodDistance = Math.max(1400, Z * 1.5);
  const tileRes = Math.round(options.tileSize / options.cellSize);
  const res1 = tileRes * 2;
  const lod0Spacing = options.cellSize;
  const cellSize = lod0Spacing / 2;
  const cellRes = options.cellRes;
  const chunkSize = Math.min(100, 20 + t);
  const displayLead = Math.max(40, Math.sqrt(Z) * 4);
  const upgradeLead = options.lod1Horizon;
  const stageUpgradeRange = displayLead * 1.25;
  let stageLead = Math.max(25, Math.sqrt(Z));
  const lookahead = stageUpgradeRange + chunkSize / 5 + 10;

  return {
    tileSize: Z,
    tileRes,
    res1,
    res1m1: res1 - 1,
    rowSize: res1 + 1,
    lod0Spacing,
    cellSize,
    cellRes,
    cellRowSize: cellRes + 1,
    cellStep: cellSize / cellRes,
    seaRes: options.seaRes,
    seaResPlusOne: options.seaRes + 1,
    lodDistance,
    lodDistanceSq: lodDistance ** 2,
    minStageSpacing: 5 + Z / 100,
    stageLead: (stageLead = Math.max(stageLead, stageUpgradeRange - t * 1.5 + 5)),
    chunkSize,
    displayLead,
    stageUpgradeRange,
    stageUpgradeLead: Math.min(stageUpgradeRange - 10, 5 + upgradeLead * 2),
    upgradeLead,
    downgradeLead: Math.min(-6, upgradeLead * -0.4),
    retireLead: Math.min(-12, displayLead * -0.4),
    lookahead,
    levels: options.levels,
    heightmap: options.heightmap,
    material: options.material,
    roadWidth: options.roadWidth || 3,
    getRoadBlendedHeight: options.getRoadBlendedHeight ?? ((naturalHeight) => naturalHeight),
    loadQueue: options.loadQueue,
    path: options.path,
    tileIndex: options.tileIndex,
  };
}

/** Recovered `G0` — tile lifecycle. */
export const TileStatus = {
  Dead: 0,
  Staging: 1,
  Staged: 2,
  Live: 3,
  Retired: 4,
  Repooling: 5,
} as const;

/** Recovered `h2` — chunk lifecycle. */
export const ChunkState = {
  Pending: 0,
  Staging: 1,
  Live: 2,
  Upgrading: 3,
  Upgraded: 4,
  Downgraded: 5,
  Retired: 6,
} as const;

/** Value type of `TileStatus`. */
export type TileStatusValue = (typeof TileStatus)[keyof typeof TileStatus];
/** Value type of `ChunkState`. */
export type ChunkStateValue = (typeof ChunkState)[keyof typeof ChunkState];

/** Recovered `q` — offset added to tile coordinates to key the tile maps. */
export const TILE_KEY_OFFSET = 1000;
/** Recovered `$1` — offset added to cell coordinates to key the cell maps. */
export const CELL_KEY_OFFSET = 1e4;

/** Tile map: `[tileX + q][tileZ + q]`. Integer keys iterate in ascending order. */
export type TileMap<T> = Record<number, Record<number, T>>;
/** Cell map: `[cellX + $1][cellZ + $1]`. */
export type CellMap = Record<number, Record<number, import("./TerrainCell").TerrainCell>>;

/** Recovered `R0.add` — the original's debug collector. */
export function reportTerrainIssue(...message: unknown[]): void {
  console.warn("[terrain]", ...message);
}
