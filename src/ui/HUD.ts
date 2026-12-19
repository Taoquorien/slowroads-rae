import { Units } from "../config/ControlSettings";
import { DIST_CONVERSION, SPEED_CONVERSION, SpeedControlMode } from "../config/VehicleSettings";

/** `T` / `A` (nodes/3.da2ad8c8.js:20402-20403). */
const SPEED_LABELS = ["KILOMETERS PER HOUR", "MILES PER HOUR"];
const DISTANCE_LABELS = ["KILOMETERS", "MILES"];

export interface HudState {
  /** `xl`: the speed in m/s (the target while speed control holds it). */
  speed: number;
  /** `Rl`: the odometer in kilometres. */
  distanceKm: number;
  /** `ne.units`. */
  units: Units;
  /** `gn`: `pe.toggled.StickySteer`, the steer-lock icon. */
  stickySteer: boolean;
  /** Recovered `H.hasBoost`: the boost icon beside the speed. */
  hasBoost: boolean;
  /** Recovered `pe.toggled.Handbrake`: the latched-handbrake icon. */
  handbrakeToggled: boolean;
  /** `V.speedControl`: the lock in the dash is closed. */
  speedControl: boolean;
  /** `V.speedControlMode`. */
  speedControlMode: SpeedControlMode;
  /** `K`: the target in display units, rounded to 5. */
  speedControlTarget: number;
  /** `si`: the touchscreen layout is on (`s[29]` in `kv`). */
  touchscreen: boolean;
  /** `ne.hudPosition`: 0 = bottom, 1 = top (`s[8]` in `kv`). */
  hudPosition: number;
}

const BASE = import.meta.env.BASE_URL;

function div(className: string, id?: string): HTMLDivElement {
  const element = document.createElement("div");
  element.className = className;
  if (id) element.id = id;
  return element;
}

/** Recovered `.dash-icon` / `.stat-icon`; the `shown` class drives the fade. */
function dashIcon(name: string, className: string): HTMLImageElement {
  const image = document.createElement("img");
  image.className = className;
  image.src = `${BASE}img/${name}.svg`;
  image.alt = "";
  return image;
}

/**
 * In-game instrument overlay.
 *
 * The markup and styles are the original's dash (`nodes/3.da2ad8c8.js:19540-19660`
 * and `assets/3.988f5726.css:3230-3640`): the speed and distance readouts
 * (`.stat.speed` / `.stat.distance`, tilted in 3D, in the `Sono` monospace
 * face), the autodrive label with its brackets (`#dash-autodrive`) and the
 * bottom gradient. The settings bar with the volume control and the settings
 * icon belongs to the always-mounted settings component (`zu`), not to this
 * block. The upcoming-road map (`UpcomingRoad`), the
 * prompts (`Prompts`) and the config panel (`ConfigPanel`) are appended to
 * `root` by the application: the original keeps all of them in the same
 * in-game UI block (`wv`, `nodes/3.da2ad8c8.js:19093-19238`), which only
 * exists while the game is running with its UI shown.
 *
 * The debug overlay (`ne.showDebug`, the F4 key,
 * `nodes/3.da2ad8c8.js:20461-20463`) is not part of the HUD: it is the `Stats`
 * widget the application appends to the document body.
 */
export class HUD {
  readonly root: HTMLDivElement;
  /**
   * The first of the HUD's own blocks (`kv`). The original's in-game UI block
   * (`wv`, nodes/3.da2ad8c8.js:19095-19238) mounts the config panel and the
   * touch controls before the HUD; they are inserted before this anchor.
   */
  readonly anchor: HTMLDivElement;
  private readonly speed: HTMLElement;
  private readonly speedText: Text;
  private readonly boostIcon: HTMLImageElement;
  private readonly brakeIcon: HTMLImageElement;
  private readonly steerLockIcon: HTMLImageElement;
  private readonly speedUnit: HTMLElement;
  private readonly distanceUnit: HTMLElement;
  private readonly odometer: HTMLElement;
  /** The odometer's text node; the original's binding writes `Rl` into the existing node. */
  private readonly odometerText: Text;
  private readonly autodrive: HTMLDivElement;
  private readonly autodriveText: HTMLElement;
  private readonly brackets: HTMLElement[];
  /** `s[0]` of the original `hv` component: the autodrive store is active. */
  private autodriveActive = false;
  /** `s[2]`: the pointer is over `#dash-autodrive` (`mouseenter` / `mouseleave`). */
  private autodriveHover = false;
  /** The mode arrows `Ao` / `To`, only in the DOM while hovered and active. */
  private readonly autodriveLeftArrow: HTMLDivElement;
  private readonly autodriveRightArrow: HTMLDivElement;
  /** The `kv` blocks whose touch / position classes follow the settings. */
  private readonly icons: HTMLDivElement;
  private readonly speedStat: HTMLDivElement;
  private readonly distanceStat: HTMLDivElement;
  private readonly underlay: HTMLDivElement;
  /** `qo`: only in the DOM on touch devices or with the HUD at the top. */
  private readonly menuUnderlay: HTMLDivElement;
  // Speed-control widget (`jo`, nodes/3.da2ad8c8.js:19897-20050).
  private readonly scMain: HTMLDivElement;
  private readonly scIcon: HTMLImageElement;
  private readonly scVal: HTMLDivElement;
  private readonly scValUp: HTMLDivElement;
  private readonly scValDown: HTMLDivElement;
  private readonly scValText: Text;
  private readonly scLabel: HTMLDivElement;
  private readonly scLabelText: Text;
  /** `le`: the widget starts as if the lock were closed, with the placeholder "80". */
  private scActive = true;
  /** `de`. */
  private scModeLabel = "CRUISE";
  /** `K`. */
  private scValue = 80;
  /** The latest mode and target from the store (only read while the lock is closed). */
  private scMode: SpeedControlMode = SpeedControlMode.Cruise;
  private scTarget = 80;
  /** `ce`: the pointer is over the widget. */
  private scHover = false;
  private hint: HTMLDivElement | null = null;

  onAutodriveToggle: (() => boolean) | null = null;
  /** The mode arrows: `h(±1)` (`ne.set("autodriveMode", …)`). */
  onAutodriveMode: ((delta: number) => void) | null = null;
  /** The lock icon: `Ye.set("speedControl", !Ye.speedControl)`. */
  onSpeedControlToggle: (() => void) | null = null;
  /** The mode label arrows: `Ce(±1)`. */
  onSpeedControlMode: ((delta: number) => void) | null = null;
  /** The value arrows: `Zl` (+1) and `Jl` (-1). */
  onSpeedControlAdjust: ((direction: 1 | -1) => void) | null = null;

  constructor(container: HTMLElement) {
    this.root = div("hud");
    // `T = (s[29] || s[8] == 1) && qo()` (nodes/3.da2ad8c8.js:19116): the
    // underlay is created and removed with the layout (see `update`).
    this.menuUnderlay = div("menu-underlay");

    // Recovered `.dash-icons` (19631, 19771-19835): the steer-lock icon and the
    // latched-handbrake icon.
    const icons = div("dash-icons dash-icons-bottom");
    this.icons = icons;
    this.anchor = icons;
    this.steerLockIcon = dashIcon("ico_steer_lock", "dash-icon");
    this.steerLockIcon.style.right = "3rem";
    this.brakeIcon = dashIcon("ico_brake", "dash-icon");
    this.brakeIcon.style.right = "0rem";
    icons.append(this.steerLockIcon, this.brakeIcon);
    this.root.appendChild(icons);

    // Recovered `hv` / `cv` (`nodes/3.da2ad8c8.js:18344-18562`): two brackets
    // around the mode label; the `<` / `>` mode arrows are rendered only while
    // the element is hovered and autodrive is active (`s[2] && s[0]`).
    this.autodrive = div("dash-autodrive", "dash-autodrive");
    const left = div("dash-autodrive-bracket");
    left.style.borderRight = "none";
    this.autodriveText = div("dash-autodrive-text");
    this.autodriveText.textContent = "AUTODRIVE";
    const right = div("dash-autodrive-bracket");
    right.style.borderLeft = "none";
    this.brackets = [left, right];
    this.autodriveLeftArrow = div("dash-autodrive-mode-arrow");
    this.autodriveLeftArrow.textContent = "<";
    this.autodriveLeftArrow.style.left = "-0.5rem";
    this.autodriveLeftArrow.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.onAutodriveMode?.(-1);
    });
    this.autodriveRightArrow = div("dash-autodrive-mode-arrow");
    this.autodriveRightArrow.textContent = ">";
    this.autodriveRightArrow.style.right = "-0.5rem";
    this.autodriveRightArrow.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.onAutodriveMode?.(1);
    });
    this.autodrive.append(left, this.autodriveText, right);
    this.autodrive.addEventListener("click", () => {
      const active = this.onAutodriveToggle?.() ?? false;
      this.setAutodrive(active);
    });
    this.autodrive.addEventListener("mouseenter", () => {
      this.autodriveHover = true;
      this.applyAutodriveArrows();
    });
    this.autodrive.addEventListener("mouseleave", () => {
      this.autodriveHover = false;
      this.applyAutodriveArrows();
    });
    this.root.appendChild(this.autodrive);

    const speed = div("stat speed stat-bottom");
    this.speedStat = speed;
    this.speed = div("stat-value");
    // Recovered `.stat-icon` (20029-20050): the boost icon sits inside the
    // speed value, before the number.
    this.boostIcon = dashIcon("ico_boost", "stat-icon");
    this.speedText = document.createTextNode("0.0");
    this.speed.append(this.boostIcon, this.speedText);
    this.speedUnit = div("stat-unit");
    this.speedUnit.textContent = SPEED_LABELS[0] ?? null;
    speed.append(this.speed, this.speedUnit);

    // Recovered speed-control widget (`jo`, 19897-20050): a padlock inside the
    // speed stat. Closed with the target speed when speed control is on; the
    // value arrows and the CRUISE/MAX label only show while it is hovered.
    const sc = div("sc-main");
    this.scMain = sc;
    this.scIcon = document.createElement("img");
    this.scIcon.className = "sc-icon";
    this.scIcon.alt = "";
    this.scIcon.src = `${BASE}img/ico_lock_closed.svg`;
    this.scIcon.addEventListener("click", () => this.onSpeedControlToggle?.());
    this.scVal = div("sc-val");
    this.scValUp = div("sc-arrow sc-arrow-up");
    this.scValUp.textContent = "▲";
    this.scValUp.addEventListener("click", () => this.onSpeedControlAdjust?.(1));
    this.scValText = document.createTextNode(String(this.scValue));
    this.scValDown = div("sc-arrow sc-arrow-down");
    this.scValDown.textContent = "▼";
    this.scValDown.addEventListener("click", () => this.onSpeedControlAdjust?.(-1));
    this.scVal.append(this.scValUp, this.scValText, this.scValDown);
    this.scLabel = div("sc-label");
    const scLabelUp = div("sc-arrow sc-arrow-up");
    scLabelUp.textContent = "▲";
    scLabelUp.addEventListener("click", () => this.onSpeedControlMode?.(1));
    this.scLabelText = document.createTextNode(this.scModeLabel);
    const scLabelDown = div("sc-arrow sc-arrow-down");
    scLabelDown.textContent = "▼";
    scLabelDown.addEventListener("click", () => this.onSpeedControlMode?.(-1));
    this.scLabel.append(scLabelUp, this.scLabelText, scLabelDown);
    sc.append(this.scIcon, this.scVal, this.scLabel);
    sc.addEventListener("mouseenter", () => {
      this.scHover = true;
      this.applySpeedControl();
    });
    sc.addEventListener("mouseleave", () => {
      this.scHover = false;
      this.applySpeedControl();
    });
    speed.appendChild(sc);
    this.applySpeedControl();

    const distance = div("stat distance stat-bottom");
    this.distanceStat = distance;
    this.odometer = div("stat-value");
    this.odometerText = document.createTextNode("0.0");
    this.odometer.appendChild(this.odometerText);
    this.distanceUnit = div("stat-unit");
    this.distanceUnit.textContent = DISTANCE_LABELS[0] ?? null;
    distance.append(this.odometer, this.distanceUnit);

    this.underlay = div("stat-underlay");
    this.root.append(speed, distance, this.underlay);

    container.appendChild(this.root);
  }

  /**
   * The part of `update` the original's `updateUI` sets on every frame
   * (`nodes/3.da2ad8c8.js:1128-1146`): the speed and distance readouts and the
   * three dash icons. The text is only written when its string changes.
   */
  updateFrame(state: HudState): void {
    const speedConversion = SPEED_CONVERSION[state.units] ?? 3.6;
    const distConversion = DIST_CONVERSION[state.units] ?? 1;
    const speedText = (state.speed * speedConversion).toFixed(1);
    if (this.speedText.data !== speedText) this.speedText.data = speedText;
    const distanceText = (state.distanceKm * distConversion).toFixed(1);
    if (this.odometerText.data !== distanceText) this.odometerText.data = distanceText;
    this.boostIcon.classList.toggle("shown", state.hasBoost && !state.touchscreen);
    this.brakeIcon.classList.toggle("shown", state.handbrakeToggled);
    this.steerLockIcon.classList.toggle("shown", state.stickySteer);
  }

  update(state: HudState): void {
    this.updateFrame(state);
    const speedLabel = SPEED_LABELS[state.units] ?? SPEED_LABELS[0] ?? "";
    const distanceLabel = DISTANCE_LABELS[state.units] ?? DISTANCE_LABELS[0] ?? "";
    if (this.speedUnit.textContent !== speedLabel) this.speedUnit.textContent = speedLabel;
    if (this.distanceUnit.textContent !== distanceLabel) this.distanceUnit.textContent = distanceLabel;
    // Recovered `kv` classes (nodes/3.da2ad8c8.js:19648-19697, 19716-19757).
    const touch = state.touchscreen;
    const top = state.hudPosition === 1;
    this.icons.classList.toggle("dash-icons-bottom", state.hudPosition !== 1);
    this.icons.classList.toggle("dash-icons-top", touch || top);
    this.speedStat.classList.toggle("speed-touch", touch);
    this.speedStat.classList.toggle("stat-bottom", state.hudPosition !== 1);
    this.speedStat.classList.toggle("stat-top", touch || top);
    this.distanceStat.classList.toggle("distance-touch", touch);
    this.distanceStat.classList.toggle("stat-bottom", state.hudPosition === 0);
    this.distanceStat.classList.toggle("stat-top", touch);
    this.underlay.classList.toggle("underlay-top", touch || top);
    const showMenuUnderlay = touch || top;
    if (showMenuUnderlay && !this.menuUnderlay.isConnected) this.root.appendChild(this.menuUnderlay);
    else if (!showMenuUnderlay && this.menuUnderlay.isConnected) this.menuUnderlay.remove();
    // `V = s[29] == !1 && jo(s)` and `z = s[40] && !s[29] && Bo()`: neither the
    // speed-control widget nor the boost icon exists in the touch layout.
    this.scMain.hidden = touch;
    this.scActive = state.speedControl;
    this.scMode = state.speedControlMode;
    this.scTarget = state.speedControlTarget;
    this.applySpeedControl();
  }

  /**
   * Recovered `$` (20429-20437): the label and the value are only refreshed
   * while the lock is closed, so a widget that is switched off keeps the text
   * it had (hidden) until it is switched on again.
   */
  private applySpeedControl(): void {
    const active = this.scActive;
    if (active) {
      this.scModeLabel = this.scMode === SpeedControlMode.Cruise ? "CRUISE" : "MAX";
      this.scValue = this.scTarget;
      const value = String(this.scValue);
      if (this.scValText.data !== value) this.scValText.data = value;
      if (this.scLabelText.data !== this.scModeLabel) this.scLabelText.data = this.scModeLabel;
    }
    const src = `${BASE}img/${active ? "ico_lock_closed" : "ico_lock_open"}.svg`;
    if (!this.scIcon.src.endsWith(active ? "ico_lock_closed.svg" : "ico_lock_open.svg")) this.scIcon.src = src;
    this.scIcon.classList.toggle("sc-icon-active", active);
    this.scVal.classList.toggle("sc-hidden", !active);
    this.scValUp.classList.toggle("sc-hidden", !this.scHover);
    this.scValDown.classList.toggle("sc-hidden", !this.scHover);
    this.scLabel.classList.toggle("sc-hidden", !this.scHover || !active);
  }

  /** Recovered labels: FULL = AUTODRIVE, SPEED = AUTOSPEED, STEER = AUTOSTEER. */
  setAutodrive(active: boolean, mode: "full" | "speed" | "steer" = "full"): void {
    this.autodriveActive = active;
    this.autodrive.classList.toggle("dash-autodrive-active", active);
    for (const bracket of this.brackets) bracket.classList.toggle("dash-autodrive-bracket-active", active);
    this.autodriveText.textContent = mode === "speed" ? "AUTOSPEED" : mode === "steer" ? "AUTOSTEER" : "AUTODRIVE";
    this.applyAutodriveArrows();
  }

  /** Recovered `{@const g = s[2] && s[0] && Ao(s)}` / `p`: the arrows exist only while hovered and active. */
  private applyAutodriveArrows(): void {
    const shown = this.autodriveHover && this.autodriveActive;
    if (shown) {
      if (this.autodriveLeftArrow.parentNode !== this.autodrive) {
        this.autodrive.insertBefore(this.autodriveLeftArrow, this.brackets[0] ?? null);
      }
      if (this.autodriveRightArrow.parentNode !== this.autodrive) this.autodrive.appendChild(this.autodriveRightArrow);
    } else {
      this.autodriveLeftArrow.remove();
      this.autodriveRightArrow.remove();
    }
  }

  showHint(text: string): void {
    if (!this.hint) {
      this.hint = div("hint");
      this.root.appendChild(this.hint);
      requestAnimationFrame(() => this.hint?.classList.add("visible"));
      window.setTimeout(() => this.hint?.classList.remove("visible"), 6500);
    }
    this.hint.textContent = text;
  }
}
