import {
  BufferGeometry,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Object3D,
  Sphere,
} from "three";
import type { Material } from "three";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";
import { BUSH_MODEL_URL } from "./BushModel";

/**
 * Grass and bush sprite tiers — the recovered `we` / `Ae` (manager and
 * instance base), `A4` / `or` (grass) and `O1` / `gr` (bush).
 *
 * Evidence: `SettingsManager.a31845d6.js:10945-11292`. The wiring is
 * `:15431-15433` (`container.add` of the three containers), `:15484-15489`
 * (`reset` / `init` / visibility in `loadGraphicsSettings`) and `:11392`
 * (`st.update(); at.update()` in the chunk's `customUpgrade`).
 *
 * A manager keeps three instances of a sprite type in a ring. The current
 * instance is filled instance by instance; when it is full it is finalised and
 * pushed to the back, and the front one — or a brand-new one when the front
 * one is still ahead of the vehicle — starts over. Instance positions are
 * stored relative to the first sprite's position so the matrices stay small.
 */

/** The midline state the sprites read (recovered `M_1`). */
export interface SpriteRoad {
  readonly vehicleIndex: number;
}

let nextInstanceId = 0;

/** Recovered `Ae`. */
export abstract class SpriteInstance {
  ox = 0;
  oz = 0;
  maxCount: number;
  curIndex = 0;
  mesh!: InstancedMesh<BufferGeometry, Material>;
  isFull = false;
  /** The vehicle index at which the chunk that owns the last sprite downgrades. */
  retireIndex = 0;
  readonly bounds = { minX: 0, maxX: 0, minY: 0, maxY: 0, minZ: 0, maxZ: 0 };
  readonly id: number;
  protected parent: Group | undefined;

  constructor(
    maxCount: number,
    readonly name: string,
    protected readonly road: SpriteRoad,
  ) {
    this.maxCount = maxCount;
    this.id = nextInstanceId++;
  }

  init(parent?: Group): void {
    this.curIndex = 0;
    if (parent) this.parent = parent;
    this.postInit();
  }

  /** The instance's bounding sphere is maintained by hand from the sprite bounds. */
  protected postInit(): void {
    this.mesh.computeBoundingSphere = () => {};
    this.mesh.boundingSphere = new Sphere();
  }

  protected updateBounds(x: number, y: number, z: number): void {
    const b = this.bounds;
    if (x > b.maxX) b.maxX = x;
    else if (x < b.minX) b.minX = x;
    if (y > b.maxY) b.maxY = y;
    else if (y < b.minY) b.minY = y;
    if (z > b.maxZ) b.maxZ = z;
    else if (z < b.minZ) b.minZ = z;
  }

  update(): void {
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.count = Math.min(this.maxCount, this.curIndex);
    this.updateBoundingSphere();
  }

  finalise(): void {
    this.update();
  }

  protected updateBoundingSphere(): void {
    const b = this.bounds;
    const dx = b.maxX - b.minX;
    const dy = b.maxY - b.minY;
    const dz = b.maxZ - b.minZ;
    const sphere = this.mesh.boundingSphere;
    if (!sphere) return;
    sphere.radius = Math.sqrt(dx * dx + dy * dy + dz * dz);
    sphere.center.set((b.maxX + b.minX) / 2, (b.maxY + b.minY) / 2, (b.maxZ + b.minZ) / 2);
  }

  reset(): void {
    this.isFull = false;
    this.curIndex = 0;
    this.retireIndex = this.road.vehicleIndex;
    const b = this.bounds;
    b.minX = Number.MAX_SAFE_INTEGER;
    b.maxX = -Number.MAX_SAFE_INTEGER;
    b.minY = Number.MAX_SAFE_INTEGER;
    b.maxY = -Number.MAX_SAFE_INTEGER;
    b.minZ = Number.MAX_SAFE_INTEGER;
    b.maxZ = -Number.MAX_SAFE_INTEGER;
  }

  destroy(): void {}
}

const grassObject = new Object3D();
grassObject.rotation.order = "XZY";

/** Recovered `A4`: one instanced crossed-card grass mesh. */
export class GrassInstance extends SpriteInstance {
  /** Recovered `A4.protoGeo`. */
  static readonly protoGeo: BufferGeometry = GrassInstance.makeProtoGeo();

  private matrixNeedsUpdate = false;
  private instanceNormal!: InstancedBufferAttribute;
  private instanceShadow!: InstancedBufferAttribute;
  private instanceRoadProx!: InstancedBufferAttribute;

  constructor(
    maxCount: number,
    name: string,
    road: SpriteRoad,
    private readonly material: Material,
  ) {
    super(maxCount, name, road);
  }

  override init(container: Group): void {
    const mesh = new InstancedMesh(GrassInstance.protoGeo.clone(), this.material, this.maxCount);
    mesh.matrixAutoUpdate = false;
    const attribute = (name: string, size: number): InstancedBufferAttribute => {
      const attr = new InstancedBufferAttribute(new Float32Array(this.maxCount * size), size);
      attr.setUsage(DynamicDrawUsage);
      mesh.geometry.setAttribute(name, attr);
      return attr;
    };
    this.instanceNormal = attribute("groundNormal", 3);
    this.instanceShadow = attribute("shadow", 1);
    this.instanceRoadProx = attribute("roadProx", 1);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.receiveShadow = true;
    container.add(mesh);
    this.mesh = mesh;
    this.reset();
    this.postInit();
  }

  addGrass(
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    rot: number,
    scale: number,
    shadow: number,
    roadProx: number,
    retire: number,
  ): void {
    if (this.curIndex == 0) {
      this.matrixNeedsUpdate = true;
      this.ox = x;
      this.oz = z;
    }
    if (retire > this.retireIndex) this.retireIndex = retire;
    grassObject.position.set(x - this.ox, y, z - this.oz);
    const i3 = this.curIndex * 3;
    this.instanceNormal.array[i3] = nx;
    this.instanceNormal.array[i3 + 1] = ny;
    this.instanceNormal.array[i3 + 2] = nz;
    this.instanceShadow.array[this.curIndex] = shadow;
    this.instanceRoadProx.array[this.curIndex] = roadProx;
    grassObject.rotation.y = rot;
    grassObject.rotation.z = -Math.asin(nx);
    grassObject.rotation.x = Math.asin(nz);
    grassObject.scale.set(scale, scale, scale);
    grassObject.updateMatrix();
    this.mesh.setMatrixAt(this.curIndex, grassObject.matrix);
    this.curIndex++;
    this.isFull = this.curIndex >= this.maxCount;
    this.updateBounds(x - this.ox, y, z - this.oz);
  }

  override update(): void {
    super.update();
    this.instanceNormal.needsUpdate = true;
    this.instanceShadow.needsUpdate = true;
    this.instanceRoadProx.needsUpdate = true;
    if (this.matrixNeedsUpdate) {
      this.matrixNeedsUpdate = false;
      this.mesh.position.x = this.ox;
      this.mesh.position.z = this.oz;
      this.mesh.updateMatrix();
    }
  }

  override destroy(): void {
    GrassInstance.protoGeo.dispose();
    this.mesh.geometry.dispose();
  }

  /** Two crossed cards, 0.8 m tall, each one quarter of the sprite atlas wide. */
  static makeProtoGeo(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute(
      "position",
      new Float32BufferAttribute(
        [-0.5, 0, 0, -0.5, 1, 0, 0.5, 1, 0, 0.5, 0, 0, 0, 0, 0.5, 0, 1, 0.5, 0, 1, -0.5, 0, 0, -0.5],
        3,
      ),
    );
    geometry.setAttribute(
      "normal",
      new Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3),
    );
    geometry.setAttribute(
      "uv",
      new Float32BufferAttribute([0.01, 0, 0.01, 0.99, 0.24, 0.99, 0.24, 0, 0.01, 0, 0.01, 0.99, 0.24, 0.99, 0.24, 0], 2),
    );
    geometry.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
    // Recovered `b2` (0.8).
    geometry.scale(0.8, 0.8, 0.8);
    geometry.computeBoundingSphere = () => {};
    geometry.boundingSphere = new Sphere();
    return geometry;
  }
}

const bushObject = new Object3D();
bushObject.rotation.order = "XZY";
const bushLoader = new OBJLoader();

/**
 * Recovered `O1`: one instanced bush mesh.
 *
 * The bush model is an embedded OBJ that loads asynchronously, so the mesh is
 * only created on the first `addBush`; the manager queues bushes until the
 * shared proto geometry exists.
 */
export class BushInstance extends SpriteInstance {
  /** Recovered `O1.protoGeo`: `undefined` before the first instance, `null` while loading. */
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
    if (BushInstance.protoGeo === undefined) BushInstance.makeProtoGeo();
  }

  override init(parent?: Group): void {
    this.parent = parent;
    if (!this.hasInit || !parent || !BushInstance.protoGeo) return;
    const mesh = new InstancedMesh(BushInstance.protoGeo.clone(), this.material, this.maxCount);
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
    rot: number,
    scale: number,
    shadow: number,
    retire: number,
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
    if (retire > this.retireIndex) this.retireIndex = retire;
    bushObject.position.set(x - this.ox, y, z - this.oz);
    const i3 = this.curIndex * 3;
    this.instanceNormal.array[i3] = nx;
    this.instanceNormal.array[i3 + 1] = ny;
    this.instanceNormal.array[i3 + 2] = nz;
    this.instanceShadow.array[this.curIndex] = shadow;
    this.instanceVariant.array[this.curIndex] = variant;
    bushObject.rotation.y = rot;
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
    if (BushInstance.protoGeo) BushInstance.protoGeo.dispose();
    if (this.mesh) this.mesh.geometry.dispose();
  }

  static makeProtoGeo(): void {
    if (BushInstance.protoGeo !== undefined) return;
    BushInstance.protoGeo = null;
    bushLoader.load(BUSH_MODEL_URL, (group) => {
      const first = group.children[0] as { geometry?: BufferGeometry } | undefined;
      if (!first?.geometry) return;
      first.geometry.computeBoundingSphere();
      BushInstance.protoGeo = first.geometry;
    });
  }
}

/** Recovered `we`. */
export class SpriteManager<I extends SpriteInstance> {
  readonly container = new Group();
  readonly instances: I[] = [];
  /** The instance being filled (`instances[0]`). */
  curInstance!: I;
  private instanceCount = 0;
  private readonly meshCount: number;

  constructor(
    private readonly instanceClass: (count: number, name: string) => I,
    private readonly road: SpriteRoad,
    meshCount = 3,
    private readonly name = "",
  ) {
    this.meshCount = Math.max(1, meshCount);
    this.container.matrixAutoUpdate = false;
    this.container.renderOrder = 30;
  }

  reset(): void {
    for (const instance of this.instances) instance.destroy();
    this.instances.length = 0;
    this.container.clear();
  }

  init(count: number): void {
    this.reset();
    this.instanceCount = count;
    for (let t = 0; t < this.meshCount; t++) this.instances.push(this.getNewInstance());
    this.curInstance = this.instances[0]!;
  }

  protected getNewInstance(): I {
    const instance = this.instanceClass(this.instanceCount, this.name);
    instance.init(this.container);
    return instance;
  }

  protected checkCycleInstances(): void {
    if (!this.curInstance.isFull) return;
    this.curInstance.finalise();
    this.instances.push(this.instances.shift()!);
    this.curInstance = this.instances[0]!;
    if (this.curInstance.retireIndex > this.road.vehicleIndex) {
      this.curInstance = this.getNewInstance();
      this.instances.unshift(this.curInstance);
    }
    this.curInstance.reset();
  }

  update(): void {
    this.curInstance.update();
  }
}

/** Recovered `or` (`st`). */
export class GrassManager extends SpriteManager<GrassInstance> {
  constructor(road: SpriteRoad, material: Material, meshCount = 3, name = "grass") {
    super((count, n) => new GrassInstance(count, n, road, material), road, meshCount, name);
  }

  addGrass(
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    rot: number,
    scale: number,
    shadow: number,
    roadProx: number,
    retire: number,
  ): void {
    this.curInstance.addGrass(x, y, z, nx, ny, nz, rot, scale, shadow, roadProx, retire);
    this.checkCycleInstances();
  }
}

/** `addBush(x, y, z, nx, ny, nz, rot, scale, shadow, retire, variant)`. */
type BushArgs = [number, number, number, number, number, number, number, number, number, number, number];

/** Recovered `gr` (`at`). */
export class BushManager extends SpriteManager<BushInstance> {
  private bushesAwaiting: BushArgs[] | undefined = [];
  /** Queues bushes until the bush model has loaded, then adds them directly. */
  addBush: (...args: BushArgs) => void = this.addBushLoading;

  constructor(road: SpriteRoad, material: Material, meshCount = 3, name = "bush") {
    super((count, n) => new BushInstance(count, n, road, material), road, meshCount, name);
  }

  private addBushLoading(...args: BushArgs): void {
    const awaiting = this.bushesAwaiting;
    if (!awaiting) return;
    awaiting.push(args);
    if (BushInstance.protoGeo) {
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
