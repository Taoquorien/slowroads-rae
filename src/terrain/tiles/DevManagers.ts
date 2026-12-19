import type { BufferAttribute, Group, Sphere } from "three";

/**
 * The two per-tile managers the Dev tile owns: the tree imposter manager
 * (`Bn`) and the field manager (`Gn`).
 *
 * `SettingsManager.a31845d6.js:9692-9699` constructs both in the tile's
 * constructor and adds their containers to the tile. The field manager is
 * `src/terrain/fields/FieldManager.ts`.
 */

/**
 * Tree imposter manager — the calls the tile and the chunk make on `Bn`.
 * The implementation is `src/terrain/vegetation/ImposterManager.ts`.
 */
export interface ImposterManager {
  readonly container: Group;
  /** Number of imposters created so far — the index the next one receives. */
  readonly count: number;
  init(): void;
  /**
   * `addImposter(x, y, z, scale, variant, rotation, type, a, b)` in tile-local
   * coordinates. `b` is the LOD bucket (0 or 1).
   */
  addImposter(
    x: number,
    y: number,
    z: number,
    scale: number,
    variant: number,
    rotation: number,
    type?: number,
    dissolve?: number,
    lod?: number,
  ): void;
  hideImposter(index: number): void;
  /**
   * Repositions an imposter on the corridor mesh (`y - 0.3`) and sets its
   * dissolve state: `show` false hides the 3D tree (the imposter stays),
   * `show` true dissolves the imposter out. `finalise` uploads the buffers.
   */
  prepCellTree(index: number, y: number, show: boolean, finalise: boolean): void;
  upgrade(): void;
  downgrade(): void;
  retire(): void;
  finalise(): void;
  finaliseChunk(): void;
  setBoundingSphere(sphere: Sphere | null): void;
  destroy(): void;
}

/** The part of `Gn` the tile drives. */
export interface FieldManagerLike {
  readonly container: Group;
  /** False until `load()` has finished generating this tile's fields. */
  ready: boolean;
  /** Returns true when fields are disabled. */
  init(tileX: number, tileZ: number): boolean;
  /** One load step; true once the tile's fields are generated. */
  load(): boolean;
  display(): void;
  upgrade(): void;
  downgrade(): void;
  retire(): void;
  destroy(): void;
}

export type FieldManagerFactory = (
  setFieldColour: (x: number, z: number, value: number) => void,
  imposters: ImposterManager,
  fieldCol: BufferAttribute,
) => FieldManagerLike;
