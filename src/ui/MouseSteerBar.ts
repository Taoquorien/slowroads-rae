import { cameraState, mouseSettings } from "../config/ControlSettings";
import type { VehicleInputManager } from "../input/VehicleInputManager";

/**
 * The mouse-steering indicator: a bar with a centre tick and a marker that
 * follows the steering axis, and a RESET label that recentres the wheel.
 *
 * Evidence (`nodes/3.da2ad8c8.js`):
 * - the markup (`Eo` / `ov`, 18225-18312): the bar's width is
 *   `steerBarWidth * 100%`, the marker's `translateX` is
 *   `100 - ((currentSteer + 1) / 2) * 100` %, the bar only exists while
 *   `showSteerIndicator && !interior`, and RESET carries
 *   `ui-mouse-reset-interior` while the camera is inside the car;
 * - the stores (`nv`, 18315-18345): `steerBarWidth`, `currentSteer` and
 *   `showSteerIndicator` from the "Mouse" group, the interior store `wn`
 *   (`kd`, `DevMidlineGenerator.7013ef99.js:5425`, set from
 *   `n.isInterior` = `Je.isInterior && !Je.isCinecam`), and RESET calls
 *   `pe.resetByMouse()`;
 * - the whole component is mounted only while `useMouse` is on (19098);
 * - `updateUI` writes `currentSteer` every frame while the mouse steers:
 *   `pe.gamepadSignal.Left - pe.gamepadSignal.Right` (1145-1146);
 * - the styles are `assets/3.988f5726.css:3110-3158`.
 */
export class MouseSteerBar {
  private readonly bar: HTMLDivElement;
  private readonly markerContainer: HTMLDivElement;
  private readonly reset: HTMLDivElement;
  private useMouse = false;
  private showSteerIndicator = false;
  private interior = false;

  constructor(
    parent: HTMLElement,
    private readonly inputs: VehicleInputManager,
  ) {
    this.bar = document.createElement("div");
    this.bar.className = "ui-mouse";
    this.markerContainer = document.createElement("div");
    this.markerContainer.className = "ui-mouse-marker-container";
    const marker = document.createElement("div");
    marker.className = "ui-mouse-marker";
    this.markerContainer.appendChild(marker);
    const centre = document.createElement("div");
    centre.className = "ui-mouse-center";
    this.bar.append(this.markerContainer, centre);

    this.reset = document.createElement("div");
    this.reset.className = "ui-mouse-reset";
    this.reset.textContent = "RESET";
    this.reset.addEventListener("click", () => this.inputs.resetByMouse());

    parent.append(this.bar, this.reset);

    mouseSettings.addListener("steerBarWidth", this.onSteerBarWidth);
    mouseSettings.addListener("currentSteer", this.onCurrentSteer);
    mouseSettings.addListener("showSteerIndicator", this.onShowSteerIndicator);
    mouseSettings.addListener("useMouse", this.onUseMouse);
    cameraState.addListener("isInterior", this.onInteriorChanged);
    cameraState.addListener("isCinecam", this.onInteriorChanged);
    this.refresh();
  }

  private readonly onSteerBarWidth = (width: number): void => {
    this.bar.style.width = `${width * 100}%`;
  };

  private readonly onCurrentSteer = (steer: number): void => {
    this.markerContainer.style.transform = `translateX(${100 - ((steer + 1) / 2) * 100}%)`;
  };

  private readonly onShowSteerIndicator = (show: boolean): void => {
    this.showSteerIndicator = show;
    this.refresh();
  };

  private readonly onUseMouse = (useMouse: boolean): void => {
    this.useMouse = useMouse;
    this.refresh();
  };

  private readonly onInteriorChanged = (): void => {
    this.interior = cameraState.get("isInterior") && !cameraState.get("isCinecam");
    this.refresh();
  };

  private refresh(): void {
    this.reset.hidden = !this.useMouse;
    this.bar.hidden = !(this.useMouse && this.showSteerIndicator && !this.interior);
    this.reset.classList.toggle("ui-mouse-reset-interior", this.interior);
  }

  dispose(): void {
    mouseSettings.removeListener("steerBarWidth", this.onSteerBarWidth);
    mouseSettings.removeListener("currentSteer", this.onCurrentSteer);
    mouseSettings.removeListener("showSteerIndicator", this.onShowSteerIndicator);
    mouseSettings.removeListener("useMouse", this.onUseMouse);
    cameraState.removeListener("isInterior", this.onInteriorChanged);
    cameraState.removeListener("isCinecam", this.onInteriorChanged);
    this.bar.remove();
    this.reset.remove();
  }
}
