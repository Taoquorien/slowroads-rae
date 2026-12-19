import { ScalarStore, TinyStore } from "../core/TinyStore";
import { isTouchCapable } from "./GraphicsSettings";

/**
 * The live state the page, the settings menu and the game share.
 *
 * The original keeps these in module-level stores that the Svelte components
 * subscribe to (`DevMidlineGenerator.7013ef99.js:5418-5425`,
 * `conifers.26f84295.js:25387-25395`, `nodes/3.da2ad8c8.js:6409`); a component
 * reads `store.value` when it is created and re-reads it on every change.
 */

/** `Qi` / `iA`: the splash screen covers the game. */
export const splashVisible = new ScalarStore(false);

/** `j`: the settings menu is open (the page controller's own state). */
export const settingsOpen = new ScalarStore(false);

/** `bs` / `nA`: a world is being built; the settings bar does not exist. */
export const loadingFlag = new ScalarStore(true);

/**
 * `si` / `sA`: the on-screen controls are in use. It starts as the Gameplay
 * default and the settings manager sets it to the loaded value
 * (`J9.value != E0.touchscreen && J9.set(E0.touchscreen)`).
 */
export const touchscreen = new ScalarStore(false);

/** `Gt` / `Or`: autodrive is on. */
export const autodrive = new ScalarStore(false);

/**
 * `Ks` / `J9`: the device reports touch points. The Gameplay store's
 * sanitiser overwrites it with the `touchscreen` setting on every write
 * (`Ks.set(!!e)`, `conifers.26f84295.js:25456-25457`), so after start-up it
 * follows that setting; the page and the config panel read it for their
 * touch layout.
 */
export const touchCapable = new ScalarStore(isTouchCapable());

/** `cs`: the one-off prompts the page shows. */
export const promptFlags = new TinyStore({ fps: false, hwa: false });

/** What the game's `onCrash` (`nodes/3.da2ad8c8.js:6702-6711`) hands to the error screen. */
export interface CrashInfo {
  type: string;
  msg: string;
  log: string;
}

/** `An` (`nodes/3.da2ad8c8.js:6367`): the crash the page shows, or null. */
export const crashState = new ScalarStore<CrashInfo | null>(null);
