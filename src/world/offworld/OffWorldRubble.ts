import { DynamicDrawUsage, InstancedMesh, Object3D } from "three";
import type { BufferGeometry, Material, Mesh } from "three";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";
import { url } from "../../assets/Assets";
import { SpriteInstance, SpriteManager } from "../../terrain/vegetation/SpriteManager";
import type { SpriteRoad } from "../../terrain/vegetation/SpriteManager";
import type { OffWorldRubbleSink } from "../../terrain/tiles/OffWorldChunk";
import { rubbleObject } from "./assets";

/**
 * Off-World rubble — the recovered rock instance `L0` (`F3`) and its sprite
 * manager `F2` (`SettingsManager.a31845d6.js:18053-18109`, base classes
 * `we`/`Ae` at `:10945-11090`).
 *
 * The terrain chunks scatter rock instances into the manager while they
 * build their LOD 1 cells; the manager keeps three `InstancedMesh` tiers in a
 * ring, exactly like the grass and bush tiers. The rock geometry is one OBJ
 * (`rock.94cc093e.obj`) loaded once per module; chunks wait for
 * `geoHasLoaded` before scattering.
 *
 * `L0`'s statics live on the class (`protoGeo`, `geoHasLoaded`, `loadQueue`,
 * `didDestroy`), as in the original: the OBJ is loaded once and shared by
 * every instance; destroying an instance frees the proto geometry and resets
 * the load state, as `L0.destroy` does in the original.
 */

/** Recovered `X4`: the scratch object every rock matrix is built in. `X4.rotation.order = "XZY"` is set at `SettingsManager.a31845d6.js:10943-10945`. */
const rockObject = new Object3D();
rockObject.rotation.order = "XZY";

/** Recovered `L0` (`F3`): one rubble tier. */
export class OffWorldRubbleInstance extends SpriteInstance {
  /** Recovered `L0.protoGeo`: `undefined` before loading, `null` while loading, the geometry once loaded. */
  static protoGeo: BufferGeometry | null | undefined = undefined;
  /** Recovered `L0.geoHasLoaded`. */
  static geoHasLoaded = false;
  /** Recovered `L0.loadQueue`: instance `init` callbacks waiting for the rock geometry. */
  static loadQueue: Array<() => void> = [];
  /** Recovered `L0.didDestroy`: set when a tier is destroyed while the model is loading. */
  static didDestroy = false;

  /** Recovered `L0.loadProtoGeo()`. */
  static loadProtoGeo(): void {
    new OBJLoader().load(url(rubbleObject), (object) => {
      object.traverse((child) => {
        if (OffWorldRubbleInstance.didDestroy) {
          OffWorldRubbleInstance.didDestroy = false;
          OffWorldRubbleInstance.geoHasLoaded = false;
          return;
        }
        if ((child as Mesh).isMesh) {
          OffWorldRubbleInstance.protoGeo = (child as Mesh).geometry;
          OffWorldRubbleInstance.didDestroy = false;
          OffWorldRubbleInstance.geoHasLoaded = true;
          for (const callback of OffWorldRubbleInstance.loadQueue) callback();
        }
      });
    });
  }

  constructor(
    maxCount: number,
    name: string,
    road: SpriteRoad,
    private readonly material: Material,
  ) {
    super(maxCount, name, road);
    if (OffWorldRubbleInstance.protoGeo === undefined) {
      OffWorldRubbleInstance.protoGeo = null;
      OffWorldRubbleInstance.loadProtoGeo();
    }
  }

  /** Recovered `L0.init(i)`: builds the instanced mesh once the rock geometry has loaded. */
  override init(parent?: SpriteInstanceParent): void {
    this.curIndex = 0;
    if (parent) this.parent = parent;
    const protoGeo = OffWorldRubbleInstance.protoGeo;
    if (!protoGeo) {
      OffWorldRubbleInstance.loadQueue.push(() => this.init());
      return;
    }
    const mesh = new InstancedMesh(protoGeo.clone(), this.material, this.maxCount);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    this.parent!.add(mesh);
    this.mesh = mesh;
    this.reset();
    this.postInit();
  }

  /** Recovered `Ae.addInstance(x, y, z, rx, ry, rz, scale, retireIndex)`. */
  addInstance(
    x: number,
    y: number,
    z: number,
    rx: number,
    ry: number,
    rz: number,
    scale: number,
    retireIndex: number,
  ): void {
    if (this.curIndex == 0) {
      this.mesh.position.x = x;
      this.mesh.position.z = z;
      this.ox = x;
      this.oz = z;
      this.mesh.updateMatrix();
      this.update();
    }
    if (retireIndex > this.retireIndex) this.retireIndex = retireIndex;
    rockObject.position.set(x - this.ox, y, z - this.oz);
    rockObject.rotation.set(rx, ry, rz);
    rockObject.scale.set(scale, scale, scale);
    rockObject.updateMatrix();
    this.mesh.setMatrixAt(this.curIndex, rockObject.matrix);
    this.curIndex++;
    this.isFull = this.curIndex >= this.maxCount;
    this.updateBounds(x - this.ox, y, z - this.oz);
  }

  /** Recovered `L0.destroy()`. */
  override destroy(): void {
    super.destroy();
    this.parent = undefined;
    this.mesh?.geometry?.dispose();
    OffWorldRubbleInstance.loadQueue.length = 0;
    if (OffWorldRubbleInstance.protoGeo) {
      OffWorldRubbleInstance.protoGeo.dispose();
      OffWorldRubbleInstance.protoGeo = undefined;
      OffWorldRubbleInstance.geoHasLoaded = false;
    }
    OffWorldRubbleInstance.didDestroy = true;
  }
}

/** The parent type `SpriteInstance.init` accepts. */
type SpriteInstanceParent = Parameters<SpriteInstance["init"]>[0];

/** Recovered `F2`: the single rubble manager the chunks scatter into. */
export class OffWorldRubble extends SpriteManager<OffWorldRubbleInstance> implements OffWorldRubbleSink {
  constructor(road: SpriteRoad, material: Material) {
    super((count, name) => new OffWorldRubbleInstance(count, name, road, material), road, 3, "rubble");
  }

  /** Recovered `L0.geoHasLoaded`: false until the rock model has loaded. */
  get geoHasLoaded(): boolean {
    return OffWorldRubbleInstance.geoHasLoaded;
  }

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
  ): void {
    this.curInstance.addInstance(x, y, z, rx, ry, rz, scale, retireIndex);
    this.checkCycleInstances();
  }
}
