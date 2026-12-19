import type { Material } from "three";
import type { DriftmasConfig } from "../../config/DriftmasConfig";
import type { RoadNode } from "../RoadNode";
import { WallGenerator, WallSegmentObject } from "../walls/WallTypes";
import type { WallContext } from "../walls/WallTypes";

/**
 * What the Driftmas wall classes need from the scene, and the two base
 * classes that carry it.
 *
 * The original Driftmas wall segments (`lt`, `dt`, `xe`) and generators
 * (`Go`, `Xo`, `Wo`, `$o`) read module-level singletons: the road width and
 * the wall thresholds the scene's config module holds
 * (`DriftmasMidlineGenerator.13fc1bad.js:5403-5425`), the three wall
 * materials (`et`, `me`, `ue`, lines 5264-5279) and the shared terrain and
 * roadside-object managers. The reconstruction injects them: the segments
 * and generators below take a `DriftmasWallContext`, which is the wall
 * controller's `WallContext` with the Hills material set and width constants
 * replaced by the Driftmas ones.
 *
 * The wall controller (`src/road/walls/WallController.ts`) is typed for the
 * Hills context and instantiates `new SegmentClass(ctx, null)` /
 * `new Generator(ctx, node)` with its own context, so the scene passes its
 * Driftmas context as `WallContext` (`ctx as unknown as WallContext`) and a
 * config from `createDriftmasWallConfig()`.
 */

/** The three wall materials the Driftmas scene builds (`SettingsManager.a31845d6.js:31802-32899`). */
export interface DriftmasWallMaterials {
  /** `et` — bridge and sea walls. Reads `position`, `uv`, `shadow`; no normals. */
  parapet: Material;
  /** `me` — barrier and fence. Reads `position`, `normal`, `uv`, `shadow`. */
  fence: Material;
  /** `ue` — drystone. Reads `position`, `uv`, `shadow`; no normals. */
  drystone: Material;
}

/** The Driftmas wall context: the shared `WallContext` minus the Hills parts. */
export interface DriftmasWallContext extends Omit<WallContext, "materials" | "roadWidth"> {
  /**
   * The scene's config: the road width (`S0`), the wall lengths
   * (`maxWallLength`, `wallLengthBackfill`, `minWallGap`, `minWallLength`),
   * the barrier and sea wall thresholds and distances, and `seawallElev`.
   */
  config: DriftmasConfig;
  materials: DriftmasWallMaterials;
}

/**
 * A Driftmas wall segment: the shared `WallSegmentObject` with the
 * Driftmas context kept alongside the controller's view of it.
 */
export abstract class DriftmasWallSegmentObject extends WallSegmentObject {
  protected readonly driftmas: DriftmasWallContext;

  constructor(ctx: DriftmasWallContext) {
    super(ctx as unknown as WallContext);
    this.driftmas = ctx;
  }
}

/** A Driftmas wall generator: the shared `WallGenerator` with the Driftmas context. */
export abstract class DriftmasWallGenerator extends WallGenerator {
  protected readonly driftmas: DriftmasWallContext;

  constructor(ctx: DriftmasWallContext, node: RoadNode) {
    super(ctx as unknown as WallContext, node);
    this.driftmas = ctx;
  }
}
