import { ScalarStore } from "../core/TinyStore";
import { loadSceneSettings, styleSettings } from "../environment/StyleSettings";
import { audioSettings } from "./AudioSettings";
import {
  gamepadSettings,
  gameplaySettings,
  keySettings,
  mouseSettings,
  updateGamepadMapping,
  updateKeyMapping,
  updateMouseMapping,
} from "./ControlSettings";
import { debugLog } from "./DebugLog";
import { flagSettings } from "./FlagSettings";
import { firstVisitGraphics, graphicsSettings, isMobileDevice } from "./GraphicsSettings";
import { touchscreen } from "./LiveState";
import { profileSettings } from "./ProfileSettings";
import { readStoredSettings } from "./SettingsStore";
import { PROFILE_VERSION } from "./settingsMeta";
import { touchSettings } from "./TouchSettings";
import { vehicleSettings } from "./VehicleSettings";
import {
  LOADING_FLAG_KEY,
  currentWorldCodeWithDistance,
  parseWorldHash,
  randomSeed,
  recordWorldHistory,
  worldHistory,
  worldSettings,
} from "./WorldSettings";

/**
 * The settings manager — the original's `dd` (`SettingsManager.a31845d6.js:
 * 34547-34790`), created once when the page's scripts load.
 *
 * It loads every settings group from `localStorage["settings_" + name]`,
 * counts the visit, applies the first-visit graphics rule, and from then on
 * persists each group when it changes. It also owns the stored profiles: the
 * PROFILE tab's list, export and import all go through it.
 *
 * The reconstruction's `SettingsStore` writes its own storage key whenever
 * its "any" listeners run, which is what the original's `settingsChanged`
 * does from the manager's "any" listener; the manager therefore only keeps
 * the side effects of those listeners (the log lines) and the explicit writes.
 */

/** The part of a store the manager uses, whatever its value type. */
interface ManagedStore {
  load(values: object, resetToDefaults?: boolean, notify?: boolean): void;
  getCopy(): object;
  persist(): void;
  onAnyChanged(): void;
}

/** Recovered `d1`: the groups a profile carries. `Driftmas25` is undefined there. */
export const settingsStores: Record<string, ManagedStore | undefined> = {
  World: worldSettings,
  WorldHistory: worldHistory,
  Graphics: graphicsSettings,
  Gameplay: gameplaySettings,
  Vehicle: vehicleSettings,
  Audio: audioSettings,
  Keys: keySettings,
  Touch: touchSettings,
  Mouse: mouseSettings,
  Gamepad: gamepadSettings,
  Flags: flagSettings,
};

/** Recovered `T1`: the profiles the player has switched away from. */
export const storedProfiles: Record<string, StoredProfile> = {};

/** Recovered `n7`: bumped on every profile load; the vehicle re-applies its settings. */
export const profileGeneration = new ScalarStore(0);

export interface StoredProfile {
  version?: string;
  profile?: Record<string, unknown>;
  settings?: Record<string, unknown>;
}

export interface SaveFile {
  version: string;
  settings: Record<string, unknown>;
  profile: unknown;
}

/** Recovered `n`: the groups a profile load notifies key by key. */
const PARTIAL_GROUPS = ["Audio", "Keys", "Touch", "Mouse", "Gamepad", "Flags", "WorldHistory"];

class ProfileManager {
  /**
   * Recovered `initialise()`. `hash` is the address bar's share code.
   */
  initialise(hash: string): void {
    let interrupted = false;
    if (localStorage.getItem(LOADING_FLAG_KEY)) {
      interrupted = true;
      localStorage.removeItem("settings_World");
      debugLog.add("SETTINGS: Loading flag is set; overriding world settings");
    }
    localStorage.setItem(LOADING_FLAG_KEY, "true");
    const parsed = parseWorldHash(hash);
    if (parsed && !interrupted) {
      debugLog.add("WORLD: Loading hash override");
      worldSettings.load(parsed, true, false);
    } else {
      // The original spreads an empty object here (`...Hs`, a function that
      // only ever returns `{}`) over the saved world.
      worldSettings.load(readStoredSettings("settings_World"), true, false);
    }
    worldSettings.addListener("any", () => {
      debugLog.add("WORLD: Loading hash " + currentWorldCodeWithDistance());
    });
    worldHistory.load(readStoredSettings("settings_WorldHistory"));
    profileSettings.load(this.getStoredProfile());
    profileSettings.set("totalVisits", profileSettings.get("totalVisits") + 1);
    this.loadStoredProfiles();

    graphicsSettings.load(readStoredSettings("settings_Graphics"));
    if (profileSettings.get("totalVisits") === 1) {
      graphicsSettings.setMany(firstVisitGraphics(isMobileDevice(), window.screen.width, window.screen.height));
    }
    const logGraphics = (): void => {
      debugLog.add("SETTINGS: View distance " + graphicsSettings.get("viewDistance") + ", detail " + graphicsSettings.get("detail"));
    };
    graphicsSettings.addListener("viewDistance", logGraphics);
    graphicsSettings.addListener("detail", logGraphics);

    gameplaySettings.load(readStoredSettings("settings_Gameplay"));
    gameplaySettings.set("hideUI", false);
    if (touchscreen.value !== gameplaySettings.get("touchscreen")) {
      touchscreen.set(gameplaySettings.get("touchscreen"));
    }

    vehicleSettings.load(readStoredSettings("settings_Vehicle"));
    audioSettings.load(readStoredSettings("settings_Audio"));
    keySettings.load(readStoredSettings("settings_Keys"));
    updateKeyMapping();
    mouseSettings.load(readStoredSettings("settings_Mouse"));
    updateMouseMapping();
    gamepadSettings.load(readStoredSettings("settings_Gamepad"));
    updateGamepadMapping();
    touchSettings.load(readStoredSettings("settings_Touch"));
    flagSettings.load(readStoredSettings("settings_Flags"));
  }

  /** Recovered `onBeforeUnload()`; the page registers it for `beforeunload`. */
  onBeforeUnload(vehicleIndex: number): void {
    this.saveCurrentProgress(vehicleIndex);
  }

  /**
   * Recovered `saveCurrentProgress()`: the next visit without a share code
   * starts where the vehicle is now, and the world is recorded in the history.
   */
  saveCurrentProgress(vehicleIndex: number): void {
    worldSettings.set("startNode", vehicleIndex, true);
    worldSettings.persist();
    recordWorldHistory(vehicleIndex);
  }

  /** Recovered `forceNewSeed()`. */
  forceNewSeed(): void {
    worldSettings.set("seed", randomSeed(), true);
    worldSettings.persist();
    // The page's own path, not the site root: a build served from a
    // subdirectory has to stay in it.
    window.history.replaceState(null, "", window.location.origin + window.location.pathname);
  }

  /** Recovered `getSaveFile()`: the `.roads` file the PROFILE tab exports. */
  getSaveFile(vehicleIndex: number): string {
    const file: SaveFile = {
      version: PROFILE_VERSION,
      settings: {},
      profile: JSON.parse(localStorage.getItem("profile") as string) as unknown,
    };
    this.saveCurrentProgress(vehicleIndex);
    for (const name in settingsStores) {
      if (!settingsStores[name]) continue;
      try {
        file.settings[name] = JSON.parse(localStorage.getItem("settings_" + name) as string) as unknown;
      } catch (error) {
        console.warn("Could not save invalid settings for", name);
        console.warn(error);
      }
    }
    file.settings.Scene = { scene: 0, savedConfigs: { Hills: { ...styleSettings.getCopy() } } };
    const vehicle = file.settings.Vehicle as Record<string, unknown> | null;
    if (vehicle) {
      delete vehicle.tuningConfig;
      delete vehicle.tuningConfigMeta;
    }
    return JSON.stringify(file);
  }

  /** Recovered `parseSaveFile()`: defined in the original, never called. */
  parseSaveFile(text: string): boolean {
    try {
      const settings = (JSON.parse(text) as { settings: Record<string, unknown> }).settings;
      for (const name in settingsStores) {
        if (settings[name]) localStorage.setItem("settings_" + name, JSON.stringify(settings[name]));
        else console.warn("No saved settings for ", name);
      }
      console.log("Loaded settings");
    } catch (error) {
      console.error("Failed to parse save file");
      console.error(error);
      return false;
    }
    return true;
  }

  /** Recovered `getStoredProfile()`: an unreadable profile is dropped. */
  getStoredProfile(): Record<string, unknown> {
    const raw = localStorage.getItem("profile");
    if (raw) {
      try {
        return JSON.parse(raw) as Record<string, unknown>;
      } catch {
        console.error("Failed to load profile");
        localStorage.removeItem("profile");
      }
    }
    return {};
  }

  /** Recovered `loadStoredProfiles()`: the current profile is not a stored one. */
  loadStoredProfiles(): void {
    for (const name of Object.keys(storedProfiles)) delete storedProfiles[name];
    const raw = localStorage.getItem("stored-profiles");
    let parsed: Record<string, StoredProfile> = {};
    if (raw) {
      try {
        parsed = JSON.parse(raw) as Record<string, StoredProfile>;
      } catch {
        console.warn("Failed to load stored profiles");
        parsed = {};
      }
    }
    for (const name in parsed) storedProfiles[name] = parsed[name] as StoredProfile;
    if (profileSettings.get("name") in storedProfiles) delete storedProfiles[profileSettings.get("name")];
  }

  /** Recovered `saveStoredProfiles()`. */
  saveStoredProfiles(): void {
    localStorage.setItem("stored-profiles", JSON.stringify(storedProfiles));
  }

  /**
   * Recovered `loadStoredProfile(name)`: every group is replaced by the
   * profile's own copy, the gameplay readouts and the scene style are
   * refreshed, and the World group is announced so the game rebuilds if the
   * world differs.
   */
  loadStoredProfile(name: string): void {
    if (!storedProfiles[name]) console.log("No profile by the name of " + name + "; creating new");
    const stored = storedProfiles[name] ?? {};
    console.log("Loading stored profile for ", name);
    const settings = stored.settings ?? {};
    profileGeneration.set(profileGeneration.value + 1);
    for (const group in settingsStores) {
      const store = settingsStores[group];
      if (!store) continue;
      const values = settings[group];
      store.load(values && typeof values === "object" ? values : {}, true, PARTIAL_GROUPS.indexOf(group) >= 0);
      localStorage.setItem("settings_" + group, JSON.stringify(store.getCopy()));
    }
    gameplaySettings.onChanged("units");
    gameplaySettings.onChanged("odomMode");
    gameplaySettings.onChanged("showUpcomingRoad");
    gameplaySettings.onChanged("showDebug");
    gameplaySettings.onChanged("cameraMode");
    if (settings.Scene) loadSceneSettings(settings.Scene);
    worldSettings.onAnyChanged();
    const profile = stored.profile ?? {};
    profile.name = name;
    profileSettings.load(profile, true, true);
    delete storedProfiles[name];
    this.saveStoredProfiles();
  }

  /** Recovered `storeCurrentProfile()`: set the current profile aside under its name. */
  storeCurrentProfile(): void {
    const entry: StoredProfile = {
      version: PROFILE_VERSION,
      profile: { ...profileSettings.getCopy() },
      settings: {},
    };
    for (const group in settingsStores) {
      const store = settingsStores[group];
      if (store) (entry.settings as Record<string, unknown>)[group] = { ...store.getCopy() };
    }
    storedProfiles[profileSettings.get("name")] = entry;
    this.saveStoredProfiles();
  }
}

/** The original's module-level `Od`. */
export const profileManager = new ProfileManager();
