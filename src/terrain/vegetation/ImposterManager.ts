import {
  BufferGeometry,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Object3D,
  Sphere,
} from "three";
import type { BufferAttribute, Material } from "three";
import { TREE_MODEL_OFFSET } from "../TreeDistribution";
import { reportTerrainIssue } from "../tiles/TerrainShared";

/**
 * Tree imposter mesh and manager — the recovered `se` (mesh) and `w2` / `Bn`
 * (manager and its tree subclass).
 *
 * Evidence: `SettingsManager.a31845d6.js:9346-9502` (`B8` base, `se` mesh,
 * `Zn`), `:9503-9665` (`w2`, `Bn`) and
 * `:9666-9938` (the tile's calls into them). The
 * dispose helper `an` is `DevMidlineGenerator.7013ef99.js:6175-6197`.
 *
 * Every tile owns one manager. It keeps two buckets of instanced quads — LOD 0
 * (always visible) and LOD 1 (only visible while the tile is upgraded) — and a
 * pool of spare meshes per label that retired tiles hand back.
 */

/** Recovered `an`: disposes the geometry of every mesh under `object`, then clears it. */
export function disposeObjectTree(object: Object3D): void {
  for (const child of object.children) disposeObjectTree(child);
  const withMesh = object as Object3D & { mesh?: Object3D };
  if (withMesh.mesh) disposeMeshGeometry(withMesh.mesh);
  const withGeometry = object as Object3D & { geometry?: BufferGeometry };
  if (withGeometry.geometry) disposeGeometry(withGeometry.geometry);
  object.clear();
}

/** Recovered `av`. */
function disposeMeshGeometry(mesh: Object3D): void {
  const withGeometry = mesh as Object3D & { geometry?: BufferGeometry };
  if (withGeometry.geometry) disposeGeometry(withGeometry.geometry);
}

/** Recovered `on`: frees the geometry and drops its attributes and index. */
function disposeGeometry(geometry: BufferGeometry): void {
  geometry.dispose();
  for (const name of Object.keys(geometry.attributes)) geometry.deleteAttribute(name);
  const withIndex = geometry as { index?: BufferAttribute | null };
  if (withIndex.index) delete withIndex.index;
}

/** The calls the manager makes on a pooled mesh (the original's `B8` plus the tree extras). */
export interface ImposterMesh {
  readonly container: Group;
  readonly id: number;
  readonly maxCount: number;
  isFull: boolean;
  reset(): void;
  setBoundingSphere(sphere: Sphere): void;
  addInstance(matrix: Matrix4, variant: number, orientation: number, type?: number, dissolve?: number): void;
  hideInstance(index: number): void;
  prepCellInstance(index: number, y: number, show: boolean): void;
  finalise(): void;
  finaliseChunk(): void;
  retire(): void;
  destroy(): void;
}

let nextMeshId = 0;
const scratchMatrix = new Matrix4();

/**
 * Recovered `se`: one instanced billboard quad per imposter.
 *
 * The quad is 11 m tall and one quarter of the atlas wide; `variant` picks the
 * atlas column, `orientation` the view, `type` the atlas (`map` / `mapB`) and
 * `dissolve` fades the imposter out where the 3D tree takes over.
 */
export class TreeImposterMesh implements ImposterMesh {
  /** Recovered `se.protoGeo` (Dev/Hills): 11 m tall (`e5 = 11`), built once and cloned per mesh. */
  static readonly protoGeo: BufferGeometry = TreeImposterMesh.makeProtoGeo(11);

  readonly container = new Group();
  readonly id = nextMeshId++;
  readonly maxCount: number;
  readonly treeMesh: InstancedMesh<BufferGeometry, Material>;
  isFull = false;
  private curIndex = 0;
  private readonly instanceVariant: InstancedBufferAttribute;
  private readonly instanceOrientation: InstancedBufferAttribute;
  private readonly instanceDissolve: InstancedBufferAttribute;
  private readonly instanceType: InstancedBufferAttribute;
  private readonly instanceMatrix: InstancedBufferAttribute;

  constructor(maxCount: number, material: Material, protoGeo: BufferGeometry = TreeImposterMesh.protoGeo) {
    this.maxCount = maxCount;
    this.container.matrixAutoUpdate = false;
    const mesh = new InstancedMesh(protoGeo.clone(), material, maxCount);
    mesh.renderOrder = 20;
    const attribute = (name: string, size: number): InstancedBufferAttribute => {
      const attr = new InstancedBufferAttribute(new Float32Array(maxCount * size), size);
      attr.setUsage(DynamicDrawUsage);
      mesh.geometry.setAttribute(name, attr);
      return attr;
    };
    this.instanceVariant = attribute("variant", 1);
    this.instanceOrientation = attribute("orientation", 1);
    this.instanceDissolve = attribute("dissolve", 1);
    this.instanceType = attribute("type", 1);
    this.instanceMatrix = mesh.instanceMatrix;
    this.instanceMatrix.setUsage(DynamicDrawUsage);
    // The tile's bounding sphere is pushed in from the manager.
    mesh.boundingSphere = new Sphere();
    mesh.computeBoundingSphere = () => {};
    mesh.geometry.computeBoundingSphere = () => {};
    this.treeMesh = mesh;
    this.container.add(mesh);
  }

  reset(): void {
    this.curIndex = 0;
    this.treeMesh.count = 0;
    this.isFull = false;
  }

  retire(): void {
    this.reset();
  }

  destroy(): void {
    this.container.clear();
    this.treeMesh.geometry.dispose();
  }

  setBoundingSphere(sphere: Sphere): void {
    const boundingSphere = this.treeMesh.boundingSphere;
    if (!boundingSphere) return;
    boundingSphere.center.copy(sphere.center);
    boundingSphere.radius = sphere.radius;
  }

  addInstance(matrix: Matrix4, variant: number, orientation: number, type = 0, dissolve = 0): void {
    if (this.isFull) return;
    this.treeMesh.setMatrixAt(this.curIndex, matrix);
    this.instanceVariant.array[this.curIndex] = variant;
    this.instanceOrientation.array[this.curIndex] = orientation;
    this.instanceType.array[this.curIndex] = type;
    this.instanceDissolve.array[this.curIndex] = dissolve;
    this.curIndex++;
    this.isFull = this.curIndex >= this.maxCount;
  }

  /** Parks the imposter far below the world. */
  hideInstance(index: number): void {
    this.treeMesh.getMatrixAt(index, scratchMatrix);
    scratchMatrix.setPosition(scratchMatrix.elements[12]!, -100000, scratchMatrix.elements[14]!);
    this.treeMesh.setMatrixAt(index, scratchMatrix);
    this.instanceMatrix.needsUpdate = true;
  }

  /** Moves the imposter onto the corridor mesh and sets its dissolve state. */
  prepCellInstance(index: number, y: number, show: boolean): void {
    this.treeMesh.getMatrixAt(index, scratchMatrix);
    scratchMatrix.setPosition(scratchMatrix.elements[12]!, y, scratchMatrix.elements[14]!);
    this.treeMesh.setMatrixAt(index, scratchMatrix);
    this.instanceDissolve.array[index] = show ? 1 : 0;
  }

  finalise(): void {
    this.instanceMatrix.needsUpdate = true;
    this.instanceVariant.needsUpdate = true;
    this.instanceOrientation.needsUpdate = true;
    this.instanceType.needsUpdate = true;
    this.instanceDissolve.needsUpdate = true;
    this.treeMesh.count = Math.min(this.maxCount, Math.max(0, this.curIndex));
    this.treeMesh.visible = this.treeMesh.count != 0;
  }

  finaliseChunk(): void {
    this.instanceMatrix.needsUpdate = true;
    this.instanceDissolve.needsUpdate = true;
  }

  /** `scale` is the quad's height in metres (recovered `e5 = 11` for `se`, `o5 = 10` for `ae`). */
  static makeProtoGeo(scale: number): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute(
      "position",
      new Float32BufferAttribute([-0.5, 0, 0, -0.5, 1, 0, 0.5, 1, 0, 0.5, 0, 0], 3),
    );
    // The minified build's UVs: the quad covers one atlas column (1/16 wide)
    // and one atlas row, inset by 0.002 at the top.
    geometry.setAttribute(
      "uv",
      new Float32BufferAttribute([0.0625, 0, 0.0625, 1 / 4 - 0.002, 0, 1 / 4 - 0.002, 0, 0], 2),
    );
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.scale(scale, scale, scale);
    return geometry;
  }
}

export type ImposterMeshFactory = () => ImposterMesh;

/** Pooled meshes per label (`I2`) and the factory each label was first created with (`w7`). */
const pools: Record<string, ImposterMesh[]> = {};
const factories: Record<string, ImposterMeshFactory> = {};

let nextManagerId = 0;
const scratchObject = new Object3D();

/**
 * Recovered `w2`: the per-tile imposter manager.
 *
 * Imposters are addressed by a single running index (`count`); `indexToLod`
 * and `rawIndexToLodIndex` map it to a bucket and a slot inside that bucket's
 * meshes. A bucket's current mesh is replaced by a fresh one as soon as it is
 * full, so a tile can hold any number of imposters in meshes of `maxCount`.
 */
export class ImposterManagerBase {
  readonly id = nextManagerId++;
  readonly instanceLabel: string;
  readonly container = new Group();
  readonly boundingSphere = new Sphere();
  meshes: ImposterMesh[] = [];
  /** Never set to `true` in the original, so `addImposter` never finalises on its own. */
  hasFinalised = false;
  count = 0;
  retired = true;
  curLod = 0;
  indexToLod: Record<number, number> = {};
  rawIndexToLodIndex: Record<number, number> = {};
  lodCounts: [number, number] = [0, 0];
  lodMeshes: [ImposterMesh[], ImposterMesh[]] = [[], []];
  curLodMesh: (ImposterMesh | null)[] = [null, null];

  constructor(meshClass: ImposterMeshFactory, label: string) {
    if (!(label in pools)) {
      pools[label] = [];
      factories[label] = meshClass;
    }
    this.instanceLabel = label;
    this.container.renderOrder = 20;
    this.container.matrixAutoUpdate = false;
  }

  /** Destroys every pooled mesh; the original calls this when a terrain is torn down. */
  static reset(): void {
    for (const label of Object.keys(pools)) {
      for (const mesh of pools[label]!) mesh.destroy();
      delete pools[label];
    }
  }

  protected static getInstance(label: string): ImposterMesh {
    const pool = pools[label];
    if (pool && pool.length) return pool.pop()!;
    return factories[label]!();
  }

  protected static returnInstance(mesh: ImposterMesh, label: string): void {
    mesh.retire();
    (pools[label] ||= []).push(mesh);
  }

  init(): void {
    this.retire();
    this.retired = false;
    this.indexToLod = {};
    this.rawIndexToLodIndex = {};
    this.lodCounts = [0, 0];
    this.curLod = 0;
    this.prepNextMesh(0);
    this.prepNextMesh(1);
  }

  protected prepNextMesh(lod = 0): void {
    const mesh = ImposterManagerBase.getInstance(this.instanceLabel);
    mesh.reset();
    this.container.add(mesh.container);
    this.lodMeshes[lod]!.push(mesh);
    mesh.setBoundingSphere(this.boundingSphere);
    this.curLodMesh[lod] = mesh;
    this.meshes.push(mesh);
    mesh.container.visible = lod == 0;
  }

  addImposter(
    x: number,
    y: number,
    z: number,
    scale: number,
    variant: number,
    rotation: number,
    type = 0,
    dissolve = 0,
    lod = 0,
  ): void {
    let mesh = this.curLodMesh[lod];
    if (!mesh) return;
    scratchObject.position.set(x, y, z);
    scratchObject.scale.set(scale, scale, scale);
    scratchObject.updateMatrix();
    if (mesh.isFull) {
      this.prepNextMesh(lod);
      mesh = this.curLodMesh[lod]!;
    }
    this.indexToLod[this.count] = lod;
    this.rawIndexToLodIndex[this.count] = this.lodCounts[lod]!;
    this.lodCounts[lod]!++;
    this.count++;
    mesh.addInstance(scratchObject.matrix, variant, rotation, type, dissolve);
    if (this.hasFinalised) this.finalise();
  }

  hideImposter(index: number): void {
    if (this.retired) return;
    const lod = this.indexToLod[index];
    const raw = this.rawIndexToLodIndex[index];
    const cur = lod === undefined ? undefined : this.curLodMesh[lod];
    if (lod === undefined || raw === undefined || !cur) {
      reportTerrainIssue(
        `IMPOSTERS: Failed to find mesh for count, index, lod, lodIndex ${this.count}, ${index}, ${lod}, ${raw}`,
      );
      return;
    }
    if (raw >= cur.maxCount) {
      this.lodMeshes[lod]![Math.floor(raw / cur.maxCount)]!.hideInstance(raw % cur.maxCount);
      return;
    }
    this.lodMeshes[lod]![0]!.hideInstance(raw);
  }

  setBoundingSphere(sphere: Sphere | null): void {
    if (!sphere) return;
    this.boundingSphere.center.copy(sphere.center);
    this.boundingSphere.radius = sphere.radius;
    for (const mesh of this.meshes) mesh.setBoundingSphere(this.boundingSphere);
  }

  finalise(): void {
    for (const mesh of this.meshes) mesh.finalise();
    if (this.curLod == 1) this.upgrade(true);
  }

  upgrade(force = false): void {
    if (!force && this.curLod == 1) return;
    this.curLod = 1;
    for (const mesh of this.lodMeshes[1]) mesh.container.visible = true;
  }

  downgrade(): void {
    if (this.curLod == 0) return;
    this.curLod = 0;
    for (const mesh of this.lodMeshes[1]) mesh.container.visible = false;
  }

  /**
   * Hands every mesh back to the pool. The original leaves the pooled meshes'
   * containers attached to this manager's container; they draw nothing
   * (`count` is 0 after `reset`) until a tile takes them back from the pool.
   */
  retire(): void {
    if (this.retired) return;
    while (this.meshes.length) {
      ImposterManagerBase.returnInstance(this.meshes.pop()!, this.instanceLabel);
    }
    this.curLodMesh.length = 0;
    this.lodMeshes[0].length = 0;
    this.lodMeshes[1].length = 0;
    this.count = 0;
    this.lodCounts = [0, 0];
    this.retired = true;
    this.indexToLod = {};
    this.rawIndexToLodIndex = {};
  }

  destroy(): void {
    this.meshes.length = 0;
    this.curLodMesh.length = 0;
    this.lodMeshes[0].length = 0;
    this.lodMeshes[1].length = 0;
    this.indexToLod = {};
    this.rawIndexToLodIndex = {};
    disposeObjectTree(this.container);
  }
}

/**
 * Recovered `ae` (`SettingsManager.a31845d6.js:19131-19250`): the Driftmas
 * tile's imposter mesh (`zo extends w2` pools it under the same `"tree"` label
 * as `se`). Identical to `se` except that `ae.protoGeo` is 10 m tall
 * (`o5 = 10`, `DriftmasMidlineGenerator.13fc1bad.js:5376`).
 */
export class DriftmasTreeImposterMesh extends TreeImposterMesh {
  static readonly protoGeo: BufferGeometry = TreeImposterMesh.makeProtoGeo(10);

  constructor(maxCount: number, material: Material) {
    super(maxCount, material, DriftmasTreeImposterMesh.protoGeo);
  }
}

/** Recovered `Bn`: the tree imposter manager, with the corridor-chunk hooks. */
export class TreeImposterManager extends ImposterManagerBase {
  /**
   * Recovered `prepCellTree(index, y, show, finalise)`: repositions the
   * imposter on the corridor mesh (`y - 0.3`) and sets its dissolve state.
   */
  prepCellTree(index: number, y: number, show: boolean, finalise: boolean): void {
    const lod = this.indexToLod[index];
    const raw = this.rawIndexToLodIndex[index];
    let mesh = lod === undefined ? undefined : this.lodMeshes[lod]?.[0];
    if (lod === undefined || raw === undefined || !mesh) {
      reportTerrainIssue(`IMPOSTERS: Failed to find mesh for tree, index, lod, lodIndex ${index}, ${lod}, ${raw}`);
      return;
    }
    let slot = raw;
    if (raw >= mesh.maxCount) {
      mesh = this.lodMeshes[lod]![Math.floor(raw / mesh.maxCount)]!;
      slot = raw % mesh.maxCount;
    }
    mesh.prepCellInstance(slot, y + TREE_MODEL_OFFSET, show);
    if (finalise) mesh.finaliseChunk();
  }

  finaliseChunk(): void {
    for (const mesh of this.meshes) mesh.finaliseChunk();
  }
}
