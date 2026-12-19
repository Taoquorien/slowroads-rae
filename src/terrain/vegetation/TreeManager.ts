import { DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Object3D, Sphere } from "three";
import type { BufferGeometry, Material } from "three";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";

/**
 * Near (3D) tree manager — the recovered `V8` (`s2`).
 *
 * Evidence: `SettingsManager.a31845d6.js:10706-10941` (the class), `:11380-11405`
 * (the chunk's `customUpgrade` / `disposeTrees` calls) and `:15479-15483`
 * (`loadGraphicsSettings`: `s2.init(bM, bN, bO)`).
 *
 * The manager owns one instanced mesh per tree type and model variant. Models
 * load asynchronously by URL; until every one has arrived, trees are queued and
 * added in one go. Each tree gets a numeric name so the corridor chunk that
 * registered it can take it out again when the chunk is downgraded.
 */

/** One registered tree. `name` is the manager's handle for it. */
export interface TreeRecord {
  x: number;
  y: number;
  z: number;
  /** Model rotation around Y. */
  r: number;
  /** Model scale. */
  s: number;
  /** Tree type (0 broadleaf, 1 conifer). */
  t: number;
  /** Model variant inside the type. */
  v: number;
  /** Fake-shadow density passed to the tree shader. */
  d?: number;
  /** The name `addTree` returned; `null` when the instance was at capacity. */
  name?: number | null;
}

/** A corridor chunk whose trees the manager may dispose when it runs out of room. */
export interface TreeChunk {
  readonly id: number;
  disposeTrees(): void;
}

type TreeInstancedMesh = InstancedMesh<BufferGeometry, Material> & { instanceDensity: InstancedBufferAttribute };

interface TreeInstancePool {
  readonly mesh: TreeInstancedMesh;
  readonly freeNames: number[];
  readonly nameToIndex: (number | undefined)[];
  readonly indexToName: (number | undefined)[];
  curIndex: number;
  ready: boolean;
}

const loader = new OBJLoader();
const dummy = new Object3D();
const scratchA = new Matrix4();
const scratchB = new Matrix4();

/** Recovered `m5`: bumped on every `init` so stale model loads can be ignored. */
let generation = 0;

export class TreeManager {
  readonly container = new Group();
  private instances: (TreeInstancePool | null)[][] = [];
  private instancesHaveInit = false;
  private readonly loadQueue: Array<{ tree: TreeRecord; autoUpdate: boolean }> = [];
  private readonly activeChunks: TreeChunk[] = [];
  private ready = false;
  private updateWhenReady = false;
  private treeObjects: string[][] = [];
  private treeMaterials: Material[] = [];
  private instanceSize = 0;

  /**
   * Recovered `addTree`: queues trees until the models have loaded, then adds
   * them directly. The chunk stores whatever this returns as the tree's name.
   */
  addTree: (tree: TreeRecord, autoUpdate?: boolean) => number | null | undefined = this.addTreeNotReady;

  constructor() {
    this.container.renderOrder = 10;
    this.container.matrixAutoUpdate = false;
  }

  /** Recovered `init(treeObjects, treeMaterials, instanceSize)`. */
  init(treeObjects: string[][], treeMaterials: Material[], instanceSize: number): void {
    this.reset();
    this.treeObjects = treeObjects;
    this.treeMaterials = treeMaterials;
    this.instanceSize = instanceSize;
    this.loadQueue.length = 0;
    this.ready = false;
    this.container.visible = true;
    this.initInstances(generation++);
  }

  /**
   * Recovered `reset()`. Like the original this only detaches the meshes; their
   * geometries stay allocated until the next `init` replaces them.
   */
  reset(): void {
    this.activeChunks.length = 0;
    this.container.clear();
    this.container.visible = false;
  }

  private initInstances(gen: number): void {
    this.instances.length = 0;
    this.instancesHaveInit = false;
    for (let t = 0; t < this.treeObjects.length; t++) {
      const treeObject = this.treeObjects[t]!;
      const row: (TreeInstancePool | null)[] = [];
      this.instances.push(row);
      for (let r = 0; r < treeObject.length; r++) {
        row.push(null);
        loader.load(treeObject[r]!, (group) => {
          if (gen !== generation - 1) return;
          const first = group.children[0] as { geometry?: BufferGeometry } | undefined;
          if (!first?.geometry) {
            console.warn("NearTreeManager: tree model contains no mesh", treeObject[r]);
            return;
          }
          const mesh = new InstancedMesh(first.geometry, this.treeMaterials[t]!, this.instanceSize) as TreeInstancedMesh;
          this.container.add(mesh);
          mesh.frustumCulled = false;
          mesh.renderOrder = 10;
          mesh.instanceMatrix.setUsage(DynamicDrawUsage);
          const density = new InstancedBufferAttribute(new Float32Array(this.instanceSize), 1);
          density.setUsage(DynamicDrawUsage);
          mesh.geometry.setAttribute("density", density);
          mesh.instanceDensity = density;
          mesh.boundingSphere = new Sphere();
          mesh.computeBoundingSphere = () => {};
          mesh.receiveShadow = false;
          row[r] = { mesh, freeNames: [], nameToIndex: [], indexToName: [], curIndex: 0, ready: true };
          this.onInstanceReady();
        });
      }
    }
    this.instancesHaveInit = true;
  }

  private onInstanceReady(): void {
    if (!this.instancesHaveInit) return;
    for (const row of this.instances) {
      for (const instance of row) {
        if (!instance || !instance.ready) return;
      }
    }
    this.onReady();
  }

  private onReady(): void {
    this.ready = true;
    this.addTree = this.addTreeReady;
    if (this.loadQueue.length) {
      for (const queued of this.loadQueue) this.addTree(queued.tree, queued.autoUpdate);
      this.loadQueue.length = 0;
    }
    if (this.updateWhenReady) this.update();
  }

  /** Uploads one instance's buffers (or every instance's) and sets the draw counts. */
  update(instance: TreeInstancePool | null = null): void {
    if (!this.ready) {
      this.updateWhenReady = true;
      return;
    }
    if (instance) {
      instance.mesh.instanceMatrix.needsUpdate = true;
      instance.mesh.instanceDensity.needsUpdate = true;
      instance.mesh.count = instance.curIndex;
      return;
    }
    let type = 0;
    for (const row of this.instances) {
      let variant = 0;
      for (const pool of row) {
        if (!pool) {
          throw new Error(`NearTreeManager: failed update instance ${variant} of type ${type}, ready is ${this.ready}`);
        }
        if (pool.curIndex !== pool.mesh.count) {
          pool.mesh.instanceMatrix.needsUpdate = true;
          pool.mesh.instanceDensity.needsUpdate = true;
          pool.mesh.count = pool.curIndex;
        }
        variant++;
      }
      type++;
    }
  }

  registerChunk(chunk: TreeChunk): void {
    this.activeChunks.push(chunk);
  }

  unregisterChunk(chunk: TreeChunk): void {
    if (this.activeChunks.length && chunk.id == this.activeChunks[0]!.id) this.activeChunks.shift();
  }

  private addTreeNotReady(tree: TreeRecord, autoUpdate = true): undefined {
    this.loadQueue.push({ tree, autoUpdate });
    return undefined;
  }

  /**
   * Recovered `addTreeReady`. At capacity the oldest registered chunks give
   * their trees up; if that does not free room the tree is skipped. The name is
   * only returned to the caller, never written back onto the tree, exactly as
   * in the original.
   */
  private addTreeReady(tree: TreeRecord, autoUpdate = true): number | null {
    const pool = this.instances[tree.t]?.[tree.v];
    if (!pool) {
      throw new Error(`NearTreeManager: No tree instance for type and variant ${tree.t}, ${tree.v}`);
    }
    if (pool.curIndex >= this.instanceSize - 1) {
      console.warn("Near tree instance at capacity; not able to draw");
      while (this.activeChunks.length && pool.curIndex >= this.instanceSize - 1) {
        const chunk = this.activeChunks.shift()!;
        console.warn("Disposing trees from active chunk", chunk.id);
        chunk.disposeTrees();
        console.log("New instance index ", pool.curIndex, this.instanceSize - 1);
      }
      if (pool.curIndex >= this.instanceSize - 1) return null;
    }
    const name = pool.freeNames.length ? pool.freeNames.pop()! : pool.curIndex;
    if (pool.nameToIndex[name]) {
      console.error("Name ", name, " is already assigned to index ", pool.nameToIndex[name]);
      return null;
    }
    dummy.position.set(tree.x, tree.y, tree.z);
    dummy.rotation.y = tree.r;
    dummy.scale.set(tree.s, tree.s, tree.s);
    dummy.updateMatrix();
    pool.nameToIndex[name] = pool.curIndex;
    pool.indexToName[pool.curIndex] = name;
    pool.mesh.setMatrixAt(pool.curIndex, dummy.matrix);
    pool.mesh.instanceDensity.array[pool.curIndex] = tree.d ?? 0;
    pool.curIndex++;
    if (autoUpdate) this.update(pool);
    return name;
  }

  /** Removes a tree by name, moving the last tree of the instance into its slot. */
  removeTree(name: number | null | undefined, type: number, variant: number, update = true): void {
    if (name == null) return;
    const pool = this.instances[type]?.[variant];
    if (!pool) {
      throw new Error(`NearTreeManager: Failed to remove tree with type, variant ${type}, ${variant}`);
    }
    const index = pool.nameToIndex[name];
    if (index === undefined || index >= pool.curIndex) return;
    const last = pool.curIndex - 1;
    if (index != last) {
      pool.mesh.getMatrixAt(index, scratchA);
      pool.mesh.getMatrixAt(last, scratchB);
      pool.mesh.setMatrixAt(index, scratchB);
      pool.mesh.instanceDensity.array[index] = pool.mesh.instanceDensity.array[last]!;
    }
    const movedName = pool.indexToName[last];
    if (movedName !== undefined) pool.nameToIndex[movedName] = index;
    pool.indexToName[index] = movedName;
    pool.indexToName[last] = undefined;
    pool.nameToIndex[name] = undefined;
    pool.freeNames.push(name);
    pool.curIndex--;
    if (update) this.update(pool);
  }
}
