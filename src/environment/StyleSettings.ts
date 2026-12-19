import { ConfigType } from "../config/ConfigMeta";
import { SettingsStore } from "../config/SettingsStore";
import { SceneId } from "../config/WorldSettings";
import { OFFWORLD_LOCATIONS, OFFWORLD_STYLE_META, OFFWORLD_TIMES } from "../world/offworld/styleTable";
import type { OffWorldLocation, OffWorldTime } from "../world/offworld/styleTable";
import type { TimeId, WeatherId } from "./PresetData";
import type { SeasonId } from "./Seasons";

/**
 * The live style of a scene — season, time of day and weather.
 *
 * Evidence:
 * - `mr` / `vA` / `wA` (`DevMidlineGenerator.7013ef99.js:15892-15894`): the
 *   Hills scene's three keys and their order;
 * - `mi.styleMeta` (15896-15965): the labels, defaults and icons the STYLE tab
 *   draws for Hills;
 * - `pt` / `kn` / `zn` and `K.styleMeta`
 *   (`DriftmasMidlineGenerator.13fc1bad.js:553-614`): the Driftmas scene's key
 *   lists (winter only) and its STYLE tab rows;
 * - `this.liveSettings = new pt("Hills", { season: "summer", time: "day",
 *   weather: "clear", ..._0.savedConfigs[this.sceneName] })`
 *   (`SettingsManager.a31845d6.js:15412-15429`) and the Driftmas scene's
 *   `new pt("Driftmas", { season: "winter", time: "morning", weather: "clear",
 *   preset: 0, ... })` (33740-33756): the stored style is restored, an
 *   unrecognised value falls back to the default, and every change runs the
 *   scene's `onSceneSettingsChanged`;
 * - `_0.setMany({ liveConfig: this.liveSettings, metaConfig: _8.styleMeta })`:
 *   the running scene tells the settings manager which store and which rows the
 *   STYLE tab shows;
 * - `onSceneConfigChanged` / `saveSceneSettings` (34700-34710): the style is
 *   persisted as `localStorage["settings_Scene"] = { scene, savedConfigs: {
 *   Hills: {...}, Driftmas: {...} } }`.
 */

/** Recovered `mr`. */
export const SEASON_KEYS: readonly SeasonId[] = ["spring", "summer", "autumn", "winter"];
/** Recovered `vA`. */
export const TIME_KEYS: readonly TimeId[] = ["morning", "day", "evening", "night"];
/** Recovered `wA`. */
export const WEATHER_KEYS: readonly WeatherId[] = ["clear", "overcast"];
/** Recovered `pt` — the Driftmas scene has one season. */
export const DRIFTMAS_SEASON_KEYS: readonly SeasonId[] = ["winter"];

export interface StyleOption {
  key: string;
  readable: string;
  /** Site-root path, as in the original; resolved against the base URL by the panel. */
  icon: string;
}

export interface StyleMetaEntry {
  key: StyleKey;
  readable: string;
  /** `E.Selection` in every scene's `styleMeta`; the STYLE tab draws nothing else. */
  type: ConfigType;
  default: number;
  options: StyleOption[];
}

/** The STYLE tab row keys: the Hills/Driftmas rows plus the Off-World `location` row. */
export type StyleKey = "season" | "time" | "weather" | "location";

/** The rows both scenes share (`vA` / `wA` are the same lists). */
const TIME_META: StyleMetaEntry = {
  key: "time",
  readable: "TIME",
  type: ConfigType.Selection,
  default: 1,
  options: [
    { key: "morning", readable: "Morning", icon: "/img/ico_time_morning.svg" },
    { key: "day", readable: "Day", icon: "/img/ico_time_day.svg" },
    { key: "evening", readable: "Evening", icon: "/img/ico_time_evening.svg" },
    { key: "night", readable: "Night", icon: "/img/ico_time_night.svg" },
  ],
};
const WEATHER_META: StyleMetaEntry = {
  key: "weather",
  readable: "WEATHER",
  type: ConfigType.Selection,
  default: 0,
  options: [
    { key: "clear", readable: "Clear", icon: "/img/ico_weather_clear.svg" },
    { key: "overcast", readable: "Overcast", icon: "/img/ico_weather_overcast.svg" },
  ],
};

/** Recovered `mi.styleMeta` without the `presets` entry, which the tab skips. */
export const STYLE_META: readonly StyleMetaEntry[] = [
  {
    key: "season",
    readable: "SEASON",
    type: ConfigType.Selection,
    default: 1,
    options: [
      { key: "spring", readable: "Spring", icon: "/img/ico_scene_spring.svg" },
      { key: "summer", readable: "Summer", icon: "/img/ico_scene_summer.svg" },
      { key: "autumn", readable: "Autumn", icon: "/img/ico_scene_autumn.svg" },
      { key: "winter", readable: "Winter", icon: "/img/ico_scene_winter.svg" },
    ],
  },
  TIME_META,
  WEATHER_META,
];

/** Recovered `K.styleMeta` without the `presets` entry (`["todo"]`). */
export const DRIFTMAS_STYLE_META: readonly StyleMetaEntry[] = [
  {
    key: "season",
    readable: "SEASON",
    type: ConfigType.Selection,
    default: 1,
    options: [{ key: "winter", readable: "Winter", icon: "/img/ico_scene_winter.svg" }],
  },
  TIME_META,
  WEATHER_META,
];

export interface StyleSettings {
  season: SeasonId;
  time: TimeId;
  weather: WeatherId;
  /**
   * The Driftmas scene's fourth key (`preset: 0`). It is stored with the style
   * and read by nothing; the Hills scene does not have it.
   */
  preset?: number;
}

/** Recovered `Rd`'s `liveSettings` keys: planet and time of day. */
export interface OffWorldStyleSettings {
  location: OffWorldLocation;
  time: OffWorldTime;
  /** Carried by every block of the Scene store; no scene reads it. */
  preset?: number;
}

/** Recovered `C4.styleMeta` rows in the order the STYLE tab draws them. */
export const OFFWORLD_STYLE_META_ROWS: readonly StyleMetaEntry[] = [
  {
    key: "location",
    readable: OFFWORLD_STYLE_META.location.readable,
    type: OFFWORLD_STYLE_META.location.type,
    default: OFFWORLD_STYLE_META.location.default,
    options: OFFWORLD_STYLE_META.location.options.map((option) => ({ ...option })),
  },
  {
    key: "time",
    readable: OFFWORLD_STYLE_META.time.readable,
    type: OFFWORLD_STYLE_META.time.type,
    default: OFFWORLD_STYLE_META.time.default,
    options: OFFWORLD_STYLE_META.time.options.map((option) => ({ ...option })),
  },
];

const HILLS = "Hills";
const DRIFTMAS = "Driftmas";
const OFFWORLD = "OffWorld";
const SCENE_STORAGE_KEY = "settings_Scene";

function isSeason(value: unknown): value is SeasonId {
  return typeof value === "string" && (SEASON_KEYS as readonly string[]).includes(value);
}

function isOffWorldLocation(value: unknown): value is OffWorldLocation {
  return typeof value === "string" && (OFFWORLD_LOCATIONS as readonly string[]).includes(value);
}

function isOffWorldTime(value: unknown): value is OffWorldTime {
  return typeof value === "string" && (OFFWORLD_TIMES as readonly string[]).includes(value);
}

function isTime(value: unknown): value is TimeId {
  return typeof value === "string" && (TIME_KEYS as readonly string[]).includes(value);
}

function isWeather(value: unknown): value is WeatherId {
  return typeof value === "string" && (WEATHER_KEYS as readonly string[]).includes(value);
}

/** The usable keys of a stored block. */
function pickStyle(stored: Partial<StyleSettings>): Partial<StyleSettings> {
  const style: Partial<StyleSettings> = {};
  if (isSeason(stored.season)) style.season = stored.season;
  if (isTime(stored.time)) style.time = stored.time;
  if (isWeather(stored.weather)) style.weather = stored.weather;
  if (typeof stored.preset === "number") style.preset = stored.preset;
  return style;
}

/** The usable keys of a stored Off-World block. */
function pickOffWorldStyle(stored: Partial<OffWorldStyleSettings>): Partial<OffWorldStyleSettings> {
  const style: Partial<OffWorldStyleSettings> = {};
  if (isOffWorldLocation(stored.location)) style.location = stored.location;
  if (isOffWorldTime(stored.time)) style.time = stored.time;
  if (typeof stored.preset === "number") style.preset = stored.preset;
  return style;
}

/** The stored `savedConfigs[sceneName]` block, when it holds a usable style. */
function readStoredStyle(sceneName: string): Partial<StyleSettings> {
  try {
    const raw = localStorage.getItem(SCENE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as { savedConfigs?: Record<string, Partial<StyleSettings>> };
    const stored = parsed.savedConfigs?.[sceneName];
    if (!stored || typeof stored !== "object") return {};
    return pickStyle(stored);
  } catch {
    console.warn("Failed to load saved value for ", SCENE_STORAGE_KEY);
    return {};
  }
}

/** The stored Off-World block (`savedConfigs["OffWorld"]`). */
function readStoredOffWorldStyle(): Partial<OffWorldStyleSettings> {
  try {
    const raw = localStorage.getItem(SCENE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as { savedConfigs?: Record<string, Partial<OffWorldStyleSettings>> };
    const stored = parsed.savedConfigs?.[OFFWORLD];
    if (!stored || typeof stored !== "object") return {};
    return pickOffWorldStyle(stored);
  } catch {
    console.warn("Failed to load saved value for ", SCENE_STORAGE_KEY);
    return {};
  }
}

/**
 * Recovered `fn.savedConfigs` (`SettingsManager.a31845d6.js:4995-5000`): the
 * blocks the Scene store starts with. Each scene spreads its own block over
 * its live style, so every live style carries `preset: 0`; "Woods" is a scene
 * the web build has no route for and is never rewritten.
 */
const DEFAULT_SAVED_CONFIGS: Readonly<Record<string, object>> = {
  Hills: { preset: 0 },
  OffWorld: { preset: 0 },
  Woods: { preset: 0 },
};

/**
 * Recovered `fn.scene` (`SettingsManager.a31845d6.js:4992`): the Scene store's
 * own scene value. No scene constructor writes it, so it stays Hills (0)
 * whatever share code the page was opened with; only a loaded profile can
 * carry another value (`_0.load(e.Scene)`, 34764).
 */
let sceneStoreScene = 0;

/** Recovered `onSceneConfigChanged` + `saveSceneSettings`: one scene's block is rewritten. */
function saveStyle(sceneName: string, style: object): void {
  try {
    const savedConfigs: Record<string, object> = { ...DEFAULT_SAVED_CONFIGS };
    const raw = localStorage.getItem(SCENE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { savedConfigs?: Record<string, object> };
      if (parsed.savedConfigs && typeof parsed.savedConfigs === "object") Object.assign(savedConfigs, parsed.savedConfigs);
    }
    savedConfigs[sceneName] = { ...style };
    localStorage.setItem(SCENE_STORAGE_KEY, JSON.stringify({ scene: sceneStoreScene, savedConfigs }));
  } catch {
    // Storage is unavailable: the style still lives in memory.
  }
}

/**
 * `_0.load(e.Scene)` (`SettingsManager.a31845d6.js:34764`): a stored profile
 * carries its own style; each scene's block is loaded into its own store.
 */
export function loadSceneSettings(value: unknown): void {
  const scene = (value as { scene?: unknown } | null)?.scene;
  if (typeof scene === "number") sceneStoreScene = scene;
  const saved = (value as { savedConfigs?: Record<string, unknown> } | null)?.savedConfigs;
  if (!saved || typeof saved !== "object") return;
  const hills = saved[HILLS];
  if (hills && typeof hills === "object") styleSettings.load(pickStyle(hills as Partial<StyleSettings>), true, true);
  const driftmas = saved[DRIFTMAS];
  if (driftmas && typeof driftmas === "object") {
    driftmasStyleSettings.load(pickStyle(driftmas as Partial<StyleSettings>), true, true);
  }
  const offworld = saved[OFFWORLD];
  if (offworld && typeof offworld === "object") {
    offworldStyleSettings.load(pickOffWorldStyle(offworld as Partial<OffWorldStyleSettings>), true, true);
  }
}

/** The Hills scene's `liveSettings`. */
export const styleSettings = new SettingsStore<StyleSettings>(
  { season: "summer", time: "day", weather: "clear", preset: 0, ...readStoredStyle(HILLS) },
  null,
);
// `onSceneConfigChanged` -> `saveSceneSettings`: saved on every change, and
// once more when a scene is built (`setLiveStyle`).
styleSettings.addListener("any", (style) => saveStyle(HILLS, style), true);

/** The Driftmas scene's `liveSettings`. */
export const driftmasStyleSettings = new SettingsStore<StyleSettings>(
  { season: "winter", time: "morning", weather: "clear", preset: 0, ...readStoredStyle(DRIFTMAS) },
  null,
);
driftmasStyleSettings.addListener("any", (style) => saveStyle(DRIFTMAS, style), true);

/** Recovered `Rd`'s `liveSettings` (`"OffWorld"`, `{ location: "mars", time: "day" }`). */
export const offworldStyleSettings = new SettingsStore<OffWorldStyleSettings>(
  { location: "mars", time: "day", preset: 0, ...readStoredOffWorldStyle() },
  null,
);
offworldStyleSettings.addListener("any", (style) => saveStyle(OFFWORLD, style), true);

/** The store behind `_0.liveConfig`: the running scene's live style store. */
export type LiveStyleSettings = SettingsStore<StyleSettings> | SettingsStore<OffWorldStyleSettings>;

/**
 * Recovered `_0.liveConfig` / `_0.metaConfig`: the live style of the scene that
 * is running and the STYLE tab's rows for it. The settings menu and the config
 * panel read and write through this; a scene selects its own when it is built.
 */
export const liveStyle: { settings: LiveStyleSettings; meta: readonly StyleMetaEntry[] } = {
  settings: styleSettings,
  meta: STYLE_META,
};

type LiveConfigListener = (liveConfig: LiveStyleSettings | null) => void;
const liveConfigListeners: LiveConfigListener[] = [];

/**
 * Recovered `_0.addListener("liveConfig", …)`: the listener is called at once
 * with the running scene's style store, and again whenever a scene selects
 * its own. The snow spray listens for it to follow the live style
 * (`SettingsManager.a31845d6.js:33596-33600`).
 */
export function onLiveConfigChanged(listener: LiveConfigListener): void {
  liveConfigListeners.push(listener);
  listener(liveStyle.settings);
}

/** Recovered `_0.removeListener("liveConfig", …)`. */
export function offLiveConfigChanged(listener: LiveConfigListener): void {
  const index = liveConfigListeners.indexOf(listener);
  if (index >= 0) liveConfigListeners.splice(index, 1);
}

/**
 * Recovered `styleHistory` / `styleFuture`: the Hills and Driftmas scenes read
 * both in `nextStyle` / `prevStyle` (15439-15441, 15454-15455, 33773-33775,
 * 33788-33789), but nothing ever pushes to them. The Off-World scene pushes
 * its starting location (18740) and never reads it back: its `prevStyle`
 * (18753-18759) steps back the way `nextStyle` steps forward.
 */

/** Recovered `_0.setMany({ liveConfig, metaConfig })`. */
export function setLiveStyle(scene: SceneId): void {
  let sceneName = HILLS;
  if (scene === SceneId.OffWorld) {
    sceneName = OFFWORLD;
    liveStyle.settings = offworldStyleSettings;
    liveStyle.meta = OFFWORLD_STYLE_META_ROWS;
  } else if (scene === SceneId.Driftmas) {
    sceneName = DRIFTMAS;
    liveStyle.settings = driftmasStyleSettings;
    liveStyle.meta = DRIFTMAS_STYLE_META;
  } else {
    liveStyle.settings = styleSettings;
    liveStyle.meta = STYLE_META;
  }
  for (const listener of [...liveConfigListeners]) listener(liveStyle.settings);
  // Recovered `sceneChanged("liveConfig")`: the Scene store's listener runs at
  // once and writes the scene's block through `saveSceneSettings`.
  saveStyle(sceneName, liveStyle.settings.getCopy());
}

/**
 * Recovered `scene.nextStyle()` / `prevStyle()` — what the `NextScene` and
 * `PrevScene` key signals (E and Q) call (`nodes/3.da2ad8c8.js:6545-6552`).
 * The step moves the weather on, then the time, then the season (Off-World:
 * the time, then the location, in both directions) and `setStyle` writes the
 * keys at once through `liveSettings.setMany` (Hills
 * `SettingsManager.a31845d6.js:15438-15466`, Driftmas 33772-33801, Off-World
 * 18746-18759).
 */
export function stepLiveStyle(step: 1 | -1): void {
  const settings = liveStyle.settings;
  if (settings === offworldStyleSettings) {
    let li = OFFWORLD_LOCATIONS.indexOf(offworldStyleSettings.get("location"));
    let ti = OFFWORLD_TIMES.indexOf(offworldStyleSettings.get("time")) + step;
    if (ti >= OFFWORLD_TIMES.length) {
      ti = 0;
      li++;
      if (li >= OFFWORLD_LOCATIONS.length) li = 0;
    } else if (ti < 0) {
      ti = OFFWORLD_TIMES.length - 1;
      li--;
      if (li < 0) li = OFFWORLD_LOCATIONS.length - 1;
    }
    offworldStyleSettings.setMany({ location: OFFWORLD_LOCATIONS[li] as OffWorldLocation, time: OFFWORLD_TIMES[ti] as OffWorldTime });
    return;
  }
  const hills = settings as SettingsStore<StyleSettings>;
  const seasons = hills === driftmasStyleSettings ? DRIFTMAS_SEASON_KEYS : SEASON_KEYS;
  let si = seasons.indexOf(hills.get("season"));
  let ti = TIME_KEYS.indexOf(hills.get("time"));
  let wi = WEATHER_KEYS.indexOf(hills.get("weather")) + step;
  if (wi >= WEATHER_KEYS.length) {
    wi = 0;
    ti++;
    if (ti >= TIME_KEYS.length) {
      ti = 0;
      si++;
      if (si >= seasons.length) si = 0;
    }
  } else if (wi < 0) {
    wi = WEATHER_KEYS.length - 1;
    ti--;
    if (ti < 0) {
      ti = TIME_KEYS.length - 1;
      si--;
      if (si < 0) si = seasons.length - 1;
    }
  }
  hills.setMany({
    season: seasons[si] as SeasonId,
    time: TIME_KEYS[ti] as TimeId,
    weather: WEATHER_KEYS[wi] as WeatherId,
  });
}

/**
 * The reconstruction's `?season=` / `?time=` / `?weather=` overrides (and
 * `?location=` for Off-World), used by the validation captures. They are
 * applied to the stores without persisting, so a capture does not change what
 * the next plain visit loads.
 */
export function applyStyleOverrides(params: URLSearchParams): void {
  const season = params.get("season");
  const time = params.get("time");
  const weather = params.get("weather");
  const location = params.get("location");
  for (const store of [styleSettings, driftmasStyleSettings]) {
    if (isSeason(season)) store.set("season", season, true);
    if (isTime(time)) store.set("time", time, true);
    if (isWeather(weather)) store.set("weather", weather, true);
  }
  if (isOffWorldLocation(location)) offworldStyleSettings.set("location", location, true);
  if (isOffWorldTime(time)) offworldStyleSettings.set("time", time, true);
}

/** The STYLE tab's current value for a row (`liveConfig.get(meta.key)`). */
export function getLiveStyleValue(key: StyleKey): string | undefined {
  const settings = liveStyle.settings;
  if (settings === offworldStyleSettings) {
    if (key === "location") return offworldStyleSettings.get("location");
    if (key === "time") return offworldStyleSettings.get("time");
    return undefined;
  }
  const hills = settings as SettingsStore<StyleSettings>;
  if (key === "season") return hills.get("season");
  if (key === "weather") return hills.get("weather");
  if (key === "time") return hills.get("time");
  return undefined;
}

/**
 * Adds a listener to one STYLE row of the running scene's store; the listener
 * runs at once, as `SettingsStore.addListener` does. Returns the unsubscribe.
 */
export function onLiveStyleKey(key: StyleKey, listener: () => void): () => void {
  const store = liveStyle.settings as unknown as SettingsStore<Record<string, unknown>>;
  const wrapped = (): void => listener();
  store.addListener(key, wrapped);
  return () => store.removeListener(key, wrapped);
}

/** The value a STYLE tab option sets (`live.set(meta.key, option.key)`). */
export function setStyleValue(key: StyleKey, value: string): void {
  if (key === "location") {
    if (isOffWorldLocation(value)) offworldStyleSettings.set("location", value);
    return;
  }
  const settings = liveStyle.settings;
  if (settings === offworldStyleSettings) {
    if (key === "time" && isOffWorldTime(value)) offworldStyleSettings.set("time", value);
    return;
  }
  const hills = settings as SettingsStore<StyleSettings>;
  if (key === "season" && isSeason(value)) hills.set("season", value);
  else if (key === "time" && isTime(value)) hills.set("time", value);
  else if (key === "weather" && isWeather(value)) hills.set("weather", value);
}
