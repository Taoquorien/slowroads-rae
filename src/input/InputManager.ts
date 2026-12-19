import { mouseSettings } from "../config/ControlSettings";

/**
 * DOM input manager — the recovered `Pg` (`conifers.26f84295.js:25182-25382`).
 *
 * It owns the raw device state every other system reads:
 * - `key` / `keyHeld`: which `KeyboardEvent.code`s are down;
 * - `mouse`, `mouseScreen`, `screenMouse`: pointer position in pixels, in
 *   -1..1 screen space, and in screen coordinates (for drag deltas);
 * - `mouseDown` / `mouseClick` / `click`: button state, with `mouseClick`
 *   latched until `resetState()` at the end of the frame;
 * - `drag`: the pointer movement while the left button is held, as a
 *   fraction of the window size (the camera orbit);
 * - `scroll` / `scrollDelta`: wheel steps.
 *
 * Key listeners (`addListener(code, fn)`) fire inside the keydown handler, and
 * a key that has a listener never reaches the browser's default action.
 * `lockKeys` / `unlockKeys` suspend all of it while a menu or the loading
 * screen is up; `lockScroll` / `unlockScroll` decide who owns the wheel.
 *
 * The mouse targets are the original's: `dom` is the focused `#main` element,
 * which receives the key, mouse and wheel listeners, `canvas` is the game
 * canvas, and `uiDom` is the `#ui-dynamic` / `#ui-fixed` layer over it.
 */

/** `Cg` (25181): keys whose browser default is always suppressed. */
const ALWAYS_PREVENT_DEFAULT = new Set(["F3", "F4", "Tab"]);

type KeyListener = () => void;

export class InputManager {
  readonly key: Record<string, boolean> = {};
  readonly keyHeld: Record<string, boolean> = {};
  readonly mouse = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  readonly mouseDown: boolean[] = [];
  readonly mouseClick: boolean[] = [];
  readonly mouseScreen = { x: 0, y: 0 };
  readonly screenMouse: { x: number | null; y: number } = { x: null, y: 0 };
  readonly drag = { x: 0, y: 0 };
  hasDrag = false;
  readonly halfScreen = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  scrollLock: string | null = null;
  dom: HTMLElement | null = null;
  canvas: HTMLElement | null = null;
  uiDom: HTMLElement | null = null;
  mouseDidMove = true;
  mouseHidden = false;
  readonly click = { left: false, right: false };
  scroll = 0;
  scrollDelta = 0;
  scrollFactor = -1;
  scrollSense = 0.05;
  mouseEnabled = true;
  keyLockCounter = 0;
  keysLocked = false;
  mouseWasEnabled = true;
  readonly lockHolders: Record<string, boolean> = {};
  /** `this.locked` is read by `onKey` and never assigned in the original. */
  locked = false;
  /** `Ns.hasInit || Ns.init()`: the audio singleton starts on the first key or button press. */
  onFirstGesture: (() => void) | null = null;

  private hasGestured = false;
  private listeners: Record<string, KeyListener[]> = {};
  private hideCursorInterval: number | null = null;
  private readonly onMouseDownBound = (event: MouseEvent): void => this.onMouseDown(event);
  private readonly onMouseUpBound = (event: MouseEvent): void => this.onMouseUp(event);
  private readonly onMouseMoveBound = (event: MouseEvent): void => this.onMouseMove(event);
  private readonly onScrollBound = (event: WheelEvent): void => this.onScroll(event);
  private readonly onKeyDownBound = (event: KeyboardEvent): void => {
    if (!this.keysLocked) this.onKeyDownUnlocked(event);
  };
  private readonly onKeyUpBound = (event: KeyboardEvent): void => {
    if (!this.keysLocked) this.onKeyUpUnlocked(event);
  };

  /** Recovered `init(dom, canvas, uiDom)` (25225-25247). */
  init(dom: HTMLElement, canvas: HTMLElement, uiDom: HTMLElement): void {
    this.dom = dom;
    this.canvas = canvas;
    this.uiDom = uiDom;
    dom.addEventListener("mousedown", this.onMouseDownBound, false);
    dom.addEventListener("mouseup", this.onMouseUpBound, false);
    dom.addEventListener("mousemove", this.onMouseMoveBound, false);
    dom.addEventListener("wheel", this.onScrollBound, { passive: false });
    dom.addEventListener("keydown", this.onKeyDownBound, false);
    dom.addEventListener("keyup", this.onKeyUpBound, false);
    // The cursor hides after 1.5 s without movement, unless the mouse is
    // driving the car.
    this.hideCursorInterval = window.setInterval(() => {
      if (!this.mouseEnabled || mouseSettings.get("useMouse")) {
        document.body.style.cursor = "default";
        this.mouseHidden = false;
        return;
      }
      if (this.mouseDidMove) {
        document.body.style.cursor = "default";
        this.mouseHidden = false;
      } else {
        document.body.style.cursor = "none";
        this.mouseHidden = true;
      }
      this.mouseDidMove = false;
    }, 1500);
  }

  destroy(): void {
    this.listeners = {};
    this.dom?.removeEventListener("mousedown", this.onMouseDownBound, false);
    this.dom?.removeEventListener("mouseup", this.onMouseUpBound, false);
    this.dom?.removeEventListener("mousemove", this.onMouseMoveBound, false);
    this.dom?.removeEventListener("wheel", this.onScrollBound, false);
    this.dom?.removeEventListener("keydown", this.onKeyDownBound, false);
    this.dom?.removeEventListener("keyup", this.onKeyUpBound, false);
    if (this.hideCursorInterval !== null) window.clearInterval(this.hideCursorInterval);
    this.hideCursorInterval = null;
    document.body.style.cursor = "default";
  }

  addListener(code: string, listener: KeyListener): void {
    (this.listeners[code] ??= []).push(listener);
  }

  removeListener(code: string, listener: KeyListener): void {
    const list = this.listeners[code];
    if (!list) return;
    const index = list.indexOf(listener);
    if (index >= 0) list.splice(index, 1);
  }

  /** Recovered `onMouseDown` (25262-25273). */
  private onMouseDown(event: MouseEvent): void {
    if (!this.mouseEnabled) return;
    const target = event.target;
    if (target !== this.uiDom && target !== this.dom) return;
    this.mouseDown[event.button] = true;
    this.mouseClick[event.button] = true;
    this.fireFirstGesture();
    if (event.button === 0) {
      this.click.left = true;
    } else if (event.button === 2) {
      this.click.right = true;
      event.preventDefault();
    }
  }

  /** Recovered `onMouseUp` (25274-25283). */
  private onMouseUp(event: MouseEvent): void {
    this.mouseDown[event.button] = false;
    if (event.button === 0) {
      this.click.left = false;
      this.drag.x = 0;
      this.drag.y = 0;
    } else if (event.button === 2) {
      this.click.right = false;
    }
    this.hasDrag = false;
    document.body.style.cursor = "default";
    event.preventDefault();
  }

  /** Recovered `onMouseMove` (25284-25307). */
  private onMouseMove(event: MouseEvent): void {
    if (!this.mouseEnabled) return;
    if (this.mouseHidden) {
      document.body.style.cursor = "default";
      this.mouseHidden = true;
    }
    if (this.mouseDown[0] && this.screenMouse.x !== null) {
      this.hasDrag = true;
      this.drag.x += (event.screenX - this.screenMouse.x) / window.innerWidth;
      this.drag.y += (event.screenY - this.screenMouse.y) / window.innerHeight;
    }
    this.screenMouse.x = event.screenX;
    this.screenMouse.y = event.screenY;
    this.mouse.x = event.clientX;
    this.mouse.y = event.clientY;
    this.mouseScreen.x = Math.max(
      Math.min(1, ((event.clientX - window.innerWidth / 2) / window.innerWidth) * 2),
      -1,
    );
    this.mouseScreen.y = -(event.clientY - window.innerHeight / 2) / (window.innerHeight / 2);
    this.mouseDidMove = true;
  }

  /** Recovered `onScroll` (25308-25312). */
  private onScroll(event: WheelEvent): void {
    this.scrollDelta = event.deltaY > 0 ? 1 : -1;
    this.scroll += this.scrollDelta * this.scrollSense;
    this.scroll = Math.min(Math.max(this.scroll, -1), 1);
  }

  /** Recovered `onKey` (25313-25321). */
  private onKey(code: string): boolean | undefined {
    if (this.locked) return undefined;
    const list = this.listeners[code];
    if (!list) return false;
    for (const listener of list) listener();
    return true;
  }

  /** Recovered `onKeyDownUnlocked` (25322-25327). */
  private onKeyDownUnlocked(event: KeyboardEvent): void {
    this.key[event.code] = true;
    if (this.onKey(event.code) || ALWAYS_PREVENT_DEFAULT.has(event.code)) event.preventDefault();
    this.keyHeld[event.code] = true;
    this.fireFirstGesture();
  }

  /** Recovered `onKeyUpUnlocked` (25328-25333). */
  private onKeyUpUnlocked(event: KeyboardEvent): void {
    this.key[event.code] = false;
    this.keyHeld[event.code] = false;
    event.preventDefault();
    event.stopPropagation();
  }

  private fireFirstGesture(): void {
    if (this.hasGestured) return;
    this.hasGestured = true;
    this.onFirstGesture?.();
  }

  resetKeys(): void {
    for (const code in this.key) this.key[code] = false;
  }

  /** Recovered `resetState` (25337-25342); the frame loop calls it after rendering. */
  resetState(): void {
    this.drag.x = 0;
    this.drag.y = 0;
    this.scrollDelta = 0;
    for (let i = 0; i < this.mouseClick.length; i++) this.mouseClick[i] = false;
  }

  /** Recovered `setMouseEnabled` (25343-25349). */
  setMouseEnabled(enabled: boolean): void {
    this.mouseEnabled = enabled;
    this.scroll = 0;
    for (let i = 0; i < this.mouseDown.length; i++) this.mouseDown[i] = false;
    this.click.left = false;
    this.click.right = false;
  }

  /** Recovered `lockKeys` (25350-25362). */
  lockKeys(holder: string): void {
    if (this.lockHolders[holder]) return;
    this.lockHolders[holder] = true;
    this.keyLockCounter++;
    if (this.keysLocked) return;
    this.resetKeys();
    this.mouseWasEnabled = this.mouseEnabled;
    this.setMouseEnabled(false);
    this.keysLocked = true;
  }

  /** Recovered `unlockKeys` (25363-25374). */
  unlockKeys(holder: string): void {
    if (!this.lockHolders[holder]) return;
    this.lockHolders[holder] = false;
    this.keyLockCounter--;
    if (!this.keysLocked) return;
    if (this.keyLockCounter > 0) return;
    this.keyLockCounter = 0;
    this.keysLocked = false;
    // The original always re-enables the mouse here, whatever `mouseWasEnabled` held.
    this.setMouseEnabled(true);
  }

  /** Recovered `lockScroll` (25375-25377). */
  lockScroll(name: string): void {
    if (this.scrollLock === null) this.scrollLock = name;
  }

  /** Recovered `unlockScroll` (25378-25380). */
  unlockScroll(name: string): void {
    if (this.scrollLock === name) this.scrollLock = null;
  }

  /** Recovered `setSize` (25381-25383). */
  setSize(width: number, height: number): void {
    this.halfScreen.x = width / 2;
    this.halfScreen.y = height / 2;
  }
}
