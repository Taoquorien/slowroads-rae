import {
  GamepadBindingType,
  gamepadSettings,
  gameplaySettings,
  keySettings,
  mouseSettings,
} from "../config/ControlSettings";
import type { GamepadAction, GamepadBinding, KeyAction, MouseAction } from "../config/ControlSettings";
import { QuickSmoother, SteerSmoother } from "../vehicle/SteerSmoother";
import type { Smoother } from "../vehicle/SteerSmoother";
import type { InputManager } from "./InputManager";
import {
  screenAccel,
  screenBoost,
  screenBrake,
  screenInputEnabled,
  screenReset,
  screenSteer,
} from "./ScreenInput";
import type { ScalarStore } from "../core/TinyStore";

/**
 * Vehicle input manager — the recovered `fd`
 * (`DevMidlineGenerator.7013ef99.js:3364-3880`).
 *
 * Once per frame it turns the raw device state (`InputManager`) into the
 * signals the physics and the page controller read:
 *
 * - `signal`: the current value of every action (0..1 for the held ones, a
 *   one-frame 1 for the debounced keys);
 * - `gamepadSignal`: the same for the gamepad / mouse buttons, before they are
 *   merged into `signal`;
 * - `smooth.keySteer` / `smooth.mouseSteer` / `smooth.gamepadSteer`: the three
 *   steering axes after their own smoothing, summed into `filtered.steer`;
 * - `toggled.Handbrake` / `toggled.Boost` / `toggled.StickySteer`: the latched
 *   states; `held`: which debounced keys were down last frame.
 *
 * The key path (`updateKeys`) is always read. The gamepad path runs while a
 * gamepad is connected and the mouse is not steering; the mouse path runs
 * while "use mouse" is on. The on-screen controls (`updateScreen`) run while
 * `screenInputEnabled` (`rd`) is set: the `TouchControls` component sets it
 * on mount and clears it on destroy, and the manager subscribes to the
 * screen channels (`screenAccel` etc.) for as long as it is set.
 */

/** Recovered `ud` (3291-3326): every signal, in the original's order. */
export const SIGNAL_NAMES = [
  "Forward",
  "Left",
  "Right",
  "Backward",
  "Handbrake",
  "ToggleHandbrake",
  "Boost",
  "Autodrive",
  "AutodriveMode",
  "Reset",
  "NextScene",
  "PrevScene",
  "StickySteer",
  "Headlights",
  "CameraMode",
  "ToggleUI",
  "ToggleDebug",
  "ToggleCinecam",
  "ToggleSpeedControl",
  "ToggleSpeedControlMode",
  "IncSpeedControl",
  "DecSpeedControl",
  "Mute",
  "Pause",
  "CinecamUp",
  "CinecamDown",
  "CinecamZoom",
  "CameraLeft",
  "CameraRight",
  "CameraUp",
  "CameraDown",
] as const;

export type SignalName = (typeof SIGNAL_NAMES)[number];
export type Signals = Record<SignalName, number>;
export type SignalListener = (value: number | boolean | null) => void;

/** Recovered `jo` (3327-3347): actions that also raise their own signal when triggered. */
const ACTION_SETS_SIGNAL: ReadonlySet<string> = new Set([
  "Handbrake",
  "Autodrive",
  "AutodriveMode",
  "Headlights",
  "StickySteer",
  "Boost",
  "CameraMode",
  "NextScene",
  "PrevScene",
  "ToggleUI",
  "ToggleDebug",
  "ToggleCinecam",
  "ToggleHandbrake",
  "ToggleSpeedControl",
  "ToggleSpeedControlMode",
  "Reset",
  "Mute",
  "Pause",
]);

/** Recovered `Zo` (3348-3363): actions a mouse / gamepad button triggers on press. */
const CLICK_ACTIONS: ReadonlySet<string> = new Set([
  "Autodrive",
  "AutodriveMode",
  "Headlights",
  "CameraMode",
  "NextScene",
  "PrevScene",
  "ToggleUI",
  "ToggleDebug",
  "ToggleCinecam",
  "ToggleSpeedControl",
  "ToggleSpeedControlMode",
  "Reset",
  "IncSpeedControl",
  "DecSpeedControl",
  "Mute",
  "Pause",
  "ToggleHandbrake",
]);

/** What the input manager reads from the vehicle (`n`). */
export interface VehicleInputState {
  readonly speed: number;
  readonly direction: number;
  readonly topSpeed: number;
  readonly steerInterval: number;
}

export interface VehicleInputOptions {
  dom: InputManager;
  vehicle: VehicleInputState;
  /** The ticker's `appTime` (`mt.appTime`). */
  appTime: () => number;
  /** `Je.isCinecam`. */
  isCinecam: () => boolean;
}

export class VehicleInputManager {
  readonly signal = {} as Signals;
  readonly gamepadSignal = {} as Signals;
  readonly filtered = { steer: 0, brake: 0, accel: 0 };
  readonly smooth = { keySteer: 0, keyAccel: 0, keyBrake: 0, mouseSteer: 0, gamepadSteer: 0 };
  keySteerSmoother: Smoother;
  readonly keyAccelSmoother = new QuickSmoother(0.5);
  readonly keyBrakeSmoother = new QuickSmoother(0.5);
  readonly mouseSteerSmoother = new QuickSmoother();
  readonly gamepadSteerSmoother = new QuickSmoother();
  readonly keyState = { lastAccel: 0, hasAccel: false, boostFromTap: false };
  readonly held: Partial<Record<SignalName, boolean>> = { Autodrive: false, Headlights: false, Reset: false };
  readonly toggled: Partial<Record<SignalName, boolean>> = { Handbrake: false, Boost: false };
  mouseLockCounter = 0;
  hasScreenInput = false;
  hasScreenSteer = false;
  hasScreenAccel = false;
  /** `nd` / `ld` / `hd` / `dd` / `cd`: the on-screen control values (see `ScreenInput.ts`). */
  readonly screenInput = { accel: 0, brake: 0, steer: 0, boost: 0, reset: 0 };
  /** `screenInput.listeners`: the active subscriptions to the screen channels. */
  private readonly screenInputListeners: (() => void)[] = [];
  hasGamepadInput = false;
  gamepadCheckTimer = 1;
  readonly gamepadHeld: Partial<Record<SignalName, boolean>> = {};
  deadzoneMin = 0.05;
  deadzoneFactor = 1.05;
  gamepadLocked = false;
  mouseReset = false;
  mouseHasAccel = false;
  mouseHasBoost = false;
  mouseLastAccel = 0;

  private readonly listeners = {} as Record<SignalName, SignalListener[]>;
  private keyMap: Record<KeyAction, string> = keySettings.get("mapping");
  private padMap: Record<GamepadAction, GamepadBinding | null> = gamepadSettings.get("mapping");
  private pad: Gamepad | null = null;
  private v = 0;

  private readonly updateDeadzoneBound = (): void => this.updateDeadzone();
  private readonly updateKeySteerSmootherBound = (): void => this.updateKeySteerSmoother();
  private readonly updateMouseSteerSmootherBound = (): void => this.updateMouseSteerSmoother();
  private readonly onToggleUseMouseBound = (useMouse: boolean): void => this.onToggleUseMouse(useMouse);
  private readonly updateGamepadSteerSmootherBound = (): void => this.updateGamepadSteerSmoother();
  private readonly onControllerChangedBound = (): void => this.onControllerChanged();
  private readonly onScreenInputEnabledBound = (enabled: boolean): void => this.onScreenInputEnabled(enabled);

  constructor(private readonly options: VehicleInputOptions) {
    for (const name of SIGNAL_NAMES) {
      this.signal[name] = 0;
      this.gamepadSignal[name] = 0;
      this.listeners[name] = [];
    }
    this.keySteerSmoother = new SteerSmoother();
    // `rd.subscribe(this.onScreenInputEnabled.bind(this))` (3434).
    screenInputEnabled.addListener(this.onScreenInputEnabledBound);
  }

  /** Recovered `initialise` (3452-3460): the settings the manager follows. */
  initialise(): void {
    gamepadSettings.addListener("deadzone", this.updateDeadzoneBound);
    gamepadSettings.addListener("directSteer", this.updateDeadzoneBound);
    gamepadSettings.addListener("controllerIndex", this.onControllerChangedBound, true);
    keySettings.addListener("any", this.updateKeySteerSmootherBound);
    mouseSettings.addListener("useMouse", this.onToggleUseMouseBound);
    mouseSettings.addListener("smoothing", this.updateMouseSteerSmootherBound);
    gamepadSettings.addListener("steerSmoothing", this.updateGamepadSteerSmootherBound);
  }

  dispose(): void {
    gamepadSettings.removeListener("deadzone", this.updateDeadzoneBound);
    gamepadSettings.removeListener("directSteer", this.updateDeadzoneBound);
    gamepadSettings.removeListener("controllerIndex", this.onControllerChangedBound);
    keySettings.removeListener("any", this.updateKeySteerSmootherBound);
    mouseSettings.removeListener("useMouse", this.onToggleUseMouseBound);
    mouseSettings.removeListener("smoothing", this.updateMouseSteerSmootherBound);
    gamepadSettings.removeListener("steerSmoothing", this.updateGamepadSteerSmootherBound);
    screenInputEnabled.removeListener(this.onScreenInputEnabledBound);
    while (this.screenInputListeners.length > 0) this.screenInputListeners.pop()?.();
  }

  /** Recovered `onScreenInputEnabled` (3452-3477): from `rd.subscribe` (3434). */
  onScreenInputEnabled(enabled: boolean): void {
    this.hasScreenInput = enabled;
    this.hasScreenSteer = false;
    this.hasScreenAccel = false;
    if (!enabled) {
      while (this.screenInputListeners.length > 0) this.screenInputListeners.pop()?.();
      return;
    }
    const sc = this.screenInput;
    const subscribe = <T>(store: ScalarStore<T>, apply: (value: T) => void): void => {
      store.addListener(apply);
      this.screenInputListeners.push(() => store.removeListener(apply));
    };
    subscribe(screenAccel, (value) => (sc.accel = value));
    subscribe(screenBrake, (value) => (sc.brake = value));
    subscribe(screenBoost, (value) => (sc.boost = value));
    subscribe(screenSteer, (value) => (sc.steer = value));
    subscribe(screenReset, (value) => (sc.reset = value));
  }

  /** Recovered `updateDeadzone` (3441-3446). */
  updateDeadzone(): void {
    this.deadzoneMin = gamepadSettings.get("directSteer") ? 0 : gamepadSettings.get("deadzone") / 100;
    this.deadzoneFactor = 1 / (1 - this.deadzoneMin);
  }

  /** Recovered `updateKeySteerSmoother` (3487-3495). */
  updateKeySteerSmoother(): void {
    const soft = keySettings.get("softSteer");
    if (this.keySteerSmoother.type != soft) {
      this.keySteerSmoother = soft ? new SteerSmoother() : new QuickSmoother();
    }
    this.keySteerSmoother.baseInterval = this.options.vehicle.steerInterval;
    this.keySteerSmoother.sensitivity = keySettings.get("steerSpeed") ** 2;
    this.keySteerSmoother.recenterSensitivity = keySettings.get("recenterSpeed") ** 2;
  }

  /** Recovered `updateMouseSteerSmoother` (3496-3498). */
  updateMouseSteerSmoother(): void {
    this.mouseSteerSmoother.baseInterval = (mouseSettings.get("smoothing") * 2) ** 2;
  }

  /** Recovered `onToggleUseMouse` (3499-3505). */
  onToggleUseMouse(useMouse: boolean): void {
    if (useMouse) return;
    this.gamepadSignal.Left = 0;
    this.gamepadSignal.Right = 0;
    this.smooth.mouseSteer = 0;
  }

  /** Recovered `updateGamepadSteerSmoother` (3506-3508). */
  updateGamepadSteerSmoother(): void {
    this.gamepadSteerSmoother.baseInterval = (gamepadSettings.get("steerSmoothing") * 2) ** 2;
  }

  /** Recovered `lockMouse` (3485-3486). */
  lockMouse(): void {
    this.mouseLockCounter++;
    if (mouseSettings.get("useMouse")) {
      this.gamepadSignal.Left = 0;
      this.gamepadSignal.Right = 0;
    }
  }

  /** Recovered `unlockMouse` (3487-3490). */
  unlockMouse(reset = false): void {
    if (reset) this.mouseLockCounter = 0;
    if (this.mouseLockCounter > 0) this.mouseLockCounter--;
  }

  /** Recovered `update` (3509-3584). */
  update(dt: number): void {
    const s = this.signal;
    const g = this.gamepadSignal;
    const vehicle = this.options.vehicle;
    this.updateKeys(dt);
    if (this.options.isCinecam()) this.updateCinecam();
    if (this.hasScreenInput) this.updateScreen();
    if (!mouseSettings.get("useMouse") && this.hasGamepadInput) {
      this.updateGamepad(dt);
      s.Forward = Math.min(1, s.Forward + g.Forward);
      s.Backward = Math.min(1, s.Backward + g.Backward);
      s.Boost = Math.min(1, s.Boost + g.Boost);
      s.Handbrake = Math.min(1, s.Handbrake + g.Handbrake);
      s.CameraLeft = Math.min(1, s.CameraLeft + g.CameraLeft);
      s.CameraRight = Math.min(1, s.CameraRight + g.CameraRight);
      s.CameraUp = Math.min(1, s.CameraUp + g.CameraUp);
      s.CameraDown = Math.min(1, s.CameraDown + g.CameraDown);
    } else {
      if (s.Forward == 0 && vehicle.speed < 5) {
        this.gamepadCheckTimer -= dt;
        if (this.gamepadCheckTimer <= 0) {
          this.gamepadCheckTimer = 1;
          const has = this.readGamepad() !== null;
          if (!this.hasGamepadInput && has) gameplaySettings.set("touchscreen", false);
          this.hasGamepadInput = has;
        }
      }
      if (mouseSettings.get("useMouse")) {
        this.updateMouse(dt);
        s.Forward = Math.min(1, s.Forward + g.Forward);
        s.Backward = Math.min(1, s.Backward + g.Backward);
      }
    }
    if (s.ToggleHandbrake) {
      this.toggled.Handbrake = !this.toggled.Handbrake;
      this.on("ToggleHandbrake", this.toggled.Handbrake);
    } else if (this.toggled.Handbrake && s.Handbrake) {
      this.toggled.Handbrake = false;
      this.on("ToggleHandbrake", false);
    }
    s.Handbrake = this.toggled.Handbrake || s.Handbrake > 0 ? 1 : 0;
    this.filtered.steer = Math.min(
      Math.max(-1, this.smooth.keySteer + this.smooth.mouseSteer + this.smooth.gamepadSteer),
      1,
    );
  }

  /** Recovered `updateKeys` (3585-3664). */
  private updateKeys(dt: number): void {
    const key = this.options.dom.key;
    const map = (this.keyMap = keySettings.get("mapping"));
    const s = this.signal;
    const appTime = this.options.appTime();

    s.Forward = 0;
    if (key[map.Forward] || key.ArrowUp) {
      if (this.hasScreenInput) gameplaySettings.set("touchscreen", false);
      if (
        !this.keyState.hasAccel &&
        keySettings.get("doubleTapBoost") &&
        appTime - this.keyState.lastAccel < 0.2
      ) {
        if (keySettings.get("toggleBoost")) {
          this.toggled.Boost = !this.toggled.Boost;
          this.keyState.boostFromTap = this.toggled.Boost;
        } else {
          this.keyState.boostFromTap = true;
        }
      }
      this.keyState.lastAccel = appTime;
      s.Forward = 1;
      s.Forward *= keySettings.get("accelFactor");
      this.keyState.hasAccel = true;
    } else {
      this.keyState.hasAccel = false;
      this.keyState.boostFromTap = false;
    }

    s.Backward = 0;
    if (key[map.Backward] || key.ArrowDown) {
      s.Backward = 1;
      s.Backward *= Math.max(0.8, keySettings.get("accelFactor"));
    }

    if (keySettings.get("lockedSteerMode") == 0) {
      s.StickySteer = key[map.StickySteer] ? 1 : 0;
      this.toggled.StickySteer = false;
    } else {
      this.checkToggleKey("StickySteer", false);
    }

    s.Left = 0;
    if (key[map.Left] || key.ArrowLeft) s.Left = 1;
    s.Right = 0;
    if (key[map.Right] || key.ArrowRight) s.Right = 1;

    if (s.StickySteer) {
      // Sticky steer: the smoother only runs while a direction is held, so the
      // wheel stays where it was when the key is released.
      const axis = s.Left - s.Right;
      if (axis) {
        const speed = keySettings.get("lockedSteerSpeed");
        this.smooth.keySteer = this.keySteerSmoother.update(axis, dt * speed * speed);
      }
    } else {
      this.smooth.keySteer = this.keySteerSmoother.update(s.Left - s.Right, dt);
    }

    s.Handbrake = key[map.Handbrake] ? 1 : 0;
    s.CameraLeft = key[map.CameraLeft] ? 1 : 0;
    s.CameraRight = key[map.CameraRight] ? 1 : 0;
    s.CameraUp = key[map.CameraUp] ? 1 : 0;
    s.CameraDown = key[map.CameraDown] ? 1 : 0;

    this.checkDebouncedKey("ToggleHandbrake", false);
    if (this.keyState.boostFromTap) {
      s.Boost = 1;
    } else if (keySettings.get("toggleBoost")) {
      this.checkDebouncedKey("Boost", false);
      if (s.Boost) {
        this.toggled.Boost = !this.toggled.Boost;
        this.keyState.boostFromTap = false;
      }
      s.Boost = this.toggled.Boost ? 1 : 0;
    } else {
      s.Boost = key[map.Boost] ? 1 : 0;
    }
    this.checkDebouncedKey("Reset");
    this.checkDebouncedKey("Autodrive");
    this.checkDebouncedKey("AutodriveMode");
    this.checkDebouncedKey("Headlights");
    this.checkDebouncedKey("CameraMode");
    this.checkDebouncedKey("NextScene");
    this.checkDebouncedKey("PrevScene");
    this.checkDebouncedKey("ToggleUI");
    this.checkDebouncedKey("ToggleDebug");
    this.checkDebouncedKey("ToggleCinecam");
    this.checkDebouncedKey("ToggleSpeedControl");
    this.checkDebouncedKey("ToggleSpeedControlMode");
    this.checkDebouncedKey("IncSpeedControl");
    this.checkDebouncedKey("DecSpeedControl");
    this.checkDebouncedKey("Mute");
    this.checkDebouncedKey("Pause");
  }

  /** Recovered `updateCinecam` (3665-3670). */
  private updateCinecam(): void {
    const dom = this.options.dom;
    this.signal.CinecamUp = dom.mouseDown[0] ? 1 : 0;
    this.signal.CinecamDown = dom.mouseDown[2] ? 1 : 0;
    this.signal.CinecamZoom = dom.scrollDelta;
    dom.scrollDelta = 0;
  }

  /** Recovered `updateScreen` (3671-3705). */
  private updateScreen(): void {
    const s = this.signal;
    const sc = this.screenInput;
    const vehicle = this.options.vehicle;
    if (!this.keyState.hasAccel) {
      if (sc.accel < 0) s.Backward = -sc.accel;
      else s.Forward = sc.accel;
    }
    s.Left = Math.min(0, Math.min(-s.Left, sc.steer)) * -1;
    s.Right = Math.max(0, Math.max(s.Right, sc.steer));
    this.smooth.gamepadSteer = s.Left - s.Right;
    this.hasScreenSteer = this.smooth.gamepadSteer != 0;
    this.hasScreenAccel = sc.accel != 0;
    s.Boost = sc.boost;
    if (s.Boost) s.Forward = Math.min(1, 0.5 + s.Forward);
    if (sc.brake > 0) {
      const amount = Math.min(Math.max(0.5, (vehicle.speed / vehicle.topSpeed) * 2), 1);
      if (vehicle.direction > 0) {
        s.Backward = amount;
        s.Forward = 0;
      } else {
        s.Forward = amount;
        s.Backward = 0;
      }
    }
    if (sc.reset) {
      sc.reset = 0;
      s.Reset = 1;
    }
  }

  /** Recovered `resetByMouse` (3706-3708): the on-screen RESET button. */
  resetByMouse(): void {
    this.mouseReset = true;
  }

  /** Recovered `updateMouse` (3709-3782). */
  private updateMouse(dt: number): void {
    const dom = this.options.dom;
    const map = mouseSettings.get("mapping");
    const mode = mouseSettings.get("clickInputMode");
    const s = this.signal;
    const g = this.gamepadSignal;
    const appTime = this.options.appTime;
    if (this.mouseLockCounter <= 0) {
      for (const name of Object.keys(map) as MouseAction[]) {
        if (mode == 0) g[name] = 0;
        const button = map[name];
        if (button == null) continue;
        if (
          mode == 0 &&
          mouseSettings.get("doubleClickBoost") &&
          name == "Forward" &&
          !this.mouseHasAccel &&
          dom.mouseDown[button] &&
          appTime() - this.mouseLastAccel < mouseSettings.get("doubleClickInterval")
        ) {
          this.mouseHasBoost = true;
        }
        if (CLICK_ACTIONS.has(name)) {
          if (dom.mouseClick[button]) {
            if (ACTION_SETS_SIGNAL.has(name)) s[name] = 1;
            this.on(name, 1);
          }
        } else if (mode == 1) {
          if (dom.mouseClick[button]) g[name] = g[name] ? 0 : 1;
          if (name == "Forward") g[name] *= mouseSettings.get("accelFactor");
          else if (name == "Backward") g[name] *= Math.max(0.8, mouseSettings.get("accelFactor"));
          s[name] = s[name] || g[name];
        } else {
          g[name] = dom.mouseDown[button] ? 1 : 0;
          if (name == "Forward") g[name] *= mouseSettings.get("accelFactor");
          else if (name == "Backward") g[name] *= Math.max(0.8, mouseSettings.get("accelFactor"));
          s[name] = Math.min(1, s[name] + g[name]);
        }
      }
    }
    if (g.Forward) {
      this.mouseHasAccel = true;
    } else if (this.mouseHasAccel) {
      this.mouseHasAccel = false;
      this.mouseHasBoost = false;
      this.mouseLastAccel = appTime();
    }
    if (this.mouseHasBoost) {
      g.Boost = 1;
      s.Boost = 1;
    }
    if (this.mouseReset) {
      this.mouseReset = false;
      s.Reset = 1;
      g.Reset = 1;
    }
    if (dom.mouse.y > window.innerHeight - 200) {
      // The bottom of the screen is the mouse RESET button's zone: no steering.
      g.Left = 0;
      g.Right = 0;
    } else {
      const width = mouseSettings.get("steerBarWidth");
      g.Left = Math.min(1, Math.max(0, -(dom.mouseScreen.x / width)));
      g.Right = Math.min(1, Math.max(0, dom.mouseScreen.x / width));
    }
    let axis = g.Left - g.Right;
    const linearity = mouseSettings.get("linearity");
    axis = axis < 0 ? axis * linearity + axis * axis * (1 - linearity) * -1 : axis * linearity + axis * axis * (1 - linearity);
    this.smooth.mouseSteer = mouseSettings.get("smoothing") > 0 ? this.mouseSteerSmoother.update(axis, dt) : axis;
  }

  private readGamepad(): Gamepad | null {
    const pads = typeof navigator.getGamepads === "function" ? navigator.getGamepads() : [];
    return pads[gamepadSettings.get("controllerIndex")] ?? null;
  }

  /** Recovered `updateGamepad` (3783-3812). */
  private updateGamepad(dt: number): void {
    const g = this.gamepadSignal;
    const map = (this.padMap = gamepadSettings.get("mapping"));
    const pad = (this.pad = this.readGamepad());
    if (!this.gamepadLocked) {
      if (pad) {
        for (const name of Object.keys(map) as GamepadAction[]) this.getGamepadValue(name);
        g.Forward *= 1 - g.Backward;
        if (gamepadSettings.get("autoBoost") && g.Boost == 0) g.Boost = g.Forward > 0.99 ? 1 : 0;
      } else {
        console.warn("Lost gamepad input");
        this.hasGamepadInput = false;
        g.Forward = 0;
        g.Backward = 0;
      }
    }
    let axis = g.Left - g.Right;
    if (gamepadSettings.get("directSteer")) {
      this.smooth.gamepadSteer = axis;
    } else {
      axis *= gamepadSettings.get("steerRange");
      const linearity = gamepadSettings.get("linearity");
      axis =
        axis < 0 ? axis * linearity + axis * axis * (1 - linearity) * -1 : axis * linearity + axis * axis * (1 - linearity);
      this.smooth.gamepadSteer =
        gamepadSettings.get("steerSmoothing") > 0 ? this.gamepadSteerSmoother.update(axis, dt) : axis;
    }
  }

  /** Recovered `checkDebouncedKey` (3813-3819). */
  private checkDebouncedKey(name: SignalName, fire = true): void {
    this.signal[name] = 0;
    const code = (this.keyMap as Record<string, string | undefined>)[name];
    if (code !== undefined && this.options.dom.key[code]) {
      if (!this.held[name]) {
        this.signal[name] = 1;
        this.held[name] = true;
        if (fire) this.on(name);
      }
    } else {
      this.held[name] = false;
    }
  }

  /** Recovered `checkToggleKey` (3820-3824). */
  private checkToggleKey(name: SignalName, fire = true): void {
    this.checkDebouncedKey(name, fire);
    if (this.signal[name]) this.toggled[name] = !this.toggled[name];
    this.signal[name] = this.toggled[name] ? 1 : 0;
  }

  /** Recovered `getGamepadValue` (3825-3860). */
  private getGamepadValue(name: GamepadAction): void {
    const g = this.gamepadSignal;
    g[name] = 0;
    const binding = this.padMap[name];
    const pad = this.pad;
    if (!binding || !pad) return;
    const button = binding.type === GamepadBindingType.Button ? pad.buttons[binding.index] : undefined;
    if (button !== undefined) {
      this.v = Math.abs(button.value) || 0;
      if (this.v == 0 && button.pressed) this.v = 1;
      if (this.v > 0.5) {
        if (CLICK_ACTIONS.has(name) && !this.gamepadHeld[name]) {
          this.gamepadHeld[name] = true;
          if (ACTION_SETS_SIGNAL.has(name)) this.signal[name] = 1;
          this.on(name, 1);
        }
      } else {
        this.gamepadHeld[name] = false;
      }
      g[name] = this.v;
      return;
    }
    let value = pad.axes[binding.index] || 0;
    if ((binding.sign ?? 1) < 0) {
      if (binding.mode == 2) value = 1 - Math.max(0, value);
      else if (binding.mode == 1) value = 1 - (value + 1) / 2;
      else value = -value;
    } else if (binding.mode == 2) {
      value = Math.max(0, -value);
    } else if (binding.mode == 1) {
      value = (value + 1) / 2;
    }
    value = Math.max(0, Math.min(1, (value - this.deadzoneMin) * this.deadzoneFactor));
    if (gamepadSettings.get("directSteer") && name == "Backward") {
      value = Math.min(1, value * gamepadSettings.get("brakeSense"));
    }
    g[name] = value;
  }

  /** Recovered `onControllerChanged` (3861-3863). */
  private onControllerChanged(): void {
    gamepadSettings.set("controllerIndexWasSet", true);
  }

  addListener(name: SignalName, listener: SignalListener): void {
    if (typeof listener === "function" && !this.listeners[name].includes(listener)) {
      this.listeners[name].push(listener);
    }
  }

  removeListener(name: SignalName, listener: SignalListener): void {
    if (!(name in this.listeners)) return;
    const index = this.listeners[name].indexOf(listener);
    if (index >= 0) this.listeners[name].splice(index, 1);
  }

  /** Recovered `on` (3869-3871). */
  on(name: SignalName, value: number | boolean | null = null): void {
    for (const listener of this.listeners[name]) listener(value);
  }

  /** Recovered `lockGamepad` (3872-3874). */
  lockGamepad(): void {
    this.gamepadLocked = true;
  }

  /** Recovered `unlockGamepad` (3875-3877). */
  unlockGamepad(): void {
    this.gamepadLocked = false;
  }
}
