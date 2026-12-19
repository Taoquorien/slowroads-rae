import { ClampToEdgeWrapping, Group, RepeatWrapping, SRGBColorSpace, Texture, TextureLoader } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

/**
 * The vehicles' models and maps.
 *
 * Evidence (`DevMidlineGenerator.7013ef99.js`):
 * - the Coach's geometry `Zh` / `jh` / `Qh` / `Yh` / `qh` and maps `Jh` / `Xh`
 *   (2459-2473) with its class (7932-7939), which also names the dash map
 *   `Kh` (8212);
 * - the Coupe's geometry `jd` / `Kd` / `Zd` / `Qd` / `Yd` and maps `qd` / `Jd`
 *   / `$d` (8614-8629) with its class (8681-8688);
 * - the drift's geometry `Dc` / `yc` / `Mc` / `Lc` / `Rc` and maps `Cc` / `Tc`
 *   / `Ic` (11662-11676) with its class `ft` (13563-13570);
 * - the bike's geometry `fc` / `uc` / `pc` / `Ac` and maps `mc` / `vc`
 *   (11115-11129) with its class `di` (11154-11169);
 * - the dash icons `Ne` (`ec`, 8648-8661).
 *
 * The wheel, the steering wheel and the dash map are the same files for the
 * Coupe and the Coach; the drift has its own five parts and its own three
 * maps, and no dash screen; the bike has its own body, wheel, interior and
 * steering bars, two maps and draws its dash on the interior's own mesh
 * (`bike-dashboard-screen`, 11324-11370), so it has no dash scene or map.
 * The original loads each vehicle's parts when that
 * vehicle is first selected and keeps them in a per-class cache; here every
 * set is fetched up front, each vehicle gets its own copy of the shared
 * scenes, and a part that fails to load costs only the vehicle that needs it.
 *
 * The loaders are private to this module so that `Assets.ts` can call it
 * without the two importing each other.
 */

const BASE = `${import.meta.env.BASE_URL}assets/`;
const url = (path: string): string => `${BASE}${path}`;

export interface VehicleAssets {
  body: Group;
  wheel: Group;
  /** `maps.map`: the paint map; the Coach has none (7939). */
  paintMap: Texture | null;
  /** `maps.tiremap` (13570): the tyre map; only the drift has it. */
  wheelMap: Texture | null;
  /** `maps.windscreen`. */
  windowMap: Texture;
  /** `maps.interior`; the drift has none (13570). */
  interiorMap: Texture | null;
  /** The cockpit parts; null when they could not be loaded. */
  cockpit: CockpitAssets | null;
}

/** Recovered `Ne`: the images the dash screen draws. */
export interface DashIcons {
  boost: HTMLImageElement;
  boostLine: HTMLImageElement;
  lock: HTMLImageElement;
  autodrive: HTMLImageElement;
  steerLock: HTMLImageElement;
  park: HTMLImageElement;
  lights: HTMLImageElement;
}

/**
 * A vehicle's cockpit (`geometry.interior` / `dash` / `steer`, the dash map
 * and the icon table `Ne`). The six small icons are data URIs in the original
 * bundle; they are stored here as files under `vehicle/dash/`. The drift's
 * dash has no screen (13599-13690), so it has neither the map nor the icons.
 */
export interface CockpitAssets {
  interior: Group;
  dash: Group;
  steer: Group;
  dashMap: Texture | null;
  icons: DashIcons | null;
}

/** Every reconstructed vehicle, by the original's key. */
export interface VehicleAssetSet {
  coupe: VehicleAssets | null;
  coach: VehicleAssets | null;
  bike: VehicleAssets | null;
  drift: VehicleAssets | null;
}

const textureLoader = new TextureLoader();

/** The maps' loader, with the options `Assets.loadTexture` gives the vehicle maps. */
function loadTexture(path: string, options: { repeatT?: boolean; flipY?: boolean; anisotropy?: number } = {}): Promise<Texture> {
  return new Promise((resolve, reject) => {
    textureLoader.load(
      url(path),
      (texture) => {
        texture.colorSpace = SRGBColorSpace;
        texture.wrapS = ClampToEdgeWrapping;
        texture.wrapT = options.repeatT ? RepeatWrapping : ClampToEdgeWrapping;
        texture.anisotropy = options.anisotropy ?? 4;
        // The GLB UVs follow the glTF convention (no vertical flip), unlike
        // TextureLoader's default; without this the paint map's front grille
        // lands on the rear fascia.
        if (options.flipY !== undefined) texture.flipY = options.flipY;
        texture.needsUpdate = true;
        resolve(texture);
      },
      undefined,
      (error) => reject(error),
    );
  });
}

/** Recovered `Xt` (8648-8658): an `Image` that resolves once it has loaded. */
function loadImage(path: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Failed to load image ${path}`));
    image.src = url(path);
  });
}

interface VehicleFiles {
  label: string;
  body: string;
  /** `geometry.wheel`; null for the wheel the Coupe and the Coach share (`Kd` = `jh`). */
  wheel: string | null;
  interior: string;
  /** `geometry.dash`; null for the bike, which has no dash scene (11156). */
  dash: string | null;
  /** `geometry.steer`; null for the steering wheel the Coupe and the Coach share (`Yd` = `qh`). */
  steer: string | null;
  /** `maps.map`; absent for the Coach. */
  paintMap: string | null;
  /**
   * `maps.tiremap` (13570). The Coupe's assets carry the file, but its `maps`
   * (8688) has no such entry and nothing applies it.
   */
  wheelMap: string | null;
  windowMap: string;
  /** `maps.interior`; absent for the drift. */
  interiorMap: string | null;
  /** The class's `init` builds a dash screen; the drift's does not (13599-13690). */
  hasDashScreen: boolean;
}

const COUPE_FILES: VehicleFiles = {
  label: "Coupe",
  body: "vehicle/coupe_main.7ad3201a.glb",
  wheel: null,
  interior: "vehicle/coupe_interior.60e5599c.glb",
  dash: "vehicle/coupe_dash.34d225ab.glb",
  steer: null,
  paintMap: "vehicle/coupe_map.76d2e800.jpg",
  wheelMap: "vehicle/coupe_wheel.9c1b070c.webp",
  windowMap: "vehicle/coupe_window.2879fa2c.webp",
  interiorMap: "vehicle/coupe_interior_map.8845aaf1.webp",
  hasDashScreen: true,
};

const COACH_FILES: VehicleFiles = {
  label: "Coach",
  body: "vehicle/coach_main.94c02efa.glb",
  wheel: null,
  interior: "vehicle/coach_interior.fbb90733.glb",
  dash: "vehicle/coach_dash.adc8ce9b.glb",
  steer: null,
  paintMap: null,
  wheelMap: null,
  windowMap: "vehicle/coach_window.0f89b22b.webp",
  interiorMap: "vehicle/coach_interior_map.c5de95ee.webp",
  hasDashScreen: true,
};

/** `Dc` / `yc` / `Mc` / `Lc` / `Rc` and `Cc` / `Tc` / `Ic` (11662-11676). */
const DRIFT_FILES: VehicleFiles = {
  label: "DriftCoupe",
  body: "vehicle/drift_coupe_main.e5ad1282.glb",
  wheel: "vehicle/coupe_wheel.c6147816.glb",
  interior: "vehicle/coupe_interior.09a042a6.glb",
  dash: "vehicle/coupe_dash.c2d78df2.glb",
  steer: "vehicle/coupe_steering.4443a960.glb",
  paintMap: "vehicle/coupe_map.a8b5765d.webp",
  wheelMap: "vehicle/coupe_wheel.9c1b070c.webp",
  windowMap: "vehicle/coupe_window.c8de7db5.webp",
  interiorMap: null,
  hasDashScreen: false,
};

/** `fc` / `uc` / `Ac` and `mc` / `vc` (11115-11129), `di` (11154-11169). */
const BIKE_FILES: VehicleFiles = {
  label: "Bike",
  body: "vehicle/bike_main.4646b282.glb",
  wheel: "vehicle/bike_wheel.7f70e3e5.glb",
  interior: "vehicle/bike_interior.2d798407.glb",
  dash: null,
  steer: "vehicle/bike_interior_bars.a17b1ae7.glb",
  paintMap: null,
  wheelMap: null,
  windowMap: "vehicle/bike_window.5cc59586.webp",
  interiorMap: "vehicle/bike_interior_map.a5657c67.webp",
  hasDashScreen: true,
};

/** The wheel the Coupe and the Coach use (`Kd` = `jh`). */
const SHARED_WHEEL = "vehicle/coach_wheel.a6e64795.glb";

async function loadWheel(path: string, label: string): Promise<Group | null> {
  try {
    const gltf = await new GLTFLoader().loadAsync(url(path));
    return gltf.scene;
  } catch (error) {
    console.warn(`${label} unavailable; using procedural vehicles`, error);
    return null;
  }
}

/** The steering wheel (`Yd` = `qh`), the dash map (`Xd` = `Kh`) and the icons (`Ne`). */
async function loadCockpitParts(): Promise<{ steer: Group; dashMap: Texture; icons: DashIcons } | null> {
  try {
    const loader = new GLTFLoader();
    const [steerGltf, dashMap, boost, boostLine, lock, autodrive, steerLock, park, lights] = await Promise.all([
      loader.loadAsync(url("vehicle/coach_steer.a5209215.glb")),
      loadTexture("vehicle/coach_dash_map.74f3bfb1.webp", { flipY: false }),
      loadImage("vehicle/dash/boost.webp"),
      loadImage("vehicle/dash/boostLine.webp"),
      loadImage("vehicle/dash/lock.webp"),
      loadImage("vehicle/dash/autodrive.webp"),
      loadImage("vehicle/dash/steerLock.webp"),
      loadImage("vehicle/dash/park.webp"),
      loadImage("vehicle/dash_icon_lights.8130060c.webp"),
    ]);
    return { steer: steerGltf.scene, dashMap, icons: { boost, boostLine, lock, autodrive, steerLock, park, lights } };
  } catch (error) {
    console.warn("Cockpit assets unavailable; the interior camera has no cockpit", error);
    return null;
  }
}

interface VehicleExterior {
  body: Group;
  paintMap: Texture | null;
  wheelMap: Texture | null;
  windowMap: Texture;
  interiorMap: Texture | null;
}

async function loadExterior(files: VehicleFiles): Promise<VehicleExterior | null> {
  try {
    const loader = new GLTFLoader();
    const [bodyGltf, paintMap, wheelMap, windowMap, interiorMap] = await Promise.all([
      loader.loadAsync(url(files.body)),
      files.paintMap ? loadTexture(files.paintMap, { anisotropy: 8, flipY: false }) : Promise.resolve(null),
      files.wheelMap ? loadTexture(files.wheelMap, { repeatT: true, flipY: false }) : Promise.resolve(null),
      loadTexture(files.windowMap, { repeatT: false, flipY: false }),
      files.interiorMap ? loadTexture(files.interiorMap, { flipY: false }) : Promise.resolve(null),
    ]);
    return { body: bodyGltf.scene, paintMap, wheelMap, windowMap, interiorMap };
  } catch (error) {
    console.warn(`${files.label} assets unavailable; using the procedural vehicle`, error);
    return null;
  }
}

async function loadCockpit(
  files: VehicleFiles,
  parts: { steer: Group; dashMap: Texture; icons: DashIcons } | null,
): Promise<CockpitAssets | null> {
  try {
    const loader = new GLTFLoader();
    const ownSteer = files.steer !== null;
    if (!ownSteer && !parts) return null;
    const [interiorGltf, dash, steer] = await Promise.all([
      loader.loadAsync(url(files.interior)),
      files.dash ? loader.loadAsync(url(files.dash)).then((gltf) => gltf.scene) : Promise.resolve(new Group()),
      ownSteer
        ? loader.loadAsync(url(files.steer as string)).then((gltf) => gltf.scene)
        : Promise.resolve((parts as { steer: Group }).steer),
    ]);
    return {
      interior: interiorGltf.scene,
      dash,
      steer: ownSteer ? steer : steer.clone(true),
      dashMap: files.hasDashScreen ? (parts?.dashMap ?? null) : null,
      icons: files.hasDashScreen ? (parts?.icons ?? null) : null,
    };
  } catch (error) {
    console.warn(`${files.label} cockpit unavailable; the interior camera has no cockpit`, error);
    return null;
  }
}

async function loadVehicle(
  files: VehicleFiles,
  wheel: Group | null,
  cockpitParts: { steer: Group; dashMap: Texture; icons: DashIcons } | null,
): Promise<VehicleAssets | null> {
  const [exterior, cockpit, ownWheel] = await Promise.all([
    loadExterior(files),
    loadCockpit(files, cockpitParts),
    files.wheel ? loadWheel(files.wheel, `${files.label} wheel`) : Promise.resolve(null),
  ]);
  const wheelScene = ownWheel ?? wheel?.clone(true) ?? null;
  if (!exterior || !wheelScene) return null;
  return { ...exterior, wheel: wheelScene, cockpit };
}

/** Load every vehicle. A vehicle whose body or maps failed to load is null. */
export async function loadVehicleAssets(): Promise<VehicleAssetSet> {
  const cockpitPartsPromise = loadCockpitParts();
  const [wheel, cockpitParts, drift, bike] = await Promise.all([
    loadWheel(SHARED_WHEEL, "Vehicle wheel"),
    cockpitPartsPromise,
    loadVehicle(DRIFT_FILES, null, null),
    cockpitPartsPromise.then((parts) => loadVehicle(BIKE_FILES, null, parts)),
  ]);
  if (!wheel) return { coupe: null, coach: null, bike, drift };
  const [coupe, coach] = await Promise.all([
    loadVehicle(COUPE_FILES, wheel, cockpitParts),
    loadVehicle(COACH_FILES, wheel, cockpitParts),
  ]);
  return { coupe, coach, bike, drift };
}
