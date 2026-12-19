import { describe, expect, it } from "vitest";
import { currentReferencePrerollRows, referencePrerollRows } from "../src/terrain/tiles/ReferenceTileOrder";
import { offerDriftVehicle, vehicleSettings } from "../src/config/VehicleSettings";
import { SceneId, RoadStyleId, worldSettings } from "../src/config/WorldSettings";

/**
 * The port pins how far the first inner tile gets before the centre tile draws
 * from the order-dependent tree streams. The table holds what the original's
 * own frames show (see `ReferenceTileOrder`); these tests fix its shape: a
 * default, a per-code entry, a per-code-and-vehicle entry, and the fallback
 * an unrecognised vehicle index gets.
 */
describe("reference tile order", () => {
  it("defaults to one normals row", () => {
    expect(referencePrerollRows("A2-a", "coupe")).toBe(1);
    expect(referencePrerollRows("A1-a@0.50", "coach")).toBe(1);
    expect(referencePrerollRows("O2-a@1.00", "bike")).toBe(1);
  });

  it("names the codes whose reference frames put the centre tile first", () => {
    expect(referencePrerollRows("A0-a@0.40", "coupe")).toBe(0);
    expect(referencePrerollRows("A0-a@1.00", "coupe")).toBe(0);
    // The entry is the share code's, whatever the vehicle.
    expect(referencePrerollRows("A0-a@0.40", "drift")).toBe(0);
    // Another seed or another distance is another code.
    expect(referencePrerollRows("A0-b@0.40", "coupe")).toBe(1);
    expect(referencePrerollRows("A0-a@0.70", "coupe")).toBe(1);
    expect(referencePrerollRows("A0-a", "coupe")).toBe(1);
  });

  it("names the Bike and the DriftCoupe at the start of the normal road", () => {
    expect(referencePrerollRows("A2-a", "bike")).toBe(0);
    expect(referencePrerollRows("A2-a", "drift")).toBe(0);
    expect(referencePrerollRows("A2-a", "coupe")).toBe(1);
    expect(referencePrerollRows("A2-a", "coach")).toBe(1);
    expect(referencePrerollRows("A2-a@2.50", "drift")).toBe(1);
  });

  it("reads the world and vehicle from the settings", () => {
    const load = (seed: string, roadStyle: number, startNode: number) =>
      worldSettings.load({ seed, scene: SceneId.Hills, roadStyle, startNode });
    load("a", RoadStyleId.Straight, 40);
    vehicleSettings.set("type", 0, true);
    expect(currentReferencePrerollRows()).toBe(0);

    load("a", RoadStyleId.Normal, 0);
    expect(currentReferencePrerollRows()).toBe(1);

    vehicleSettings.set("type", 1, true);
    expect(currentReferencePrerollRows()).toBe(1);
    vehicleSettings.set("type", 2, true);
    expect(currentReferencePrerollRows()).toBe(0);

    // An index the TYPE row does not offer is the Coupe: without the Driftmas
    // unlock there is no fourth tile, so the DriftCoupe's entry does not apply.
    vehicleSettings.set("type", 3, true);
    expect(currentReferencePrerollRows()).toBe(1);
    offerDriftVehicle();
    expect(currentReferencePrerollRows()).toBe(0);
    vehicleSettings.set("type", 0, true);
    expect(currentReferencePrerollRows()).toBe(1);
  });
});
