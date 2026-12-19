import { VEHICLE_OPTIONS, vehicleSettings } from "../../config/VehicleSettings";
import { worldCode, worldSettings } from "../../config/WorldSettings";

/**
 * Port-only: how many LOD 0 normals rows of the first inner tile run before the
 * centre tile's first one (see `TileTerrain.prerollFirstInnerTile`).
 *
 * The original leaves that number to its frame budget, and the tree streams
 * are sequential, so the number decides where in the streams the centre tile's
 * trees come from. The port pins it, to a value the original's own frames
 * show. The values here were measured on the reference machine with the
 * validation flow (the splash screen clicked two seconds after navigation,
 * nine seconds of settling, view distance 1, detail 1):
 *
 * - The original's value is not the same on every load. At `A2-a` with the
 *   Coupe fourteen loads gave 0 rows three times, 1 or 2 rows seven times, 3
 *   or 4 rows twice and 5 or 6 rows twice; the Driftmas unlock flag made no
 *   difference, and two loads of the original did not even agree with each
 *   other (canopy IoU 0.31). A pinned port therefore cannot be "the" original
 *   layout; it can only be one of the original's own outcomes.
 * - `A2-a` with the Coach: 1 row in three loads, 0 rows in two.
 * - `A2-a` with the Bike: 0 rows in four loads, 1 or 2 rows in one.
 * - `A2-a` with the DriftCoupe: 0 rows in all eight loads.
 * - `A0-a@0.40` and `A0-a@1.00`: 0 rows in every load (the two rounds of the
 *   original agree to IoU 0.999; one row gives 0.816 and 0.670 against them).
 * - `A2-a@2.50` and `A1-a@0.50`: 0, 1 and 2 rows cannot be told apart (the
 *   original is stable, and all three agree with it to IoU 0.91-0.99).
 * - Driftmas: 0 rows in every load (`DriftmasTileTerrain`).
 *
 * So the default is one row, the most frequent outcome at `A2-a`, which is
 * also inside the range the original shows at the other stable codes, and the
 * table only names the cases where the original's most frequent outcome is
 * different.
 *
 * A code the table does not name has not been measured; the default is the
 * port's best estimate for it, not a recovered value.
 */

/** Rows for a share code the measurements do not single out. */
const DEFAULT_ROWS = 1;

/** Rows by share code (`worldCode`), whatever the vehicle. */
const ROWS_BY_CODE: Readonly<Record<string, number>> = {
  "A0-a@0.40": 0,
  "A0-a@1.00": 0,
};

/** Rows by share code and vehicle key, where the vehicle changes the outcome. */
const ROWS_BY_CODE_AND_VEHICLE: Readonly<Record<string, number>> = {
  "A2-a|bike": 0,
  "A2-a|drift": 0,
};

/**
 * The pinned number of normals rows for a share code (`worldCode` form, e.g.
 * `A2-a` or `A0-a@0.40`) and a vehicle key (`coupe`, `coach`, `bike`, `drift`).
 */
export function referencePrerollRows(shareCode: string, vehicleKey: string): number {
  return ROWS_BY_CODE_AND_VEHICLE[`${shareCode}|${vehicleKey}`] ?? ROWS_BY_CODE[shareCode] ?? DEFAULT_ROWS;
}

/**
 * The same for the world and vehicle the settings name. An index the TYPE row
 * does not offer is the Coupe, as `resolveVehicleType` resolves it; the
 * Driftmas scene forces the DriftCoupe, but its terrain does not use this.
 */
export function currentReferencePrerollRows(): number {
  const code = worldCode(
    worldSettings.get("scene"),
    worldSettings.get("roadStyle"),
    worldSettings.get("seed"),
    worldSettings.get("startNode"),
  );
  const vehicle = VEHICLE_OPTIONS[vehicleSettings.get("type")]?.key ?? "coupe";
  return referencePrerollRows(code, vehicle);
}
