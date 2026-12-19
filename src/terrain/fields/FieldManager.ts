import { BufferAttribute, BufferGeometry, Group, Mesh, Sphere, Vector3 } from "three";
import type { Material } from "three";
import { worldSettings } from "../../config/WorldSettings";
import { CycleFloat, CycleInt } from "../../core/Random";
import { coarseLookup, createCoarseLookup } from "../../road/RoadLookups";
import type { RoadNode } from "../../road/RoadNode";
import type { ClosestNode, IndexSegment, RoadTileIndex } from "../../road/TileIndex";
import { GradientNoise } from "../PerlinNoise";
import type { TreeDistribution } from "../TreeDistribution";
import type { FieldManagerLike, ImposterManager } from "../tiles/DevManagers";
import type { LoadQueue } from "../tiles/LoadQueue";
import { buildFieldLayout } from "./FieldLayout";
import type { FieldLayout } from "./FieldLayout";
import { FieldTileStore } from "./FieldTileStore";
import type { FieldTile, MidlineLookup } from "./FieldTileStore";
import {
  WALL_BASE_HALF,
  WALL_HEIGHT,
  WALL_SINK,
  WALL_TEXTURE_LENGTH,
  WALL_TOP_HALF,
  WALL_UV_BAND,
} from "./FieldWallMaterial";

/**
 * Field manager — the recovered `Gn`
 * (`SettingsManager.a31845d6.js:8380-9344`).
 *
 * One manager belongs to one Dev tile. It draws the walls of the authored
 * fields whose centre lies inside the tile, paints the field colour into the
 * tile's `fieldCol` vertex attribute, and flags the road nodes it runs beside
 * with `dswl` / `dswr` so the roadside wall generator can continue the field
 * wall along the road. Work is spread over three load stages
 * (`checkFieldInclusions` → `loadNextField` → `finalise`) that the tile's
 * `genCustom0` steps through, one field per call.
 *
 * What is shared between tiles lives in the module-level `FieldWorld` — the
 * layout, the field tile store and the inclusion noise, which a scene's
 * initialisation rebuilds (`n9.reset(ss)`) — and the cyclic random streams,
 * which are page-lifetime singletons advanced in generation order. The
 * fields' walls, trees and colours are a function of that order.
 *
 * The original hands its trees to `P0.addExtraTree`. The density map's own
 * method is a no-op returning `-1`, but the Dev terrain rebinds it to its own
 * in its constructor, so the walls and the road corridor grow real trees.
 */

/** Recovered `Dt`: a field node closer to the road than this is culled. */
const NODE_CLEARANCE = 15;
/** Recovered `Pe`: field-side trees stand this far beyond the wall line. */
const FIELD_TREE_OFFSET = 2;
/** Recovered `To`: the wall line stands this far beyond the road half-width. */
const WALL_VERGE = 2;
/** Recovered `a6`: the steepest cross slope a field may face. */
const GRADIENT_LIMIT = 2;
/** Recovered `ki`: lowest node height a field may have. */
const MIN_HEIGHT = 15;
/** Recovered `e6`: highest node height a field may have. */
const MAX_HEIGHT = 220;
/** Recovered `i6`: steepest height range / radius a field may have. */
const MAX_GRADE = 0.7;
/** Recovered `Ui`: the inclusion score a field must reach. */
const MIN_PROBABILITY = 0.5;
/** Recovered `Oi`: fields in tree cover denser than this are skipped. */
const MAX_TREE_DENSITY = 0.15;

/** Recovered `x3`, `f5`, `z7`, `_n`, `c5`, `Fe`, `jn`, `Fn`. */
interface FieldStreams {
  /** `x3`: whether a field-side tree stands further out. */
  far: CycleFloat;
  /** `f5`: tree rotation. */
  rotation: CycleFloat;
  /** `z7`: tree scale. */
  scale: CycleFloat;
  /** `_n`: tree type. */
  type: CycleFloat;
  /** `c5`: tree model variant. */
  variant: CycleInt;
  /** `Fe`: placement probability and offset. */
  placement: CycleFloat;
  /** `jn`: field colour. */
  offset: CycleFloat;
  /** `Fn`: tree density of a field node. */
  treeDensity: CycleFloat;
}

/**
 * Recovered `x3`, `f5`, `z7`, `_n`, `c5`, `Fe`, `jn`, `Fn`
 * (`SettingsManager.a31845d6.js:8365-8377`): module-level singletons that live
 * for the page and are never reset.
 *
 * `x3` takes the World store's seed as it stands when this module is
 * evaluated. That is the store's random default (`Ka`,
 * `DevMidlineGenerator.7013ef99.js:4838-4846`), because the address bar's
 * share code is only loaded afterwards, by the settings manager
 * (`w0.load(L6, …)`, `SettingsManager.a31845d6.js:34576-34578`). A share code
 * therefore fixes the road and the terrain, while the far stream — the grass
 * test, the bush test and the gorse sink of every chunk's sprite pass, and
 * the scale of the field-side trees — starts from a new random seed on every
 * page load.
 */
const streams: FieldStreams = {
  far: new CycleFloat(worldSettings.get("seed"), 251),
  rotation: new CycleFloat("rot", 31, Math.PI * 2),
  scale: new CycleFloat("scale", 41, 0.8, -0.7),
  type: new CycleFloat("type", 51),
  variant: new CycleInt("var", 39, 4),
  placement: new CycleFloat("placement", 101),
  offset: new CycleFloat("offset", 41, 1.8, 0.9),
  treeDensity: new CycleFloat("treeDensity"),
};

export interface FieldWorld {
  layout: FieldLayout;
  store: FieldTileStore;
  /** Recovered `wn`: the inclusion noise. */
  noise: GradientNoise;
  streams: FieldStreams;
  /** Recovered `Ge`: trees per metre at full density. */
  treeCountScale: number;
  /** Recovered `He`: the field manager id counter. */
  nextId: number;
  /**
   * Recovered `P0.addExtraTree` / `P0.removeExtraTree`. The density map's own
   * methods are a no-op (`return -1`); the Dev terrain rebinds them to its own
   * in its constructor (`SettingsManager.a31845d6.js:14997-15000`), and the
   * field manager holds `this.addTree = P0.addExtraTree` (`:8421`).
   */
  addExtraTree: (x: number, y: number, z: number, r: number, s: number, t: number, v: number, d?: number) => number;
  removeExtraTree: (x: number, z: number, index: number) => void;
}

let world: FieldWorld | null = null;

/** Recovered `n9.reset(ss)`: the layout, the field tile store and the inclusion noise. */
export function resetFieldWorld(terrainTileSize: number, fieldTileSize = 1000): FieldWorld {
  world = {
    layout: buildFieldLayout(fieldTileSize),
    store: new FieldTileStore(fieldTileSize, terrainTileSize),
    // Recovered `wn = new n({depth: 1, resolution: 2, offset: 0.5})`
    // (`SettingsManager.a31845d6.js:7819`): no seed key, so the noise class's
    // default seed `"a"` applies.
    noise: new GradientNoise({ depth: 1, resolution: 2, offset: 0.5 }),
    streams,
    treeCountScale: 0.1,
    nextId: 0,
    addExtraTree: () => -1,
    removeExtraTree: () => {},
  };
  return world;
}

export function getFieldWorld(): FieldWorld {
  if (!world) throw new Error("Field world has not been initialised");
  return world;
}

/** Recovered `x0`: the terrain the fields stand on. */
export interface FieldTerrain {
  getXZ(x: number, z: number): number;
  getRoadsideHeight(x: number, z: number, node: RoadNode, fine: boolean): number;
}

export interface FieldContext {
  /** Recovered `B0`: terrain tile edge length. */
  tileSize: number;
  /** Recovered `g0`: the road's half-width. */
  roadWidth: number;
  /** Recovered `X.detail`. */
  detail: number;
  /** Recovered `V3`: number of tree types. */
  treeTypeCount: number;
  /** Recovered `ct`: fields on. */
  enabled: boolean;
  /** Recovered `t6`: field colours on. */
  coloursEnabled: boolean;
  /** Recovered `P0`: the tree density map. */
  treeDistribution: TreeDistribution;
  /** Recovered `U1`: the per-tile midline index. */
  tileIndex: RoadTileIndex;
  /** Recovered `V`: the job scheduler. */
  loadQueue: LoadQueue;
  terrain: FieldTerrain;
  /** Recovered `I`: the road, for `fineTail`. */
  road: { readonly fineTail: RoadNode | null };
  /** Recovered `N8` / `Ei`. */
  materials: { lod1: Material; lod0: Material };
}

interface Point {
  x: number;
  y: number;
  z: number;
}

interface ExtraTreeRef {
  wx: number;
  wz: number;
  i: number;
}

interface FieldToDraw {
  ft: FieldTile;
  fi: number;
}

/** Recovered `s.wallNormal`. */
const wallNormal = new Vector3();
/** Recovered `s.vertCount`: the vertex the next wall section is stitched to. */
let vertCount = 0;
/**
 * Recovered `s.nodeLookup`. The original's scratch object outlives a call, so
 * a culled node whose lookup was cached reads the last uncached lookup; the
 * reconstruction keeps the same module-level slot.
 */
let scratchNodeLookup: ClosestNode | null = null;

export class FieldManager implements FieldManagerLike {
  readonly container = new Group();
  readonly wallsMesh: Mesh<BufferGeometry, Material>;
  id = 0;
  prevID = -1;
  geo: BufferGeometry = new BufferGeometry();
  posArr: number[] = [];
  uvArr: number[] = [];
  shadowArr: number[] = [];
  index0: number[] = [];
  index1: number[] = [];
  index: number[] = [];
  fieldTiles: FieldTile[] = [];
  extraTrees: ExtraTreeRef[] = [];
  curLod = 0;
  indexSegments: IndexSegment[] | undefined = undefined;
  lastSeenNodeIndex: number | null = null;
  ready = false;
  loadStageIndex = 0;
  bounds = { minX: 0, minZ: 0, maxX: 0, maxZ: 0 };
  geoBounds = {
    minX: Number.MAX_SAFE_INTEGER,
    maxX: -Number.MAX_SAFE_INTEGER,
    minY: Number.MAX_SAFE_INTEGER,
    maxY: -Number.MAX_SAFE_INTEGER,
    minZ: Number.MAX_SAFE_INTEGER,
    maxZ: -Number.MAX_SAFE_INTEGER,
  };
  didRegenerate = false;
  fieldNeedsReset = false;
  fieldResetRow = 0;
  fieldsToDraw: FieldToDraw[] = [];
  loadFieldIndex = 0;
  loadFieldTileIndex = 0;
  tx = 0;
  tz = 0;
  wx = 0;
  wz = 0;

  private pi = 0;
  private ui = 0;
  private si = 0;
  private imposterManager: ImposterManager | undefined;
  private readonly fieldAttribute: BufferAttribute;
  private readonly fieldArray: Float32Array;
  private readonly rowSize: number;
  private readonly loadStages: Array<() => boolean>;

  constructor(
    private readonly ctx: FieldContext,
    private readonly setFieldColour: (x: number, z: number, value: number) => void,
    imposters: ImposterManager,
    fieldAttribute: BufferAttribute,
  ) {
    this.wallsMesh = new Mesh();
    this.container.add(this.wallsMesh);
    this.container.matrixAutoUpdate = false;
    this.wallsMesh.matrixAutoUpdate = false;
    this.imposterManager = imposters;
    this.fieldAttribute = fieldAttribute;
    this.fieldArray = fieldAttribute.array as Float32Array;
    this.rowSize = Math.round(Math.sqrt(this.fieldArray.length));
    this.loadStages = [
      this.checkFieldInclusions.bind(this),
      this.loadNextField.bind(this),
      this.finalise.bind(this),
    ];
    getFieldWorld().treeCountScale = ctx.detail > 2 ? 0.25 : ctx.detail * 0.1;
  }

  /**
   * Recovered `P0.addExtraTree`: the density map's own method returns `-1`,
   * but the Dev terrain rebinds it to `Zr.addExtraTree`, which forwards to the
   * tile standing at the tree and returns its imposter index (or `-1` when no
   * tile covers the point yet).
   */
  private readonly addTree = (
    x: number,
    y: number,
    z: number,
    r: number,
    s: number,
    t: number,
    v: number,
    d?: number,
  ): number => getFieldWorld().addExtraTree(x, y, z, r, s, t, v, d);

  /** Recovered `P0.removeExtraTree`. */
  private readonly removeTree = (x: number, z: number, i: number): void => {
    getFieldWorld().removeExtraTree(x, z, i);
  };

  /** Recovered `init(tx, tz)`. Returns true when fields are disabled. */
  init(tx: number, tz: number): boolean {
    const w = getFieldWorld();
    this.id = w.nextId++;
    if (w.nextId > 1000) w.nextId = 0;
    this.tx = tx;
    this.tz = tz;
    this.wx = tx * this.ctx.tileSize;
    this.wz = tz * this.ctx.tileSize;
    if (!this.ctx.enabled) {
      this.ready = true;
      this.container.visible = false;
      this.loadStageIndex = this.loadStages.length;
      return true;
    }
    this.container.visible = true;
    this.fieldTiles = w.store.getFieldTilesForTile(this.wx, this.wz);
    this.loadFieldTileIndex = 0;
    this.ready = false;
    this.loadStageIndex = 0;
    this.fieldsToDraw.length = 0;
    this.loadFieldIndex = 0;
    this.extraTrees.length = 0;
    this.bounds.minX = this.wx;
    this.bounds.maxX = this.wx + this.ctx.tileSize;
    this.bounds.minZ = this.wz;
    this.bounds.maxZ = this.wz + this.ctx.tileSize;
    this.initGeometry();
    this.curLod = 0;
    this.lastSeenNodeIndex = null;
    this.indexSegments = this.ctx.tileIndex.getSegmentsForTile(tx, tz);
    if (this.indexSegments) this.lastSeenNodeIndex = this.indexSegments[0]!.tail.i;
    return false;
  }

  /** Recovered `reinit()`: rebuilds the geometry after the road index changed. */
  private reinit(): void {
    if (!this.ready) {
      console.warn("FieldManager: Trying to reinitialise a tile while it's still generating");
      return;
    }
    console.warn("FieldManager: Re-initialising tile ", this.tx, this.tz);
    for (const tree of this.extraTrees) this.removeTree(tree.wx, tree.wz, tree.i);
    this.extraTrees.length = 0;
    this.prevID = this.id;
    this.id = getFieldWorld().nextId++;
    this.loadStageIndex = 1;
    this.fieldNeedsReset = false;
    if (this.ctx.coloursEnabled) {
      this.fieldNeedsReset = true;
      this.fieldResetRow = 0;
    }
    this.loadFieldIndex = 0;
    this.ready = false;
    this.bounds.minX = this.wx;
    this.bounds.maxX = this.wx + this.ctx.tileSize;
    this.bounds.minZ = this.wz;
    this.bounds.maxZ = this.wz + this.ctx.tileSize;
    this.initGeometry();
    this.didRegenerate = true;
    this.indexSegments = this.ctx.tileIndex.getSegmentsForTile(this.tx, this.tz);
    this.lastSeenNodeIndex = -10;
    if (this.indexSegments) this.lastSeenNodeIndex = this.indexSegments[0]!.tail.i;
    this.ctx.loadQueue.addJob(this.load.bind(this));
  }

  /** Recovered `initGeometry()`. */
  private initGeometry(): void {
    if (this.geo) this.geo.dispose();
    this.geo = new BufferGeometry();
    this.geo.computeBoundingSphere = () => {};
    this.geo.boundingSphere = new Sphere();
    this.posArr.length = 0;
    this.pi = 0;
    this.uvArr.length = 0;
    this.ui = 0;
    this.shadowArr.length = 0;
    this.si = 0;
    this.index0.length = 0;
    this.index1.length = 0;
    this.index = [];
  }

  /** Recovered `resetField()`: clears one row of the tile's field colours. */
  private resetField(): boolean {
    const r0 = this.rowSize;
    for (let i = 0; i < r0; i++) this.fieldArray[this.fieldResetRow * r0 + i] = 0;
    this.fieldResetRow++;
    if (this.fieldResetRow >= r0) this.fieldNeedsReset = false;
    return false;
  }

  /** Recovered `load()`: one step of the current stage; true once finished. */
  load(): boolean {
    if (this.loadStageIndex >= this.loadStages.length) return true;
    if (this.fieldNeedsReset) {
      this.resetField();
      return false;
    }
    if (this.loadStages[this.loadStageIndex]!()) {
      this.loadStageIndex++;
      if (this.loadStageIndex >= this.loadStages.length) this.ready = true;
    }
    return this.ready;
  }

  /** Recovered `display()`. */
  display(): void {
    if (this.ctx.enabled) this.checkRegenerate();
  }

  /** Recovered `upgrade()`. */
  upgrade(): void {
    if (!this.ctx.enabled) return;
    this.curLod = 1;
    if (!this.ready) return;
    this.wallsMesh.material = this.ctx.materials.lod1;
    this.geo.setDrawRange(0, this.index.length);
    this.checkRegenerate();
  }

  /** Recovered `downgrade()`. */
  downgrade(): void {
    if (!this.ctx.enabled || !this.geo) return;
    this.curLod = 0;
    if (!this.ready) return;
    this.wallsMesh.material = this.ctx.materials.lod0;
    this.geo.setDrawRange(0, this.index0.length);
  }

  /** Recovered `checkRegenerate()`. */
  private checkRegenerate(): void {
    if (!this.indexSegments) this.indexSegments = this.ctx.tileIndex.getSegmentsForTile(this.tx, this.tz);
    if (this.indexSegments && this.lastSeenNodeIndex != this.indexSegments[0]!.tail.i) {
      console.warn(
        "FIELDS: Index segments changed since generation, last seen " +
          this.lastSeenNodeIndex +
          ", tail " +
          this.indexSegments[0]!.tail.i,
      );
      this.reinit();
    }
  }

  /** Recovered `retire()`. */
  retire(): void {
    if (!this.ctx.enabled) return;
    getFieldWorld().store.untouchFieldTiles(this.fieldTiles);
    this.fieldTiles.length = 0;
    this.fieldsToDraw.length = 0;
    this.extraTrees.length = 0;
    this.imposterManager = undefined;
    this.geo.dispose();
    this.ready = true;
  }

  /** Recovered `destroy()`. */
  destroy(): void {
    this.container.clear();
    this.geo.dispose();
    this.posArr.length = 0;
    this.uvArr.length = 0;
    this.shadowArr.length = 0;
    this.index0.length = 0;
    this.index1.length = 0;
    this.index.length = 0;
    this.fieldTiles.length = 0;
    this.extraTrees.length = 0;
    this.indexSegments = undefined;
    this.imposterManager = undefined;
  }

  /** Recovered `getTreeDensity(height)`. */
  private getTreeDensity(height: number): number {
    const tr = getFieldWorld().streams.treeDensity.next();
    if (tr < 0.2) return 0;
    if (height < 150) return 0.5 + tr * 0.5;
    if (height < 300) return (0.5 + tr * 0.5) * ((height - 150) / 150);
    return 0;
  }

  /** Recovered `getTreeType()`. */
  private getTreeType(): number {
    return this.ctx.treeTypeCount > 1 && getFieldWorld().streams.type.next() < 0.25 ? 1 : 0;
  }

  /**
   * Recovered `makeNodeShadow(node, side, value)`: raises the node's fake
   * shadow and spreads it over the fine nodes of the two spans it touches.
   */
  private makeNodeShadow(node: RoadNode, side: number, value: number): void {
    const fineTail = this.ctx.road.fineTail;
    if (side > 0) {
      node.shadowLeft = Math.max(node.shadowLeft ?? 0, value);
      if (fineTail && node.i > fineTail.i) return;
      if (node.prev && node.prev.fs) {
        let nsn = node.prev.nextFine;
        const nsfs = node.prev.fs + 1;
        for (let nsi = 1; nsi < nsfs; nsi++) {
          if (!nsn) break;
          const nsl = nsi / nsfs;
          nsn.shadowLeft = node.shadowLeft * nsl + node.prev.shadowLeft * (1 - nsl);
          nsn = nsn.nextFine;
        }
      }
      if (node.fs) {
        let nsn = node.nextFine;
        const nsfs = node.fs + 1;
        for (let nsi = 1; nsi < nsfs; nsi++) {
          if (!nsn) break;
          const nsl = nsi / nsfs;
          nsn.shadowLeft = node.next!.shadowLeft * nsl + node.shadowLeft * (1 - nsl);
          nsn = nsn.nextFine;
        }
      }
    } else {
      node.shadowRight = Math.max(node.shadowRight ?? 0, value);
      if (fineTail && node.i > fineTail.i) return;
      if (node.prev && node.prev.fs) {
        let nsn = node.prev.nextFine;
        const nsfs = node.prev.fs + 1;
        for (let nsi = 1; nsi < nsfs; nsi++) {
          if (!nsn) break;
          const nsl = nsi / nsfs;
          nsn.shadowRight = node.shadowRight * nsl + node.prev.shadowRight * (1 - nsl);
          nsn = nsn.nextFine;
        }
      }
      if (node.fs) {
        let nsn = node.nextFine;
        const nsfs = node.fs + 1;
        for (let nsi = 1; nsi < nsfs; nsi++) {
          if (!nsn) break;
          const nsl = nsi / nsfs;
          nsn.shadowRight = node.next!.shadowRight * nsl + node.shadowRight * (1 - nsl);
          nsn = nsn.nextFine;
        }
      }
    }
  }

  /**
   * Recovered `checkFieldInclusions()`: decides which fields of one field tile
   * this terrain tile draws. True once every field tile has been checked.
   */
  private checkFieldInclusions(): boolean {
    if (!this.fieldTiles.length) return true;
    const { layout } = getFieldWorld();
    const ft = this.fieldTiles[this.loadFieldTileIndex]!;
    let fi = -1;
    for (const f of layout.fields) {
      fi++;
      if (ft.drawnFields[fi]) continue;
      const fx = f.center.x + ft.wx;
      if (fx < this.bounds.minX || fx > this.bounds.maxX) continue;
      const fz = f.center.z + ft.wz;
      if (fz < this.bounds.minZ || fz > this.bounds.maxZ) continue;
      if (this.ctx.treeDistribution.densityAt(fx, fz) > MAX_TREE_DENSITY) continue;
      let maxHeight = -Number.MAX_SAFE_INTEGER;
      let minHeight = Number.MAX_SAFE_INTEGER;
      for (const ni of f.nodes) {
        let nh = ft.nodeHeights[ni];
        if (!nh) {
          const nn = layout.nodes[ni]!;
          nh = this.ctx.terrain.getXZ(ft.wx + nn.x, ft.wz + nn.z);
          ft.nodeHeights[ni] = nh;
          ft.nodeTreeDensities[ni] = this.getTreeDensity(nh);
        }
        if (nh > maxHeight) maxHeight = nh;
        if (nh < minHeight) minHeight = nh;
      }
      const grade = (maxHeight - minHeight) / f.radius;
      const density = this.ctx.treeDistribution.densityAt(fx, fz);
      const avgHeight = (minHeight + maxHeight) / 2;
      const heightQuality = 1 - avgHeight / MAX_HEIGHT;
      const gradeQuality = 1 - grade / MAX_GRADE;
      const noiseQuality = getFieldWorld().noise.getXZ(ft.wx + f.center.x, ft.wz + f.center.z);
      const prob = (noiseQuality + (heightQuality + gradeQuality) / 2) / 2;
      const included =
        minHeight >= MIN_HEIGHT && maxHeight <= MAX_HEIGHT && grade <= MAX_GRADE && prob >= MIN_PROBABILITY;
      if (!included) continue;
      ft.drawnFields[fi] = true;
      this.fieldsToDraw.push({ ft, fi });
    }
    this.loadFieldTileIndex++;
    return this.loadFieldTileIndex >= this.fieldTiles.length;
  }

  /**
   * Recovered `loadNextField()`: draws one field — its walls, the trees along
   * them, the road nodes it flags and its colour. True once every field of the
   * tile has been drawn.
   */
  private loadNextField(): boolean {
    const { layout, streams } = getFieldWorld();
    const ctx = this.ctx;
    const fieldToDraw = this.fieldsToDraw[this.loadFieldIndex];
    if (!fieldToDraw) return true;
    const fieldMeta = fieldToDraw.ft;
    const field = layout.fields[fieldToDraw.fi]!;
    const centreX = fieldMeta.wx + field.center.x;
    const centreZ = fieldMeta.wz + field.center.z;
    const wallDist = ctx.roadWidth + WALL_VERGE;
    const midlineLookup = ctx.tileIndex.getClosestNodeForTile(
      this.tx,
      this.tz,
      centreX,
      centreZ,
      field.radius + wallDist + 10,
    );
    const closeToRoad =
      midlineLookup != null || ctx.tileIndex.isCloseToRoad(this.tx, this.tz, centreX, centreZ, field.radius + 50);
    let overlapsRoad = false;
    let firstCloseNode: RoadNode | null = null;
    let lastCloseNode: RoadNode | null = null;
    let fieldSide = 0;

    if (midlineLookup) {
      const n = midlineLookup.n;
      // `1` when the field is on the node's `+n` (right) side, `-1` on the left.
      fieldSide = (n.p.x - centreX) * n.n.x + (n.p.z - centreZ) * n.n.z < 0 ? -1 : 1;
      let culledNodeCount = 0;
      let culledNodeIndex = -1;
      let invalidGradient = false;
      for (const nn of field.nodes) {
        let nnl: MidlineLookup | undefined = fieldMeta.nodeMidlineLookup[nn];
        if (!nnl) {
          scratchNodeLookup = ctx.tileIndex.getClosestNodeForTile(
            this.tx,
            this.tz,
            fieldMeta.wx + layout.nodes[nn]!.x,
            fieldMeta.wz + layout.nodes[nn]!.z,
            field.radius,
          );
          if (!scratchNodeLookup) scratchNodeLookup = midlineLookup;
          nnl = coarseLookup(
            fieldMeta.wx + layout.nodes[nn]!.x,
            fieldMeta.wz + layout.nodes[nn]!.z,
            scratchNodeLookup.n,
            createCoarseLookup(),
          );
          fieldMeta.nodeMidlineLookup[nn] = nnl;
        }
        if (nnl.s != fieldSide || nnl.d < NODE_CLEARANCE) {
          culledNodeCount++;
          culledNodeIndex = scratchNodeLookup!.n.i;
        } else {
          if (!firstCloseNode || nnl.n.i < firstCloseNode.i) firstCloseNode = nnl.n;
          if (!lastCloseNode || nnl.n.i > lastCloseNode.i) lastCloseNode = nnl.n;
        }
        if ((fieldSide < 0 && nnl.n.g < -GRADIENT_LIMIT) || (fieldSide > 0 && nnl.n.g > GRADIENT_LIMIT)) {
          invalidGradient = true;
        }
      }
      if (culledNodeCount == 0 || invalidGradient) {
        this.loadFieldIndex++;
        return false;
      }
      if (
        culledNodeCount == 1 &&
        (culledNodeIndex > lastCloseNode!.i + 5 || culledNodeIndex < firstCloseNode!.i - 5)
      ) {
        this.loadFieldIndex++;
        return false;
      }

      // Count how often the road, offset to the field's side by the road
      // margin, crosses the field's bounds: more than two crossings (or an
      // entry and exit through the same edge) means the road cuts the field.
      const roadMargin = fieldSide * (ctx.roadWidth + 2);
      let nn: RoadNode | null = firstCloseNode;
      let inside = false;
      let inout = 0;
      let firstEntry: RoadNode | null = null;
      let firstEntrySide = -1;
      let lastExit: RoadNode | null = null;
      let lastExitSide = -1;
      while (nn && nn.i <= lastCloseNode!.i) {
        let nnx = nn.p.x - roadMargin * nn.n.x - fieldMeta.wx;
        let nnz = nn.p.z - roadMargin * nn.n.z - fieldMeta.wz;
        if (nnx < field.bounds.nx || nnx > field.bounds.xx || nnz < field.bounds.nz || nnz > field.bounds.xz) {
          if (inside) {
            if (!lastExit) {
              lastExit = nn;
              lastExitSide = nnx < field.bounds.nx ? 1 : nnx > field.bounds.xx ? 2 : nnz < field.bounds.nz ? 3 : nnz > field.bounds.xz ? 4 : -1;
            }
            inout++;
          }
          inside = false;
        } else {
          if (!inside) {
            if (!firstEntry) {
              firstEntry = nn;
              const prev = nn.prev;
              if (prev != null && prev.prev) {
                nnx = prev.prev.p.x - fieldMeta.wx;
                nnz = prev.prev.p.z - fieldMeta.wz;
                firstEntrySide =
                  nnx < field.bounds.nx ? 1 : nnx > field.bounds.xx ? 2 : nnz < field.bounds.nz ? 3 : nnz > field.bounds.xz ? 4 : -1;
              }
            }
            inout++;
          }
          inside = true;
        }
        nn = nn.next;
        if (nn && nn.da < 0.1 && nn.da > -0.1) nn = nn.next;
      }
      if (inout > 2 || (firstEntrySide == lastExitSide && firstEntrySide > 0)) {
        this.loadFieldIndex++;
        return false;
      }
    }

    const fieldBounds = { minX: ctx.tileSize, maxX: 0, minZ: ctx.tileSize, maxZ: 0 };
    firstCloseNode = null;
    lastCloseNode = null;
    for (const w of field.walls) {
      const drawnBy = fieldMeta.drawnWalls[w];
      if (drawnBy !== undefined && drawnBy >= 0 && drawnBy !== this.prevID) continue;
      let roadIntersection = false;
      const wall = layout.walls[w]!;
      let wallLength = wall.l;
      const na = layout.nodes[wall.na]!;
      const nb = layout.nodes[wall.nb]!;
      const treesA = fieldMeta.nodeTreeDensities[wall.na]!;
      const treesB = fieldMeta.nodeTreeDensities[wall.nb]!;
      let pa: Point = {
        x: fieldMeta.wx + na.x - this.wx,
        y: fieldMeta.nodeHeights[wall.na]!,
        z: fieldMeta.wz + na.z - this.wz,
      };
      let pb: Point = {
        x: fieldMeta.wx + nb.x - this.wx,
        y: fieldMeta.nodeHeights[wall.nb]!,
        z: fieldMeta.wz + nb.z - this.wz,
      };
      let roadsideNode = 0;
      let nal: MidlineLookup | undefined;
      let nbl: MidlineLookup | undefined;
      if (midlineLookup) {
        nal = fieldMeta.nodeMidlineLookup[wall.na]!;
        nbl = fieldMeta.nodeMidlineLookup[wall.nb]!;
        if (nal.s != fieldSide || nal.d < NODE_CLEARANCE) {
          roadIntersection = true;
          roadsideNode = 0;
          overlapsRoad = true;
          if (
            nbl.s != fieldSide ||
            nbl.d < NODE_CLEARANCE ||
            ((!firstCloseNode || nbl.n.i < firstCloseNode.i) && nbl.s == fieldSide && (firstCloseNode = nbl.n),
            (!lastCloseNode || nbl.n.i > lastCloseNode.i) && nbl.s == fieldSide && (lastCloseNode = nbl.n),
            nbl.drawn === true)
          ) {
            continue;
          }
          pa = { x: nbl.n.p.x, y: nbl.n.p.y, z: nbl.n.p.z };
          pa.x -= nbl.n.n.x * (wallDist + WALL_TOP_HALF) * nbl.s;
          pa.z -= nbl.n.n.z * (wallDist + WALL_TOP_HALF) * nbl.s;
          pa.y = ctx.terrain.getRoadsideHeight(pa.x, pa.z, nbl.n, false);
          pa.x -= this.wx;
          pa.z -= this.wz;
          pb = {
            x: fieldMeta.wx + nb.x - this.wx,
            y: fieldMeta.nodeHeights[wall.nb]!,
            z: fieldMeta.wz + nb.z - this.wz,
          };
          wallLength = Math.sqrt((pb.x - pa.x) * (pb.x - pa.x) + (pb.z - pa.z) * (pb.z - pa.z));
          nbl.drawn = true;
          this.makeWallPillar(pa, nbl.n.n, ctx.treeDistribution.densityAt(pa.x + this.wx, pa.z + this.wz));
        } else if (nbl.s != fieldSide || nbl.d < NODE_CLEARANCE) {
          roadIntersection = true;
          roadsideNode = 1;
          overlapsRoad = true;
          if (
            nal.s != fieldSide ||
            nal.d < NODE_CLEARANCE ||
            ((!firstCloseNode || nal.n.i < firstCloseNode.i) && nal.s == fieldSide && (firstCloseNode = nal.n),
            (!lastCloseNode || nal.n.i > lastCloseNode.i) && nal.s == fieldSide && (lastCloseNode = nal.n),
            nal.drawn === true)
          ) {
            continue;
          }
          pb = { x: nal.n.p.x, y: nal.n.p.y, z: nal.n.p.z };
          pb.x -= nal.n.n.x * (wallDist + WALL_TOP_HALF) * nal.s;
          pb.z -= nal.n.n.z * (wallDist + WALL_TOP_HALF) * nal.s;
          pb.y = ctx.terrain.getRoadsideHeight(pb.x, pb.z, nal.n, false);
          pb.x -= this.wx;
          pb.z -= this.wz;
          pa = {
            x: fieldMeta.wx + na.x - this.wx,
            y: fieldMeta.nodeHeights[wall.na]!,
            z: fieldMeta.wz + na.z - this.wz,
          };
          wallLength = Math.sqrt((pb.x - pa.x) * (pb.x - pa.x) + (pb.z - pa.z) * (pb.z - pa.z));
          nal.drawn = true;
          this.makeWallPillar(pb, nal.n.n, ctx.treeDistribution.densityAt(pb.x + this.wx, pb.z + this.wz));
        }
      }

      wallNormal.set(pa.z - pb.z, 0, pb.x - pa.x).normalize();
      let shadow = 0;
      if (roadIntersection) shadow = ctx.treeDistribution.densityAt(pa.x + this.wx, pa.z + this.wz);
      this.makeWallPoint(pa, 0, true, shadow);
      const pointCount = closeToRoad
        ? roadIntersection
          ? Math.max(0, Math.floor((wallLength - 1) / 2)) + 1
          : Math.max(0, Math.floor((wallLength - 4) / 8)) + 1
        : Math.max(0, Math.floor((wallLength - 10) / 20)) + 1;
      let tpi = 0;
      let tpy = pa.y;
      const distPerPoint = wallLength / pointCount;
      shadow = 0;
      for (let pi = 1; pi < pointCount; pi++) {
        const pl = pi / pointCount;
        const pli = 1 - pl;
        let pll = 100;
        if (roadIntersection && wallLength > 15) {
          pll = roadsideNode == 0 ? pl * wallLength : pli * wallLength;
          if (pll > 30) {
            if (pi % 4 != 0) continue;
          } else if (pll > 15 && pi % 2 != 0) {
            continue;
          }
        }
        const px = pa.x * pli + pb.x * pl;
        const pz = pa.z * pli + pb.z * pl;
        shadow = roadIntersection ? ctx.treeDistribution.densityAt(px + this.wx, pz + this.wz) : 0;
        let py: number;
        if (roadIntersection && (wallLength <= 20 || pll <= 20)) {
          const t = px + this.wx;
          const e = pz + this.wz;
          const da = (t - nal!.n.p.x) ** 2 + (e - nal!.n.p.z) ** 2;
          const db = (t - nbl!.n.p.x) ** 2 + (e - nbl!.n.p.z) ** 2;
          py = da < db ? ctx.terrain.getRoadsideHeight(t, e, nal!.n, false) : ctx.terrain.getRoadsideHeight(t, e, nbl!.n, false);
        } else {
          py = ctx.terrain.getXZ(px + this.wx, pz + this.wz);
        }
        const distSinceLast = (pi - tpi) * distPerPoint;
        const treeDensity = pli * treesA + pl * treesB;
        const densityScale = 1 + treeDensity / 2;
        const treesToAdd = Math.round(getFieldWorld().treeCountScale * treeDensity * distSinceLast);
        for (let tta = 0; tta < treesToAdd; tta++) {
          if (streams.placement.next() > treeDensity) continue;
          if (roadIntersection && pll < 2) continue;
          const ttal = tta / treesToAdd;
          const s = streams.scale.next() * densityScale;
          let sink = 3 * s;
          if (roadIntersection && pll < 30) sink *= 0.25 + pll / 45;
          const y = this.getTreeType();
          if (y == 1) sink /= 2;
          const offset = 1 + streams.placement.next();
          const twx = px + this.wx + wallNormal.x * offset - wallNormal.z * ttal * distSinceLast;
          const twz = pz + this.wz + wallNormal.z * offset + wallNormal.x * ttal * distSinceLast;
          const i = this.addTree(twx, tpy * ttal + py * (1 - ttal) - sink, twz, streams.rotation.next(), s, y, streams.variant.next());
          if (i >= 0) this.extraTrees.push({ wx: twx, wz: twz, i });
        }
        tpi = pi;
        tpy = py;
        this.makeWallPoint({ x: px, y: py, z: pz }, (wallLength / WALL_TEXTURE_LENGTH) * pl, false, shadow);
      }
      this.makeWallPoint(pb, wallLength / WALL_TEXTURE_LENGTH, false, shadow);
      this.index1.push(vertCount, vertCount + 2, vertCount + 1);
      this.index1.push(vertCount, vertCount + 3, vertCount + 2);
      if (!roadIntersection) fieldMeta.drawnWalls[w] = this.id;
      this.geoBounds.maxX = Math.max(this.geoBounds.maxX, pa.x, pb.x);
      this.geoBounds.minX = Math.min(this.geoBounds.minX, pa.x, pb.x);
      this.geoBounds.maxY = Math.max(this.geoBounds.maxY, pa.y, pb.y);
      this.geoBounds.minY = Math.min(this.geoBounds.minY, pa.y, pb.y);
      this.geoBounds.maxZ = Math.max(this.geoBounds.maxZ, pa.z, pb.z);
      this.geoBounds.minZ = Math.min(this.geoBounds.minZ, pa.z, pb.z);
      fieldBounds.minX = Math.min(fieldBounds.minX, pa.x, pb.x);
      fieldBounds.maxX = Math.max(fieldBounds.maxX, pa.x, pb.x);
      fieldBounds.minZ = Math.min(fieldBounds.minZ, pa.z, pb.z);
      fieldBounds.maxZ = Math.max(fieldBounds.maxZ, pa.z, pb.z);
    }

    if (overlapsRoad && firstCloseNode && lastCloseNode) {
      const tda = this.getTreeDensity(firstCloseNode.p.y);
      const tdb = this.getTreeDensity(lastCloseNode.p.y);
      const firstIndex = firstCloseNode.i;
      const lastIndex = lastCloseNode.i;
      const nodeDif = lastIndex - firstIndex;
      // The original relies on `next` never being null inside the road's
      // generated span; the non-null assertions keep that assumption explicit.
      let an: RoadNode = firstCloseNode;
      while (nodeDif < 100 && an.i < lastIndex) {
        if (fieldSide > 0) {
          if (an.dswl) {
            an = an.next!;
            continue;
          }
          an.dswl = -wallDist;
        } else {
          if (an.dswr) {
            an = an.next!;
            continue;
          }
          an.dswr = wallDist;
        }
        if (an.i > firstIndex) {
          const tdl = (an.i - firstIndex) / nodeDif;
          const treeDensity = tdb * tdl + tda * (1 - tdl);
          const densityScale = 1 + treeDensity / 2;
          const treesToAdd = Math.round(getFieldWorld().treeCountScale * treeDensity * 8);
          let treeCount = 0;
          let treeNode: RoadNode = an;
          for (let tta = 0; tta < treesToAdd; tta++) {
            if (tta > 0 && an.fs && an.fs > 2) {
              if (treeNode.nextFine!.i != an.next!.i) {
                treeNode = treeNode.nextFine!;
                if (an.fs > 3 && treeNode.nextFine!.i != an.next!.i) {
                  treeNode = treeNode.nextFine!;
                  if (an.fs > 4 && treeNode.nextFine!.i != an.next!.i) treeNode = treeNode.nextFine!;
                }
              } else {
                break;
              }
            }
            if (streams.placement.next() > treeDensity) continue;
            const ttal = tta / treesToAdd;
            let s = streams.scale.next() * densityScale;
            if (streams.far.next() < 0.04) s *= 1.25;
            const y = this.getTreeType();
            if (y == 1 && s > 1.5) s = 1.5;
            const sink = s + streams.placement.next();
            if (!an.fs || an.fs < 3) {
              const twx = an.p.x - an.n.x * fieldSide * (wallDist + FIELD_TREE_OFFSET) + an.n.z * ttal * 10;
              const twz = an.p.z - an.n.z * fieldSide * (wallDist + FIELD_TREE_OFFSET) - an.n.x * ttal * 10;
              const i = this.addTree(
                twx,
                an.p.y * (1 - ttal) + an.next!.p.y * ttal - sink,
                twz,
                streams.rotation.next(),
                s,
                y,
                streams.variant.next(),
                treeDensity / 2,
              );
              if (i >= 0) {
                this.extraTrees.push({ wx: twx, wz: twz, i });
                treeCount++;
              }
            } else {
              const twx = treeNode.p.x - an.n.x * fieldSide * (wallDist + FIELD_TREE_OFFSET);
              const twz = treeNode.p.z - an.n.z * fieldSide * (wallDist + FIELD_TREE_OFFSET);
              const i = this.addTree(
                twx,
                treeNode.p.y - sink,
                twz,
                streams.rotation.next(),
                s,
                y,
                streams.variant.next(),
                treeDensity / 2,
              );
              if (i >= 0) {
                this.extraTrees.push({ wx: twx, wz: twz, i });
                treeCount++;
              }
            }
          }
          if (treeCount > 0) this.makeNodeShadow(an, fieldSide, Math.min(1, treeCount / 2));
        }
        an = an.next!;
      }
    }

    const overlapsBoundary =
      fieldBounds.minX < 0 ||
      fieldBounds.maxX > ctx.tileSize ||
      fieldBounds.minZ < 0 ||
      fieldBounds.maxZ > ctx.tileSize;
    if (!overlapsRoad && !overlapsBoundary && ctx.coloursEnabled) {
      const fieldCol = streams.offset.next();
      for (let x = fieldBounds.minX + 1; x < fieldBounds.maxX - 1; x += 10) {
        for (let z = fieldBounds.minZ + 1; z < fieldBounds.maxZ - 1; z += 10) {
          if (x < 0 || z < 0 || x > ctx.tileSize || z > ctx.tileSize) continue;
          this.setFieldColour(x + this.wx, z + this.wz, fieldCol);
        }
      }
    }
    this.loadFieldIndex++;
    return this.loadFieldIndex >= this.fieldsToDraw.length;
  }

  /**
   * Recovered `makeWallPoint(p, u, end, shadow)`: one wall cross-section —
   * base outer, top outer, top inner, base inner. A section is stitched to
   * the previous one; an `end` section closes the wall with two cap quads.
   */
  private makeWallPoint(p: Point, u: number, end: boolean, shadow: number): void {
    const s = Math.sqrt(shadow) * 1.5;
    if (end) {
      vertCount = this.pi / 3;
      this.index1.push(vertCount, vertCount + 1, vertCount + 2);
      this.index1.push(vertCount, vertCount + 2, vertCount + 3);
    } else {
      const v = vertCount;
      this.index0.push(v, v + 5, v + 1);
      this.index0.push(v, v + 4, v + 5);
      this.index1.push(v + 1, v + 6, v + 2);
      this.index1.push(v + 1, v + 5, v + 6);
      this.index1.push(v + 2, v + 7, v + 3);
      this.index1.push(v + 2, v + 6, v + 7);
      vertCount += 4;
    }
    const nx = wallNormal.x;
    const nz = wallNormal.z;
    this.posArr[this.pi++] = p.x + WALL_BASE_HALF * nx;
    this.posArr[this.pi++] = p.y - WALL_SINK;
    this.posArr[this.pi++] = p.z + WALL_BASE_HALF * nz;
    this.uvArr[this.ui++] = u;
    this.uvArr[this.ui++] = 0;
    this.shadowArr[this.si++] = s;
    this.posArr[this.pi++] = p.x + WALL_TOP_HALF * nx;
    this.posArr[this.pi++] = p.y - WALL_SINK + WALL_HEIGHT;
    this.posArr[this.pi++] = p.z + WALL_TOP_HALF * nz;
    this.uvArr[this.ui++] = u;
    this.uvArr[this.ui++] = WALL_UV_BAND;
    this.shadowArr[this.si++] = s;
    this.posArr[this.pi++] = p.x - WALL_TOP_HALF * nx;
    this.posArr[this.pi++] = p.y - WALL_SINK + WALL_HEIGHT;
    this.posArr[this.pi++] = p.z - WALL_TOP_HALF * nz;
    this.uvArr[this.ui++] = u;
    this.uvArr[this.ui++] = 1 - WALL_UV_BAND;
    this.shadowArr[this.si++] = s;
    this.posArr[this.pi++] = p.x - WALL_BASE_HALF * nx;
    this.posArr[this.pi++] = p.y - WALL_SINK;
    this.posArr[this.pi++] = p.z - WALL_BASE_HALF * nz;
    this.uvArr[this.ui++] = u;
    this.uvArr[this.ui++] = 1;
    this.shadowArr[this.si++] = s;
  }

  /**
   * Recovered `makeWallPillar(p, normal, shadow)`: the square pier that closes
   * a wall where it meets the road, half sunk into the ground.
   */
  private makeWallPillar(p: Point, normal: { x: number; z: number }, shadow: number): void {
    const s = Math.sqrt(shadow) * 1.5;
    const nxb = normal.x * WALL_BASE_HALF;
    const nzb = normal.z * WALL_BASE_HALF;
    const nxt = normal.x * WALL_TOP_HALF;
    const nzt = normal.z * WALL_TOP_HALF;
    const y = p.y - WALL_SINK / 2;
    vertCount = this.pi / 3;
    const pos = this.posArr;
    let pi = this.pi;
    pos[pi++] = p.x - nxb - nzb;
    pos[pi++] = y;
    pos[pi++] = p.z - nzb + nxb;
    pos[pi++] = p.x - nxt - nzt;
    pos[pi++] = y + WALL_HEIGHT;
    pos[pi++] = p.z - nzt + nxt;
    pos[pi++] = p.x + nxb - nzb;
    pos[pi++] = y;
    pos[pi++] = p.z + nzb + nxb;
    pos[pi++] = p.x + nxt - nzt;
    pos[pi++] = y + WALL_HEIGHT;
    pos[pi++] = p.z + nzt + nxt;
    pos[pi++] = p.x + nxb + nzb;
    pos[pi++] = y;
    pos[pi++] = p.z + nzb - nxb;
    pos[pi++] = p.x + nxt + nzt;
    pos[pi++] = y + WALL_HEIGHT;
    pos[pi++] = p.z + nzt - nxt;
    pos[pi++] = p.x - nxb + nzb;
    pos[pi++] = y;
    pos[pi++] = p.z - nzb - nxb;
    pos[pi++] = p.x - nxt + nzt;
    pos[pi++] = y + WALL_HEIGHT;
    pos[pi++] = p.z - nzt - nxt;
    pos[pi++] = p.x - nxt + nzt;
    pos[pi++] = y + WALL_HEIGHT;
    pos[pi++] = p.z - nzt - nxt;
    this.pi = pi;
    const uv = this.uvArr;
    let ui = this.ui;
    uv[ui++] = 0;
    uv[ui++] = 0;
    uv[ui++] = 0;
    uv[ui++] = WALL_UV_BAND - 0.1;
    uv[ui++] = 0.08;
    uv[ui++] = 0;
    uv[ui++] = 0.08;
    uv[ui++] = WALL_UV_BAND - 0.1;
    uv[ui++] = 0;
    uv[ui++] = 0;
    uv[ui++] = 0;
    uv[ui++] = WALL_UV_BAND - 0.1;
    uv[ui++] = 0.08;
    uv[ui++] = 0;
    uv[ui++] = 0.08;
    uv[ui++] = WALL_UV_BAND - 0.1;
    uv[ui++] = 0;
    uv[ui++] = WALL_UV_BAND;
    this.ui = ui;
    const sh = this.shadowArr;
    let si = this.si;
    for (let i = 0; i < 9; i++) sh[si++] = s;
    this.si = si;
    const v = vertCount;
    this.index1.push(
      v, v + 3, v + 1,
      v, v + 2, v + 3,
      v + 2, v + 5, v + 3,
      v + 2, v + 4, v + 5,
      v + 4, v + 7, v + 5,
      v + 4, v + 6, v + 7,
      v + 6, v + 1, v + 7,
      v + 6, v, v + 1,
      v + 1, v + 3, v + 8,
      v + 3, v + 5, v + 8,
    );
  }

  /** Recovered `finalise()`: uploads the wall geometry and picks the LOD. */
  private finalise(): boolean {
    this.ready = true;
    if (this.wallsMesh.geometry) this.wallsMesh.geometry.dispose();
    if (this.didRegenerate) {
      this.imposterManager?.finalise();
      this.fieldAttribute.needsUpdate = true;
      this.didRegenerate = false;
    }
    this.wallsMesh.geometry = this.geo;
    this.geo.setAttribute("position", new BufferAttribute(new Float32Array(this.posArr), 3));
    this.geo.setAttribute("uv", new BufferAttribute(new Float32Array(this.uvArr), 2));
    this.geo.setAttribute("shadow", new BufferAttribute(new Float32Array(this.shadowArr), 1));
    this.index = this.index0.concat(this.index1);
    this.geo.setIndex(this.index);
    if (this.curLod == 1) this.upgrade();
    else this.downgrade();
    if (this.posArr.length) {
      const bx = this.geoBounds.maxX - this.geoBounds.minX;
      const by = this.geoBounds.maxY - this.geoBounds.minY;
      const bz = this.geoBounds.maxZ - this.geoBounds.minZ;
      const sphere = this.geo.boundingSphere!;
      sphere.center.x = (this.geoBounds.maxX + this.geoBounds.minX) / 2;
      sphere.center.y = (this.geoBounds.maxY + this.geoBounds.minY) / 2;
      sphere.center.z = (this.geoBounds.maxZ + this.geoBounds.minZ) / 2;
      sphere.radius = Math.sqrt(bx * bx + by * by + bz * bz) / 2;
    }
    return true;
  }
}
