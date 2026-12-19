import { audioSettings } from "../../config/AudioSettings";
import type { AudioLevel } from "../../config/AudioSettings";
import { touchscreen } from "../../config/LiveState";
import type { VehicleInputManager } from "../../input/VehicleInputManager";
import { assetUrl, el } from "./dom";
import type { Destroyable } from "./dom";

/**
 * The volume icon in the settings bar and the slider that opens beside it
 * (`$f`, `nodes/3.da2ad8c8.js:12233-12444`).
 *
 * The icon shows the mute state (`master == 0`) and toggles it; the slider
 * only exists while the pointer is over the control (or dragging it). The
 * slider occupies the 20 rem to the left of the icon and its track the right
 * 80% of that box, so the level is measured from `left + 20%` across the
 * remaining `80%` — along the screen's long axis on a touch device.
 *
 * This component is the only handler of the Mute action: the action is
 * listened to here, so it does nothing while the bar is not mounted.
 */
export class AudioControl implements Destroyable {
  readonly root: HTMLDivElement;
  private readonly icon: HTMLImageElement;
  private slider: HTMLDivElement | null = null;
  private handle: HTMLDivElement | null = null;
  /** `i`: the slider is shown. */
  private focused = false;
  /** `l`: the pointer is over the control. */
  private hovering = false;
  /** `a`: `master == 0`. */
  private muted = false;
  /** `r`: the level to restore when unmuting. */
  private levelBeforeMute: AudioLevel = 0.5;
  /** `o`: the current master level. */
  private level: AudioLevel = 0.5;
  /** `n`: a drag is in progress. */
  private dragging = false;
  /** `u`: a touch device. */
  private touch = false;
  private rect: DOMRect | null = null;

  constructor(
    parent: HTMLElement,
    private readonly inputs: VehicleInputManager,
    private readonly onHasFocus: (focused: boolean) => void,
  ) {
    this.root = el("div", "audio-control");
    this.icon = el("img", "ui-settings-bar-icon");
    this.icon.src = assetUrl("img/ico_volume_on.svg");
    this.root.appendChild(this.icon);
    parent.appendChild(this.root);

    this.icon.addEventListener("click", this.toggle);
    this.root.addEventListener("mouseenter", this.onEnter);
    this.root.addEventListener("mouseleave", this.onLeave);
    audioSettings.addListener("master", this.onLevel);
    this.inputs.addListener("Mute", this.toggle);
    touchscreen.addListener(this.onTouchscreen);
  }

  /** `v()`: the Mute action and the icon. */
  private readonly toggle = (): void => {
    if (this.muted) {
      audioSettings.set("master", this.levelBeforeMute);
    } else {
      this.levelBeforeMute = this.level;
      audioSettings.set("master", 0);
    }
  };

  private readonly onLevel = (value: AudioLevel): void => {
    this.muted = value == 0;
    this.level = value;
    this.render();
  };

  private readonly onTouchscreen = (value: boolean): void => {
    this.touch = value;
  };

  private readonly onEnter = (): void => {
    this.onHasFocus(true);
    this.hovering = true;
    this.focused = true;
    this.render();
  };

  private readonly onLeave = (): void => {
    this.hovering = false;
    this.focused = this.dragging;
    this.onHasFocus(this.focused);
    this.render();
  };

  private readonly onPointerDown = (event: MouseEvent | TouchEvent): void => {
    if (!this.slider) return;
    this.rect = this.slider.getBoundingClientRect();
    this.dragging = true;
    this.onTouchMove(event);
    window.addEventListener("mousemove", this.onMouseMove);
    window.addEventListener("mouseup", this.onMouseUp, { once: true });
  };

  /** `y(x)`: a touch point's coordinates stand in for the event's own. */
  private readonly onTouchMove = (event: MouseEvent | TouchEvent): void => {
    const touches = (event as TouchEvent).changedTouches;
    const first = touches && touches.length ? touches[0] : null;
    const point = first ? { clientX: first.clientX, clientY: first.clientY } : (event as MouseEvent);
    event.preventDefault();
    event.stopPropagation();
    this.applyLevel(point);
  };

  private readonly onMouseMove = (event: MouseEvent): void => this.applyLevel(event);

  private readonly onMouseUp = (): void => {
    this.dragging = false;
    if (!this.hovering) this.focused = false;
    this.onHasFocus(this.focused);
    window.removeEventListener("mousemove", this.onMouseMove);
    this.render();
  };

  /** `L(x)`. */
  private applyLevel(point: { clientX: number; clientY: number }): void {
    const rect = this.rect;
    if (!rect) return;
    const value =
      !this.touch || window.innerWidth > window.innerHeight
        ? (point.clientX - rect.left - rect.width * 0.2) / (rect.width * 0.8)
        : (point.clientY - rect.top - rect.height * 0.2) / (rect.height * 0.8);
    audioSettings.set("master", value);
  }

  private render(): void {
    this.icon.src = assetUrl(this.muted ? "img/ico_volume_off.svg" : "img/ico_volume_on.svg");
    if (this.focused && !this.slider) {
      const slider = el("div", "audio-slider");
      const handle = el("div", "audio-slider-handle");
      slider.append(handle, el("div", "audio-slider-track"));
      slider.addEventListener("mousedown", this.onPointerDown);
      slider.addEventListener("touchstart", this.onPointerDown);
      slider.addEventListener("touchmove", this.onTouchMove);
      this.root.appendChild(slider);
      this.slider = slider;
      this.handle = handle;
    } else if (!this.focused && this.slider) {
      this.slider.remove();
      this.slider = null;
      this.handle = null;
    }
    if (this.handle) this.handle.style.right = (100 - Number(this.level) * 100) * 0.8 + "%";
  }

  destroy(): void {
    audioSettings.removeListener("master", this.onLevel);
    this.inputs.removeListener("Mute", this.toggle);
    touchscreen.removeListener(this.onTouchscreen);
    window.removeEventListener("mousemove", this.onMouseMove);
    window.removeEventListener("mouseup", this.onMouseUp);
    this.root.remove();
  }
}
