import { CineonToneMapping, SRGBColorSpace, Scene, WebGLRenderer } from "three";
import type { PerspectiveCamera } from "three";
import { loadSeasonAssets } from "../assets/Assets";
import type { SceneAssets, SeasonAssets } from "../assets/Assets";
import type { VehicleAssetSet } from "../assets/vehicleAssets";
import { AudioManager } from "../audio/AudioManager";
import { CameraController } from "../camera/CameraController";
import {
  AutodriveMode,
  DriveLane,
  RoadWidth,
  ShowUpcomingRoad,
  cameraState,
  gameplaySettings,
  keySettings,
  mouseSettings,
} from "../config/ControlSettings";
import { debugLog } from "../config/DebugLog";
import {
  debugCell,
  debugDetail,
  debugDrawCalls,
  debugFps,
  debugGeometries,
  debugHead,
  debugJobs,
  debugPos,
  debugPriorityJobs,
  debugSimSpeed,
  debugTail,
  debugTile,
  debugTriangles,
  debugVehicleIndex,
  debugViewDistance,
} from "../config/DebugStores";
import { flagSettings } from "../config/FlagSettings";
import {
  MAX_FRAMERATES,
  RENDER_SCALES,
  graphicsSettings,
  isMobileDevice,
  resolveGraphicsSelection,
} from "../config/GraphicsSettings";
import type { GraphicsSelection } from "../config/GraphicsSettings";
import {
  autodrive,
  crashState,
  loadingFlag,
  promptFlags,
  settingsOpen,
  splashVisible,
  touchCapable,
  touchscreen,
} from "../config/LiveState";
import { profileGeneration, profileManager } from "../config/ProfileManager";
import { vehicleSettings } from "../config/VehicleSettings";
import {
  SCENE_LABELS,
  SceneId,
  clearLoadingFlag,
  recordWorldHistory,
  updateLocationHash,
  worldSettings,
} from "../config/WorldSettings";
import type { WorldSettings } from "../config/WorldSettings";
import { GameLoop } from "../core/GameLoop";
import { driftmasStyleSettings, offworldStyleSettings, setLiveStyle, stepLiveStyle, styleSettings } from "../environment/StyleSettings";
import { InputManager } from "../input/InputManager";
import { VehicleInputManager } from "../input/VehicleInputManager";
import { LoadQueue } from "../terrain/tiles/LoadQueue";
import { wallShadowFactor } from "../terrain/fields/FieldWallMaterial";
import { ConfigPanel } from "../ui/ConfigPanel";
import { DebugPanel } from "../ui/DebugPanel";
import { HUD, type HudState } from "../ui/HUD";
import { MouseSteerBar } from "../ui/MouseSteerBar";
import { Prompt, Prompts } from "../ui/Prompts";
import { Stats } from "../ui/Stats";
import type { SettingsMenu } from "../ui/settings/SettingsMenu";
import { TouchControls } from "../ui/TouchControls";
import { UpcomingRoad } from "../ui/UpcomingRoad";
import { Vehicle } from "../vehicle/Vehicle";
import { SpeedControl } from "../vehicle/SpeedControl";
import { createVehicle, switchVehicleType } from "../vehicle/registry";
import { DriftmasWorld } from "../world/DriftmasWorld";
import { OffWorldWorld } from "../world/OffWorldWorld";
import { World } from "../world/World";
import { PromptDirector } from "./PromptDirector";
import { Odometer } from "./Odometer";

/**
 * `Tn` (`nodes/3.da2ad8c8.js:6410-6425`): the browser's name, for the debug
 * log. The Opera test is the original's, including its `indexOf` arithmetic:
 * a user agent that starts with "Opera" is not reported as Opera.
 */
function browserName(): string {
  const ua = navigator.userAgent;
  if ((ua.indexOf("Opera") || ua.indexOf("OPR")) != -1) return "Opera";
  if (ua.indexOf("Edg") != -1) return "Edge";
  if (ua.indexOf("Chrome") != -1) return "Chrome";
  if (ua.indexOf("Safari") != -1) return "Safari";
  if (ua.indexOf("Firefox") != -1) return "Firefox";
  if (ua.indexOf("MSIE") != -1 || (document as unknown as { documentMode?: unknown }).documentMode) return "IE";
  return "Unknown";
}

/** The scenes `setScene` can build: Hills (`World`), Driftmas (`DriftmasWorld`) and Off-World (`OffWorldWorld`). */
export type SceneWorld = World | DriftmasWorld | OffWorldWorld;

/**
 * Wires the game together: renderer, the world (terrain, road, vegetation,
 * sky), the vehicle, the camera, input, HUD, audio and the frame ticker.
 *
 * The original bootstraps through a Svelte page controller (`Bd`), a WebGL
 * scene manager and a vehicle manager (`nodes/3.da2ad8c8.js:6400-6900`). The
 * ticker drives both phases of the game: `updateLoad` drains the scheduler's
 * blocking jobs while a scene is being built, `updateLive` runs the game.
 * A world is rebuilt in place when the share code changes
 * (`onWorldSettingsChanged` → `setScene`, 6626-6675); everything in this class
 * except `world` survives that, exactly like the original's vehicle node,
 * camera controller and HUD.
 */
export class GameApplication {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  /** Recovered `V`/`Ei`: the job scheduler every generated asset streams through. */
  readonly loadQueue = new LoadQueue();
  /** The world the vehicle is driving in; GENERATE replaces it in place. */
  world: SceneWorld;
  readonly vehicle: Vehicle;
  /** The loaded vehicle models and maps; the node switches between them. */
  private readonly vehicleAssets: VehicleAssetSet | null;
  /** Recovered `Le`: the DOM input manager. */
  readonly input: InputManager;
  /** Recovered `pe`: the vehicle input manager. */
  readonly inputs: VehicleInputManager;
  /** Recovered `Fd`: the camera controller. */
  readonly cameraController: CameraController;
  /** Recovered speed control: `updateSpeedControl` and the target steps. */
  readonly speedControl: SpeedControl;
  readonly hud: HUD;
  /** Recovered `qd`: the debug overlay, a child of the document body (F4). */
  readonly stats: Stats;
  /** Recovered `Rl` and the profile accumulators behind it. */
  readonly odometer: Odometer;
  /** The mouse-steer indicator and its RESET label. */
  readonly mouseSteerBar: MouseSteerBar;
  /** Recovered prompt store `$e` and its view. */
  readonly prompts: Prompts;
  /** Recovered upcoming-road map (`#upcoming-container`). */
  readonly upcomingRoad: UpcomingRoad;
  /** Recovered `xf`: the WORLD / STYLE / VEHICLE panel. */
  readonly configPanel: ConfigPanel;
  readonly audio: AudioManager;
  /** The page's settings menu (`zu`), which is mounted for the whole session. */
  private readonly menu: SettingsMenu;
  private readonly params: URLSearchParams;
  /** `Ze.touchscreen`: the on-screen controls exist. */
  private touchControls: TouchControls | null = null;
  private readonly loop: GameLoop;
  /** The container's size observer (`he`, `nodes/3.da2ad8c8.js:20447`). */
  private resizeObserver: ResizeObserver | null = null;
  /** Recovered pause overlay (`gv`, `nodes/3.da2ad8c8.js:18786-18820`). */
  private readonly pauseOverlay: HTMLDivElement;
  /** The game has reached its loaded state. */
  private started = false;
  /** `this.update` is the load or the live function (`initLoad`, 6655-6659). */
  private phase: "load" | "live" = "load";
  /** `this.render = this.renderLive` (6571-6583): the load progress has reached 1. */
  private renderLive = false;
  /** The frame's update was the live one, so the queue is stepped after its draw (`Ei.update`, 6790). */
  private liveFrame = false;
  /** `vehicleManager.sceneReady` (895-1000): the vehicle updates once the scene has reached it. */
  private vehicleReady = false;
  /** `vehicleManager.hasInit` (974-980): the first scene-ready initialises the vehicle manager. */
  private vehicleManagerInitialised = false;
  /** `H.hasInit` (14087-14089): the vehicle's elements are loaded and it has been placed. */
  private vehicleInitialised = false;
  /** A rebuild is waiting for the season's assets; the ticker idles in the meantime. */
  private preparing = false;
  /** Rebuilds run one after another, so a second change is never lost. */
  private rebuildChain: Promise<void> | null = null;
  /** The rebuild `generateWorld` waits for. */
  private pendingRebuild: Promise<void> | null = null;
  /** `curSettings` (6673): the world the current scene was built for. */
  private curSettings: WorldSettings = worldSettings.getCopy();
  /** The ticker has been initialised, so the settings menu may pause it. */
  private tickerReady = false;
  private crashed = false;
  /** The page's load bar: shown while a world is built, hidden when it is ready. */
  onLoadStart: (() => void) | null = null;
  onLoadProgress: ((progress: number, stage: string) => void) | null = null;
  onLoadEnd: (() => void) | null = null;
  /** Resolves `start()` when the first scene has finished loading. */
  private firstLoad: (() => void) | null = null;
  /** `pausedInterval`: keeps the input signals alive while the ticker is paused. */
  private pausedInterval: number | null = null;
  /** `renderLive` (6677-6686): the frame limiter's state. */
  private prevRender = 0;
  private frameCounter = 0;
  private targetFrameTime = 1000 / 60;
  /** The debug frame counter (6745-6753): frames drawn in the last second. */
  private debugFrameTimer = 1;
  private debugFrame = 0;
  private debugUpdateTimer = 0.1;
  /** The text panel of the debug overlay; it exists only while `showDebug` is on. */
  private debugPanel: DebugPanel | null = null;
  private fps = 0;
  private fpsTimeout: number | null = null;
  /** The hardware-acceleration check's state (6705-6725). */
  private confirmHWA = false;
  private confirmHWATime = 0;
  private confirmHWACount = 0;
  private profileGenerationSeen = 0;
  private readonly promptDirector: PromptDirector;
  /** Recovered `Gt`: autodrive is on. */
  private autodrive = false;
  /**
   * Recovered `canDisableAutodrive`: the drive keys only cancel autodrive
   * once they have been released since it was switched on.
   */
  private canDisableAutodrive = true;

  get camera(): PerspectiveCamera {
    return this.cameraController.camera;
  }

  /** The graphics selection the current world was built with. */
  get selection(): GraphicsSelection {
    return this.world.selection;
  }

  // The world owns these; the getters keep the dev handle and the validation
  // scripts reading `app.road`, `app.terrain`, … across a rebuild.
  get style() {
    return this.world.style;
  }
  /** The HUD readout's style name: the Hills road style's label or the scene's name. */
  get styleLabel(): string {
    return "label" in this.style ? this.style.label : (SCENE_LABELS[worldSettings.get("scene") as SceneId] ?? "");
  }
  get season() {
    return this.world.season;
  }
  get conditions() {
    return this.world.conditions;
  }
  get graphics() {
    return this.world.graphics;
  }
  get roadWidth() {
    return this.world.roadWidth;
  }
  get heightField() {
    return this.world instanceof World ? this.world.heightField : null;
  }
  get heightmapLayerState() {
    return this.world.heightmapLayerState;
  }
  get treeDistribution() {
    return this.world instanceof OffWorldWorld ? null : this.world.treeDistribution;
  }
  get road() {
    return this.world.road;
  }
  get tileIndex() {
    return this.world.tileIndex;
  }
  get corridor() {
    return this.world instanceof World ? this.world.corridor : null;
  }
  get surface() {
    return this.world.surface;
  }
  get roadMaterial() {
    return this.world instanceof World ? this.world.roadMaterial : null;
  }
  get roadMesh() {
    return this.world instanceof OffWorldWorld ? null : this.world.roadMesh;
  }
  get bridgeController() {
    return this.world instanceof OffWorldWorld ? null : this.world.bridgeController;
  }
  get terrainMaterial() {
    return this.world instanceof World ? this.world.terrainMaterial : null;
  }
  get seaMaterial() {
    return this.world instanceof World ? this.world.seaMaterial : null;
  }
  get terrain() {
    return this.world.terrain;
  }
  get trees() {
    return this.world instanceof OffWorldWorld ? null : this.world.trees;
  }
  get grass() {
    return this.world instanceof OffWorldWorld ? null : this.world.grass;
  }
  get bushes() {
    return this.world instanceof OffWorldWorld ? null : this.world.bushes;
  }
  get environment() {
    return this.world instanceof World ? this.world.environment : null;
  }

  constructor(
    private readonly container: HTMLElement,
    private readonly assets: SceneAssets | null = null,
    menu: SettingsMenu,
    private readonly uiRoot: HTMLElement,
  ) {
    this.menu = menu;
    // Evidence: nodes/3.da2ad8c8/entry.js:6523-6529 — the original passes
    // `antialias: true, powerPreference: "high-performance", stencil: false,
    // logarithmicDepthBuffer: false`. Three 0.155 still defaults `stencil` to
    // true, so both flags have to be passed explicitly.
    this.renderer = new WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
      stencil: false,
      logarithmicDepthBuffer: false,
    });
    this.updatePixelRatio();
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    // Evidence: nodes/3.da2ad8c8/entry.js:6017-6022. The original enables the
    // shadow map without changing its type, sets the clear colour to 0x444444,
    // and assigns the imported tone-mapping constant `w` (=3, Cineon). Exposure
    // is left at the renderer default of 1.
    this.renderer.shadowMap.enabled = true;
    this.renderer.toneMapping = CineonToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.setClearColor(0x444444);
    this.renderer.domElement.classList.add("game-canvas");
    container.appendChild(this.renderer.domElement);

    this.params = new URLSearchParams(window.location.search);
    // `initLoad()` before the scene exists, as `onWorldSettingsChanged` does at
    // mount: the scheduler is cleared before the scene queues its jobs.
    this.initLoad();
    // Recovered `hs = new wg()`: the scenes, vehicle controllers and chimes
    // all request their nodes from this manager, so it exists first.
    this.audio = new AudioManager();

    this.world = this.createWorld(assets);
    this.scene.add(this.world.container);

    this.vehicleAssets = assets?.vehicle ?? null;
    this.vehicle = createVehicle(
      vehicleSettings.get("type"),
      this.world.surface,
      this.world.road,
      this.vehicleAssets,
      worldSettings.get("scene"),
      this.audio,
    );
    this.scene.add(this.vehicle.group);
    this.applyDriveLaneOffset();
    this.syncAutodriverLane();
    this.world.attachVehicle(this.vehicle);
    this.profileGenerationSeen = profileGeneration.value;
    // Recovered `Bd.onReset()` (nodes/3.da2ad8c8.js:1153-1158): the vehicle
    // calls it from its own `reset()`. It clears the wrong-way state and the
    // prompt and writes the address bar with two decimals. It does not touch
    // the `hasUsedReset` flag: the original sets that in the `Reset` signal
    // branch of `updateLive` alone, so the placement at load and the
    // autodriver's own resets leave the "return to the road" hint available.
    this.vehicle.onReset = () => {
      this.world.road.wrongWay = false;
      this.prompts.set(Prompt.None);
      updateLocationHash(this.world.road.vehicleNode.i, true);
    };
    // Recovered `qi.Headlights` event: the cats-eyes follow the headlight state
    // (`initialiseLoad` creates the controller).
    this.vehicle.onHeadlightsChange = () => {
      if (this.world instanceof OffWorldWorld) return;
      this.world.catsEyes?.updateVisibility();
    };

    // Recovered pause overlay (`gv`, `nodes/3.da2ad8c8.js:18786-18820`). It is
    // the first child of the UI layer (`#ui-dynamic` / `#ui-fixed`), so the
    // settings bar (same stacking level, later in the document) stays crisp
    // above it.
    this.pauseOverlay = document.createElement("div");
    this.pauseOverlay.className = "paused";
    this.pauseOverlay.textContent = "PAUSED";
    this.uiRoot.insertBefore(this.pauseOverlay, this.uiRoot.firstChild);
    this.hud = new HUD(this.uiRoot);
    this.input = new InputManager();
    this.input.init(container, this.renderer.domElement, this.uiRoot);
    // `Ns.hasInit || Ns.init()` inside the keydown handler: the audio starts on
    // the first key or button press.
    this.input.onFirstGesture = () => this.audio.init();

    const vehicle = this.vehicle;
    this.inputs = new VehicleInputManager({
      dom: this.input,
      vehicle: {
        get speed() {
          return vehicle.speed;
        },
        get direction() {
          return vehicle.physics.direction;
        },
        get topSpeed() {
          return vehicle.physics.tuning.topSpeed;
        },
        get steerInterval() {
          return vehicle.physics.tuning.steerInterval;
        },
      },
      appTime: () => this.loop.elapsed,
      isCinecam: () => cameraState.get("isCinecam"),
    });
    this.inputs.initialise();

    // Recovered `onMount`: `this.cameraController = new Fd(t)`,
    // `this.renderScene.add(this.cameraController.container)`.
    this.cameraController = new CameraController({
      dom: container,
      canvas: this.renderer.domElement,
      vehicle: this.vehicle,
      input: this.input,
      inputs: this.inputs,
      // `Tr.getXZ(x, z, node)` with the vehicle's node: the road surface or
      // the chunk height (`SettingsManager.a31845d6.js:7319`).
      terrainHeight: (x, z) => this.world.surface.heightAt(x, z),
      // The same call without a node: the raw tile height (the cinecam).
      rawTerrainHeight: (x, z) => this.world.terrain.getXZ(x, z),
    });
    this.cameraController.setFarPlane(Math.max(this.graphics.fogDistance, this.graphics.cloudRange));
    this.scene.add(this.cameraController.container);
    this.world.attachCamera(this.cameraController.camera);
    // `this.stats = new qd()` (6491-6494): the overlay sits at the top left,
    // 282 px in, above everything else.
    this.stats = new Stats();
    this.stats.dom.style.left = "282px";
    this.stats.dom.style.zIndex = "9999";
    document.body.appendChild(this.stats.dom);

    this.speedControl = new SpeedControl(this.vehicle.physics);
    this.setTouchscreen(gameplaySettings.get("touchscreen"));
    gameplaySettings.addListener("touchscreen", this.setTouchscreen);

    this.odometer = new Odometer(
      this.world.road,
      () => this.autodrive,
      () => this.vehicle.speed,
    );
    this.vehicle.odometerKm = () => this.odometer.value;
    this.mouseSteerBar = new MouseSteerBar(this.hud.root, this.inputs);

    this.prompts = new Prompts(this.hud.root);
    // Recovered `Sv` / `Oo`: the panel lives in the in-game UI and talks to
    // the game's singletons (`Ee.vehicleIndex`, `fi`, `Ks`, `Le`, `pe`).
    this.configPanel = new ConfigPanel(this.hud.root, {
      vehicleIndex: () => this.world.road.vehicleIndex,
      isLoading: () => !this.renderLive,
      isTouchCapable: () => touchCapable.value,
      lockKeys: () => this.input.lockKeys("config"),
      unlockKeys: () => this.input.unlockKeys("config"),
      lockMouse: () => this.inputs.lockMouse(),
      unlockMouse: (reset) => this.inputs.unlockMouse(reset),
      generate: (next) => {
        void this.generateWorld(next);
        this.inputs.unlockMouse(true);
      },
      onOpenChange: () => {
        // `enabled: !s[9] && !s[1]`: the touch controls stop taking input
        // while the config panel is open.
        this.touchControls?.setEnabled(!this.configPanel.isOpen && !settingsOpen.value);
      },
    }, () => this.hud.anchor);
    // Recovered: the map sits at the bottom of the screen, or on top on touch
    // devices (`position: s[29] ? 1 : 0`).
    const app = this;
    this.upcomingRoad = new UpcomingRoad(
      this.hud.root,
      {
        vehiclePosition: this.vehicle.position,
        // The node is read from the live world, so the map follows a rebuild.
        get vehicleNode() {
          return app.world.road.vehicleNode;
        },
      },
      gameplaySettings.get("touchscreen") ? 1 : 0,
    );
    this.refreshUpcomingRoad();
    // Recovered `{#if !interior}` around the upcoming-road map.
    this.upcomingRoad.setInterior(this.vehicle.isInterior);
    cameraState.addListener("isInterior", this.onInteriorChanged);
    cameraState.addListener("isCinecam", this.onInteriorChanged);
    this.promptDirector = new PromptDirector(this.prompts);

    this.loop = new GameLoop(
      (dt) => this.update(dt),
      (_appTime, dt) => this.render(dt),
      () => gameplaySettings.get("pauseOnUnfocus"),
    );
    // Recovered `onTickerState` (`nodes/3.da2ad8c8.js:6618-6624`): while the
    // ticker is paused the input manager keeps updating every 10 ms, so the
    // key signals (pause, hide UI, camera, ...) still work, and the 10 s
    // framerate check is re-armed.
    this.loop.addStateListener(this.onTickerState);
    // `Je.addSlowListener(this.updateUI.bind(this))` (913) and the upcoming
    // road's own slow listener (16757).
    this.loop.addSlowListener(this.updateHud);
    this.loop.addSlowListener(() => this.upcomingRoad.tick());
    this.audio.bindTicker(this.loop);

    // Recovered key-signal listeners (`nodes/3.da2ad8c8.js:6545-6566`).
    this.inputs.addListener("NextScene", () => stepLiveStyle(1));
    this.inputs.addListener("PrevScene", () => stepLiveStyle(-1));
    this.inputs.addListener("ToggleUI", () => gameplaySettings.set("hideUI", !gameplaySettings.get("hideUI")));
    this.inputs.addListener("Pause", () => this.loop.toggle());
    // Recovered Escape handler (`nodes/3.da2ad8c8.js:20452-20460`): with the
    // splash up it dismisses the splash, then it resumes a paused game, and
    // otherwise toggles the settings.
    this.input.addListener("Escape", () => {
      if (splashVisible.value && this.loop.paused) splashVisible.set(!splashVisible.value);
      else if (!settingsOpen.value && this.loop.paused) this.loop.start();
      else settingsOpen.set(!settingsOpen.value);
    });
    this.inputs.addListener("IncSpeedControl", () => this.speedControl.increase());
    this.inputs.addListener("DecSpeedControl", () => this.speedControl.decrease());
    this.inputs.addListener("ToggleSpeedControlMode", () => this.speedControl.toggleMode());
    this.inputs.addListener("AutodriveMode", () => {
      gameplaySettings.set("autodriveMode", (gameplaySettings.get("autodriveMode") + 1) % 3);
    });
    // `Le.addListener(ei.mapping.ToggleDebug, …)` (20461-20463).
    this.input.addListener(keySettings.get("mapping").ToggleDebug, () => {
      gameplaySettings.set("showDebug", !gameplaySettings.get("showDebug"));
    });
    // (6495-6497) The overlay is shown only while `showDebug` is on.
    gameplaySettings.addListener("showDebug", (visible) => {
      this.stats.dom.style.display = visible ? "block" : "none";
    });
    // `{#if N}` (20177, 20315-20325): the text panel is the first child of the
    // UI layer while `showDebug` is on, and does not exist otherwise.
    gameplaySettings.addListener("showDebug", this.setDebugPanel);
    gameplaySettings.addListener("hideUI", this.refreshVisibility);
    // `Ks.addListener(ue => oe = ue)` (20538): the touch-capability store
    // switches the UI layer between `#ui-fixed` and `#ui-dynamic` (Page owns
    // the id) and mounts or removes the touch controls.
    touchCapable.addListener(this.refreshVisibility);
    gameplaySettings.addListener("autodriveMode", () => this.hud.setAutodrive(this.autodrive, autodriveModeKey()));
    // `We.addListener("renderScale" | "useNativeRenderScale", this.updatePixelRatio)`.
    graphicsSettings.addListener("renderScale", this.updatePixelRatio);
    graphicsSettings.addListener("useNativeRenderScale", this.updatePixelRatio);
    // `We.addListener("viewDistance" | "detail", this.onGraphicsSettingsChanged, !0)`.
    graphicsSettings.addListener("viewDistance", this.onGraphicsSettingsChanged, true);
    graphicsSettings.addListener("detail", this.onGraphicsSettingsChanged, true);
    // `bi.set(X.viewDistance), Ci.set(X.detail)` (SettingsManager 34590-34593).
    graphicsSettings.addListener("viewDistance", this.onGraphicsDebug);
    graphicsSettings.addListener("detail", this.onGraphicsDebug);
    // `We.addListener("maxFramerate", this.updateMaxFramerate)`.
    graphicsSettings.addListener("maxFramerate", this.updateMaxFramerate);
    // `ne.addListener("roadWidth", …, !0)` and `ne.addListener("fullscreen", …, !0)`,
    // then `ne.set("fullscreen", !1)` (6510-6524).
    gameplaySettings.addListener("roadWidth", this.onRoadWidthSetting, true);
    gameplaySettings.addListener("fullscreen", this.onFullscreen, true);
    gameplaySettings.set("fullscreen", false);
    // `ne.addListener("driveLane", this.updateDriveLane.bind(this))` (948) and
    // the autodriver's own listener to the lane, added after it so that the car
    // is put on its new lane first. The original has no listener for
    // `autodriveSpeedFactor`: the autodriver reads it live (6037).
    gameplaySettings.addListener("driveLane", this.updateDriveLane);
    gameplaySettings.addListener("driveLane", this.onAutodriverDriveLane);
    gameplaySettings.addListener("showUpcomingRoad", this.refreshUpcomingRoad);
    // `Ve.addListener("any", this.onWorldSettingsChangedBound)` (6606).
    worldSettings.addListener("any", this.onWorldSettingsChanged, true);
    // `Ss(Ve.startNode)` (nodes/3.da2ad8c8.js:6592): the game's init writes the
    // address bar with whole kilometres, before the scene is loaded. The
    // vehicle's first reset then writes it with two decimals (`onReset`, 1155),
    // so a share code that was opened with decimals keeps them while the car
    // stands at its start.
    updateLocationHash(worldSettings.get("startNode"));
    // `xi.addListener(profileGeneration)` → the vehicle manager's `applySettings`.
    profileGeneration.addListener(this.applyProfileSettings);
    // Recovered (`nodes/3.da2ad8c8.js:20617-20622`): opening the settings
    // pauses the game and disables the mouse, closing it resumes both.
    settingsOpen.addListener(this.onSettingsOpen);
    // Recovered `liveSettings.addListener("any", this.onSceneSettingsChangedBound, true)`:
    // a style change is applied to the running world, with no loading screen.
    // Both scenes' stores are listened to; the running world reads its own.
    styleSettings.addListener("any", this.onStyleChanged, true);
    driftmasStyleSettings.addListener("any", this.onStyleChanged, true);
    offworldStyleSettings.addListener("any", this.onStyleChanged, true);

    // Recovered: a `ResizeObserver` on the container drives `setSize`
    // (`nodes/3.da2ad8c8.js:20446-20449`); its first callback sizes the camera,
    // the renderer and the input manager when the game is mounted.
    this.resizeObserver = new ResizeObserver(() => this.setSize(this.container.offsetWidth, this.container.offsetHeight));
    this.resizeObserver.observe(this.container);
    this.hud.onAutodriveToggle = () => {
      this.setAutodrive(!this.autodrive);
      return this.autodrive;
    };
    // Recovered `h(v)` (`nodes/3.da2ad8c8.js:18538-18542`): the arrows wrap
    // the autodrive mode 0..2 and write `ne.set("autodriveMode", y)`.
    this.hud.onAutodriveMode = (delta) => {
      let mode = gameplaySettings.get("autodriveMode") + delta;
      if (mode < 0) mode = 2;
      else if (mode > 2) mode = 0;
      gameplaySettings.set("autodriveMode", mode);
    };
    this.hud.onSpeedControlToggle = () => this.speedControl.toggle();
    this.hud.onSpeedControlMode = (delta) => this.speedControl.cycleMode(delta);
    this.hud.onSpeedControlAdjust = (direction) => {
      if (direction > 0) this.speedControl.increase();
      else this.speedControl.decrease();
    };

    // The original's DOM order is: pause overlay, debug HUD, settings, HUD,
    // canvas (`nodes/3.da2ad8c8.js:20148-20383`).
    this.menu.setBefore(() => this.hud.root);
    this.menu.bindInput(this.input, this.inputs);
    this.enterLoad();
    this.tickerReady = true;
    this.loop.init();
    // `setInterval(this.onMinutePassed.bind(this), 6e4)` (6595): the profile's
    // time counters advance once a minute.
    window.setInterval(() => this.odometer.onMinutePassed(), 60000);
    // `Di.add("HW: …")` (6598-6604): the last lines of the init.
    debugLog.add("HW: Browser is " + browserName());
    debugLog.add("HW: Screen res is " + window.screen?.width + " x " + window.screen?.height);
    // Dev-only handle so capture/validation scripts can inspect the live scene.
    if (import.meta.env.DEV) {
      (window as unknown as { __slowroads?: GameApplication }).__slowroads = this;
    }
  }

  /** Build a world for the current share code; `seasonAssets` may be null (procedural fallbacks). */
  private createWorld(seasonAssets: SeasonAssets | null): SceneWorld {
    const scene = worldSettings.get("scene") as SceneId;
    // `setScene` (`nodes/3.da2ad8c8.js:6653-6657`): a scene outside the list is
    // reported. The original then keeps the scene it had; the reconstruction
    // builds Hills, the only scene its settings can name.
    if (scene > SceneId.Driftmas) console.error("Attempting to load unknown scene ", scene);
    // Recovered `_0.setMany({ liveConfig, metaConfig })` in the scene
    // constructor (33759-33760, 15429): the STYLE tab and the snow spray read
    // the running scene's own live style from here on.
    setLiveStyle(scene);
    // The first-visit rule (touch device, `window.screen` size) with
    // `?viewDistance=` / `?detail=` overrides for validation captures.
    const selection = resolveGraphicsSelection(this.params);
    if (scene === SceneId.Driftmas) {
      return new DriftmasWorld({
        scene: this.scene,
        loadQueue: this.loadQueue,
        selection,
        audio: this.audio,
        roadWidth: this.resolveRoadWidth(),
        onMidlineReady: () => this.onMidlineReady(),
        onSceneReady: () => this.onSceneReady(),
      });
    }
    if (scene === SceneId.OffWorld) {
      return new OffWorldWorld({
        scene: this.scene,
        loadQueue: this.loadQueue,
        selection,
        audio: this.audio,
        // `p9(E0.roadWidth)`: the scene indexes its own width table with the setting.
        roadWidth: gameplaySettings.get("roadWidth"),
        onMidlineReady: () => this.onMidlineReady(),
        onSceneReady: () => this.onSceneReady(),
      });
    }
    const world = new World({
      scene: this.scene,
      renderer: this.renderer,
      loadQueue: this.loadQueue,
      selection,
      roadWidth: this.resolveRoadWidth(),
      common: this.assets,
      seasonAssets,
      audio: this.audio,
      onMidlineReady: () => this.onMidlineReady(),
      onSceneReady: () => this.onSceneReady(),
    });
    return world;
  }

  /**
   * Recovered `_i = [3.2, 1.8, 3.2, 4]` (`DevMidlineGenerator.7013ef99.js:21858`)
   * indexed by the Gameplay road width; AUTO uses the road style's own width.
   */
  private resolveRoadWidth(): number | null {
    const setting = gameplaySettings.get("roadWidth");
    return setting === RoadWidth.Auto ? null : ([3.2, 1.8, 3.2, 4][setting] ?? 3.2);
  }

  /**
   * Recovered `updatePixelRatio`: the native device pixel ratio, or the
   * render-scale table `[0.5, 0.75, 1, 1.5, 2]` indexed by `We.renderScale`.
   */
  private readonly updatePixelRatio = (): void => {
    const scale = RENDER_SCALES[graphicsSettings.get("renderScale")] ?? 1;
    const ratio = graphicsSettings.get("useNativeRenderScale") ? window.devicePixelRatio : scale;
    this.renderer.setPixelRatio(ratio);
    debugLog.add("Setting device pixel ratio " + ratio);
  };

  /** Recovered `updateMaxFramerate` (6586-6588): the frame limiter's target. */
  private readonly updateMaxFramerate = (): void => {
    const max = graphicsSettings.get("maxFramerate");
    if (max > 0) this.targetFrameTime = 1000 / (MAX_FRAMERATES[max] ?? 60);
  };

  /**
   * `ne.addListener("touchscreen", mt => si.set(mt))` (nodes/3.da2ad8c8.js:20468):
   * the touchscreen mode store follows the Gameplay setting. The touch
   * controls themselves mount with the in-game UI (`w`) when the device is
   * touch-capable (`refreshVisibility`).
   */
  private readonly setTouchscreen = (enabled: boolean): void => {
    touchscreen.set(enabled);
    // `Go`: `Wu` receives `position: s[29] ? 1 : 0` (19859, 19874).
    this.upcomingRoad?.setPosition(enabled ? 1 : 0);
  };

  /**
   * Recovered `Gt.set(!this.hasAutodrive)` -> `onAutodrive` -> `H.setAutodrive`.
   */
  private setAutodrive(active: boolean): void {
    if (active === this.autodrive) return;
    this.autodrive = active;
    // `Gt.set(!this.hasAutodrive)` (nodes/3.da2ad8c8.js:1004) — the store the
    // touch controls and the upcoming-road map listen to.
    autodrive.set(active);
    this.vehicle.setAutodrive(active);
    this.hud.setAutodrive(active, autodriveModeKey());
    this.refreshUpcomingRoad();
  }

  /** Recovered `onSceneSettingsChanged`: the style is applied to the running world. */
  private readonly onStyleChanged = (): void => {
    this.world.applyStyle();
    // `Le.addListener("any", this.updateCautionParametersBound)`
    // (`DevMidlineGenerator.7013ef99.js:5688`).
    this.vehicle.physics.autodriver.updateCautionParameters();
  };

  /**
   * The page calls this once the game exists and its callbacks are set. The
   * ticker owns the load from here on; the promise resolves when the first
   * scene has finished loading.
   */
  start(): Promise<void> {
    return new Promise((resolve) => {
      this.firstLoad = resolve;
    });
  }

  /** The scene is being drawn: the load progress has reached 1. */
  get isLoaded(): boolean {
    return this.renderLive;
  }

  /**
   * The config panel's GENERATE. The original's handler records where the
   * vehicle is in the world being left (`Ad()`) and writes the World store;
   * the game listens for the store and rebuilds the scene when the scene,
   * road style, seed or start node differ (`onWorldSettingsChanged`,
   * `nodes/3.da2ad8c8.js:6626-6675`).
   */
  async generateWorld(next: Partial<WorldSettings>, recordHistory = true): Promise<void> {
    if (!this.started) return;
    if (recordHistory) recordWorldHistory(this.world.road.vehicleIndex);
    worldSettings.setMany(next);
    await this.pendingRebuild;
  }

  /**
   * Recovered `onWorldSettingsChanged`. The load phase starts whether or not
   * the world changed; a scene is only rebuilt when one of the four values
   * differs. The same listener serves a profile load, which announces the
   * World group with `onAnyChanged()`.
   */
  private readonly onWorldSettingsChanged = (settings: WorldSettings): void => {
    if (this.started) this.odometer.onCheckJourney();
    this.initLoad();
    this.enterLoad();
    loadingFlag.set(true);
    const cur = this.curSettings;
    if (
      cur.scene !== settings.scene ||
      cur.roadStyle !== settings.roadStyle ||
      cur.seed !== settings.seed ||
      cur.startNode !== settings.startNode
    ) {
      this.pendingRebuild = this.rebuildWorld();
    }
    this.curSettings = { ...settings };
  };

  /**
   * Recovered `onGraphicsSettingsChanged` (6643-6652): the load phase starts
   * and the scene is rebuilt with the new view distance or detail.
   */
  /** `{#if N}`: the panel is created and destroyed with `showDebug`. */
  private readonly setDebugPanel = (visible: boolean): void => {
    if (visible && !this.debugPanel) {
      this.debugPanel = new DebugPanel();
      this.uiRoot.insertBefore(this.debugPanel.root, this.uiRoot.firstChild);
    } else if (!visible && this.debugPanel) {
      this.debugPanel.destroy();
      this.debugPanel = null;
    }
  };

  /** The debug panel's `view dist` and `detail` rows follow the Graphics store. */
  private readonly onGraphicsDebug = (): void => {
    debugViewDistance.set(graphicsSettings.get("viewDistance"));
    debugDetail.set(graphicsSettings.get("detail"));
  };

  private readonly onGraphicsSettingsChanged = (): void => {
    this.initLoad();
    this.enterLoad();
    this.pendingRebuild = this.rebuildWorld();
  };

  /** Recovered road-width listener (6510-6518): the scene is rebuilt, then the vehicle is reset. */
  private readonly onRoadWidthSetting = (): void => {
    this.initLoad();
    this.enterLoad();
    this.pendingRebuild = this.rebuildWorld();
    this.vehicle.reset();
  };

  /** Recovered fullscreen listener (6519-6523). */
  private readonly onFullscreen = (open: boolean): void => {
    if (open) {
      const request = this.container.requestFullscreen?.() as Promise<void> | undefined;
      request?.catch(() => {});
    } else if (document.fullscreenElement) {
      void document.exitFullscreen();
    }
  };

  /** Recovered settings open/close (20617-20622). */
  private readonly onSettingsOpen = (open: boolean): void => {
    if (!this.tickerReady) return;
    if (open) {
      this.loop.stop();
      this.input.setMouseEnabled(false);
    } else {
      this.loop.start();
      this.input.setMouseEnabled(true);
    }
    this.refreshVisibility();
  };

  /**
   * Recovered `initLoad()` + `setScene()`: the job queue is cleared, the old
   * scene is destroyed and a new one is built and loaded behind the load bar.
   * The vehicle, the camera and the HUD are kept; the vehicle is re-posed on
   * the new road when the scene is ready. Rebuilds are chained, so a change
   * made while another rebuild waits for its assets still takes effect.
   */
  private rebuildWorld(): Promise<void> {
    const run = (this.rebuildChain ?? Promise.resolve()).then(() => this.doRebuild());
    this.rebuildChain = run.catch((error) => {
      console.error("World rebuild failed", error);
    });
    return run;
  }

  private async doRebuild(): Promise<void> {
    this.preparing = true;
    try {
      const old = this.world;
      // The Driftmas and Off-World scenes bring their own assets (the Hills
      // season assets are only loaded when a Hills world needs them).
      const scene = worldSettings.get("scene") as SceneId;
      let seasonAssets: SeasonAssets | null = null;
      if (scene === SceneId.Hills) {
        const season = styleSettings.get("season");
        seasonAssets = old instanceof World ? old.seasonAssets : null;
        if (!seasonAssets || seasonAssets.season !== season) {
          try {
            seasonAssets = await loadSeasonAssets(season);
          } catch (error) {
            console.warn("Season assets unavailable; using procedural fallbacks", error);
            seasonAssets = null;
          }
        }
      }
      old.destroy();
      this.world = this.createWorld(seasonAssets);
      this.scene.add(this.world.container);
      this.applyDriveLaneOffset();
      this.world.attachVehicle(this.vehicle);
      this.world.attachCamera(this.cameraController.camera);
      this.odometer.setRoad(this.world.road);
      // `Ss(Ve.startNode)`
      updateLocationHash(this.world.road.config.startNode);
      // `vehicleManager.init()` re-applies the settings and resets the vehicle
      // on a scene it has seen before (900-912).
      this.updateDriveLane();
    } finally {
      this.preparing = false;
    }
  }

  /**
   * Recovered `initLoad()` (6655-6659): the ticker's update and render become
   * the load functions, the scheduler is cleared and the framerate check is
   * dropped. `vehicleManager.onSceneLoading()` (921-924) parks the vehicle.
   */
  private initLoad(): void {
    this.phase = "load";
    this.renderLive = false;
    this.vehicleReady = false;
    // Recovered `Ei.reset()`: `resetTime = mt.appTime`, the ticker's clock.
    this.loadQueue.reset(this.loop ? this.loop.elapsed : 0);
    if (this.fpsTimeout !== null) window.clearTimeout(this.fpsTimeout);
  }

  /** Recovered `onMidlineReady` (`nodes/3.da2ad8c8.js:6833-6835`), the `OnMidlineReady` job. */
  private onMidlineReady(): boolean {
    debugLog.add("Midline ready");
    return true;
  }

  /**
   * The part of a load that needs the game to exist: the keys are locked
   * (`fi.addListener(r => r < 1 ? Le.lockKeys("load") : …)`, 6575-6583) and
   * the load screen takes the HUD's place.
   */
  private enterLoad(): void {
    this.input.lockKeys("load");
    this.upcomingRoad.setLoaded(false);
    this.onLoadStart?.();
    this.refreshVisibility();
  }

  /**
   * Recovered `onSceneReady` (`nodes/3.da2ad8c8.js:6836-6850`), the scene's
   * first blocking job: the vehicle manager is initialised, the camera
   * controller is initialised, the journey starts at the share code's start
   * node and the game's update goes live. The draw stays behind the load
   * screen until the progress reaches 1.
   */
  private onSceneReady(): boolean {
    // `vehicleManager.init()` (974-980). The first call registers the
    // vehicle-type listener, whose immediate call is `setVehicle(type)`, and
    // marks the scene ready; the vehicle then loads on its own job. A later
    // call (a world change) applies the settings and resets the car — the
    // world's job has already placed it on the new road — and the vehicle
    // waits for the progress to reach 1 (`onSceneLoading` at `setScene`,
    // 921-924).
    if (!this.vehicleManagerInitialised) {
      this.vehicleManagerInitialised = true;
      vehicleSettings.addListener("type", this.onVehicleTypeChanged);
      this.vehicleReady = true;
      this.queueVehicleLoad();
    }
    this.cameraController.init();
    this.phase = "live";
    // `localStorage.removeItem("loading-flag")`.
    clearLoadingFlag();
    if (this.profileGenerationSeen !== profileGeneration.value) {
      this.updatePixelRatio();
      this.updateMaxFramerate();
      this.profileGenerationSeen = profileGeneration.value;
    }
    this.odometer.start();
    return true;
  }

  /**
   * `controller.onInit()` (`DevMidlineGenerator.7013ef99.js:6281-6283`, coupe
   * at 8240): the controller awaits its icons (`await zd()`) and then queues
   * its `load` job — `Ya.addJob(this.load.bind(this), -1, "vehicle",
   * "vehicle", true)`, the priority lane, behind the frame that is running.
   * The await puts the first poll after that frame's scene update, so the
   * car's first physics frames run on the terrain's first staged chunk, while
   * its cells are still generating.
   */
  private queueVehicleLoad(): void {
    this.vehicleInitialised = false;
    queueMicrotask(() => {
      this.loadQueue.addJob(this.loadVehicle, -1, "vehicle", "vehicle", true);
    });
  }

  /**
   * `controller.load()` → `onReady()` (6285-6301): the car is placed on its
   * road node and the vehicle node is ready (`n.onReady()` → `hasInit`).
   */
  private readonly loadVehicle = (): boolean => {
    this.vehicle.reset();
    this.vehicleInitialised = true;
    return true;
  };

  /**
   * Recovered `updateInitialise`'s last step (`DevMidlineGenerator.7013ef99
   * .js:4730-4737`) and the `fi` listeners of the load progress reaching 1:
   * the first frame is drawn, the keys are unlocked, the vehicle and the
   * camera start updating and the scene is drawn from here on.
   */
  private finishLoad(): void {
    this.onInitialiseFinished();
    this.onLoadProgress?.(1, this.loadQueue.stage);
    this.cameraController.setLoaded();
    this.upcomingRoad.reset();
    this.upcomingRoad.setLoaded(true);
    this.promptDirector.onLoaded();
    this.input.unlockKeys("load");
    // Recovered `fi` listener (6571-6583) → `vehicleManager.onSceneReady()`:
    // the node takes the class the scene asks for (`H.setVehicle(Ye.type)`;
    // the Driftmas scene forces the drift coupe) and the scene counts as
    // ready for the vehicle — on a world change this is where it starts.
    this.onVehicleTypeChanged(vehicleSettings.get("type"));
    this.vehicleReady = true;
    // The port builds a new world behind an asset await, so the old world's
    // `destroy()` can clear the scheduler after the vehicle's load job was
    // queued; in the original the scene is swapped before the controller's
    // `await` returns, so its job always outlives the clear. A vehicle that is
    // not ready when the scene becomes ready queues its load again.
    if (!this.vehicleInitialised) this.queueVehicleLoad();
    this.renderLive = true;
    loadingFlag.set(false);
    this.started = true;
    this.refreshVisibility();
    this.onLoadEnd?.();
    this.firstLoad?.();
    this.firstLoad = null;
  }

  /**
   * Recovered `onInitialiseFinished` (6590-6604): the first frame is drawn,
   * the hardware-acceleration check starts on a desktop that has not seen its
   * warning, the 10 s framerate check is armed for a player who has not opened
   * the settings, and the ticker's framerate sample is queued.
   */
  private onInitialiseFinished(): void {
    this.prevRender = performance.now();
    this.world.render(this.cameraController.worldPos, 0, this.vehicle);
    this.renderer.render(this.scene, this.cameraController.camera);
    if (!isMobileDevice() && !flagSettings.get("hasSeenHWAWarning")) {
      this.confirmHWA = true;
      this.confirmHWATime = performance.now();
      this.confirmHWACount = 5;
    }
    if (!flagSettings.get("hasSeenSettings")) this.initFPSCheck();
    this.loadQueue.addJob(() => this.loop.initSample(), 0, "Ticket.initSample");
  }

  /**
   * Recovered `saveCurrentProgress()` (`SettingsManager.a31845d6.js:34644-
   * 34648`), run on `beforeunload`: the next visit without a share code starts
   * where the vehicle is now.
   */
  saveProgress(): void {
    this.odometer.onCheckJourney();
    profileManager.onBeforeUnload(this.world.road.vehicleIndex);
  }

  private update(dt: number): void {
    // `this.update` is one of two functions; only a frame whose update was
    // the live one steps the queue after its draw.
    this.liveFrame = this.phase === "live";
    if (this.liveFrame) this.updateLive(dt);
    else this.updateLoad(dt);
    // `ne.showDebug && this.stats.update()` (6690).
    if (gameplaySettings.get("showDebug")) this.stats.update();
  }

  /**
   * Recovered `updateLoad` (6693-6700): the scheduler's blocking lanes drain
   * in slices of at most 17 ms while the load screen reports the progress,
   * then the scene's load update runs.
   */
  private updateLoad(dt: number): void {
    if (this.preparing) return;
    try {
      if (this.loadQueue.updateInitialise(dt * 1000, this.loop.elapsed)) this.finishLoad();
      else this.onLoadProgress?.(this.loadQueue.latestProg, this.loadQueue.stage);
      this.world.update(dt);
    } catch (error) {
      this.onCrash("SCENE LOAD", error);
    }
  }

  /** Recovered `updateLive` (6705-6790), with the draw left to the ticker's render call. */
  private updateLive(dt: number): void {
    this.checkHardwareAcceleration();
    // `pe.update(e)` (nodes/3.da2ad8c8.js:6726).
    this.inputs.update(dt);
    try {
      // `vehicleManager.updatePending` (995-1000): the vehicle updates once
      // its node is ready (`H.hasInit`) and the scene has reached it — on the
      // first load from the vehicle's load job, on a world change from the
      // load progress reaching 1.
      if (this.vehicleReady && this.vehicleInitialised) this.updateVehicle(dt);
    } catch (error) {
      this.onCrash("VEHICLE UPDATE", error);
      return;
    }
    try {
      this.cameraController.update(dt);
    } catch (error) {
      this.onCrash("CAMERA UPDATE", error);
      return;
    }
    try {
      this.updateScene(dt);
    } catch (error) {
      this.onCrash("SCENE UPDATE", error);
      return;
    }
    // Recovered debug counters (6745-6753): the frame rate is the number of
    // frames drawn since the last count, once a second.
    this.debugFrameTimer -= dt;
    if (this.debugFrameTimer < 0) {
      this.fps = this.renderer.info.render.frame - this.debugFrame;
      debugFps.set(this.fps);
      this.debugFrame = this.renderer.info.render.frame;
      this.debugFrameTimer += 1;
    }
    // (6754-6782) The other readouts follow every tenth of a second. `Er` is
    // the terrain's tile size and `Ar` its `tileRes * 2`, the cells per tile.
    this.debugUpdateTimer -= dt;
    if (this.debugUpdateTimer < 0) {
      const info = this.renderer.info;
      debugDrawCalls.set(info.render.calls);
      debugTriangles.set(Math.floor(info.render.triangles));
      debugGeometries.set(info.memory.geometries);
      debugSimSpeed.set(this.loop.speedFactor);
      debugPriorityJobs.set(this.loadQueue.priorityLength);
      const road = this.world.road;
      debugVehicleIndex.set(road.vehicleNode.i);
      debugTail.set(road.tail.i);
      debugHead.set(road.head.i);
      const position = this.vehicle.position;
      debugPos.set(`${position.x.toFixed(1)}, ${position.y.toFixed(1)}, ${position.z.toFixed(1)}`);
      const terrain = this.world.terrain?.cfg;
      if (terrain) {
        const x = position.x / terrain.tileSize;
        const tileX = Math.floor(x);
        const z = position.z / terrain.tileSize;
        const tileZ = Math.floor(z);
        debugTile.set(`${tileX}, ${tileZ}`);
        debugCell.set(`${Math.floor((x - tileX) * terrain.res1)}, ${Math.floor((z - tileZ) * terrain.res1)}`);
      }
      debugJobs.set(this.loadQueue.queueLength);
      debugPriorityJobs.set(this.loadQueue.priorityLength);
      this.debugUpdateTimer = 0.1;
    }
    this.postUpdate();
  }

  /** `vehicleManager.updateLive` (995-1050). */
  private updateVehicle(dt: number): void {
    const signal = this.inputs.signal;
    // `pe.signal.Reset` (nodes/3.da2ad8c8.js:996-999): the flag is set and the
    // prompt cleared before the car is put back on the road.
    if (signal.Reset) {
      this.promptDirector.onReset();
      this.vehicle.reset();
    }
    if (signal.Headlights) this.vehicle.setHeadlights(!this.vehicle.headlights, true);
    if (signal.Autodrive) {
      if (this.input.key.ShiftLeft || this.input.key.ShiftRight) {
        gameplaySettings.set("autodriveMode", (gameplaySettings.get("autodriveMode") + 1) % 3);
      } else {
        this.setAutodrive(!this.autodrive);
        this.canDisableAutodrive = false;
      }
    } else if (this.autodrive) {
      const mode = gameplaySettings.get("autodriveMode");
      const pad = this.inputs.gamepadSignal;
      const cancels =
        !this.inputs.hasScreenInput &&
        !cameraState.get("isCinecam") &&
        ((mode === AutodriveMode.Steer && (signal.Left > 0 || signal.Right > 0)) ||
          (mode === AutodriveMode.Full &&
            (pad.Forward > 0 ||
              pad.Backward > 0 ||
              signal.Forward > 0 ||
              signal.Backward > 0 ||
              signal.Left > 0 ||
              signal.Right > 0)));
      if (cancels) {
        if (this.canDisableAutodrive) this.setAutodrive(false);
      } else if (!this.canDisableAutodrive) {
        this.canDisableAutodrive = true;
      }
    }
    if (signal.ToggleSpeedControl) {
      vehicleSettings.set("speedControl", !vehicleSettings.get("speedControl"));
    }
    if (this.vehicle.physics.hasSpeedControl && this.input.scrollDelta != 0 && this.input.scrollLock === null) {
      if (this.input.scrollDelta < 0) this.speedControl.increase();
      else this.speedControl.decrease();
      this.input.scrollDelta = 0;
    }

    this.vehicle.updateManaged(dt, this.inputs);
    // Recovered `updateVehicleShadow` (`SettingsManager.a31845d6.js:16028`):
    // the shade on the car follows the walls and trees around it.
    this.vehicle.updateShadow((x, z) => this.world.lookupTreeDensity(x, z), wallShadowFactor.value);

    // `updateProgress()` then `updateUI()` (1049-1051): the vehicle's road node
    // advances before the camera and the scene see it, and the readouts follow
    // on the same frame.
    const progress = this.world.road.advanceVehicleNode(this.vehicle.position, this.vehicle);
    this.promptDirector.onProgress(progress.prompt);
    this.updateDash();
  }

  /** Recovered `updateScene` (6700): the prompts and the scene. */
  private updateScene(dt: number): void {
    this.promptDirector.update(dt, {
      onRoad: this.vehicle.onRoad,
      inAutodrive: this.autodrive,
      pitch: this.vehicle.pitchAngle,
      speed: Math.abs(this.vehicle.speed),
      hasBoost: this.vehicle.boosting && !this.autodrive,
    });
    this.world.update(dt);
  }

  /**
   * Recovered `postUpdate` (6791-6795): `Le.resetState()`, then the odometer's
   * node-change bookkeeping and the address bar's whole kilometres (`Ss`).
   */
  private postUpdate(): void {
    this.input.resetState();
    if (this.world.road.vehicleNodeDidChange) {
      this.odometer.onVehicleNodeChanged();
      updateLocationHash(this.world.road.vehicleNode.i);
    }
    this.world.road.vehicleNodeDidChange = false;
  }

  /**
   * Recovered `confirmHWA` (6705-6725): slow first frames mean the browser is
   * drawing without hardware acceleration. The count starts at 5; a frame over
   * 100 ms adds one (over 250 ms, two), a frame under 100 ms takes one away
   * (under 30 ms, two). Below zero the check ends quietly; above ten it shows
   * the warning and locks the ticker.
   */
  private checkHardwareAcceleration(): void {
    if (!this.confirmHWA) return;
    const frameMs = performance.now() - this.confirmHWATime;
    if (frameMs > 100) {
      this.confirmHWACount++;
      if (frameMs > 250) this.confirmHWACount++;
    } else {
      this.confirmHWACount--;
      if (frameMs < 30) this.confirmHWACount--;
    }
    if (this.confirmHWACount < 0) {
      this.confirmHWA = false;
      flagSettings.set("hasSeenHWAWarning", true);
    } else if (this.confirmHWACount > 10) {
      this.confirmHWA = false;
      flagSettings.set("hasSeenHWAWarning", true);
      promptFlags.set("hwa", true);
      this.loop.lock();
    }
    this.confirmHWATime = performance.now();
  }

  /** Recovered `initFPSCheck` (6609-6616): after 10 s of play, under 40 fps shows the settings prompt. */
  private initFPSCheck(): void {
    if (this.fpsTimeout !== null) window.clearTimeout(this.fpsTimeout);
    this.fpsTimeout = window.setTimeout(() => {
      if (this.loop.paused || this.loop.isBlurred || flagSettings.get("hasSeenSettings")) return;
      if (this.fps * this.loop.speedFactor < 40) promptFlags.set("fps", true);
    }, 10_000);
  }

  /** Recovered `onTickerState` (6618-6624). */
  private readonly onTickerState = (paused: boolean): void => {
    if (this.pausedInterval !== null) {
      window.clearInterval(this.pausedInterval);
      this.pausedInterval = null;
    }
    if (paused) this.pausedInterval = window.setInterval(() => this.inputs.update(0.01), 10);
    if (this.fpsTimeout !== null) {
      window.clearTimeout(this.fpsTimeout);
      this.initFPSCheck();
    }
    this.refreshVisibility();
  };

  /**
   * Recovered `onCrash` (6702-6711): the ticker is destroyed, the error is
   * logged with the debug log, and the page shows the error screen.
   */
  private onCrash(type: string, error: unknown): void {
    this.crashed = true;
    this.loop.destroy();
    console.error(type);
    console.error(error);
    console.log(debugLog.get());
    crashState.set({ type, msg: error instanceof Error ? error.message : String(error), log: debugLog.get() });
  }

  /**
   * Recovered `updateUI` (1128-1146). The original registers it on the slow
   * ticker (`nodes/3.da2ad8c8.js:913`) and also calls it on every frame, right
   * after the vehicle's progress (1051), so the readouts follow the frame rate
   * and not the 33 ms tick. `updateDash` is the frame call.
   */
  private readonly updateHud = (): void => {
    this.updateDash();
    this.hud.update(this.hudState());
  };

  /** The frame call of `updateUI` (1128-1146): readouts, icons, hash and mouse steer. */
  private updateDash(): void {
    this.odometer.update();
    this.hud.updateFrame(this.hudState());
    if (mouseSettings.get("useMouse")) {
      mouseSettings.set("currentSteer", this.inputs.gamepadSignal.Left - this.inputs.gamepadSignal.Right);
    }
    if (this.world.road.vehicleNodeDidChange) updateLocationHash(this.world.road.vehicleNode.i);
  }

  /** The stores `updateUI` writes. While speed control holds the target the readout shows the target. */
  private hudState(): HudState {
    const physics = this.vehicle.physics;
    const shownSpeed =
      physics.hasSpeedControl &&
      Math.abs(physics.speed - physics.speedControlTarget) < Math.max(0.1, physics.speed * 0.004)
        ? physics.speedControlTarget
        : physics.speed;
    return {
      speed: shownSpeed,
      distanceKm: this.odometer.value,
      units: gameplaySettings.get("units"),
      stickySteer: !!this.inputs.toggled.StickySteer,
      hasBoost: this.vehicle.boosting,
      handbrakeToggled: !!this.inputs.toggled.Handbrake,
      speedControl: vehicleSettings.get("speedControl"),
      speedControlMode: vehicleSettings.get("speedControlMode"),
      speedControlTarget: this.speedControl.displayTarget,
      // `kv`: `s[29]` is the `si` store, `s[8]` is `ne.hudPosition`.
      touchscreen: touchscreen.value,
      hudPosition: gameplaySettings.get("hudPosition"),
    };
  }

  /**
   * The frame's draw pass — the recovered `renderLive` (6677-6686), which
   * only draws once the load progress has reached 1.
   * `frameDt` is the ticker's `smoothDT`, the same delta the update received
   * (the original's scene update runs on it too). With a maximum framerate
   * set, a frame that comes too early is skipped. The queue is stepped after
   * the draw either way.
   */
  private render(frameDt: number): void {
    this.drawWorld(frameDt);
    this.updateQueue(frameDt);
  }

  /**
   * The recovered `renderLive` body (6677-6686): the world-side uniforms and
   * LOD pass, the maximum-framerate skip and the draw. Returns whether the
   * frame was drawn.
   */
  private drawWorld(frameDt: number): boolean {
    if (!this.renderLive || this.crashed) return false;
    this.world.render(this.cameraController.worldPos, frameDt, this.vehicle);
    if (graphicsSettings.get("maxFramerate") > 0) {
      const renderDT = performance.now() - this.prevRender;
      if (this.frameCounter + renderDT < this.targetFrameTime) return false;
      this.frameCounter = (this.frameCounter + renderDT - this.targetFrameTime) % this.targetFrameTime;
    }
    this.prevRender = performance.now();
    this.renderer.render(this.scene, this.cameraController.camera);
    // The original's `cg` listener is a child of the camera and its `ug`
    // panners are children of the vehicle node, so `WebGLRenderer.render`'s
    // scene-graph update poses both before the draw. The scene matrices are
    // current here, so the audio nodes are ramped from them now.
    this.audio.updateScene(this.cameraController.camera);
    return true;
  }

  /**
   * `Ei.update(e * 1e3)` after the draw (`nodes/3.da2ad8c8.js:6790`). While
   * the game is already live the queue keeps draining its blocking lanes,
   * then streams the background lane.
   */
  private updateQueue(dt: number): void {
    if (!this.liveFrame || this.preparing || this.crashed) return;
    try {
      if (this.loadQueue.hasInit) {
        this.loadQueue.updateLive(dt * 1000, this.world.road.vehicleIndex);
      } else if (this.loadQueue.updateInitialise(dt * 1000, this.loop.elapsed)) {
        this.finishLoad();
      } else {
        this.onLoadProgress?.(this.loadQueue.latestProg, this.loadQueue.stage);
      }
    } catch (error) {
      this.onCrash("SCENE LOAD", error);
    }
  }

  /**
   * Recovered HUD visibility (`nodes/3.da2ad8c8.js:20195-20197, 20215`): the
   * in-game HUD only exists while the UI is shown, the game is running and the
   * settings are closed; the pause overlay shows while paused with the
   * settings closed; the canvas carries `canvas-paused` in both states. While
   * a world is being built the load screen stands in for all of it.
   */
  private readonly refreshVisibility = (): void => {
    const paused = this.loop.paused;
    const open = settingsOpen.value;
    const loading = !this.renderLive;
    const hidden = gameplaySettings.get("hideUI") || paused || open || loading;
    this.hud.root.classList.toggle("ui-hidden", hidden);
    // `s[13] < 1 ? loadBar : s[6] && !s[25] && !s[1] && !s[2] ? wv : none`
    // (`nodes/3.da2ad8c8.js:20190-20193`): the config panel and the touch
    // controls only exist while the in-game UI does.
    this.configPanel.setMounted(!hidden);
    // `w = s[15] && Ho(s)` (19113): the touch controls exist while the device
    // is touch-capable and the in-game UI is mounted; `enabled` is
    // `!s[9] && !s[1]` (19432) — off while the config panel is open (the
    // settings menu unmounts the UI).
    const showTouch = touchCapable.value && !hidden;
    if (showTouch && !this.touchControls) {
      this.touchControls = new TouchControls(this.hud.root, {
        // `hs.hasInit || hs.init()`.
        onFirstGesture: () => this.audio.init(),
        // `fn.update(v => v + 1)`: the camera controller listens to the
        // camera-cycle counter.
        onCameraCycle: () => this.cameraController.onNextCameraMode(),
        before: this.hud.anchor,
      });
    } else if (!showTouch && this.touchControls) {
      this.touchControls.dispose();
      this.touchControls = null;
    }
    this.touchControls?.setEnabled(!this.configPanel.isOpen && !open);
    this.pauseOverlay.classList.toggle("shown", paused && !open);
    this.renderer.domElement.classList.toggle("canvas-paused", paused || open);
  };

  /**
   * Recovered upcoming-road visibility (16772-16790): always, only while
   * driving manually, or never.
   */
  private readonly refreshUpcomingRoad = (): void => {
    const mode = gameplaySettings.get("showUpcomingRoad");
    this.upcomingRoad.setVisible(mode === ShowUpcomingRoad.Always || (mode === ShowUpcomingRoad.Manual && !this.autodrive));
  };

  /**
   * Recovered `updateDriveLane` (964-969), without the reset: the offset the
   * vehicle is put back on the road with. A single-track road is driven in
   * the middle.
   */
  private applyDriveLaneOffset(): void {
    const lanes = this.world.roadLanes;
    const lane = gameplaySettings.get("driveLane");
    this.vehicle.physics.driveLaneOffset =
      lanes <= 1 || lane === DriveLane.Center ? 0 : ((lane * 2 - 1) * this.world.roadWidth.roadWidth) / 2;
  }

  /**
   * Recovered `updateDriveLane` (964-969): the vehicle manager's part. An
   * autodriving vehicle on a two-lane road is reset onto its new lane.
   */
  private readonly updateDriveLane = (): void => {
    this.applyDriveLaneOffset();
    const lanes = this.world.roadLanes;
    if (lanes > 1 && this.vehicle.inAutodrive && this.world.road.vehicleNode) this.vehicle.reset();
  };

  /** `L.driveLane` as the autodriver reads it (`DevMidlineGenerator.7013ef99.js:5702-5712`). */
  private syncAutodriverLane(): void {
    const lane = gameplaySettings.get("driveLane");
    this.vehicle.physics.autodriver.driveLane = lane === DriveLane.Left ? "left" : lane === DriveLane.Center ? "center" : "right";
  }

  /**
   * The autodriver's own `driveLane` listener
   * (`DevMidlineGenerator.7013ef99.js:5686`). The road style store's "any"
   * listener (5687) is `World.attachVehicle`.
   */
  private readonly onAutodriverDriveLane = (): void => {
    this.syncAutodriverLane();
    this.vehicle.physics.autodriver.onDriveLaneChanged();
  };

  /**
   * Recovered vehicle manager `applySettings` (924-940), run when a profile
   * is loaded: everything the vehicle reads from the stores is re-applied.
   */
  private readonly applyProfileSettings = (): void => {
    this.vehicle.onDriveModeChanged(vehicleSettings.get("mode"));
    this.speedControl.update();
    this.vehicle.onCameraInteriorChanged();
    this.vehicle.setDriverSide(gameplaySettings.get("driverSide"));
    console.log("Apply settings", gameplaySettings.get("driverSide"));
    this.vehicle.physics.setGripFactor();
    this.updateDriveLane();
  };

  /** The upcoming-road map only exists while the camera is outside the car. */
  private readonly onInteriorChanged = (): void => {
    this.upcomingRoad.setInterior(this.vehicle.isInterior);
  };

  /**
   * Recovered `H.setVehicle` (13996-14031): the node switches class, the
   * camera re-reads the class's table (`ModelChanged` -> `onVehicleChanged`),
   * the key steering smoother takes the new `steerInterval` and speed control
   * is re-applied to the new tuning.
   */
  private readonly onVehicleTypeChanged = (type: number): void => {
    // The scene has the last word on the class: `Le.scene == 2` (14002) makes
    // the node take the drift vehicle whatever the `type` setting says.
    // A new class is a new controller (`hasInit = false` → `controller.init()`
    // → the load job), so it is placed again when its elements are in.
    if (switchVehicleType(this.vehicle, type, this.vehicleAssets, worldSettings.get("scene"))) this.queueVehicleLoad();
    this.inputs.updateKeySteerSmoother();
    this.speedControl.update();
    this.cameraController.onVehicleChanged();
  };

  /** Recovered `setSize(e, t)` (6853-6857): the camera, the renderer and the input manager, then a draw. */
  private setSize(w: number, h: number): void {
    this.cameraController.setSize(w, h);
    this.renderer.setSize(w, h);
    this.input.setSize(w, h);
    // Recovered `this.render()`: the draw only, not the ticker's frame render.
    this.drawWorld(0);
  }

  /** `Je.unlock()`: the hardware-acceleration prompt's Dismiss. */
  unlockTicker(): void {
    this.loop.unlock();
  }

  dispose(): void {
    this.loop.destroy();
    this.configPanel.setMounted(false);
    if (this.pausedInterval !== null) window.clearInterval(this.pausedInterval);
    this.pausedInterval = null;
    if (this.fpsTimeout !== null) window.clearTimeout(this.fpsTimeout);
    this.fpsTimeout = null;
    this.resizeObserver?.disconnect();
    settingsOpen.removeListener(this.onSettingsOpen);
    worldSettings.removeListener("any", this.onWorldSettingsChanged);
    gameplaySettings.removeListener("roadWidth", this.onRoadWidthSetting);
    gameplaySettings.removeListener("fullscreen", this.onFullscreen);
    gameplaySettings.removeListener("driveLane", this.updateDriveLane);
    gameplaySettings.removeListener("driveLane", this.onAutodriverDriveLane);
    gameplaySettings.removeListener("showUpcomingRoad", this.refreshUpcomingRoad);
    gameplaySettings.removeListener("hideUI", this.refreshVisibility);
    gameplaySettings.removeListener("showDebug", this.setDebugPanel);
    graphicsSettings.removeListener("viewDistance", this.onGraphicsDebug);
    graphicsSettings.removeListener("detail", this.onGraphicsDebug);
    this.debugPanel?.destroy();
    this.debugPanel = null;
    touchCapable.removeListener(this.refreshVisibility);
    gameplaySettings.removeListener("touchscreen", this.setTouchscreen);
    graphicsSettings.removeListener("renderScale", this.updatePixelRatio);
    graphicsSettings.removeListener("useNativeRenderScale", this.updatePixelRatio);
    graphicsSettings.removeListener("viewDistance", this.onGraphicsSettingsChanged);
    graphicsSettings.removeListener("detail", this.onGraphicsSettingsChanged);
    graphicsSettings.removeListener("maxFramerate", this.updateMaxFramerate);
    profileGeneration.removeListener(this.applyProfileSettings);
    styleSettings.removeListener("any", this.onStyleChanged);
    driftmasStyleSettings.removeListener("any", this.onStyleChanged);
    offworldStyleSettings.removeListener("any", this.onStyleChanged);
    vehicleSettings.removeListener("type", this.onVehicleTypeChanged);
    cameraState.removeListener("isInterior", this.onInteriorChanged);
    cameraState.removeListener("isCinecam", this.onInteriorChanged);
    this.upcomingRoad.destroy();
    this.prompts.destroy();
    this.touchControls?.dispose();
    this.mouseSteerBar.dispose();
    this.odometer.dispose();
    this.cameraController.dispose();
    this.inputs.dispose();
    this.input.destroy();
    this.vehicle.dispose();
    this.speedControl.dispose();
    this.world.destroy();
    this.audio.dispose();
    this.renderer.dispose();
  }
}

/** The HUD's label follows `Ze.autodriveMode`: AUTODRIVE, AUTOSPEED or AUTOSTEER. */
function autodriveModeKey(): "full" | "speed" | "steer" {
  const mode = gameplaySettings.get("autodriveMode");
  return mode === AutodriveMode.Speed ? "speed" : mode === AutodriveMode.Steer ? "steer" : "full";
}
