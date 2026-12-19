import { DoubleSide, MeshBasicMaterial, MeshLambertMaterial, MeshPhongMaterial, MeshStandardMaterial } from "three";
import type { Material, Mesh, Object3D } from "three";
import type { VehicleAssets } from "../assets/vehicleAssets";
import { DRIVING } from "./ClassicVehicle";
import type { VehicleModelSpec } from "./specs";

/**
 * The vehicle's shared material table, recovered from `ed`
 * (`DevMidlineGenerator.7013ef99.js:2505-2620`), with the shade patch `Or` /
 * `$h` (2489-2504).
 *
 * The table is a singleton in the original, and each class's `init` writes its
 * maps into it (`for (let s in this.maps) z.setMapForMaterial(s, this.maps[s])`,
 * 8776 / 8080) and turns the `metal` material white (8777-8779 / 8081-8083).
 * The reconstruction keeps one instance per mounted vehicle, which is the
 * same thing as long as one vehicle is on screen at a time.
 */

/** Mesh names encode the original material: `woupe_map`, `bwheel_tire`, ... */
function materialKey(name: string): string {
  const suffix = name.split("_")[1];
  return suffix ?? "";
}

function isMaterial(value: unknown): value is Material {
  return typeof value === "object" && value !== null && "isMaterial" in value;
}

/**
 * Recovered `Or`: the shade applied to the car body, shared by every patched
 * material through `onBeforeCompile` (`$h`, 2489-2504). The patch multiplies
 * the direct diffuse light by `1 - shadow`.
 */
export const vehicleShadow = { value: 0 };

function patchShadowMaterial(material: Material): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.shadow = vehicleShadow;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <map_pars_fragment>",
        `#include <map_pars_fragment>
uniform float shadow;
`,
      )
      .replace(
        "#include <aomap_fragment>",
        `#include <aomap_fragment>
reflectedLight.directDiffuse *= 1.0 - shadow;
`,
      );
  };
}

export class VehicleMaterials {
  readonly default = new MeshPhongMaterial({ color: 0x888888 });
  readonly grey = new MeshLambertMaterial({ color: 0x666666 });
  readonly wheel = new MeshLambertMaterial({ color: 0x444444 });
  readonly black = new MeshLambertMaterial({ color: 0x333333 });
  readonly tire = new MeshLambertMaterial({ color: 0x222222 });
  readonly tiremap = new MeshLambertMaterial();
  readonly body = new MeshPhongMaterial({ color: 0xf8f8f8, specular: 0xffffff, shininess: 10 });
  readonly map = new MeshPhongMaterial({ specular: 0x444444, shininess: 40 });
  readonly interior = new MeshPhongMaterial({ fog: false });
  readonly metal = new MeshPhongMaterial({ color: 0x3b3b3b, specular: 0x555555, shininess: 20 });
  readonly redlight = new MeshStandardMaterial({
    color: 0x664444,
    emissive: 0xff0000,
    roughness: 0.5,
    emissiveIntensity: 0,
  });
  readonly rearlight = new MeshStandardMaterial({
    color: 0x664444,
    emissive: 0xff0000,
    roughness: 0.5,
    emissiveIntensity: 0,
  });
  readonly reverselight = new MeshStandardMaterial({ color: 0x666644, emissive: 0xffff88 });
  readonly headlight = new MeshStandardMaterial({ color: 0x666666, emissive: 0xffffdd });
  readonly window = new MeshPhongMaterial({ color: 0x666b77, specular: 0x88bbff, shininess: 30 });
  readonly windscreen = new MeshLambertMaterial({ color: 0x556677, transparent: true, opacity: 1, fog: false });
  readonly shadow = new MeshBasicMaterial({ color: 0, colorWrite: false, depthWrite: false, side: DoubleSide });
  readonly null = new MeshLambertMaterial({ color: 0xff00ff });
  brakesOn = false;

  private readonly byKey: Map<string, Material>;

  constructor(assets: VehicleAssets, model: VehicleModelSpec) {
    // `for (let s in this.maps) z.setMapForMaterial(s, this.maps[s])` (8776 / 8080 / 13596):
    // the Coach's `maps` has no `map` entry and the drift's has no `interior`
    // entry, so those materials stay plain.
    if (model.hasPaintMap && assets.paintMap) this.map.map = assets.paintMap;
    if (model.hasInteriorMap && assets.interiorMap) this.interior.map = assets.interiorMap;
    if (model.hasTireMap && assets.wheelMap) this.tiremap.map = assets.wheelMap;
    this.windscreen.map = assets.windowMap;
    // `z.windscreen.color.setHex(5596791)`, `z.metal.color.setHex(16777215)`,
    // `z.metal.specular.setHex(16777215)` (8777-8779 / 8081-8083); the drift
    // writes its own three and `z.map.specular.setHex(4473924)` (13597-13598).
    this.windscreen.color.setHex(model.materials.windscreen);
    this.metal.color.setHex(model.materials.metal);
    this.metal.specular.setHex(model.materials.metalSpecular);
    this.map.specular.setHex(model.materials.mapSpecular);
    for (const material of [
      this.map,
      this.body,
      this.metal,
      this.interior,
      this.window,
      this.windscreen,
      this.grey,
      this.default,
      this.black,
    ]) {
      patchShadowMaterial(material);
    }
    // The three.js loader strips the dots from node names (`coupe_map.008` ->
    // `coupe_map008`), so the original's `name.split("_")[1]` already sees a
    // clean suffix. `getMaterialByName` indexes the table by that suffix.
    this.byKey = new Map<string, Material>();
    for (const [key, value] of Object.entries(this)) {
      if (isMaterial(value)) this.byKey.set(key, value);
    }
  }

  /** Recovered `getMaterialByName` (2607-2612). */
  getMaterialByName(name: string): Material {
    return this.byKey.get(materialKey(name)) ?? this.default;
  }

  /**
   * Recovered `setOnObject` (2615-2620): every mesh takes the material its name
   * selects, and only the `shadow` proxy casts into the shadow map.
   */
  setOnObject(object: Object3D): void {
    object.traverse((child) => {
      const mesh = child as Mesh;
      if (!mesh.isMesh) return;
      const material = this.getMaterialByName(mesh.name);
      mesh.material = material;
      if (material === this.shadow) mesh.castShadow = true;
    });
  }

  /** Recovered `setShadow` (2589-2594). */
  setShadow(shadow: number): void {
    vehicleShadow.value = shadow;
    this.body.shininess = 10 * (1 - shadow);
    this.map.shininess = 30 * (1 - shadow);
    this.metal.shininess = 20 * (1 - shadow);
  }

  /**
   * Recovered `setBrakeLights(braking, softBraking)` (2595-2606): the red
   * lights are dark, at 0.9 when braking, or at `0.2 + brake ** 2 - 0.3`
   * (never below 0.2) while the soft brake is holding the car.
   */
  setBrakeLights(braking: boolean, softBraking = false): void {
    this.brakesOn = braking;
    if (braking) {
      this.redlight.emissiveIntensity = softBraking
        ? Math.max(0.2, 0.2 + DRIVING.softBrakeForce ** 2 - 0.3)
        : 0.9;
    } else {
      this.redlight.emissiveIntensity = 0;
    }
  }

  /**
   * Recovered `setInterior` (2606): the plain body materials stop taking fog
   * while the camera is inside the car.
   */
  setInterior(interior: boolean): void {
    this.black.fog = !interior;
    this.metal.fog = !interior;
    this.grey.fog = !interior;
  }

  /** Recovered `makeShadowMaterial` (2613): the shared `shadow` uniform patch. */
  makeShadowMaterial(material: Material): void {
    patchShadowMaterial(material);
  }

  /** Recovered `setHeadlightIntensity`'s material half (14051-14052). */
  setHeadlightIntensity(factor: number): void {
    this.headlight.emissiveIntensity = factor;
    this.rearlight.emissiveIntensity = factor;
  }

  /** The vehicle was taken off the road: release the table's GPU resources. */
  dispose(): void {
    for (const material of this.byKey.values()) material.dispose();
  }
}
