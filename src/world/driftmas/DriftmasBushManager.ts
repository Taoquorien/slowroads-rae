import {
  BufferGeometry,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  Object3D,
} from "three";
import type { Group, Material } from "three";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";
import { SpriteInstance, SpriteManager } from "../../terrain/vegetation/SpriteManager";
import type { SpriteRoad } from "../../terrain/vegetation/SpriteManager";
import { DRIFTMAS_BUSH_MODEL_URL } from "./DriftmasBushModel";

/**
 * The Driftmas bush manager and its instance class — the recovered `k1` /
 * `G3` and `bo` / `ot` (`SettingsManager.a31845d6.js:19903-20003`).
 *
 * The instance is the Hills bush instance with its own prototype mesh, which
 * is the OBJ embedded in the original bundle as `Io`. The model loads
 * asynchronously, so a bush is only meshed on the first `addBush` and the
 * manager queues bushes until the prototype exists.
 */

/** Recovered `Z4` (the chunk's export `B`): bushes per instance. */
export const DRIFTMAS_BUSH_COUNT = 4e3;

const bushObject = new Object3D();
bushObject.rotation.order = "XZY";
const bushLoader = new OBJLoader();

/** Recovered `k1` (`G3`). */
export class DriftmasBushInstance extends SpriteInstance {
  /** `undefined` before the first instance, `null` while loading. */
  static protoGeo: BufferGeometry | null | undefined;

  private matrixNeedsUpdate = false;
  private hasInit = false;
  private instanceVariant!: InstancedBufferAttribute;
  private instanceNormal!: InstancedBufferAttribute;
  private instanceShadow!: InstancedBufferAttribute;

  constructor(
    maxCount: number,
    name: string,
    road: SpriteRoad,
    private readonly material: Material,
  ) {
    super(maxCount, name, road);
    if (DriftmasBushInstance.protoGeo === undefined) DriftmasBushInstance.makeProtoGeo();
  }

  override init(parent?: Group): void {
    this.parent = parent;
    if (!this.hasInit || !parent || !DriftmasBushInstance.protoGeo) return;
    const protoGeo = DriftmasBushInstance.protoGeo;
    const mesh = new InstancedMesh(protoGeo.clone(), this.material, this.maxCount);
    mesh.matrixAutoUpdate = false;
    const attribute = (name: string, size: number): InstancedBufferAttribute => {
      const attr = new InstancedBufferAttribute(new Float32Array(this.maxCount * size), size);
      attr.setUsage(DynamicDrawUsage);
      mesh.geometry.setAttribute(name, attr);
      return attr;
    };
    this.instanceVariant = attribute("variant", 1);
    this.instanceNormal = attribute("groundNormal", 3);
    this.instanceShadow = attribute("shadow", 1);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    parent.add(mesh);
    this.mesh = mesh;
    this.reset();
    this.postInit();
  }

  addBush(
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    rotation: number,
    scale: number,
    shadow: number,
    retireIndex: number,
    variant = 0,
  ): void {
    if (!this.hasInit) {
      this.hasInit = true;
      this.init(this.parent);
    }
    if (this.curIndex == 0) {
      this.matrixNeedsUpdate = true;
      this.ox = x;
      this.oz = z;
    }
    if (retireIndex > this.retireIndex) this.retireIndex = retireIndex;
    bushObject.position.set(x - this.ox, y, z - this.oz);
    const i3 = this.curIndex * 3;
    this.instanceNormal.array[i3] = nx;
    this.instanceNormal.array[i3 + 1] = ny;
    this.instanceNormal.array[i3 + 2] = nz;
    this.instanceShadow.array[this.curIndex] = shadow;
    this.instanceVariant.array[this.curIndex] = variant;
    bushObject.rotation.y = rotation;
    bushObject.scale.set(scale, scale, scale);
    bushObject.updateMatrix();
    this.mesh.setMatrixAt(this.curIndex, bushObject.matrix);
    this.curIndex++;
    this.isFull = this.curIndex >= this.maxCount;
    this.updateBounds(x - this.ox, y, z - this.oz);
  }

  override update(): void {
    if (!this.hasInit) return;
    this.instanceNormal.needsUpdate = true;
    this.instanceShadow.needsUpdate = true;
    this.instanceVariant.needsUpdate = true;
    if (this.matrixNeedsUpdate) {
      this.matrixNeedsUpdate = false;
      this.mesh.position.x = this.ox;
      this.mesh.position.z = this.oz;
      this.mesh.updateMatrix();
    }
    super.update();
  }

  override destroy(): void {
    if (DriftmasBushInstance.protoGeo) DriftmasBushInstance.protoGeo.dispose();
    if (this.mesh) this.mesh.geometry.dispose();
  }

  static makeProtoGeo(): void {
    if (DriftmasBushInstance.protoGeo !== undefined) return;
    DriftmasBushInstance.protoGeo = null;
    bushLoader.load(DRIFTMAS_BUSH_MODEL_URL, (group) => {
      const first = group.children[0] as { geometry?: BufferGeometry } | undefined;
      if (!first?.geometry) return;
      first.geometry.computeBoundingSphere();
      DriftmasBushInstance.protoGeo = first.geometry;
    });
  }
}

/** `addBush(x, y, z, nx, ny, nz, rotation, scale, shadow, retireIndex, variant)`. */
type BushArgs = [number, number, number, number, number, number, number, number, number, number, number];

/** Recovered `bo` (`ot`). */
export class DriftmasBushManager extends SpriteManager<DriftmasBushInstance> {
  private bushesAwaiting: BushArgs[] | undefined = [];
  /** Queues bushes until the bush model has loaded, then adds them directly. */
  addBush: (...args: BushArgs) => void = this.addBushLoading;

  constructor(road: SpriteRoad, material: Material, meshCount = 3, name = "bush") {
    super((count, n) => new DriftmasBushInstance(count, n, road, material), road, meshCount, name);
  }

  private addBushLoading(...args: BushArgs): void {
    const awaiting = this.bushesAwaiting;
    if (!awaiting) return;
    awaiting.push(args);
    if (DriftmasBushInstance.protoGeo) {
      this.addBush = this.addBushLive;
      for (const queued of awaiting) this.addBush(...queued);
      delete this.bushesAwaiting;
    }
  }

  private addBushLive(...args: BushArgs): void {
    this.curInstance.addBush(...args);
    this.checkCycleInstances();
  }
}
