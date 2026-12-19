import type { Material } from "three";
import { GrassInstance, SpriteManager } from "../../terrain/vegetation/SpriteManager";
import type { SpriteRoad } from "../../terrain/vegetation/SpriteManager";

/**
 * The Driftmas grass manager — the recovered `yo` / `ht`
 * (`SettingsManager.a31845d6.js:19882-19895`).
 *
 * The instance class (`z9`, `:19794-19881`) is the same crossed-card mesh as
 * the Hills `GrassInstance`: two crossed cards scaled to 0.8 m, with the
 * instance attributes `groundNormal`, `shadow` and `roadProx`. That class is
 * used as is, with the Driftmas grass material.
 */

/** Recovered `B4` (the chunk's export `G`): sprites per grass instance. */
export const DRIFTMAS_GRASS_COUNT = 1e4;

export class DriftmasGrassManager extends SpriteManager<GrassInstance> {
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
    rotation: number,
    scale: number,
    shadow: number,
    roadProx: number,
    retireIndex: number,
  ): void {
    this.curInstance.addGrass(x, y, z, nx, ny, nz, rotation, scale, shadow, roadProx, retireIndex);
    this.checkCycleInstances();
  }
}
