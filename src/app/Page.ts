import { loadSceneAssets } from "../assets/Assets";
import type { SceneAssets } from "../assets/Assets";
import { gameplaySettings } from "../config/ControlSettings";
import { isMobileDevice, isTouchCapable } from "../config/GraphicsSettings";
import { crashState, splashVisible, touchCapable } from "../config/LiveState";
import { compareVersions } from "../config/Version";
import { profileManager } from "../config/ProfileManager";
import { resolveRoadStyle } from "../config/RoadStyles";
import { SceneId, parseWorldHash, worldSettings } from "../config/WorldSettings";
import type { WorldSettings } from "../config/WorldSettings";
import { applyStyleOverrides, styleSettings } from "../environment/StyleSettings";
import { createEmbedNotice, ErrorScreen } from "../ui/ErrorScreen";
import { LoadBar } from "../ui/LoadBar";
import { SettingsMenu } from "../ui/settings/SettingsMenu";
import { isNewVersion, quickChangesSince } from "../ui/changelog";
import { SplashScreen } from "../ui/SplashScreen";
import { SPLASH_VERSION } from "../ui/splashContent";
import { GameApplication } from "./GameApplication";

declare global {
  interface Window {
    __SLOWROADS__?: { app: GameApplication };
  }
}

const LAST_VISIT_KEY = "last-visit";
const SEEN_VERSION_KEY = "seen-version";
/** `Id` / `Fd` (`DevMidlineGenerator.7013ef99.js:5409-5410`): the Steam promo window. */
const PROMO_START = 1791993600000;
const PROMO_END = 1793206800000;
/** `cs`: the splash comes back when the last visit is older than five minutes. */
const VISIT_TIMEOUT = 300000;

interface VisitState {
  show: boolean;
  firstVisit: boolean;
  migratedFromV1: boolean;
  /** `Ri` (`Td`): the stored version is older than the current one. */
  newVersion: boolean;
  /** `n`: the quick changes listed in the "new version" box. */
  quickChanges: string[];
}

/**
 * `cs` (`DevMidlineGenerator.7013ef99.js:5401-5416`): whether the splash opens
 * with the page. It does on a first visit, when the address has no scene hash,
 * when the last visit is more than five minutes old, and after an update.
 */
function readVisitState(): VisitState {
  let show = window.location.hash.length === 0 || window.location.hash === "#about";
  let firstVisit = false;
  const lastVisit = window.localStorage.getItem(LAST_VISIT_KEY);
  if (lastVisit !== null) {
    try {
      show = Date.now() - (JSON.parse(lastVisit) as number) > VISIT_TIMEOUT;
    } catch {
      console.warn("Failed to restore 'last-visit' state");
    }
  } else {
    firstVisit = true;
  }
  const seen = window.localStorage.getItem(SEEN_VERSION_KEY);
  const newVersion = isNewVersion(seen, SPLASH_VERSION);
  if (seen !== null && compareVersions(SPLASH_VERSION, seen) >= 0) {
    window.localStorage.setItem(SEEN_VERSION_KEY, SPLASH_VERSION);
  }
  return {
    show: firstVisit || show || newVersion,
    firstVisit,
    migratedFromV1: seen !== null && seen[0] === "1",
    newVersion,
    quickChanges: quickChangesSince(seen, SPLASH_VERSION),
  };
}

/**
 * The reconstruction's query-string share code: `?seed=`, `?style=` (a road
 * style id or index) and `?startKm=`. The original reads the share code from
 * the address bar's hash only; this is the same information in another form,
 * used when the address has no hash. The values go through the World store's
 * validation and sanitising like a parsed hash.
 */
function applyWorldQueryOverrides(params: URLSearchParams): void {
  const next: Partial<WorldSettings> = {};
  const seed = params.get("seed");
  if (seed !== null) next.seed = seed;
  const style = params.get("style");
  if (style !== null) next.roadStyle = resolveRoadStyle(style).sourceIndex;
  const scene = params.get("scene");
  if (scene !== null) {
    const key = scene.toLowerCase();
    if (key === "hills" || key === "a") next.scene = SceneId.Hills;
    else if (key === "offworld" || key === "off-world" || key === "o") next.scene = SceneId.OffWorld;
    else if (key === "driftmas" || key === "d") next.scene = SceneId.Driftmas;
  }
  const startKm = Number.parseFloat(params.get("startKm") ?? "");
  if (Number.isFinite(startKm) && startKm > 0) next.startNode = Math.floor(startKm * 100);
  worldSettings.load(next, false, false);
}

/**
 * The page shell — the recovered `Fv` (`nodes/3.da2ad8c8.js:20384-20714`).
 *
 * It decides whether the splash opens with the page, creates the game once
 * the splash has been dismissed (`!U && !Q` → `new Th()`), and shows the
 * splash again when the settings menu's HOME tab asks for it. While the
 * splash is up the game, if it exists, keeps running underneath. The settings
 * menu (`zu`) is mounted here for the whole session, before the game exists.
 */
export class Page {
  private readonly visit = readVisitState();
  /** Recovered `l` (`nodes/3.da2ad8c8.js:20240`): the UI layer over the canvas. */
  private readonly uiRoot: HTMLDivElement;
  private readonly loadBar: LoadBar;
  private readonly menu: SettingsMenu;
  private splash: SplashScreen | null = null;
  private errorScreen: ErrorScreen | null = null;
  /** `W` (`nodes/3.da2ad8c8.js:20631`): the game could not be created. */
  private webglError = false;
  private app: GameApplication | null = null;
  /** The game is being created; a second begin must not start a second one. */
  private creating = false;
  /** `Ts` (`aA`): the scene is ready, so the splash button reads "continue". */
  private continued = false;

  constructor(private readonly container: HTMLElement) {
    // The original's settings manager initialises when the page's scripts
    // load (`const Od = new dd()`): the share code in the address bar, or the
    // saved world, becomes the World store, and every settings group is
    // loaded from the current profile.
    const hash = window.location.hash;
    const parsed = parseWorldHash(hash);
    profileManager.initialise(hash);
    // The reconstruction's `?scene=` / `?seed=` / `?style=` / `?startKm=` stand
    // in for a share code when the address has none, for validation captures.
    if (!parsed) applyWorldQueryOverrides(new URLSearchParams(window.location.search));

    // Recovered `l` (`nodes/3.da2ad8c8.js:20240`): the UI layer is the first
    // child of `#main`, before the canvas; its id is `ui-dynamic` on a
    // touch-capable device and `ui-fixed` otherwise.
    this.uiRoot = document.createElement("div");
    container.appendChild(this.uiRoot);
    touchCapable.addListener(this.onTouchCapable);
    this.loadBar = new LoadBar(this.uiRoot);
    this.menu = new SettingsMenu(this.uiRoot, {
      // `dt` (20582): HOME shows the splash and leaves fullscreen.
      onShowSplash: () => {
        splashVisible.set(true);
        if (document.fullscreenElement) void document.exitFullscreen();
      },
      // `rt` (20557): the hardware-acceleration prompt's Dismiss.
      onDismissHwa: () => this.app?.unlockTicker(),
      vehicleIndex: () => this.app?.world.road.vehicleIndex ?? 0,
    });
    splashVisible.addListener(this.onSplashVisible);
    crashState.addListener(this.onCrash);
    // `Ld.onMount` / `registerAction` (`DevMidlineGenerator.7013ef99.js:4843-4853, 5429`)
    // and `Zs.registerAction(() => this.onBeforeUnload())`
    // (`SettingsManager.a31845d6.js:34640-34648`).
    window.addEventListener("beforeunload", () => {
      window.localStorage.setItem(LAST_VISIT_KEY, String(Date.now()));
      this.app?.saveProgress();
    });
  }

  start(): void {
    // The splash's visibility lives in the store from the start, so the
    // settings menu, the game and the splash's own button all see the same value.
    if (this.visit.show) splashVisible.set(true);
    else void this.createGame(false);
  }

  /** `f(l, "id", s[15] ? "ui-dynamic" : "ui-fixed")` (`nodes/3.da2ad8c8.js:20240`). */
  private readonly onTouchCapable = (touch: boolean): void => {
    this.uiRoot.id = touch ? "ui-dynamic" : "ui-fixed";
  };

  /** `Qi`: the splash is created when it becomes visible and destroyed when it is dismissed. */
  private readonly onSplashVisible = (visible: boolean): void => {
    if (visible) this.showSplash();
    else this.hideSplash();
  };

  private showSplash(): void {
    if (this.splash) return;
    const now = Date.now();
    this.splash = new SplashScreen(document.body, {
      // `bt` / `zt` (20561-20568): a touch device goes fullscreen as the
      // splash is dismissed.
      onBegin: () => {
        if (splashVisible.value && touchCapable.value) {
          const request = this.container.requestFullscreen?.() as Promise<void> | undefined;
          request?.catch(() => {});
        }
        splashVisible.set(false);
      },
      onTouch: () => gameplaySettings.set("touchscreen", true),
      firstVisit: this.visit.firstVisit,
      migratedFromV1: this.visit.migratedFromV1,
      steamPromo: now > PROMO_START && now < PROMO_END,
      // `sA = new fe(L.touchscreen)`: the Gameplay default, not the live setting.
      dynamic: isMobileDevice() && isTouchCapable(),
      continued: this.continued,
      webglError: this.webglError,
      newVersion: this.visit.newVersion,
      mobile: isMobileDevice(),
      quickChanges: this.visit.quickChanges,
    });
  }

  /** `zt` / `pt` (`nodes/3.da2ad8c8.js:20561-20568`): dismiss the splash; the first time, the game is created. */
  private hideSplash(): void {
    if (!this.splash) return;
    this.splash.destroy();
    this.splash = null;
    if (!this.app && !this.creating) void this.createGame(true);
  }

  /**
   * `!U && !Q` → `new Th()` (20624). `firstBegin` is the first dismissal of
   * the splash, where the original starts the audio (`hs.init()`, 20564).
   */
  private async createGame(firstBegin: boolean): Promise<void> {
    this.creating = true;
    try {
      applyStyleOverrides(new URLSearchParams(window.location.search));
      let assets: SceneAssets | null = null;
      // The Driftmas scene has one season; its maps come from the winter set.
      const season = worldSettings.get("scene") === SceneId.Driftmas ? "winter" : styleSettings.get("season");
      try {
        assets = await loadSceneAssets(season);
      } catch (error) {
        console.warn("Assets unavailable; using procedural fallbacks", error);
      }
      const app = new GameApplication(this.container, assets, this.menu, this.uiRoot);
      // Recovered `be.focus()` (`nodes/3.da2ad8c8.js:20447`): `#main` is focused
      // again when the game mounts (`onMount`).
      this.container.focus();
      // `bs` (a world is being built) shows the load screen in place of the HUD.
      app.onLoadStart = () => this.loadBar.reset();
      app.onLoadProgress = (progress, stage) => {
        this.loadBar.setProgress(progress);
        this.loadBar.setStage(stage);
      };
      app.onLoadEnd = () => this.loadBar.hide();
      this.app = app;
      if (firstBegin) app.audio.init();
      if (window.self !== window.top) this.uiRoot.insertBefore(createEmbedNotice(), app.hud.root);
      await app.start();
      this.continued = true;
      // Development-only handle for the comparison scripts; the production
      // build exposes nothing on `window`.
      if (import.meta.env.DEV) window.__SLOWROADS__ = { app };
    } catch (error) {
      // Recovered `catch` (`nodes/3.da2ad8c8.js:20628-20633`): the splash comes
      // back with the "Failed to initialise" message.
      console.log("Failed to initialise game");
      console.error(error);
      this.app = null;
      this.webglError = true;
      for (const child of [...this.container.children]) {
        if (child !== this.uiRoot) child.remove();
      }
      for (const child of [...this.uiRoot.children]) {
        if (child !== this.loadBar.root) child.remove();
      }
      this.loadBar.reset();
      splashVisible.set(true);
    } finally {
      this.creating = false;
    }
  }

  /** `An`: a crash replaces the pause overlay with the error screen. */
  private readonly onCrash = (): void => {
    if (!crashState.value) return;
    this.errorScreen?.destroy();
    this.errorScreen = new ErrorScreen(this.uiRoot);
  };
}
