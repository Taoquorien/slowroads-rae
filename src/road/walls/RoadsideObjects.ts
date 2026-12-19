import { Group, MeshLambertMaterial, Vector3 } from "three";
import type { Material, Mesh, Object3D } from "three";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";
import type { RoadPath } from "../RoadPath";

/**
 * Roadside object manager — the recovered `mr` (`Z0`)
 * (`SettingsManager.a31845d6.js:11664-11803`).
 *
 * Every object type is a library entry with a template mesh, a pool and a
 * queue. `addObject` is called while the road is generated, possibly before
 * the model has loaded; such calls are queued and replayed on load. Objects
 * are sorted by the node index at which they retire, so the manager only has
 * to look at the front of the list each frame.
 */

/** Recovered `fr`: default node distance between placement and retirement. */
const DEFAULT_RETIRE_MARGIN = 10;
/** Recovered `cr`: nodes between re-centrings of the container. */
const REPOSITION_INTERVAL = 100;

interface RoadsideObject extends Object3D {
  worldPosition: Vector3;
  retireIndex: number;
  onRetire?: () => void;
}

interface LibraryEntry {
  key: string;
  hasLoaded: boolean;
  materials: Record<string, Material>;
  count: number;
  mesh: Object3D | null;
  pool: RoadsideObject[];
  queue: Array<[string, Vector3, number, number]>;
  retireMargin: number;
}

/** One entry of the recovered object library (`fp`). */
export interface RoadsideObjectDefinition {
  src: string;
  /** Keyed by the part after the first underscore of the OBJ object name. */
  materials: Record<string, Material>;
  retireMargin?: number;
}

export class RoadsideObjectManager {
  readonly container = new Group();
  private lastRepositionIndex = 0;
  private active: RoadsideObject[] = [];
  private library: Record<string, LibraryEntry> = {};
  private readonly loader = new OBJLoader();

  constructor(private readonly road: RoadPath) {
    this.container.matrixAutoUpdate = false;
  }

  initialise(definitions: Record<string, RoadsideObjectDefinition>): void {
    this.destroy();
    this.library = {};
    for (const key in definitions) {
      const definition = definitions[key]!;
      const entry: LibraryEntry = {
        key,
        hasLoaded: false,
        materials: definition.materials,
        count: 0,
        mesh: null,
        pool: [],
        queue: [],
        retireMargin: definition.retireMargin || DEFAULT_RETIRE_MARGIN,
      };
      this.library[key] = entry;
      this.loader.load(definition.src, (object) => {
        object.traverse((child) => {
          if ((child as Mesh).isMesh) {
            const mesh = child as Mesh;
            mesh.userData.matName = mesh.name.split("_")[1] ?? "";
            mesh.material =
              mesh.userData.matName in definition.materials
                ? definition.materials[mesh.userData.matName]!
                : definition.materials.default!;
          }
        });
        object.userData.key = key;
        entry.mesh = object;
        entry.hasLoaded = true;
        for (const queued of entry.queue) this.addObject(...queued);
        entry.queue.length = 0;
      });
    }
  }

  reset(): void {
    for (const object of this.active) this.retire(object);
    this.active.length = 0;
  }

  retire(object: RoadsideObject): void {
    object.visible = false;
    const key = object.userData.key as string | undefined;
    if (key !== undefined && key in this.library) {
      this.library[key]!.pool.push(object);
    } else if (object.onRetire) {
      this.container.remove(object);
      object.onRetire();
    }
  }

  destroy(): void {
    for (const object of this.active) this.retire(object);
    this.active.length = 0;
    for (const key in this.library) {
      const entry = this.library[key]!;
      for (const object of entry.pool) {
        object.traverse((child) => {
          if ((child as Mesh).isMesh) (child as Mesh).geometry.dispose();
        });
      }
      entry.pool.length = 0;
      entry.mesh?.traverse((child) => {
        if ((child as Mesh).isMesh) {
          const mesh = child as Mesh;
          mesh.geometry.dispose();
          (mesh.material as Material).dispose();
        }
      });
    }
    this.container.clear();
    this.library = {};
  }

  /**
   * Adds an object the caller owns; `onRetire` is called when it is retired.
   * The manager keeps the object's world position, retire index and callback
   * on the object itself, so any `Object3D` can be handed in.
   */
  addCustom(
    object: Object3D,
    position: Vector3,
    rotationY: number,
    retireIndex: number,
    onRetire?: () => void,
  ): void {
    const custom = object as RoadsideObject;
    if (!custom.worldPosition) custom.worldPosition = new Vector3();
    custom.worldPosition.copy(position);
    custom.position.subVectors(custom.worldPosition, this.container.position);
    custom.rotation.y = rotationY;
    custom.visible = true;
    custom.retireIndex = retireIndex;
    custom.onRetire = onRetire;
    custom.updateMatrix();
    this.container.add(custom);
    this.insertActive(custom);
  }

  addObject(type: string, position: Vector3, rotationY: number, nodeIndex: number): RoadsideObject | null {
    const entry = this.library[type];
    if (!entry) {
      console.error("Unrecognised roadside object type ", type);
      return null;
    }
    if (!entry.hasLoaded) {
      // The caller reuses its position vector, so the queued call keeps a copy.
      entry.queue.push([type, position.clone(), rotationY, nodeIndex]);
      return null;
    }
    let object: RoadsideObject;
    if (entry.pool.length) {
      object = entry.pool.pop()!;
    } else {
      object = entry.mesh!.clone() as RoadsideObject;
      object.worldPosition = new Vector3();
      this.container.add(object);
      entry.count++;
    }
    object.worldPosition.copy(position);
    object.position.subVectors(object.worldPosition, this.container.position);
    object.rotation.y = rotationY;
    object.visible = true;
    object.retireIndex = nodeIndex + entry.retireMargin;
    object.updateMatrix();
    this.insertActive(object);
    return object;
  }

  update(): void {
    if (this.active.length && this.road.vehicleIndex >= this.active[0]!.retireIndex) {
      this.retire(this.active.shift()!);
    }
    if (this.active.length > 30) {
      console.warn("More than 30 active objects:");
      console.log(this.active);
      this.retire(this.active.shift()!);
    }
    if (this.road.vehicleIndex - this.lastRepositionIndex > REPOSITION_INTERVAL) {
      this.container.position.x = this.road.vehicleNode.p.x;
      this.container.position.z = this.road.vehicleNode.p.z;
      this.container.updateMatrix();
      for (const child of this.container.children) {
        child.position.subVectors((child as RoadsideObject).worldPosition, this.container.position);
        child.updateMatrix();
      }
      this.lastRepositionIndex = this.road.vehicleIndex;
    }
  }

  /** Keeps `active` sorted by `retireIndex`, ascending. */
  private insertActive(object: RoadsideObject): void {
    let index = 0;
    for (; index < this.active.length && !(this.active[index]!.retireIndex > object.retireIndex); index++);
    this.active.splice(index, 0, object);
  }
}

/**
 * Recovered `_s` and `fp` (`DevMidlineGenerator.7013ef99.js:21266-21281,
 * 23405-23411`): the verge marker library. The OBJ holds three objects whose
 * names select a material by their middle part (`vergemarker_black`,
 * `vergemarker_white_bollard.001`, `vergemarker_reflect`).
 */
export function vergeMarkerLibrary(src: string): Record<string, RoadsideObjectDefinition> {
  return {
    VergeMarker: {
      src,
      materials: {
        white: new MeshLambertMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.2 }),
        black: new MeshLambertMaterial({ color: 0x333333, flatShading: true }),
        reflect: new MeshLambertMaterial({ color: 0xff2222, emissive: 0xff2222, emissiveIntensity: 0.2 }),
      },
      retireMargin: 10,
    },
  };
}
