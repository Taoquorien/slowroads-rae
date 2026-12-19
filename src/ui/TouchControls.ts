import { AutodriveMode, gameplaySettings } from "../config/ControlSettings";
import { autodrive } from "../config/LiveState";
import { touchSettings } from "../config/TouchSettings";
import {
  screenAccel,
  screenBoost,
  screenBrake,
  screenInputEnabled,
  screenReset,
  screenSteer,
} from "../input/ScreenInput";

/**
 * On-screen controls for touch devices.
 *
 * Recovered from the original's touch component `of` (`rf` template,
 * `nodes/3.da2ad8c8.js:8465-8638`; `af` logic, 8644-8840). The markup is
 *
 * ```html
 * <div class="touch-visible">
 *   <div class="accel-slider">
 *     <div class="slider-thumb" style="top: 90%"></div>
 *     <div class="accel-slider-track"></div>
 *     <div class="accel-slider-zero" style="top: 90%"></div>
 *   </div>
 *   <div class="steer">
 *     <div class="steer-bar">
 *       <div class="steer-thumb-container"><div class="steer-thumb"></div></div>
 *       <div class="steer-bar-zero"></div>
 *     </div>
 *   </div>
 *   <div class="touch-btn touch-reset">RESET</div>
 *   <div class="touch-btn touch-brake">BRAKE</div>
 *   <div class="touch-btn touch-boost">BOOST</div>
 *   <div class="touch-btn touch-cam">CAM</div>
 * </div>
 * ```
 *
 * Behaviour:
 * - The accelerator slider is a vertical (landscape) or horizontal
 *   (portrait) bar. Its position `p` runs 0 (top / full throttle) to 1
 *   (brake); 0.9 (`di`) is the zero point. `d = (di - p) / di`; below the
 *   zero point it is squared, above it multiplied by `di * 10` so the last
 *   tenth is linear and reaches -1, and `d` is written to the screen
 *   accelerator store (`_n`). Touching the bar starts the drag, a window
 *   `touchmove` / `mousemove` follows it, `touchend` / `mouseup` ends it and
 *   snaps a brake-side position back to zero.
 * - The steering area is the half-circle on the right (rotated with the
 *   content in portrait). The touch angle `atan2(K, de)` is clamped to
 *   0 … π/2 and mapped to steer `h = (angle - π/4) / (π/4)` in -1 … 1. The
 *   radial handle (`.steer-thumb-container`) rotates to `-(π/2 - angle)`.
 *   Releasing recentres it unless the Touch setting "Sticky steer" is on.
 *   `h` goes to the screen steer store (`Ul`) through the linearity curve.
 * - RESET bumps the reset counter (`bn`), BRAKE holds the brake store
 *   (`xr`) while touched, BOOST holds the boost store (`Rr`) while touched
 *   and CAM asks for the next camera mode (`fn`).
 * - While autodrive is on in FULL mode the root gains `touch-hidden`; in
 *   FULL and SPEED modes the accelerator slider snaps back to zero.
 * - Mounting sets `screenInputEnabled` (`Qs`); unmounting clears it.
 */

/** `di`: the slider position at which the accelerator is zero. */
export const TOUCH_ACCEL_ZERO = 0.9;
/** `l`: half of the steering arc. */
export const TOUCH_STEER_HALF_ANGLE = Math.PI / 4;
/** `a`: the steering arc spans a quarter turn. */
export const TOUCH_STEER_SPAN = Math.PI / 2;

/** The screen accelerator signal for a slider position `p` (0 … 1). */
export function accelSignalFromSlider(p: number): number {
  let d = (TOUCH_ACCEL_ZERO - p) / TOUCH_ACCEL_ZERO;
  if (d < 0) d *= TOUCH_ACCEL_ZERO * 10;
  else d = d * d;
  return d;
}

/** The screen steer signal for the steer value `h` (-1 … 1) and linearity (0 … 1). */
export function steerSignalFromAngle(h: number, linearity: number): number {
  return h < 0 ? h * h * -(1 - linearity) + h * linearity : h * h * (1 - linearity) + h * linearity;
}

export interface TouchControlsOptions {
  /** `hs.hasInit || hs.init()`: the first touch starts the audio. */
  onFirstGesture(): void;
  /** `fn.update(v => v + 1)`: the CAM button asks for the next camera mode. */
  onCameraCycle(): void;
  /** The `enabled` prop: touch input is ignored while it is false. */
  enabled?: boolean;
  /** The node to mount before (the HUD anchor: `Ho` precedes `kv` in `wv`). */
  before?: Node | null;
}

function div(className: string): HTMLDivElement {
  const element = document.createElement("div");
  element.className = className;
  return element;
}

/** `ua`: the changed touch whose target is `element`, if any. */
function findTouch(list: TouchList, element: Element): Touch | null {
  for (let i = 0; i < list.length; i++) {
    const touch = list[i];
    if (touch && touch.target === element) return touch;
  }
  return null;
}

function clamp01(value: number): number {
  return Math.max(Math.min(1, value), 0);
}

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export class TouchControls {
  private readonly root: HTMLDivElement;
  private readonly accelEl: HTMLDivElement;
  private readonly sliderThumb: HTMLDivElement;
  private readonly steerEl: HTMLDivElement;
  private readonly steerThumb: HTMLDivElement;
  private enabled: boolean;

  /** `p`: the accelerator slider position. */
  private p = TOUCH_ACCEL_ZERO;
  /** `h`: the steer value, -1 … 1. */
  private h = 0;
  /** `u` / `g`: the slider / steering touch is down. */
  private draggingAccel = false;
  private draggingSteer = false;
  /** `v` / `w`: the element rectangles taken at `touchstart`. */
  private accelRect: Rect | null = null;
  private steerRect: Rect | null = null;
  /** `y`: the window is taller than it is wide. */
  private portrait = window.innerWidth < window.innerHeight;
  /** `J`: hidden while autodrive is on in FULL mode. */
  private hidden = false;

  constructor(
    private readonly container: HTMLElement,
    private readonly options: TouchControlsOptions,
  ) {
    this.enabled = options.enabled ?? true;

    this.root = div("touch-visible");

    this.accelEl = div("accel-slider");
    this.sliderThumb = div("slider-thumb");
    const track = div("accel-slider-track");
    const zero = div("accel-slider-zero");
    zero.style.top = TOUCH_ACCEL_ZERO * 100 + "%";
    this.accelEl.append(this.sliderThumb, track, zero);

    this.steerEl = div("steer");
    const bar = div("steer-bar");
    this.steerThumb = div("steer-thumb-container");
    const thumb = div("steer-thumb");
    this.steerThumb.appendChild(thumb);
    bar.append(this.steerThumb, div("steer-bar-zero"));
    this.steerEl.appendChild(bar);

    const reset = div("touch-btn touch-reset");
    reset.textContent = "RESET";
    const brake = div("touch-btn touch-brake");
    brake.textContent = "BRAKE";
    const boost = div("touch-btn touch-boost");
    boost.textContent = "BOOST";
    const cam = div("touch-btn touch-cam");
    cam.textContent = "CAM";

    this.root.append(this.accelEl, this.steerEl, reset, brake, boost, cam);
    // In the original the controls are mounted before the HUD block (`w`
    // then `n` in `wv`, nodes/3.da2ad8c8.js:19111-19116), so the HUD's own
    // z-index 1000 elements (the autodrive label, the stats) paint and take
    // the pointer above the steering area.
    const before = options.before ?? null;
    if (before && before.parentNode === this.container) this.container.insertBefore(this.root, before);
    else this.container.insertBefore(this.root, this.container.firstChild);

    // `s.$$.update` runs once when the component is created: the accelerator
    // thumb is bound to `p` (initially 0.9, so `style="top: 90%"`, matching the
    // original DOM readout) and both signal stores are written (zero steer).
    this.setAccel(this.p);
    this.applySteerSignal();

    // Element listeners (`rf`).
    this.accelEl.addEventListener("touchstart", this.onAccelTouchStart);
    this.steerEl.addEventListener("touchstart", this.onSteerTouchStart);
    reset.addEventListener("click", this.onResetClick);
    brake.addEventListener("touchstart", this.onBrakeStart, { passive: true });
    brake.addEventListener("touchend", this.onBrakeEnd, { passive: true });
    boost.addEventListener("touchstart", this.onBoostStart, { passive: true });
    boost.addEventListener("touchend", this.onBoostEnd, { passive: true });
    cam.addEventListener("click", this.onCamClick);

    // `ot(() => { … })`: the window listeners and store subscriptions.
    window.addEventListener("mousemove", this.onWindowMouseMove);
    window.addEventListener("mouseup", this.onWindowMouseUp);
    window.addEventListener("touchmove", this.onWindowTouchMove, { passive: false });
    window.addEventListener("touchend", this.onWindowTouchEnd);
    window.addEventListener("resize", this.onResize);
    autodrive.addListener(this.onAutodriveChanged);
    gameplaySettings.addListener("autodriveMode", this.onAutodriveChanged);
    screenInputEnabled.set(true);
  }

  /** `enabled` prop: weather touch input is accepted (`i`). */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  private firstGesture(): void {
    // `U()`: `hs.hasInit || hs.init()`.
    this.options.onFirstGesture();
  }

  // -------------------------------------------------------------- signals

  /** `t(0, p)` followed by the reactive update of `_n`. */
  private setAccel(p: number): void {
    this.p = p;
    this.sliderThumb.style.top = p * 100 + "%";
    this.applyAccelSignal();
  }

  private applyAccelSignal(): void {
    screenAccel.set(accelSignalFromSlider(this.p));
  }

  /** `t(12, h)` followed by the reactive update of `Ul`. */
  private setSteer(h: number): void {
    this.h = h;
    this.applySteerSignal();
  }

  private applySteerSignal(): void {
    screenSteer.set(steerSignalFromAngle(this.h, touchSettings.get("linearity")));
  }

  private setDraggingAccel(dragging: boolean): void {
    this.draggingAccel = dragging;
    this.sliderThumb.classList.toggle("slider-dragging", dragging);
  }

  private setDraggingSteer(dragging: boolean): void {
    this.draggingSteer = dragging;
  }

  private recentreSteer(): void {
    this.setSteer(0);
    this.steerThumb.style.transform = "rotate(-" + TOUCH_STEER_HALF_ANGLE + "rad)";
  }

  // ------------------------------------------------------- element events

  /** `L`: touchstart on the accelerator slider. */
  private readonly onAccelTouchStart = (event: TouchEvent): void => {
    this.firstGesture();
    if (findTouch(event.changedTouches, this.accelEl)) {
      this.setDraggingAccel(true);
      this.accelRect = this.accelEl.getBoundingClientRect();
      this.onWindowTouchMove(event);
    }
  };

  /** `T`: touchstart on the steering area. */
  private readonly onSteerTouchStart = (event: TouchEvent): void => {
    this.firstGesture();
    if (findTouch(event.changedTouches, this.steerEl)) {
      this.setDraggingSteer(true);
      this.steerRect = this.steerEl.getBoundingClientRect();
      this.onWindowTouchMove(event);
    }
  };

  /** `se`: RESET click. */
  private readonly onResetClick = (): void => {
    this.firstGesture();
    if (!touchSettings.get("resetMaintainsAccel")) this.setAccel(TOUCH_ACCEL_ZERO);
    screenReset.set(screenReset.value + 1);
  };

  /** `oe` / `re`: BRAKE while touched. */
  private readonly onBrakeStart = (): void => {
    this.firstGesture();
    screenBrake.set(1);
  };

  private readonly onBrakeEnd = (): void => {
    screenBrake.set(0);
  };

  /** `be` / `we`: BOOST while touched. */
  private readonly onBoostStart = (): void => {
    this.firstGesture();
    screenBoost.set(1);
  };

  private readonly onBoostEnd = (): void => {
    screenBoost.set(0);
  };

  /** `he`: CAM click. */
  private readonly onCamClick = (): void => {
    this.firstGesture();
    this.options.onCameraCycle();
  };

  // -------------------------------------------------------- window events

  /** `x`: touchmove on the window (`{ passive: false }`). */
  private readonly onWindowTouchMove = (event: TouchEvent): void => {
    if (!this.enabled) return;
    const touches = event.changedTouches;
    for (let i = 0; i < touches.length; i++) {
      const touch = touches[i];
      if (!touch) continue;
      const accelRect = this.accelRect;
      if (this.draggingAccel && touch.target === this.accelEl && accelRect) {
        if (this.portrait) {
          this.setAccel(clamp01((accelRect.right - touch.clientX) / accelRect.width));
        } else {
          this.setAccel(clamp01((touch.clientY - accelRect.top) / accelRect.height));
        }
      }
      const steerRect = this.steerRect;
      if (this.draggingSteer && touch.target === this.steerEl && steerRect) {
        let de: number;
        let k: number;
        if (this.portrait) {
          de = (steerRect.bottom - touch.clientY) / steerRect.width;
          k = (touch.clientX - steerRect.left) / steerRect.width;
        } else {
          de = (steerRect.right - touch.clientX) / steerRect.height;
          k = 1 - (touch.clientY - steerRect.top) / steerRect.height;
        }
        let angle = Math.atan2(k, de);
        angle = Math.min(Math.max(0, angle), TOUCH_STEER_SPAN);
        this.setSteer((angle - TOUCH_STEER_HALF_ANGLE) / TOUCH_STEER_HALF_ANGLE);
        this.steerThumb.style.transform = "rotate(-" + (TOUCH_STEER_SPAN - angle) + "rad)";
      }
    }
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  /** `X`: mousemove on the window (the slider can also be dragged by a mouse). */
  private readonly onWindowMouseMove = (event: MouseEvent): void => {
    const rect = this.accelRect;
    if (!this.draggingAccel || !rect) return;
    this.setAccel(clamp01((event.clientY - rect.top) / rect.height));
  };

  /** `E`: mouseup on the window. */
  private readonly onWindowMouseUp = (): void => {
    this.setDraggingAccel(false);
    if (this.p > TOUCH_ACCEL_ZERO) this.setAccel(TOUCH_ACCEL_ZERO);
    this.setDraggingSteer(false);
    if (!touchSettings.get("sticky")) this.recentreSteer();
  };

  /** `W`: touchend on the window. */
  private readonly onWindowTouchEnd = (event: TouchEvent): void => {
    const touches = event.changedTouches;
    for (let i = 0; i < touches.length; i++) {
      const touch = touches[i];
      if (!touch) continue;
      if (this.draggingAccel && touch.target === this.accelEl) {
        this.setDraggingAccel(false);
        if (this.p > TOUCH_ACCEL_ZERO) this.setAccel(TOUCH_ACCEL_ZERO);
      }
      if (this.draggingSteer && touch.target === this.steerEl) {
        this.setDraggingSteer(false);
        if (!touchSettings.get("sticky")) this.recentreSteer();
      }
    }
  };

  /** `D`: resize. */
  private readonly onResize = (): void => {
    this.portrait = window.innerWidth < window.innerHeight;
  };

  /** `Z`: autodrive or its mode changed. */
  private readonly onAutodriveChanged = (): void => {
    const mode = gameplaySettings.get("autodriveMode");
    this.hidden = autodrive.value && mode === AutodriveMode.Full;
    this.root.classList.toggle("touch-hidden", this.hidden);
    if (autodrive.value && mode !== AutodriveMode.Steer) this.setAccel(TOUCH_ACCEL_ZERO);
  };

  /** Unmount (`onDestroy`): the listeners go, `Qs` is cleared and the element is removed. */
  dispose(): void {
    window.removeEventListener("mousemove", this.onWindowMouseMove);
    window.removeEventListener("mouseup", this.onWindowMouseUp);
    window.removeEventListener("touchmove", this.onWindowTouchMove);
    window.removeEventListener("touchend", this.onWindowTouchEnd);
    window.removeEventListener("resize", this.onResize);
    autodrive.removeListener(this.onAutodriveChanged);
    gameplaySettings.removeListener("autodriveMode", this.onAutodriveChanged);
    screenInputEnabled.set(false);
    this.root.remove();
  }
}
