import type { RoadNode } from "../../road/RoadNode";
import type { TerrainTile } from "./TerrainTile";

/**
 * One 10 m terrain cell — the recovered `N9`
 * (`SettingsManager.a31845d6.js:5913-5967`).
 *
 * A chunk owns the cells in a five-cell band around the road. Each cell
 * remembers the midline node that was closest when it was added (`closestNode`)
 * and every later node that passed through it (`closeNodes`); the height
 * generator looks the road up from those nodes. Corner heights and curvatures
 * (`hTL`.. / `cTL`..) are filled once per generation, so the road lookup only
 * has to run for the vertices themselves.
 */

/** A tree placed in a cell by the field system or the tree density map. */
export interface ExtraTree {
  x: number;
  y: number;
  z: number;
  r: number;
  s: number;
  t: number;
  v: number;
  i: number;
  /** Fake-shadow density; the Driftmas scene's trees do not carry one. */
  d?: number;
}

/**
 * The tree clump a tile registered for one cell (`Xn.customGenNormals0`,
 * `this.treeMap[cx][cz]`). The imposter indices `i` are filled per tree; `x`
 * holds the extra trees the field walls add.
 */
export interface CellTreeMap {
  /** Arrangement index, resolved with `getArrangement`. */
  a: number;
  /** Trees in the clump. */
  c: number;
  /** Arrangement type (0 broadleaf, 1 conifer). */
  y: number;
  /** Clump scale. */
  s: number;
  /** Model variant per tree. */
  v: number[];
  /** Imposter index per tree, `null` when the tree does not exist. */
  i: (number | null)[];
  /** Extra trees added to the cell. */
  x: ExtraTree[];
  /** Fake-shadow density passed to the tree shader; absent in the Driftmas scene. */
  d?: number;
  /** Per-tree heights, filled by the chunk's `loadTrees`. */
  h?: number[];
}

export class TerrainCell {
  genRow = 0;
  cellX!: number;
  cellZ!: number;
  worldX!: number;
  worldZ!: number;
  centerX!: number;
  centerZ!: number;
  offsetX: number | null = null;
  offsetZ: number | null = null;
  bufferIndexEntry: number | null = null;
  indexIndex0: number | undefined = undefined;
  indexIndex1: number | undefined = undefined;
  closestNode!: RoadNode;
  closeNodes: RoadNode[] = [];
  closestNodes: RoadNode[] = [];
  hTL = 0;
  hTR = 0;
  hBL = 0;
  hBR = 0;
  cTL = 0;
  cTR = 0;
  cBL = 0;
  cBR = 0;
  hasCorners: boolean | null = null;
  isInner: boolean | null = null;
  cellRight: TerrainCell | null = null;
  cellDown: TerrainCell | null = null;
  cellDownRight: TerrainCell | null = null;

  // Fields the Dev chunk (`S3`) writes onto its cells.
  hasTreeCorners = false;
  tTL = 0;
  tTR = 0;
  tBL = 0;
  tBR = 0;
  trees: CellTreeMap | null = null;
  tileX = 0;
  tileZ = 0;
  tile: TerrainTile | undefined = undefined;
  cellXTile = 0;
  cellZTile = 0;

  /** Recovered `init(cellX, cellZ, closestNode)`. */
  init(cellX: number, cellZ: number, closestNode: RoadNode): void {
    this.cellX = cellX;
    this.cellZ = cellZ;
    this.closestNode = closestNode;
    this.worldX = cellX * 10;
    this.worldZ = cellZ * 10;
    this.centerX = (cellX + 0.5) * 10;
    this.centerZ = (cellZ + 0.5) * 10;
    this.genRow = 0;
    this.offsetX = null;
    this.offsetZ = null;
    this.bufferIndexEntry = null;
    this.indexIndex0 = undefined;
    this.indexIndex1 = undefined;
    this.closeNodes.length = 0;
    this.closestNodes.length = 0;
    this.hasCorners = null;
    this.isInner = null;
    this.cellRight = null;
    this.cellDown = null;
    this.cellDownRight = null;
  }

  /** Recovered `setNeighbours(right, down, downRight)`. */
  setNeighbours(right: TerrainCell | undefined, down: TerrainCell | undefined, downRight: TerrainCell | undefined): void {
    this.cellRight = right ?? null;
    this.cellDown = down ?? null;
    this.cellDownRight = downRight ?? null;
  }
}
