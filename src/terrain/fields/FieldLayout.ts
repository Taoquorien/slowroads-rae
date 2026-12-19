/**
 * Authored field layout — the recovered `d7` table and its `An(size)` builder
 * (`SettingsManager.a31845d6.js:7820-7934`).
 *
 * The layout is not random: 36 nodes sit on a 100 m grid (offset by 5 m) and
 * 20 fields are listed as node loops. `An(size)` scales the grid to the field
 * tile size (`i2`, 1000 m by default, so the grid step is 10 m) and derives
 *
 * - `nodes`: world positions relative to the field tile's origin;
 * - `walls`: one entry per shared node pair, with its length `l`;
 * - `fields`: the wall/node loops, the bounding box (`bounds`), the centre and
 *   the radius (half the bounding-box diagonal).
 *
 * A wall shared by two neighbouring fields exists once, which is what lets a
 * field tile draw each wall exactly once.
 */

/** Recovered `d7.nodes`. */
const LAYOUT_NODES: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [14, 0],
  [28, 0],
  [40, 0],
  [80, 0],
  [100, 0],
  [40, 14],
  [66, 14],
  [80, 14],
  [0, 26],
  [14, 26],
  [28, 26],
  [0, 40],
  [14, 40],
  [28, 40],
  [40, 40],
  [66, 40],
  [80, 40],
  [100, 40],
  [40, 53],
  [80, 53],
  [100, 53],
  [14, 67],
  [28, 67],
  [40, 67],
  [80, 67],
  [0, 80],
  [14, 80],
  [40, 80],
  [80, 80],
  [100, 80],
  [0, 100],
  [14, 100],
  [40, 100],
  [80, 100],
  [100, 100],
];

/** Recovered `d7.fields`: node loops, counter-clockwise or clockwise as authored. */
const LAYOUT_FIELDS: ReadonlyArray<readonly number[]> = [
  [0, 1, 10, 9],
  [1, 2, 11, 10],
  [2, 3, 6, 15, 14, 11],
  [3, 4, 8, 7, 6],
  [4, 5, 18, 17, 8],
  [9, 10, 11, 14, 13, 12],
  [6, 7, 16, 15],
  [7, 8, 17, 16],
  [12, 13, 22, 27, 26],
  [13, 14, 23, 22],
  [14, 15, 19, 24, 23],
  [15, 16, 17, 20, 19],
  [17, 18, 21, 20],
  [19, 20, 25, 24],
  [20, 21, 30, 29, 25],
  [22, 23, 24, 28, 27],
  [24, 25, 29, 28],
  [26, 27, 32, 31],
  [27, 28, 33, 32],
  [28, 29, 34, 33],
  [29, 30, 35, 34],
];

export interface LayoutNode {
  x: number;
  z: number;
}

export interface LayoutWall {
  /** First node index (`na`). */
  na: number;
  /** Second node index (`nb`). */
  nb: number;
  /** Length in metres (`l`). */
  l: number;
}

export interface LayoutBounds {
  nx: number;
  xx: number;
  nz: number;
  xz: number;
}

export interface LayoutField {
  /** Wall indices, one per loop edge. */
  walls: number[];
  /** Node indices, in loop order. */
  nodes: number[];
  center: { x: number; z: number };
  radius: number;
  radius2: number;
  bounds: LayoutBounds;
}

export interface FieldLayout {
  fields: LayoutField[];
  nodes: LayoutNode[];
  walls: LayoutWall[];
}

/** Recovered `An(size)`: builds the layout for a field tile of `size` metres. */
export function buildFieldLayout(size = 1000): FieldLayout {
  const fields: LayoutField[] = [];
  const nodes: LayoutNode[] = [];
  const walls: LayoutWall[] = [];
  const step = size / 100;
  for (const node of LAYOUT_NODES) {
    nodes.push({ x: node[0] * step + 5, z: node[1] * step + 5 });
  }
  const wallIndex: Record<number, Record<number, number>> = {};
  for (const loop of LAYOUT_FIELDS) {
    const field: LayoutField = {
      walls: [],
      nodes: [],
      center: { x: 0, z: 0 },
      radius: 0,
      radius2: 0,
      bounds: {
        nx: Number.MAX_SAFE_INTEGER,
        xx: -Number.MAX_SAFE_INTEGER,
        nz: Number.MAX_SAFE_INTEGER,
        xz: -Number.MAX_SAFE_INTEGER,
      },
    };
    for (let h = 0; h < loop.length; h++) {
      let a = loop[h]!;
      let b = loop[(h + 1) % loop.length]!;
      if (a > b) {
        const swap = a;
        a = b;
        b = swap;
      }
      const column = (wallIndex[a] ??= {});
      if (column[b] === undefined) {
        column[b] = walls.length;
        const na = nodes[a]!;
        const nb = nodes[b]!;
        walls.push({ na: a, nb: b, l: Math.sqrt((nb.x - na.x) * (nb.x - na.x) + (nb.z - na.z) * (nb.z - na.z)) });
      }
      field.walls.push(column[b]!);
      field.nodes.push(loop[h]!);
      const na = nodes[a]!;
      const nb = nodes[b]!;
      field.bounds.nx = Math.min(field.bounds.nx, na.x, nb.x);
      field.bounds.xx = Math.max(field.bounds.xx, na.x, nb.x);
      field.bounds.nz = Math.min(field.bounds.nz, na.z, nb.z);
      field.bounds.xz = Math.max(field.bounds.xz, na.z, nb.z);
    }
    field.center = {
      x: (field.bounds.nx + field.bounds.xx) / 2,
      z: (field.bounds.nz + field.bounds.xz) / 2,
    };
    field.radius2 =
      ((field.bounds.xx - field.bounds.nx) * (field.bounds.xx - field.bounds.nx) +
        (field.bounds.xz - field.bounds.nz) * (field.bounds.xz - field.bounds.nz)) /
      4;
    field.radius = Math.sqrt(field.radius2);
    fields.push(field);
  }
  return { fields, nodes, walls };
}
