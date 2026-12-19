import type { Material } from "three";
import type { RoadsideObjectDefinition } from "../walls/RoadsideObjects";

/**
 * Driftmas roadside object library — the recovered `Xo`
 * (`DriftmasMidlineGenerator.13fc1bad.js:5427-5431`; called `La` where the
 * scene imports it). The scene passes it to
 * `RoadsideObjectManager.initialise`.
 *
 * - `VergeMarker` (source `so`, line 5318): a white post with a black cap and
 *   a reflector; the parapet and fence segments place one at the start of a
 *   run that does not continue a previous one. Its OBJ names its three parts
 *   `vergemarker_white`, `vergemarker_black` and `vergemarker_reflect`, so
 *   the material keys are `white`, `black` and `reflect`.
 * - `DriftmasMarker` (source `lo`, line 5323): a cylinder whose OBJ object is
 *   named `Cylinder`, so it takes the `default` material. Nothing in the
 *   original places one; the definition is ported as asked.
 *
 * In the original the two OBJ sources are data URLs and the materials are
 * module-level singletons (`Ce`, `Ft`, lines 5284-5293); here the scene
 * supplies both.
 */

export interface DriftmasRoadsideLibraryInput {
  /** Recovered `so`: the verge marker's OBJ source. */
  vergeMarkerSrc: string;
  /** Recovered `lo`: the Driftmas marker's OBJ source. */
  driftmasMarkerSrc: string;
  /** Recovered `Ce`: keys `white`, `black`, `reflect`. */
  vergeMarkerMaterials: Record<string, Material>;
  /** Recovered `Ft`: key `default`. */
  driftmasMarkerMaterials: Record<string, Material>;
}

/** Both objects retire ten nodes after they are placed. */
const RETIRE_MARGIN = 10;

export function driftmasRoadsideLibrary(
  input: DriftmasRoadsideLibraryInput,
): Record<string, RoadsideObjectDefinition> {
  return {
    VergeMarker: {
      src: input.vergeMarkerSrc,
      materials: input.vergeMarkerMaterials,
      retireMargin: RETIRE_MARGIN,
    },
    DriftmasMarker: {
      src: input.driftmasMarkerSrc,
      materials: input.driftmasMarkerMaterials,
      retireMargin: RETIRE_MARGIN,
    },
  };
}
