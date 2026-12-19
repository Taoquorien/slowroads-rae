import { debugHash } from "./DebugStores";
import { SettingsStore, readStoredSettings } from "./SettingsStore";

/**
 * The World settings group, its history and the share code.
 *
 * Evidence (`DevMidlineGenerator.7013ef99.js`):
 * - `Pd` / `Jo` (5431-5433): the scenes and their labels;
 * - `sn` / `ha` (5434-5436): the road styles. `Dev` (4) exists and a share
 *   code may name it, but the config panel only cycles through the first four;
 * - `Nd` (5438-5444) and `Le = new Ve("World", Nd, validate, sanitise)`
 *   (5508-5525): the store, its validation and its sanitising;
 * - `Ka` (4841-4846): the random seed;
 * - `Od` (5447-5505): the `#<A|O|D><roadStyle>-<seed>[@<km|mi>]` parser;
 * - `as` (5527-5529): the code without the distance, kept in step with the store;
 * - `dA` (5531-5537): the address bar follows the vehicle;
 * - `cA` (5538-5541), `gA` (5542-5567), `uA` (5568-5585): the code the panel
 *   shows, the check of a typed code and the visit history.
 *
 * The original persists the group under `localStorage["settings_World"]` and
 * the history under `localStorage["settings_WorldHistory"]`
 * (`SettingsManager.a31845d6.js:34549-34562, 34690`).
 */

/** Recovered `Pd`. */
export enum SceneId {
  Hills = 0,
  OffWorld = 1,
  Driftmas = 2,
}

/** Recovered `Jo` (imported as `Ol`): the LOCATION labels. */
export const SCENE_LABELS: readonly string[] = ["HILLS", "OFF-WORLD", "DRIFTMAS"];

/** Recovered `sn`. */
export enum RoadStyleId {
  Straight = 0,
  Casual = 1,
  Normal = 2,
  Winding = 3,
  Dev = 4,
}

/** Recovered `ha` (imported as `Vl`): the ROAD STYLE labels. */
export const ROAD_STYLE_LABELS: readonly string[] = ["STRAIGHT", "CASUAL", "NORMAL", "WINDING"];

/** Recovered `Ai`. */
export const SCENE_LETTERS: readonly string[] = ["A", "O", "D"];

export interface WorldSettings {
  seed: string;
  scene: number;
  /** The vehicle's midline index the world starts at (10 m nodes). */
  startNode: number;
  roadStyle: number;
  /** Only ever written as 0 (`Nd`, the hash parser). */
  accumulatedDistance: number;
}

export interface WorldHistoryEntry {
  ts: number;
  startNode: number;
  accumulatedDistance: number;
}

/** `history[scene][roadStyle][seed]`. */
export type WorldHistoryMap = Record<number, Record<number, Record<string, WorldHistoryEntry>>>;

export interface WorldHistorySettings {
  history: WorldHistoryMap;
}

/** Recovered `Ka`: a short hexadecimal seed derived from the clock. */
export function randomSeed(): string {
  return Math.floor(Date.now() / (Math.random() + 0.5))
    .toString(16)
    .substring(3);
}

const WORLD_DEFAULTS: WorldSettings = {
  seed: randomSeed(),
  scene: SceneId.Hills,
  roadStyle: RoadStyleId.Normal,
  startNode: 0,
  accumulatedDistance: 0,
};

/** `Le` (imported as `Ve`): validate, then sanitise. */
export const worldSettings = new SettingsStore<WorldSettings>(WORLD_DEFAULTS, "settings_World", {
  validate: (key, value) => {
    if (key === "seed") {
      const seed = String(value);
      return seed.length > 0 && seed.length <= 24 && !/\?|\!/.test(seed);
    }
    return !(key === "startNode" && (value as number) < 0);
  },
  sanitise: (key, value) => {
    if (key === "seed") return String(value) as never;
    if (key === "scene") {
      let scene = (value as number) % SCENE_LABELS.length;
      if (scene < 0) scene = SCENE_LABELS.length - 1;
      return scene as never;
    }
    if (key === "startNode") return ((value as number) < 0 ? 0 : value) as never;
    if (key === "roadStyle") {
      let style = (value as number) % ROAD_STYLE_LABELS.length;
      if (style < 0) style = ROAD_STYLE_LABELS.length - 1;
      return style as never;
    }
    return value;
  },
});

/** `$o` (imported as `Ds`). */
export const worldHistory = new SettingsStore<WorldHistorySettings>({ history: {} }, "settings_WorldHistory");

/**
 * `loading-flag`: set while a page load is under way and removed once the
 * scene is ready (`SettingsManager.a31845d6.js:34571-34575`, `nodes/3.da2ad8c8
 * .js:6841`).
 */
export const LOADING_FLAG_KEY = "loading-flag";

/**
 * Recovered `dd.initialise()`'s world half (`SettingsManager.a31845d6.js:
 * 34568-34580`), which runs when the page's scripts load.
 *
 * A page that was closed before its scene was ready left the loading flag
 * behind: the saved world is then dropped and the address bar's share code is
 * ignored, so a fresh random world is generated. Otherwise a valid share code
 * replaces the saved world outright, and without one the saved world (whose
 * start node was written on the last unload) is loaded.
 */
export function loadWorldSettings(hash: string): void {
  const interrupted = localStorage.getItem(LOADING_FLAG_KEY) !== null;
  if (interrupted) {
    localStorage.removeItem("settings_World");
    console.log("SETTINGS: Loading flag is set; overriding world settings");
  }
  localStorage.setItem(LOADING_FLAG_KEY, "true");
  const parsed = parseWorldHash(hash);
  if (parsed && !interrupted) {
    console.log("WORLD: Loading hash override");
    worldSettings.load(parsed, true, false);
    return;
  }
  worldSettings.load(readStoredSettings("settings_World") as Partial<WorldSettings>, true, false);
}

/** Recovered `localStorage.removeItem("loading-flag")` in the game's `onSceneReady`. */
export function clearLoadingFlag(): void {
  localStorage.removeItem(LOADING_FLAG_KEY);
}

/**
 * `Ja` (imported as `Ll`): the Driftmas scene and vehicle are hidden until the
 * seed field is given "unlockdriftmas". The flag is only ever set, never
 * cleared (`DevMidlineGenerator.7013ef99.js:5425-5427`).
 */
export const driftmasSettings = new SettingsStore<{ unlocked: boolean }>(
  { unlocked: localStorage.getItem("enableDriftmasScene") !== null },
  null,
);
driftmasSettings.addListener("unlocked", (unlocked) => {
  if (unlocked) localStorage.setItem("enableDriftmasScene", "true");
});

/** `Ws(Ll)` / `vt(Ja)`. */
export function isDriftmasUnlocked(): boolean {
  return driftmasSettings.get("unlocked");
}

/** Recovered `vi` indexed by the distance unit: a mile is 1.60934 km. */
const KM_PER_UNIT = [1, 1.60934] as const;

/**
 * Recovered `Od` (imported as `Td`): the share code parser. The road style may
 * be 0..4 here; the distance is kilometres unless it carries an `mi` suffix.
 */
export function parseWorldHash(hash: string): WorldSettings | null {
  if (!hash.length) return null;
  let text = hash;
  if (text[0] === "#") text = text.slice(1);
  if (text.length < 4) {
    console.warn("Failed to load from hash: Invalid", text);
    return null;
  }
  const scene = SCENE_LETTERS.indexOf((text[0] ?? "").toUpperCase());
  if (scene < 0) {
    console.warn("Failed to load from hash: Unrecognised location", scene);
    return null;
  }
  const roadStyle = Number.parseInt(text[1] ?? "", 10);
  if (Number.isNaN(roadStyle) || roadStyle < 0 || roadStyle > RoadStyleId.Dev) {
    console.warn("Failed to load from hash: Unrecognised road style", text[1]);
    return null;
  }
  text = text.slice(2);
  if (text[0] !== "-") {
    console.warn("Failed to load from hash: No seed delimiter", text);
    return null;
  }
  text = text.slice(1);
  const at = text.lastIndexOf("@");
  let distance = 0;
  let unit = 0;
  if (at > 0 && at < text.length - 1) {
    const suffix = text.slice(at + 1);
    if (suffix.indexOf("km") > 0) unit = 0;
    else if (suffix.indexOf("mi") > 0) unit = 1;
    distance = Number.parseFloat(suffix);
    if (Number.isNaN(distance)) {
      console.warn("Failed to load from hash: Error parsing start distance");
      return null;
    }
  }
  const startNode = Math.floor((distance * 100) / KM_PER_UNIT[unit]!);
  if (Number.isNaN(startNode) || startNode < 0) {
    console.warn("Failed to load from hash: Invalid start distance", distance);
    return null;
  }
  const seed = at > 0 ? text.substring(0, at) : text;
  if (!seed.length) {
    console.warn("Failed to load from hash: No seed found");
    return null;
  }
  return { seed, scene, roadStyle, startNode, accumulatedDistance: 0 };
}

/** Recovered `cA` (imported as `Bs`): the code the config panel shows. */
export function worldCode(scene: number, roadStyle: number, seed: string, startNode = 0): string {
  const code = `${SCENE_LETTERS[scene] ?? "A"}${roadStyle}-${seed}`;
  return startNode > 0 ? `${code}@${(startNode / 100).toFixed(2)}` : code;
}

/** Recovered `gA` (imported as `Ed`): whether a typed code is well formed. */
export function isValidWorldCode(text: string): boolean {
  let code = text;
  if (code[0] === "#") code = code.slice(1);
  if (code.length < 3) return false;
  const letter = (code[0] ?? "").toUpperCase();
  if (!SCENE_LETTERS.includes(letter) || (!isDriftmasUnlocked() && letter === "D")) return false;
  const roadStyle = Number.parseInt(code[1] ?? "", 10);
  if (Number.isNaN(roadStyle) || roadStyle < 0 || roadStyle >= ROAD_STYLE_LABELS.length || code[2] !== "-") return false;
  let seed = code.slice(3);
  const at = code.indexOf("@");
  if (at > 0) {
    const distance = Number.parseFloat(code.slice(at + 1));
    seed = code.slice(3, at);
    if (Number.isNaN(distance)) return false;
  }
  return /^[a-z0-9]+$/gi.test(seed);
}

/**
 * Recovered `uA` (imported as `Ad`): remember where the vehicle is in the
 * world that is being left, so the panel can offer the same spot next time.
 */
export function recordWorldHistory(vehicleIndex: number): void {
  const scene = worldSettings.get("scene");
  const seed = worldSettings.get("seed");
  const roadStyle = worldSettings.get("roadStyle");
  const history: WorldHistoryMap = JSON.parse(JSON.stringify(worldHistory.get("history"))) as WorldHistoryMap;
  const scenes = (history[scene] ??= {});
  const styles = (scenes[roadStyle] ??= {});
  const entry = styles[seed];
  if (entry) {
    entry.ts = Date.now();
    entry.startNode = Math.max(0, vehicleIndex);
  } else {
    styles[seed] = {
      ts: Date.now(),
      startNode: Math.max(0, vehicleIndex),
      accumulatedDistance: worldSettings.get("accumulatedDistance"),
    };
  }
  worldHistory.set("history", history);
}

/** `Ds.history[scene]?.[roadStyle]?.[seed]?.startNode`. */
export function worldHistoryStartNode(scene: number, roadStyle: number, seed: string): number | undefined {
  return worldHistory.get("history")[scene]?.[roadStyle]?.[seed]?.startNode;
}

/** Recovered `as`: the code without the distance. */
export function currentWorldCode(): string {
  const scene = worldSettings.get("scene");
  const roadStyle = worldSettings.get("roadStyle");
  const seed = worldSettings.get("seed");
  return `${SCENE_LETTERS[scene] ?? "A"}${roadStyle}-${seed}`;
}

/**
 * Recovered `ir` (re-exported as `cV` and imported as `Bs`): the current world
 * code with its distance. It always carries the `@`, so a world that starts at
 * node 0 reads `@0.00`.
 */
export function currentWorldCodeWithDistance(): string {
  return `${currentWorldCode()}@${(worldSettings.get("startNode") / 100).toFixed(2)}`;
}

let lastDistance = -1;
let lastCode: string | null = null;

/**
 * Recovered `dA` (imported as `Ss`): keep the address bar's share code in step
 * with the vehicle. The distance is whole kilometres while driving and has two
 * decimals when the vehicle is reset. `history.replaceState(null, null,
 * location.origin + "/" + e)` writes the site root, so any query string the
 * page was opened with is dropped. The reconstruction writes the page's own
 * path instead of the site root, so a build served from a subdirectory keeps
 * loading its assets from there; at the site root the two are one address.
 */
export function updateLocationHash(vehicleIndex: number, precise = false): void {
  const code = currentWorldCode();
  // `s` is a number in the whole-kilometre branch and a string in the precise
  // one, and the guard `!(s == er && as == tr)` compares the two numerically:
  // "2.00" does not replace 2, "2.50" does. `er` starts at -1.
  const distance: string | number = precise
    ? ((vehicleIndex * 10) / 1e3).toFixed(2)
    : Math.floor((vehicleIndex * 10) / 1e3);
  if (Number(distance) === lastDistance && code === lastCode) return;
  lastDistance = Number(distance);
  lastCode = code;
  const hash = `#${code}@${distance}`;
  // `th.set(e)`: the debug panel's `hash` row reads the store.
  debugHash.set(hash);
  window.history.replaceState(null, "", `${window.location.origin}${window.location.pathname}${hash}`);
}
