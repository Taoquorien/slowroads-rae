import { BufferAttribute, DynamicDrawUsage } from "three";
import { CycleFloat } from "../../core/Random";
import type { FineLookup } from "../../road/RoadLookups";
import type { TerrainCell } from "./TerrainCell";
import type { TerrainConfig } from "./TerrainShared";
import { TerrainChunk } from "./TerrainChunk";

/**
 * Off-World road-corridor chunk — the recovered `w1 extends G1`
 * (`SettingsManager.a31845d6.js:18128-18198`, with its module state at
 * 18109-18127).
 *
 * The base chunk plus what the alien planet needs:
 *
 * - `roadUv`, the road texture coordinates the ground shader paints with:
 *   `u` runs across the road (`0.5 - side * distance / width / 2`), `v` is the
 *   node index plus the fraction along the node, and both are zero off the road;
 * - rubble: `loadCustom1` scatters rock instances over every other vertex of
 *   every other row of each cell, between 0.5 m and 20 m from the road edge,
 *   thinning out with distance, avoiding concave ground and slopes steeper
 *   than 10 %, and sinking them further out.
 *
 * The rubble manager (`F2 = new we(F3, 3, "rubble")`) is module-level in the
 * original and shared by every chunk and every world; the rock instance class
 * (`L0`) loads its model asynchronously and exposes `geoHasLoaded`. While that
 * flag is false `loadCustom1` keeps returning false, so a chunk never finishes
 * its LOD 1 upgrade until the rock model is in. The manager itself is not part
 * of the terrain layer: the scene passes it in (see `OffWorldChunkContext`).
 */

/** The rubble sprite manager (`F2`) and its rock instance class (`F3` = `L0`): what the chunk calls on them. */
export interface OffWorldRubbleSink {
  /** Recovered `L0.geoHasLoaded`: false until the rock model has loaded. */
  readonly geoHasLoaded: boolean;
  /** Recovered `F2.addInstance(x, y, z, rx, ry, rz, scale, retireIndex)`. */
  addInstance(
    x: number,
    y: number,
    z: number,
    rx: number,
    ry: number,
    rz: number,
    scale: number,
    retireIndex: number,
  ): void;
  /** Recovered `F2.update()`. */
  update(): void;
}

export interface OffWorldChunkContext {
  /** The scene's single rubble manager; `F2` is created once at module level in the original. */
  rubble: OffWorldRubbleSink;
}

/** Recovered `di`: share of the vertices that are considered for a rock at all. */
const ROCK_SKIP_PROBABILITY = 0.25;
/** Recovered `oi`: metres a rock sinks per metre of road proximity beyond 4 m, over 30 m. */
const ROCK_SINK_DISTANCE_FACTOR = 0.3;
/** Recovered literal `0.15`: the base depth a rock sits in the ground. */
const ROCK_BASE_SINK = 0.15;
/** Recovered literal `50`: curvature scale of the concave-ground test. */
const ROCK_CURVATURE_SCALE = 50;
/** Recovered literal `0.1`: steepest ground (`1 - normal.y`) a rock sits on. */
const ROCK_MAX_STEEPNESS = 0.1;

/** Recovered `l0`: the shared scratch of `loadCustom1` (its unused `vec` is left out). */
const rock = { x: 0, wx: 0, wz: 0, z: 0, sink: 0, rp: 0, cv: 0, st: 0, scale: 0, wy: 0 };

/** Recovered `_5 = new f0("offworld", 101)`: the thinning stream, module-level so its cycle carries across worlds. */
const thinRand = new CycleFloat("offworld", 101);
/**
 * Recovered `no = new f0("offword", 47, 0.5, -0.4)`: the rock scale stream
 * (0.4 .. 0.9). The seed is the original's typo and is kept.
 */
const scaleRand = new CycleFloat("offword", 47, 0.5, -0.4);

export class OffWorldChunk extends TerrainChunk {
  /** Recovered `w1.posRand`: rock offset in metres, -0.5 .. 0.5. Built by the first chunk, never rebuilt. */
  static posRand: CycleFloat | null = null;
  /** Recovered `w1.rotRand`: rock rotation, 0 .. 2 pi. Built by the first chunk, never rebuilt. */
  static rotRand: CycleFloat | null = null;

  readonly uvArr: Float32Array;

  constructor(cfg: TerrainConfig, private readonly offworld: OffWorldChunkContext) {
    super(cfg);
    if (OffWorldChunk.posRand == null) {
      OffWorldChunk.posRand = new CycleFloat("offworld", 101, 1, 0.5);
      OffWorldChunk.rotRand = new CycleFloat("offworld", 59, Math.PI * 2);
    }
    const bufferSize = cfg.cellRowSize * cfg.cellRowSize * cfg.chunkSize;
    const roadUv = new BufferAttribute(new Float32Array(bufferSize * 2), 2);
    roadUv.setUsage(DynamicDrawUsage);
    this.geo.setAttribute("roadUv", roadUv);
    this.uvArr = roadUv.array as Float32Array;
  }

  override customCellLoad(
    _cell: TerrainCell,
    i: number,
    _x: number,
    _z: number,
    _wx: number,
    _wz: number,
    m: FineLookup,
    _h: number,
  ): void {
    const roadWidth = this.cfg.roadWidth;
    if (m.d < roadWidth) {
      this.uvArr[i * 2] = 0.5 - ((m.d / roadWidth) * m.s) / 2;
      this.uvArr[i * 2 + 1] = m.n.i + m.t;
    } else {
      this.uvArr[i * 2] = 0;
      this.uvArr[i * 2 + 1] = 0;
    }
  }

  override customFinalise(): void {
    this.geo.attributes.roadUv!.needsUpdate = true;
  }

  /** Recovered `customUpgrade`: refreshes the rubble tier. */
  override customUpgrade(): void {
    this.offworld.rubble.update();
  }

  /**
   * Recovered `loadCustom1`: scatters rubble over one row of the current cell
   * per call, alongside the LOD 1 normals. It returns false until the rock
   * model has loaded, and then until every row of every cell has been walked.
   *
   * Per vertex, in this order: one draw decides whether the vertex is
   * considered; vertices closer than 0.5 m or further than 20 m from the road
   * edge are dropped; a second draw thins them out with distance
   * (`rand < roadProximity / 20`); on concave ground a third draw drops a
   * share of them; steep ground is dropped. A rock's scale is 0.4 .. 0.9,
   * halved towards the road, and it sinks `0.15 * scale` metres, plus up to
   * 0.16 m more further than 4 m from the road. The original falls through
   * with `undefined` on the last cell, which the caller treats like `false`.
   */
  override loadCustom1(): boolean {
    const rubble = this.offworld.rubble;
    if (!rubble.geoHasLoaded) return false;
    const genCell = this.genCell!;
    const { cellRes: h0, cellStep: T0 } = this.cfg;
    const posRand = OffWorldChunk.posRand!;
    const rotRand = OffWorldChunk.rotRand!;
    for (rock.x = genCell.genRow, rock.wx = genCell.worldX + rock.x * T0, rock.z = 0; rock.z < h0; rock.z += 2) {
      if (thinRand.next() > ROCK_SKIP_PROBABILITY) continue;
      rock.wz = genCell.worldZ + rock.z * T0;
      rock.sink = ROCK_BASE_SINK;
      rock.rp = this.getRoadProxFromCell(genCell, rock.x, rock.z);
      if (rock.rp < 0.5 || rock.rp > 20) continue;
      if (thinRand.next() < rock.rp / 20) continue;
      rock.cv = this.getCurvatureFromCell(genCell, rock.x, rock.z);
      if (rock.cv < 0 && -rock.cv * ROCK_CURVATURE_SCALE > thinRand.next()) continue;
      rock.st = this.getSteepnessFromCell(genCell, rock.x, rock.z);
      if (rock.st > ROCK_MAX_STEEPNESS) continue;
      rock.scale = scaleRand.next();
      if (rock.rp < 4) rock.scale *= 0.5 + (rock.rp / 4) * 0.5;
      else if (rock.rp > 4) rock.sink += ((rock.rp - 4) / 30) * ROCK_SINK_DISTANCE_FACTOR;
      rock.sink *= rock.scale;
      rock.wy = this.getHeightFromCell(genCell, rock.x, rock.z) - rock.sink;
      rubble.addInstance(
        rock.wx + posRand.next(),
        rock.wy,
        rock.wz + posRand.next(),
        rotRand.next(),
        rotRand.next(),
        rotRand.next(),
        rock.scale,
        this.downgradeIndex,
      );
    }
    genCell.genRow += 2;
    if (genCell.genRow < h0) return false;
    this.genCellIndex++;
    if (this.genCellIndex >= this.cellList.length) return true;
    this.genCell = this.cellList[this.genCellIndex]!;
    this.genCell.genRow = 0;
    return false;
  }
}
